# Connect a website form

ByteLoop accepts enquiries from a website backend. One source represents one form or integration. Each source has a separate key, an assignee and an optional campaign. A visitor can decline marketing and still submit an enquiry.

## Set up the connection

1. For a new project, follow the [database setup](./README.md) first. Deploy the function from the project root with `npx supabase@3.8.0 functions deploy website-intake --remote=YOUR_PROJECT_REF --use-api`. The project configuration disables staff JWT verification for this function only. Every submission requires a source key. The function uses the runtime's server credential to call the service-only RPC.
2. As an Admin, open **Settings → Website sources → Add source**. Name the form, choose an active Admin, Manager or Support owner, and optionally choose a campaign.
3. Select **Create source**. Copy the endpoint, source ID and one-time key to the website server. Use environment variables such as `BYTELOOP_ENDPOINT`, `BYTELOOP_SOURCE_ID` and `BYTELOOP_SOURCE_KEY`. Keep the key out of browser JavaScript, public forms, `VITE_` settings, source control and logs. ByteLoop stores only a digest.
4. Have the website backend validate the public form, apply its spam controls, then persist a stable submission ID and the request body for retries. Use the actual notice version and the visitor’s explicit marketing choice. Avoid personal information in IDs. Use synthetic contacts when testing in staging.

## Send one enquiry

Use `POST /functions/v1/website-intake/v1/enquiries` on the Supabase project URL. The example uses the full endpoint from Settings. Save a new submission ID once per visitor submission and reuse it on retry.

```js
const body = {
  sourceId: process.env.BYTELOOP_SOURCE_ID,
  submissionId: 'form-2026-0001',
  name: 'Riley Example',
  email: 'riley@example.test',
  phone: '+94 77 123 4567',
  service: 'Web design',
  message: 'Please send a proposal.',
  consent: { marketing: false, noticeVersion: 'privacy-v1' },
}

const response = await fetch(process.env.BYTELOOP_ENDPOINT, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-ByteLoop-Key': process.env.BYTELOOP_SOURCE_KEY,
  },
  body: JSON.stringify(body),
  redirect: 'error',
  signal: AbortSignal.timeout(15000),
})
```

The endpoint accepts UTF-8 JSON up to 16 KiB. Unexpected fields are rejected. Owner, campaign, workspace and receipt time come from ByteLoop.

| Field | Accepted values |
| --- | --- |
| `sourceId` | UUID from Settings |
| `submissionId` | 1–100 ASCII letters, numbers, dots, underscores, colons or hyphens |
| `name`, `email`, `service` | Required single-line strings, each up to 100 characters. Supply an email address with a domain. |
| `message` | Required text, up to 2,000 characters |
| `phone` | Optional, 3–32 characters with digits and common phone separators. Omit when blank. |
| `consent` | Required object with a boolean `marketing` and a nonempty `noticeVersion` of up to 80 characters |
| `website` | Optional spam trap. If sent, it must be an empty string. |

## Handle delivery

| HTTP status | Website action |
| --- | --- |
| 201 | Store the receipt containing `id`, `receivedAt` and `duplicate: false`. |
| 200 | Treat the identical retry as delivered. The original ID and timestamp are returned with `duplicate: true`. |
| 400, 404, 405, 413, 415, 422 | Check the JSON, route, method, size, content type or fields before retrying. |
| 401 | Check the source ID, key and **Accept submissions** setting. |
| 409 | That source already received a different payload under this ID. Investigate the discrepancy before resending. |
| 429 | Wait at least the `Retry-After` interval. Each source accepts up to 30 new enquiries in a rolling 60 seconds. Identical retries do not use this quota. |
| 503, other server error or timeout | Retry the same submission with backoff. Check the source owner and service availability if failures continue. |

Keep failed submissions in a protected queue on the website server until resolved. Log only status and an opaque identifier. The per-source limit applies to accepted leads. Protect the public form against traffic spikes and automated submissions separately.

## Manage leads and access

- A new enquiry creates a **New** lead and an unread assignment for its owner in one transaction. Refresh the workspace or wait for the next refresh. The list uses the UTC receipt date and the detail view shows the local receipt time.
- Open **Leads** and filter by **From website**, **Manual** or campaign. Search by source name, submission ID, phone or contact. Admins and managers can also use **Marketing → View leads**. Support can see the receipt and update the owner, status and internal notes. The original contact details, message and consent stay on file. The Marketing role has access only to manual leads.
- To stop delivery, open the source, clear **Accept submissions** and save. Changing the default owner or campaign affects future leads. A source with an inactive or ineligible owner needs a new assignee.
- To replace a lost or exposed key, select **Replace source key** and save. The previous key stops working immediately. Install the replacement on the website server and replay queued submissions with their original IDs. The endpoint and source ID remain available in Settings.
