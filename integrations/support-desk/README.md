# Support desk for ByteLoop apps

Use this component inside a signed-in area of an app built by ByteLoop. The browser calls that app’s own server. The server attaches the authenticated user and its app key. New requests arrive in **ByteLoop Manager → Tickets** and alert the assigned staff member. Staff notes stay internal. The customer can check the ticket's status. No emails or chat replies are sent.

## Connect one application

1. In ByteLoop Manager, sign in as Admin and open **Settings → Support apps → Add app**. Give the app a recognizable name and choose an active Admin, Manager or Support owner. Use a separate connection for each application and environment.
2. Select **Create app**. Copy the full endpoint and one-time app key into the app server’s secret configuration as `BYTELOOP_TICKETS_URL` and `BYTELOOP_APP_KEY`. Configure `APP_ORIGIN` with the app’s exact browser origin, such as `https://booking.example.test`, without a trailing slash. Keep credentials out of public variables, browser code, app binaries and logs.
3. Copy [server.ts](./server.ts) into the server project. Mount the handler on `GET` and `POST /api/support`. Use the app’s existing session verifier. The following example assumes a server framework with Web Request and Response objects. Replace `getVerifiedUser` with the app's actual session lookup.

```ts
import { supportDesk } from './server'

export async function handleSupport(request: Request) {
  const account = await getVerifiedUser(request)
  const user = account ? {
    id: String(account.id),
    name: account.displayName,
    email: account.email,
  } : null

  return supportDesk(request, user, {
    origin: process.env.APP_ORIGIN!,
    endpoint: process.env.BYTELOOP_TICKETS_URL!,
    appKey: process.env.BYTELOOP_APP_KEY!,
  })
}
```

Use an ID unique across all customers of this app. If IDs are tenant-local, include the tenant ID in the value. Derive identity from the session on every request. Keep the route same-origin, retain the app’s normal CSRF protections and apply a per-user throttle to prevent one user consuming the shared quota.

4. Serve [desk.js](./desk.js) as a static file in the app. Include it once on the support page. It has no package dependencies.

```html
<script type="module" src="/desk.js"></script>
<byteloop-support endpoint="/api/support"></byteloop-support>
```

Use HTTPS or localhost. The widget keeps the draft, retry ID and current receipt in memory. Remount it on account changes. Submit the form again with unchanged details after a connection error. The **Check status** button requests the latest state. The `ticket-created` event includes the full ticket ID in `event.detail.id` if the host app needs to retain a reference. The short number shown to the customer is for staff search.

## Server API

The server helper implements this contract for web apps. Other first-party backends can call it directly. The full endpoint in Settings ends in `/functions/v1/support-tickets/v1/tickets`. Each call requires an `X-ByteLoop-Key` header containing this app's key. The website enquiry key is separate.

**POST /v1/tickets** accepts up to 16 KiB of UTF-8 JSON with `Content-Type: application/json`.

```json
{
  "externalId": "case-531",
  "requester": { "id": "user-57", "name": "Sam Example", "email": "sam@example.test" },
  "subject": "Cannot reschedule",
  "body": "Changing the booking date shows a blank screen.",
  "priority": "High"
}
```

- Use a stable `externalId` per request and app, 1–100 ASCII letters, digits or `_.:-`. A UUID works. Keep it unchanged on retries.
- The requester ID takes 1–128 ASCII letters, digits or `_.:@|+-`. Name and subject allow up to 100 characters each. Email allows 254 characters. Body allows 2,000 characters. Priority is `Low`, `Normal` (default) or `High`.
- ByteLoop sets the initial state to **Open**, chooses the configured owner and sets the due date to the day of receipt in UTC. Staff can adjust the date, priority, status and owner. The original submission stays intact.
- A new request returns 201. An identical retry returns 200 with the original ID, receipt time and current status. A changed request with the same ID returns 409. Investigate before choosing a new ID.
- **GET /v1/tickets/{id}** uses the full returned ID and requires the authenticated user’s ID in `X-ByteLoop-Requester-Id`. Only the originating app and requester can check status. A mismatch returns 404. Both endpoints return only `id`, `receivedAt` and `status` on success.

## Recover delivery

| Response | Action |
| --- | --- |
| 400, 405, 413, 415, 422 | Check the route, request method, size, content type and fields. |
| 401 from the function | Check that the app is enabled and the key is current. The server helper maps app key errors to 503. Its own 401 means the customer must sign in. |
| 429 | Wait 60 seconds. Each app accepts 30 new tickets per rolling minute. Exact retries and status reads remain available. |
| 503 or timeout | Retry the same ID and payload. Check app availability and the assigned owner. For offline delivery, persist pending requests securely on the app server across reloads. |

Open the app in Settings to pause submissions and status checks or replace a key. Key replacement invalidates the previous key immediately. Update the app server and resend pending requests. Changing the owner affects future tickets. In **Tickets**, filter by app or search by name, email, requester ID, request ID or ticket number. Verify delivery with a synthetic account in a staging environment before enabling real traffic.
