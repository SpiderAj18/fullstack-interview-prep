# Implementation Prompt — Prioritize CSV Statement Import (Backend + Frontend)

You are working in the existing Expense Tracker repository. Implement the next prioritized feature: manual CSV bank-statement import and analysis. Follow the existing BRD, codebase context, feature template, frontend BRD, frontend roadmap, progress tracker, repository rules, and actual source code. Do not start coding before auditing the repository and documenting decisions.

## Product decision

- Target: a public multi-user personal finance application.
- Immediate goal: users upload CSV statements and analyze their own transactions.
- Later: shared expenses and splitting; direct bank connectivity and actual payments are deferred.
- First release supports CSV only. XLSX/PDF, bank APIs, Account Aggregator connectivity, automatic sync, wallets, payment initiation, bank credential collection, OTP collection, and UPI PIN collection are out of scope.
- Backend feature ID: `FEAT-072`. Frontend feature ID: `FE-F112`. Preserve these IDs and existing architecture.

## Source-of-truth rules

1. Read `AGENTS.md`, `project.md`, relevant `.cursor/rules`, `BRD_EXPENSE_TRACKER.md`, `CODEBASE_CONTEXT.md`, `FEATURE_TEMPLATE.md`, `FRONTEND_BRD.md`, `FRONTEND_PROGRESS.md`, and `FRONTEND_ROADMAP.md` if present.
2. Actual source code and migrations outrank documentation claims. Verify current implementation; do not assume progress labels or API examples are accurate.
3. Reuse existing services, repositories, validators, API clients, UI components, auth/session patterns, error envelopes, and tests. Do not duplicate abstractions or change unrelated modules.
4. Do not invent existing API endpoints, Prisma fields, transaction models, or response fields. Proposed API contracts must be reconciled with repository conventions and then documented.

## Phase 1 — Audit and design (no implementation yet)

Inspect the live backend and frontend. Report: current transaction/account schema; expense/income/transfer representation; money/currency precision; auth middleware actually mounted; ownership checks; migrations; routes/controllers/services/repositories; error handling; upload/file infrastructure; frontend routing/API/query/form patterns; tests and Postman setup; commands available.

Identify gaps and security blockers. Resolve or document the following decisions in ADRs before implementation:

- Canonical transaction mapping for debit, credit, refund, and transfer rows.
- Money precision, currency source, rounding, and date/timezone behavior.
- Import staging lifecycle and retention/cleanup.
- Duplicate candidate strategy and user-review behavior.
- Commit atomicity (prefer all-or-nothing for a bounded batch unless a strong reason requires otherwise).
- Idempotency key scope and database constraints.
- File/row limits and permitted CSV dialect/date/amount formats.
- Audit fields and privacy/logging policy.

Then create/update `docs/features/FEAT-072-csv-import.md` and a frontend feature spec (or the established equivalent), and update both BRDs/roadmaps with a clear priority override. Do not mark implementation complete during planning.

## Phase 2 — Backend implementation

Implement the smallest production-quality vertical slice using the existing Express + TypeScript + Prisma/PostgreSQL layered architecture. Typical lifecycle:

`upload → parse → normalize → validate → stage → duplicate candidates → preview/review → explicit commit → audit result`

Requirements:

- Authenticated user only; account must belong to that user. Every batch/row read or mutation must re-check ownership.
- CSV only; validate file content and format, configurable byte/row limits, parser resource limits, and safe filenames. Do not trust MIME type or extension alone.
- Support quoted CSV values and documented date/amount/debit-credit conventions. Return actionable row-level validation errors.
- Stage parsed rows separately from canonical financial records. Do not mutate balances, budgets, canonical transactions, or analytics during upload/preview.
- Require explicit user confirmation before commit. Allow supported edits, category assignment, and skipping invalid/ambiguous rows.
- Detect likely duplicates using a stable external reference where available; otherwise use a documented fingerprint. Treat fallback matches as candidates, not proof, and expose them for review.
- Commit idempotently; protect against repeated requests, concurrent commits, and retry after timeout. Use database constraints as a backstop. Make the commit outcome observable and auditable.
- Use Decimal/NUMERIC, never floating-point math for money. Follow existing domain semantics; do not classify transfers as expenses based solely on description.
- Keep raw statement data to the minimum needed, restrict access, define retention/cleanup, and never log full statements, credentials, tokens, or complete account details.
- Apply safe error mapping, request IDs, rate limits, and transaction boundaries consistent with the repository.
- Add Prisma migration(s), validators, services/repositories/controllers/routes following established conventions.

