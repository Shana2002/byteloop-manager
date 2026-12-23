# ByteLoop on Supabase

Use a dedicated project. Keep the `byteloop` schema outside the Data API’s exposed schemas. The staff app uses `public.byteloop_workspace()` and `public.byteloop_save(change jsonb)` for staff data. Both require a signed-in account with active staff membership. The `invite-member` Edge Function calls the save RPC with the administrator’s own session. The Data API restricts `public.byteloop_receive_enquiry` and `public.byteloop_support_ticket` to the service role.

## Hosted setup

From the repository root with Node 24 and npm installed, sign in through the Supabase CLI in your own terminal.

```sh
npx supabase@3.6.0 login
npm run supabase:setup
```

Review the organization’s billing plan before creating a project. Choose the organization, hosting region and database password in the CLI. Keep the name `byteloop-manager`. The setup script waits for the new project, targets the migration at that project reference, and writes only the URL and publishable key to a new `.env.local`. It does not change the CLI link for other projects. If provisioning stops after creation, run `npm run supabase:setup -- YOUR_PROJECT_REF` to resume on the same named project. Verify the target when the CLI lists migrations.

### Manual setup

For a dedicated project, review the [migrations](./migrations/) in filename order. Run the following with its project reference to apply pending migrations.

```sh
npx supabase@3.6.0 db push --remote=YOUR_PROJECT_REF --skip-vault
```

Copy [the environment template](../.env.example) to `.env.local`. Fill in the API URL and an `sb_publishable_` key from the project dashboard. Vite exposes these settings to the browser. Keep database passwords, access tokens, secret keys and service-role credentials out of all `VITE_` settings.

## Local Supabase

With Docker running, use `npx supabase@3.6.0 start` from the project root. Use the local API URL and publishable key from the CLI in `.env.local`. The local configuration uses Studio on port 54323 and the test email inbox on 54324. No fixture staff or customer records are installed by the migration.

## First administrator and staff

1. For a hosted project, disable public sign-ups and anonymous sign-ins in Auth. Set the site URL and allowed redirects to the app origin. Local development uses `http://127.0.0.1:5173`. Set up email delivery before using invitations or sign-in links with real staff.
2. In Supabase Auth, invite the first administrator or create a confirmed user with a password. In the SQL editor, open [bootstrap.sql](./bootstrap.sql), replace the two placeholders with that person’s email and display name, and run once. The script refuses to create another workspace and rolls back if the email is missing.
3. Start or restart `npm run dev`. Sign in with a password or an email link. Verify that the workspace starts empty. An Auth account without staff membership gets no access.
4. Deploy the invitation function below. In ByteLoop, open **Team → Add member** as an Admin. Enter the work email, name and role, then choose **Add to team**. Supabase Auth sends an invitation for a new email. An existing account without a workspace is linked immediately. Each Auth account belongs to one workspace.
5. To revoke access, clear **Active member**. The next database request checks membership again. Reassign outstanding work separately. Saved history preserves the original author.

### Staff invitation setup

Apply the member invitations migration and deploy the function from the repository root. Keep JWT verification enabled.

```sh
npx supabase@3.8.0 functions deploy invite-member --remote=YOUR_PROJECT_REF --use-api
```

