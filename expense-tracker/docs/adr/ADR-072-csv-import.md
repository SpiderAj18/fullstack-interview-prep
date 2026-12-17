# ADR-072 — CSV statement import

**Status:** Accepted  
**Date:** 2026-10-14  
**Feature:** FEAT-072 / FE-F112

## Context

Users need to import bank CSV statements without creating a second ledger or connecting to banks. Canonical records already exist as `Expense`, `Income`, and `Transfer`.

## Decisions

1. **Mapping.** Debit/outflow → `Expense`. Credit/inflow → `Income`. Signed amounts: negative is debit, positive is credit. Dates are calendar dates in UTC (`YYYY-MM-DD` or `DD/MM/YYYY`). Currency comes from the selected account, not the file. Money is `Decimal(12,2)`.
2. **Transfers.** A single-account statement cannot prove a transfer. Descriptions never create `Transfer` rows. Users skip internal transfers.
3. **Refunds.** Credits stay income (typically Cashback/Other). They are never stored as negative expenses.
4. **Staging.** `ImportBatch` / `ImportRow` hold review state. Upload/preview does not change balances, expenses, incomes, budgets, or analytics. Original CSV is not persisted; only sanitized filename, SHA-256, size, truncated cells, and normalized fields are stored.
5. **Duplicates.** `externalRef` match (account + user) is a strong candidate. Fallback fingerprint is `sha256(accountId|date|amount|direction|normalized description)`. Candidates are reviewable, not auto-merged. Re-upload of a committed file does not delete prior records; new rows are flagged as candidates.
6. **Commit.** All-or-nothing for eligible rows (`READY` or `DUPLICATE_CANDIDATE` with `KEEP`). Invalid/skipped rows are excluded. Concurrent commits use `READY` → `COMMITTING` claim plus unique `importRowId` on canonical rows. Retry of a committed batch returns the stored result. Redis `Idempotency-Key` is also accepted.
7. **Limits.** Env `IMPORT_MAX_BYTES` (1MB) and `IMPORT_MAX_ROWS` (2000). UTF-8 CSV only. Uncommitted batches expire after 7 days and are rejected/cleaned on access. Upload/commit are rate-limited per user in Redis (20/hour).
8. **Analytics.** `GET /api/v1/analytics/summary` sums committed expenses and incomes only. Transfers are excluded from expense totals.

## Consequences

Import creates only expenses and incomes against one owned account. Transfer reconstruction and bank sync remain out of scope.
