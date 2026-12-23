# ByteLoop Manager

A React and TypeScript staff workspace with Supabase Auth and PostgreSQL. Staff can manage projects, milestones, discussions, campaigns, tickets, leads, invoices and subscriptions. See the [Supabase setup guide](./supabase/README.md) for project creation, connection and first-admin access.

## Run locally

Use current Node.js 24 with npm. From the project root, install dependencies with `npm ci` and start Vite with `npm run dev`. On Windows PowerShell you can use `npm.cmd`. Open the local address Vite prints, usually [127.0.0.1:5173](http://127.0.0.1:5173/).

For shared data, run `npx supabase@3.6.0 login` and `npm run supabase:setup`, then [add the first administrator](./supabase/README.md#first-administrator-and-staff). Alternatively, configure a local Supabase stack. Restart Vite after setting the environment.

Development without either Supabase variable opens the labeled demo. A partial configuration shows a setup error. Production builds require Supabase settings unless you explicitly set `VITE_DEMO=true` with both connection variables unset. Connected sessions never import browser demo data.

## Invite staff

As an Admin, open **Team → Add member**, enter a full name and work email, choose the role and select **Add to team**. ByteLoop emails an invitation to new addresses. Existing sign-in accounts without a workspace get access immediately. To restore an inactive member, open their details and select **Active member**.

For hosted email delivery, check the [staff invitation setup](./supabase/README.md#first-administrator-and-staff). New staff can follow their invitation link and use **Email me a sign-in link** for future visits.

## Check assignments

Open the bell for **My assignments** and **Needs attention**. The number on the bell counts unread assignments, including work you assign to yourself. A red dot means there are urgent items and no unread assignments.

Opening an unread assignment from the bell marks it read. **Mark all as read** clears the unread count for the assignments currently listed. Read work stays in your list until it closes or changes owners. The urgent view covers all work you can access, including other people’s deadlines. Refresh the workspace to check for changes immediately.

## Receive support tickets from ByteLoop apps

Open **Settings → Support apps → Add app** as an Admin to connect an app built by ByteLoop and choose an owner. The [support desk integration guide](./integrations/support-desk/README.md) includes a form and server handler that use the app's own signed-in users. Each new ticket creates an assignment alert. Staff can search and filter **Tickets** by app, update priority, due date and status, and write internal notes. Customers can check status. Replies stay internal.

## Add a lead for Marketing

1. As an Admin, assign the **Marketing** role in **Team** to staff who will contact leads. This role opens on the shared queue and only sees manually entered leads. Campaigns stay under the existing project roles.
2. Open **Leads → New lead**. Enter a contact name and at least one phone number or email address. Add a company, location, service of interest, source and any details the team needs. The follow-up date defaults to today. Change or clear it as needed.
3. Leave **Assigned to** on **Marketing queue** for anyone in Marketing to claim it. Choose a person to give them an in-app alert instead. Both options keep the manual lead visible to the whole Marketing team.
4. As Marketing, open **Unassigned**, select a contact and choose **Claim lead** before reaching out. The phone, email and location links open your dialer, mail app or Google Maps. ByteLoop never contacts a lead automatically.
5. Use **Edit** to record the status and set a callback date. Use **Internal notes** to log the conversation. **My leads** lists your open work. **Follow-up due** shows open callbacks due today or earlier. **Won** and **Closed** remove a lead from the active queue.

Admin, Manager and Support can manage all leads. Marketing can create manual leads, claim open leads, edit their own leads and add notes to shared manual leads. To hand work back, set **Assigned to** to **Marketing queue**.

## Receive website enquiries

In a connected workspace, admins can open **Settings → Website sources → Add source** to route a form to a staff member and optionally link a marketing campaign. Follow the [website integration guide](./supabase/website-intake.md) to deploy the endpoint and connect the website server. Keep the one-time key on that server.

**Leads** includes filters for incoming submissions and manual entries. Open a website lead to see the original request and consent, adjust its owner or status and add internal notes. Admins and managers can open a campaign in **Marketing** to see its linked leads.

## Track billing in LKR

Admin and Finance can open **Billing**. The summary shows unpaid balances for issued invoices, the overdue portion and the number of failed subscriptions. Select a total to open its filter. Search by client, description or invoice number.

1. Select **New invoice**. Enter a subtotal and optional tax amount in Sri Lankan rupees. Leave tax blank for zero. Save as **Draft** or **Issued**. ByteLoop assigns a number such as `INV-000001` on the first save, including for drafts.
2. Open an issued invoice and select **Record payment**. Enter the amount already received, method, date and optional reference. Partial payments reduce the balance. The invoice becomes **Paid** when the balance reaches zero. A past-due invoice can appear in both the **Part paid** and **Overdue** filters.
3. To correct an entry, select **Reverse payment** beside it and enter the reason. Both entries stay in payment history. Enter a replacement payment if needed. Reverse outstanding payments before changing the amount, client or tax, or voiding the invoice.
4. Select **Subscription** to register a plan, cycle and renewal date. Open it and select **Create renewal invoice** to start a linked invoice. Update the renewal date manually for the next cycle. A failed payment records a reason under **Renewal issues**. Changing the status closes the issue and retains its history.

Invoice dates and payment checks use the Colombo calendar. Voiding an invoice and cancelling a subscription are final. Cancelling a subscription leaves its invoices intact. ByteLoop records staff actions only. It sends no invoices, charges or refunds.

## Explore the demo

1. Open **New project**, choose a lead, then add a milestone and assign it to Alex Morgan. Post a message in the project discussion.
2. Use the account menu at the bottom of the sidebar to switch to Alex. Open the milestone from the bell, check it off and watch the project’s progress change. On a phone, open the navigation menu first.
3. Switch to Lia Perera to claim a manual lead, Rae Wilson to triage tickets and enquiries or Finn Silva to track invoices and failed subscription renewals. Use the bell to review urgent work. Ctrl+K or Command+K searches the records available to your account.
4. Use **Sign out** to see the demo sign-in screen. **Settings → Reset demo data** restores the original sample records for all roles in this browser. Only administrators have this action.

Demo accounts share browser local storage at the same origin. Use one tab at a time. There is no authentication server or access boundary for sensitive data. The sample customers, messages, trends and LKR amounts are illustrative. Dates start relative to the local day the demo was initialized. Website and support submissions can be entered manually. The demo sends no tickets, invitations, emails or payment requests.

## Check the implementation

Install Chromium once with `npx playwright install chromium`. Run `npm run verify` for the [GitHub Actions checks](./.github/workflows/verify.yml). The rehearsal uses synthetic accounts and an isolated PostgreSQL database. It needs no Supabase credentials.

Follow the [release guide](./docs/RELEASE.md) for Vercel settings, staff acceptance tests, the read-only database check, backup recovery and rollback. Use the release build for the hosted staff app.

| Command | Purpose |
| --- | --- |
| `npm run verify` | Check types, run the test suite and exercise both browser journeys in isolation |
| `npm test` | Test migrations, access, billing, provisioning, integrations, release safeguards and recovery from a local database snapshot |
| `npm run test:supabase` | Build and exercise the staff release and embedded support form in Chromium with simulated Auth and HTTP transport |
| `npm run build:release` | Build and inspect the Vercel staff app in `dist/` using hosted Supabase settings. Demo mode is disabled. |
| `npm run build` | Check TypeScript and build the UI for local preview, including an explicitly configured demo |
| `npm run preview` | Serve the compiled UI locally |
| `npm run test:browser` | Start a local demo and check responsive layouts, keyboard interaction and accessibility. Set `APP_URL` to use an existing local demo. |

## Project files

- `src/model.ts` contains the demo policy, visibility rules, updates and date helpers. `src/seed.ts` supplies fictional records.
- `src/inbox.ts` groups visible work for notifications and search. `src/Notifications.tsx` renders the bell’s two views.
- `src/Leads.tsx` contains manual lead intake, the shared queue and contact links.
- `src/billing.ts` handles exact LKR input and balances. `src/BillingPanels.tsx` contains the invoice, subscription and payment workflows.
- `src/Connections.tsx` handles website and support app connections. The functions in `supabase/functions/` validate incoming requests and call service-only database functions.
- `src/Auth.tsx` and `src/supabase.ts` handle sign-in, session changes, database calls and save errors. The Supabase migration enforces the connected workspace's access rules and records changes.
- `src/App.tsx` owns navigation, account choice, storage and the global search. `Overview.tsx`, `Work.tsx`, `Details.tsx` and `ui.tsx` implement the workflows.
- Keep `PRODUCT.md`, `DESIGN.md`, `.impeccable/config.json`, `.impeccable/design.json`, `.impeccable/surfaces/` and `.impeccable/live/config.json` in version control with the source. If added, share `.impeccable/critique/ignore.md` as well. Keep local captures and runtime caches out of version control.