The function uses the project’s built-in server credentials for the [Auth invite](https://supabase.com/docs/reference/javascript/auth-admin-inviteuserbyemail). It uses the project Site URL for the email link. Set that URL to the staff app origin. Configure [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) for staff outside the Supabase project team. Open [this project's SMTP settings](https://supabase.com/dashboard/project/ppgpnhpuzahcgysrqxqw/auth/smtp) to save your provider's current SMTP host, port, username and password. A `535 password_mismatch` error means the mail server rejected the SMTP credentials. Check for a rotated provider password, accidental whitespace, or a required username or app password. Test delivery to an approved mailbox before rollout.

The save RPC authorizes the Admin and checks for an existing account before any email is requested. When the account is missing, the function invites the address, then saves the membership as the same Admin with the returned Auth ID. If membership is uncertain, refresh Team first. Retry with the same address if the person is missing. The function will link an account that was created during the earlier attempt. Staff can request a fresh sign-in link from the login screen.

### Customize the invitation email

The subject is in [config.jsonc](./config.jsonc) under `auth.email.template.invite`. The [HTML body](./templates/invite.html) uses Supabase’s recipient, confirmation URL and Site URL. Keep `{{ .ConfirmationURL }}` on **Accept invitation**. The Site URL opens the staff sign-in screen if the invitation expires.

1. Run `npm run preview:invite` and open the local file it prints. The sample uses disabled links. The copy buttons preserve the original template variables.
2. For hosted delivery, open the target project’s [Email Templates](https://supabase.com/dashboard/project/_/auth/templates), choose **Invite user**, paste the subject and HTML from the preview, then save. The local file and Edge Function deployment do not update hosted Auth settings.
3. Verify the project Site URL and SMTP delivery before inviting a staff member. If editing is unavailable, check [Supabase’s template requirements](https://supabase.com/docs/guides/auth/auth-email-templates). This setting affects all invitations for the project. Sign-in links and password resets have separate templates.

## Shared manual leads

Apply the manual leads migration and deploy the updated `invite-member` function before assigning the Marketing role. Use the updated staff app with this role. Existing leads without a website receipt join the shared manual queue and keep their owners. Review those contacts before granting staff Marketing access.

An empty lead owner represents the shared queue. The database checks the member, record version and owner when someone claims a lead. A named assignment creates a personal alert. Returning it to the queue clears the alert. Website records keep their original routing and receipt policies. See [Add a lead for Marketing](../README.md#add-a-lead-for-marketing).

## Website intake

Database setup leaves website intake unconfigured. Follow the [website integration guide](./website-intake.md) to deploy the Edge Function, register each source and connect a website server. Source creation, routing and key changes require an active Admin. Audit history omits the source key and its digest. Reassign any affected sources when revoking a staff member’s access.

## In-app support

After applying the migrations on a new project, deploy the support function from the project root.

```sh
npx supabase@3.8.0 functions deploy support-tickets --remote=YOUR_PROJECT_REF --use-api
```

The invitation, website and support functions import `functions/_shared/intake.ts`. Deploy affected functions after changing shared code. The support endpoint authenticates the application server with an app key. The host app verifies the signed-in customer. Follow the [integration guide](../integrations/support-desk/README.md) for the component, route handler and API contract. The migration creates no app credentials or sample tickets.

## Manual LKR billing

Apply the billing migration and update the staff app together. Old forms without an explicit LKR currency are rejected. Existing untagged billing rows retain their USD display and stay read-only. New invoices and subscriptions store integer minor units in LKR. The invoice amount includes the optional tax amount. Read the [staff billing guide](../README.md#track-billing-in-lkr) for the workflow.

Only active Admin and Finance members can manage billing. The database assigns sequential invoice numbers within each workspace and enforces one non-void invoice per subscription and renewal date. Staff saves use the original record version. The `payment` action uses a fresh UUID per payment or reversal. Retry the same action with its original ID if the response is lost. A repeated ID with different details is rejected. Check the history before recreating an uncertain entry after a browser reload.

The database keeps receipts, reversals and renewal issues in `byteloop.billing_entries`. Staff cannot change or delete these entries directly. Posting a receipt or reversal, updating the invoice and recording the audit trail share a transaction. No payment gateway or additional server secrets are required.

## Data and limits

- Staff permissions follow the [access matrix](../IMPLEMENTATION_PLAN.md). Team membership in a project follows ownership of the project or a milestone. Reassignment changes visibility. Project leads and milestone owners must be active operational staff.
- The database stores one row per project or operations record, with separate milestones, notes and staff. Client names are stored on records. Counts and search use the same filtered snapshot. The client refreshes on focus, on demand and every 30 seconds in a visible tab.
- Each new open assignment or change of owner creates one pending alert for the recipient in the same transaction. Self-assignments count. Existing work remains visible without a retroactive badge. Closing the work, reassigning it or marking it read removes the pending alert. Reopening or editing work for the same owner leaves the read state unchanged.
- The workspace response includes only the caller’s visible unread alerts. The `readAssignments` action takes a list of alert UUIDs. An older list cannot clear newer assignments. Marking work read does not alter the record version or status. Alerts are in-app only.
- Version checks reject stale edits. Record writes, server-attributed notes and audit history commit together. The database-only audit table contains previous and new values. Review retention and backups before using customer data.
- A small staff workspace is assumed. Reads return all authorized rows. Staff edits serialize per workspace, website deliveries per source and incoming tickets per app. Large directories and long histories will need pagination. Payment processing and outbound notifications remain separate work.
- `npm test` runs migrations and bootstrap in an isolated PostgreSQL engine with simulated Supabase identities. `npm run test:supabase` adds a browser and simulated Auth and PostgREST transport. Before rollout, verify a real Auth invitation, a second session, a rejected edit, deactivation and sign-out against the target project.
