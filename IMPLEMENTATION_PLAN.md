# ByteLoop implementation plan

## Current development status

The [Supabase implementation](./supabase/README.md) covers password and email-link sign-in, role and workspace checks, audited edits, projects, milestone assignments, discussions and manual operations records. Project membership follows assignments. The bell shows personal assignments, persistent unread alerts and urgent work. Admins invite staff from Team through Supabase Auth.

Phase 4 adds [website intake](./supabase/website-intake.md), owner routing, optional campaign attribution, receipt history and consent details. Phase 5 adds an [in-app support desk](./integrations/support-desk/README.md) for applications built by ByteLoop. Each host app needs its own connection and delivery test before rollout. Phase 6 adds [manual LKR billing](./README.md#track-billing-in-lkr).

Phase 7 adds a [Vercel release build and rollout guide](./docs/RELEASE.md), GitHub Actions and a local release rehearsal. Automated checks use sample data to exercise all six roles, accessibility, restoration, retained audit entries, alerts and failed delivery retries. Hosted recovery, pilot sessions with real staff, approval of retention and imports, deployment and live integration checks remain rollout work.

## First delivery

Build a responsive React and TypeScript staff workspace with editable sample records stored in this browser. Open on the team overview. A manager should be able to find an overdue milestone, assign it, leave context in the project discussion and see the overview change. A support specialist should be able to triage a ticket without seeing invoices. The login is a demo identity selector. Use synthetic information only.

## Proposed permissions

These defaults make the six staff roles testable. Confirm record visibility with ByteLoop before importing customer information.

| Area | Admin | Manager | Team | Support | Finance | Marketing |
| --- | --- | --- | --- | --- | --- | --- |
| Overview and search | All | Operational | Own projects | Support queue | Billing queue | Manual leads |
| Projects, milestones and discussion | Manage | Manage | Update assigned work and discuss on member projects | — | — | — |
| Marketing campaigns | Manage | Manage | Update assigned | — | — | — |
| Website enquiries | Manage | Manage | — | Triage | — | — |
| Manual leads | Manage | Manage | — | Manage | — | View queue, add, claim and edit own leads |
| Customer tickets | Manage | Manage | — | Manage | — | — |
| Invoices and subscriptions | Manage | — | — | — | Manage | — |
| Staff and roles | Manage | Directory | — | — | — | — |

## Delivery sequence

1. **Working UI.** Share one role policy across navigation, search, aggregates and actions. Seed development and social projects, milestone dates, updates, campaigns, tickets, form submissions, invoices and subscriptions. Connect every overview entry to the underlying work. Save edits locally, support sign out and provide an explicit reset. Verify responsive layouts, empty states, keyboard operation, reload and all six roles.
2. **Identity and data.** Add a TypeScript API and PostgreSQL migrations. Invite employees through a chosen identity provider. Use verified server sessions, apply role and membership checks on each resource and aggregate, and revoke access on deactivation. Scope records by workspace and log actor, time and changes. Verify isolation with direct API, list, search and export tests. Replace demo identity and storage before entering real data.
3. **Project delivery.** Persist clients, projects, memberships, milestones and discussion posts. Derive progress from completed milestones. Validate assignees and dates, handle conflicting edits and deliver assignment notifications after commit. Verify that two staff sessions see the same changes and restricted members cannot open another project by ID.
4. **Marketing and website intake.** Store campaigns with channel, owner, launch date and status. Accept server-to-server `POST /v1/enquiries` on the website intake function with a source ID, submission ID, contact details, message, requested service and consent metadata. Validate size and fields, rate limit, deduplicate by source and submission ID, and capture receipt time. Keep secrets out of public web forms. Test retries, spam and a handoff to a named owner.
5. **In-app support.** Give ByteLoop-built applications an embedded support form and a server integration for `POST /v1/tickets` and `GET /v1/tickets/{id}`. Authenticate the app and scope status checks to its signed-in requester. Store external ID, requester, subject, message, priority, state and owner. Keep all staff replies internal. Test replay, duplicate delivery, access denial, retry and failed delivery recovery.
6. **Billing operations.** Record payments manually in LKR. Assign invoice numbers automatically and accept optional tax as an amount. Store integer minor units, linked renewal invoices, issue history and payment reversals. Test partial settlement, retries, duplicate prevention, access controls and cancellation. Payment gateway integration is deferred.
7. **Release.** Add CI checks for types, builds, policy tests and browser journeys. Exercise accessibility, backup restoration, audit retention, alerts and failed intake replay in staging. Pilot with one person per role. Import approved records separately from fixtures, document rollback and verify access before enabling live integrations.

## Decisions before connecting services

Confirm the hosting region, website and app origins, consent and retention requirements. Keep secrets in server configuration and redact logs. Customers use their existing ByteLoop app accounts. ByteLoop Manager has no customer login.
