# ByteLoop release guide

The rehearsal uses isolated PostgreSQL and synthetic staff and customer accounts. Publishing, invitations, importing customer data and enabling real integrations are separate operations.

## Rehearse locally

Use current Node 24 and npm. Run these commands from the repository root.

```sh
npm ci
npx playwright install chromium
npm run verify
```

[GitHub Actions](../.github/workflows/verify.yml) runs the same checks on pull requests, pushes to main and manual dispatch. It needs no Supabase or Vercel credentials. Keep the deployment separate from verification.

- TypeScript checks the staff app, intake handlers and support server adapter. PostgreSQL tests apply the migrations and bootstrap from scratch, then exercise role permissions and workspace isolation.
- The [restore test](../tests/recovery.test.mjs) closes the original database and loads its backup into a fresh PGlite instance. It compares role views, pending and read alerts, historical audit entries and payment receipts, then retries interrupted deliveries and checks invoice numbering. The two-year-old test records are synthetic.
- Playwright starts the demo locally and separately serves a temporary production build with the Vercel security headers. Chromium tests all six staff roles, keyboard focus, responsive layouts and selected screens with axe. Auth and HTTP transport are simulated. The SQL functions run in PostgreSQL. These checks leave the connected database and local `dist/` alone.

## Prepare Vercel

1. Use the repository root and Node 24. [vercel.json](../vercel.json) selects Vite, `npm ci`, `npm run build:release` and `dist/`. Keep these [project settings](https://vercel.com/docs/project-configuration/vercel-json) in source control. The [upload exclusions](../.vercelignore) cover local environment files, Git bundles and test output.
2. Configure `VITE_SUPABASE_URL` with the standard hosted HTTPS project origin and `VITE_SUPABASE_PUBLISHABLE_KEY` with its browser key. Leave `VITE_DEMO` unset. Use separate Supabase projects for Preview and Production. Skip hosted previews until an isolated backend is available. [Vite environment values](https://vercel.com/docs/frameworks/frontend/vite) are public in the bundle. Keep database passwords, service keys, website keys and support app keys on their respective servers.
3. Run `npm run build:release` locally with the intended settings. It validates the inputs, checks the expected client settings in the bundle and rejects unexpected files, known sample markers and common credential formats. Verify the project identity separately. A build cannot confirm that a key belongs to a project.
4. Verify the target [migrations, Auth and Edge Functions](../supabase/README.md). Keep the private schema out of the Data API. Disable open sign-ups and anonymous sign-in. Set the exact staff origin as the production Site URL and [allowed redirect](https://supabase.com/docs/guides/auth/redirect-urls). Test email delivery. Review [leaked password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection), available on Supabase Pro and above.
5. Before promotion, record the tested revision, target project, last working deployment, function versions, migration list and a verified recovery point. Rebuild when changing browser settings.

## Check access before rollout

Run [release-check.sql](../supabase/release-check.sql) as an operator in the intended database. It only reads aggregate counts and time bounds. Investigate missing RLS, unsafe grants, unexpected RPC access or unroutable connections. All four counts should be zero. Keep the remaining counts as a baseline for recovery. Pending alerts include underlying rows that current membership rules may hide.

Arrange a pilot with one person per role in an isolated environment. Record results against the tested revision. Include keyboard-only use, a screen reader and a small phone. Verify an invitation, password and email-link sign-in, session refresh, deactivation in a second session and sign-out.

| Role | Verify with the pilot participant |
| --- | --- |
| Admin | Assign a project to yourself and a milestone to Team. Confirm the bell, then check access after deactivation. |
| Manager | Change a milestone and inspect a campaign’s leads. Confirm billing stays inaccessible. |
| Team | Complete assigned work, post a message and check that unrelated projects stay hidden. |
| Support | Triage a website lead and an app ticket. Verify the customer can see status and cannot read internal notes. |
| Marketing | Claim a manual lead, check its location and phone, add a note and set a follow-up. Verify website submissions stay hidden. |
| Finance | Issue a numbered LKR invoice with tax, record a partial payment and reverse it. Reconcile the balance. |

Agree on retention for audit snapshots, receipts and backups before handling real records. Audit history can include contact and message data. Restrict access to operators. No scheduled purge is configured.

Use an approved list of records separate from fixtures. Verify owners, identifiers, consent and LKR amounts against the originals. Enter a small batch through authorized staff forms and reconcile counts, balances and permissions before continuing. Preserve historical invoice references separately when migrating to automatically assigned numbers. Never load demo storage, test snapshots or seed files into production.

## Monitor and recover

- Enable one [website source](../supabase/website-intake.md) or [ByteLoop app](../integrations/support-desk/README.md) at a time after verifying its server and owner. Check receipt counts, routing and the recipient’s bell. Review function errors, repeated rate limits and stalled sender queues. Log only status and opaque request IDs.
- Queue failures securely on the sending server. Retry timeouts and server failures with backoff, honoring `Retry-After`. Preserve the exact payload, original source or app, requester and `submissionId` or `externalId`. Accept 201 or 200. Investigate 409 conflicts before resending. Verify one receipt and one assignment. A retry after a lost confirmation should preserve the original ID.
- If access, accounting or delivery is wrong, pause affected integrations in Settings, suspend staff edits and preserve pending work. For a UI regression, use [Vercel rollback](https://vercel.com/docs/instant-rollback) to a compatible deployment. Verify sign-in and role access again. The database and Edge Functions have separate release histories.
- For a function regression, redeploy the tested compatible revision with its shared handler. For a database issue, prefer a reviewed corrective migration. For data loss, follow the [Supabase recovery procedure](https://supabase.com/docs/guides/platform/backups) for the project’s backup plan. Rehearse on an isolated target first. Verify Auth, function configuration, permissions, audit coverage, alerts, invoice numbers and receipts. Reconcile writes since the recovery point before reopening traffic. Keep storage files and server secrets backed up separately.
