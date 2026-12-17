# Frontend Progress

Operational board for F0–F7. Detailed IDs live in `FRONTEND_ROADMAP.md` / `FRONTEND_BRD.md`.

| Milestone | Status | Notes |
|-----------|--------|-------|
| F0 Foundation | COMPLETED | Next.js app, Axios client, Query + Redux providers, shared UI, Vitest smoke |
| F1 Authentication | COMPLETED | Register/login/refresh/logout/me/profile/change-password; password recovery BLOCKED (FEAT-005) |
| F2 Application Shell | COMPLETED | Sidebar nav, header, logout, route group layout |
| F3 Dashboard | COMPLETED | Accounts total, recent transactions, budget snapshot (existing APIs only) |
| F4 Categories | COMPLETED | Tree list, create, archive |
| F5 Accounts | COMPLETED | List, create, archive |
| F6 Transactions | COMPLETED | Unified history + expense/income/transfer creates (Idempotency-Key) |
| F7 Budgets | COMPLETED | Monthly budgets, utilization, alerts acknowledge |

## Feature ID snapshot

| ID | Status |
|----|--------|
| FE-F00 | COMPLETED |
| FE-F01–F04, FE-F06 | COMPLETED |
| FE-F05 | BLOCKED |
| FE-F10 | COMPLETED |
| FE-F20 | COMPLETED |
| FE-F30 | COMPLETED |
| FE-F31 | COMPLETED |
| FE-F40, FE-F41, FE-F44, FE-F45 | COMPLETED |
| FE-F42, FE-F43 | COMPLETED |
| FE-F50, FE-F52, FE-F53 | COMPLETED |
| FE-F51 | COMPLETED |

## Auth token handling (ADR-F005)

| Token | Storage |
|-------|---------|
| Access JWT | In-memory module |
| Refresh | `sessionStorage` |

## Run verification

```bash
cd frontend
npm run typecheck && npm run lint && npm run test && npm run build
```

## Next priority (not yet implemented)

| Feature | Priority | Status | Dependency / gate |
|---------|----------|--------|-------------------|
| FE-F112 CSV Statement Import | P0* next slice | PLANNED | Backend FEAT-072 contract; live repo/security audit first |
| Analytics on imported transactions | Next after import | PLANNED | Verified canonical transaction semantics and analytics APIs |
| Shared finance / expense splitting | Later | PLANNED | Group membership authorization and FEAT-101 design |

`P0*` means priority for the next planned slice, not permission to bypass security or core-domain dependencies. This file records documentation status only; implementation status must be verified from the live repository. Bank sync and payment execution are out of scope.