Proposed endpoints, only if consistent with existing API conventions:

- `POST /api/v1/imports` — upload/create batch
- `GET /api/v1/imports/:id` — batch status/summary
- `GET /api/v1/imports/:id/rows` — paginated preview
- `PATCH /api/v1/imports/:id/rows/:rowId` — edit/category/skip a staged row
- `POST /api/v1/imports/:id/commit` — idempotent commit
- `POST /api/v1/imports/:id/cancel` — optional cancellation before commit

Adjust paths and request/response schemas to actual conventions, document the final contracts, and add all requests to the existing Postman collection.

## Phase 3 — Frontend implementation

Build `/imports/csv` or the equivalent route following the actual Next.js App Router structure and UI conventions. Implement:

1. Import history.
2. Account selection and CSV upload.
3. Column mapping when necessary.
4. Preview table with row status, date, description, amount/direction, category, and duplicate candidates.
5. Row-level validation details and supported correction/category/skip actions.
6. Explicit confirmation showing how many rows will be committed.
7. Progress, retry-safe status recovery, and final imported/skipped/invalid/duplicate summary.

Use TanStack Query for server state and existing API client/form/validation patterns. Do not duplicate backend financial logic or put statement contents in localStorage/sessionStorage, telemetry, or client logs. Disable duplicate UI submissions, but rely on backend idempotency for correctness. Invalidate/refetch transaction and analytics queries only after successful commit. Include loading, empty, error, success, responsive, keyboard-accessible, and screen-reader status states. Never ship fake/mock endpoints in production paths.

## Phase 4 — Analytics integration

Use the existing analytics APIs if they are correct; otherwise spec and implement only the minimal required analytics endpoints following BRD conventions. Ensure imported records appear only after commit. Verify that transfers do not inflate expense totals, refunds/credits are handled consistently, and a shared/personal record cannot be double-counted. Do not add advanced forecasting or AI as part of this feature.

## Required tests

Backend unit/integration/API tests for:

- malformed CSV, quoted commas/newlines, missing/invalid columns, unsupported encodings, invalid dates, debit/credit variants, negative/zero/large values, Decimal precision, date boundaries;
- file/row limits, parser failure, cleanup, validation errors, cancellation;
- duplicate upload, candidate review, repeated commit, concurrent commit, retry after timeout;
- unauthenticated requests, cross-user account/batch/row access, category/account ownership;
- no financial state changes before commit; transfer/refund behavior; analytics only after commit; safe logging.

Frontend unit/component/integration/E2E tests for:

- upload, mapping, preview, validation/duplicate states, row editing/skipping, confirmation, upload/commit failures, retry, query invalidation, and responsive/accessibility states;
- end-to-end import fixture → review → commit → transaction/analytics refresh;
- second user cannot view another user's import.

Follow existing test tools. Do not add a new test framework unless the repository genuinely lacks an appropriate one and the change is justified.

## Definition of done

- Both backend and frontend are implemented against verified contracts.
- Migrations apply cleanly and existing data remains compatible.
- Ownership, validation, duplicate, idempotency, financial precision, and error-path tests pass.
- Postman collection and environment examples are updated without real secrets.
- Update `BRD_EXPENSE_TRACKER.md`, `FRONTEND_BRD.md`, `FRONTEND_ROADMAP.md`, `FRONTEND_PROGRESS.md`, `CODEBASE_CONTEXT.md`, feature specs, architecture/database/API docs, and ADRs as applicable. Distinguish implemented facts from planned items.
- Run backend and frontend typecheck, lint, unit/integration/E2E tests where configured, and production builds. Report exact results; never claim commands passed if they were not run.
- Review the final diff for unrelated changes, secrets, raw financial data in logs, authorization gaps, and duplicated financial logic.

## Execution protocol

First respond with the audit findings, blockers, architecture decisions, final API/data model proposal, test plan, and file-level implementation plan. Then implement in small reviewable steps. Do not stop after writing documentation unless the source repository is unavailable; if it is unavailable, clearly identify that limitation and provide the completed specifications without pretending code was changed. At the end, summarize changed files, migrations, API contracts, tests run, known limitations, and follow-up tasks.
