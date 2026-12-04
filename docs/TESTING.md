# Medistock — Testing

## How it runs
- `npm run test:backend` → Node's built-in runner via `tsx`, files `backend/tests/**/*.test.ts`, run serially in one process.
- Integration tests start the real Express app on an ephemeral port against a real in-process MongoDB **replica set** (`mongodb-memory-server`), so transactions, unique indexes and write conflicts behave as in production. No mocks of the database.
- `backend/tests/helpers.ts`: test env (fixed `REFERENCE_DATE=2026-12-03`, seeded demo password), `resetData()` (wipe + reseed demo store), a cookie-jar `Client` that echoes the CSRF token like the browser, `login(email)`, `createSecondStore()` for isolation tests.
- `npm run lint` type-checks frontend and backend (including tests).

## Coverage (58 tests)
| Area | File | What is proven |
|---|---|---|
| Domain units | `unit/domain.test.ts` | expiry parsing (MM/YYYY end/first of month, invalid dates), sale eligibility, reorder formula (observed vs fallback, lead override, never negative), rate limiter 429, scrypt hashing |
| Auth & sessions | `integration/auth.test.ts` | HttpOnly cookie + CSRF, no secrets in responses, identical 401s, CSRF required on writes, logout revokes server-side, idle expiry + reauth, demo login off by default, single-use recovery token revoking sessions, invitation single-use + duplicate rejection + seeded hashed token, disable revokes sessions, last-owner guard, role change applies next request |
| Tenancy & RBAC | `integration/tenancy-rbac.test.ts` | cross-store read/write → 404, client `storeId` ignored, COUNTER/INVENTORY denials (audited), PLATFORM_OPS has no store access, workspace filtered by role, suspended store blocks writes but allows reads/drafts/exports/support |
| Inventory & procurement | `integration/inventory-procurement.test.ts` | atomic receipt + idempotent replay, duplicate invoice 409, expired/damaged → quarantine, conflicting expiry 409, DRAFT PO / inactive supplier refused, unique payment reference, opening stock rules, expired/recalled never released, disposal of non-sellable only, stale count → 409 + recount, pack-conversion lock, archive blocked with stock, catalog duplicates + bulk import retry, ledger reconciliation (opening + movements = closing = on-hand) |
| Sales & returns | `integration/sales-returns.test.ts` | server pricing + receipt snapshot + replay, draft commit, discount limit 422, expired/quarantined 409, FEFO override reason, **3 concurrent buyers of the last unit → exactly one 201**, owner-only void into quarantine, return bounded by sold − returned, expired returns never released, supplier return reduces stock and payable, no delete endpoints |
| Platform & insights | `integration/platform-insights.test.ts` | license verification + reused payment ref 409, consent-gated + audited inspection, alert derivation + acknowledgement keeps sale block, dashboard/trends/reorder/valuation figures, settings validation and non-editable `storeId` |

## Not covered yet
- Frontend ↔ API end-to-end (frontend not wired, Phase 6).
- Load/performance and multi-instance rate limiting.
- CSV formula-injection escaping (client-side; test when the frontend export is wired).
- Absolute session lifetime (`SESSION_TTL_HOURS`) — checked in `resolveSession`, not covered by a test.
