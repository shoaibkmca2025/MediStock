# Medistock — Architecture Decisions Log

## DEC-001
- **Decision**: Implement backend in TypeScript (`backend/src/`) using Node.js + Express modular monolith, runnable via `tsx` and compiled with `tsc`.
- **Why**: Existing `package.json` already includes `express`, `dotenv`, `tsx`, `typescript`, and `@types/express`; TypeScript shares exact types with the existing React frontend (`src/types/medistock.ts`).
- **Alternatives considered**: Plain JavaScript in `backend/src/`.
- **Impact**: Strong type safety across domain services, repositories, and API contracts with zero extra framework bloat.
- **Date**: 2026-12-04

## DEC-002 — SUPERSEDED by DEC-008
- **Decision**: Support MongoDB persistence (`mongoose` / `mongodb`) as primary production store AND an in-process transactional adapter (`MemoryStore` / local JSON snapshot) for deterministic local development and automated test suites when a MongoDB replica set is unavailable.
- **Why**: PRD and Architecture v1.0 mandate MongoDB shared collections with replica-set ACID transactions (`TransactionCoordinator`), while local developer/CI environments without `mongod` installed still need fast, reliable testability and startup.
- **Alternatives considered**: Hard-requiring external MongoDB Atlas/Docker for all local tests.
- **Impact**: `PersistenceAdapter` interface guarantees identical tenant isolation, conditional stock decrement, idempotency, and rollback behavior across MongoDB and test/local storage.
- **Date**: 2026-12-04

## DEC-003
- **Decision**: Use opaque revocable server-side sessions (`HttpOnly`, `SameSite=Lax` cookie) + `X-CSRF-Token` double-submit/session-bound header instead of stateless JWTs.
- **Why**: Matches Architecture v1.0 ADR-04 ("Opaque revocable sessions suit same-origin browser; no JWT or SSO requirement") and FR-AUTH-02/03/04 (immediate revocation on logout, staff disable, or password reset).
- **Alternatives considered**: Stateless JWT access tokens.
- **Impact**: Immediate revocation works without token blacklists; expired sessions preserve client drafts while blocking commits.
- **Date**: 2026-12-04

## DEC-004
- **Decision**: Keep `ALLOW_DEMO_AUTH` configurable (default `false` in production, `true` in local dev) for the frontend's Quick Persona Access buttons, while enforcing real password hashing (`scrypt` with per-user salt via Node `crypto`) on `/auth/login`.
- **Why**: `AuthScreen.tsx` has both an email/password form and Quick Persona Access demo buttons. Production must never allow passwordless login (`FR-AUTH-01`, `NFR-07`).
- **Alternatives considered**: Removing passwordless demo login entirely or hardcoding a bypass.
- **Impact**: Production enforces full password authentication; local dev/demo preserves 1-click persona switching when explicitly enabled.
- **Date**: 2026-12-04

## DEC-005
- **Decision**: Use Node's native async `crypto.scrypt`/`timingSafeEqual` for password hashing and token digests, Zod for request validation, and Node's built-in `node:test` + native `fetch` against an ephemeral HTTP server for integration tests (no supertest).
- **Why**: Satisfies Section 26 Dependency Rule (avoid dependency bloat) and NFR-07 adaptive password hashing without native C++ build issues on Windows.
- **Alternatives considered**: `argon2`, `bcrypt`, `jest`.
- **Impact**: Zero native compilation failures; fast test execution; clean validation error mapping.
- **Date**: 2026-12-04

## DEC-006
- **Decision**: Snapshot full receipt metadata (`storeNameSnapshot`, `storeGstinSnapshot`, `storeAddressSnapshot`, `storeDlSnapshot`, `receiptFooterSnapshot`) on committed `SaleRecord` while keeping `storeNameSnapshot` and `storeGstinSnapshot` top-level compatible.
- **Why**: PRD FR-SET-01 states "historical receipts retain original details", whereas the frontend currently only stored name & GSTIN and read address/DL/footer live.
- **Alternatives considered**: Storing only name and GSTIN.
- **Impact**: Preserves full backward compatibility with frontend types while closing the FR-SET-01 historical snapshot gap.
- **Date**: 2026-12-04

## DEC-007
- **Decision**: Enforce store-date/timezone (`storeConfig.timezone`, default `Asia/Kolkata`) and configurable `REFERENCE_DATE` override (for deterministic PRD/demo evaluation against `2026-12-03` when configured, defaulting to live UTC/store date in production) on expiry checks.
- **Why**: Frontend seed data uses `APP_REFERENCE_DATE = '2026-12-03'` (`src/utils/calculations.ts`), while production must evaluate against real current store date.
- **Alternatives considered**: Hardcoding `2026-12-03` or ignoring store timezone.
- **Impact**: Deterministic testing and accurate production expiry enforcement.
- **Date**: 2026-12-04

## DEC-008
- **Decision**: One persistence path: the native `mongodb` driver everywhere. When `MONGODB_URI` is unset (dev/tests only), the server starts a real single-node replica set in-process via `mongodb-memory-server` (devDependency). Production refuses to start without `MONGODB_URI`.
- **Why**: DEC-002's hand-written in-memory transactional engine would duplicate MongoDB semantics (transactions, conditional updates, unique indexes) and drift from them. A real `mongod` gives identical behavior in tests, including write-conflict retries under concurrency.
- **Alternatives considered**: Custom `MemoryStore` adapter (DEC-002); Docker-only local MongoDB; Mongoose.
- **Impact**: No `PersistenceAdapter`/`STORAGE_DRIVER`. First local run downloads a `mongod` binary (~100 MB, cached). Mongoose not used — schemas are enforced by Zod at the boundary and unique indexes in `backend/src/db/indexes.ts`.
- **Date**: 2026-12-04

## DEC-009
- **Decision**: Module layout `backend/src/modules/<module>/{routes,service}.ts`. Route handlers are the controllers (parse → service → `send`), and one shared tenant-scoped repository (`db/repo.ts → tenant(storeId, session)`) replaces per-entity repository classes.
- **Why**: Matches ARCHITECTURE.md's modular monolith. Per-entity repositories would be thin pass-throughs; the single scoped repository is the actual security boundary — it forces `storeId` into every filter and insert (BR-001).
- **Alternatives considered**: Separate `controllers/`, `repositories/`, `models/` folders per the generic template.
- **Impact**: Business logic lives only in services; routes contain no rules. Platform-namespace collections (`users`, `sessions`, `store_entitlements`, `support_requests`) are accessed directly with an explicit `storeId` filter.
- **Date**: 2026-12-04

## DEC-010
- **Decision**: Staff invitation tokens are returned **once** to the inviting owner (`inviteToken`) to share out-of-band; only the SHA-256 hash is stored. Password-recovery tokens are never returned in production (only with `EXPOSE_DEV_TOKENS=true`).
- **Why**: No email provider is configured. An invite token only lets someone create the account the owner already chose to create; a recovery token would allow account takeover, so it must only travel by email.
- **Alternatives considered**: Blocking invitations until email exists; logging tokens (rejected — secrets in logs).
- **Impact**: Invitations work end-to-end now. Self-service password recovery is **blocked in production** until an email provider is integrated (TODO).
- **Date**: 2026-12-04

## DEC-011
- **Decision**: Same-origin deployment (frontend and `/api` on one origin; Vite dev proxy locally). No CORS middleware; security headers set by a small in-house middleware instead of `helmet`; query strings parsed with Express's `simple` parser.
- **Why**: ADR-04 cookie sessions assume same-origin. A JSON-only API needs ~6 headers — not worth a dependency (Dependency Rule). The `simple` parser yields flat strings only, which blocks `?q[$ne]=` operator injection before validation.
- **Alternatives considered**: `helmet` + `cors` with an origin allowlist.
- **Impact**: Cross-origin browser calls are refused by default. If a separate API origin is ever needed, add an explicit CORS allowlist.
- **Date**: 2026-12-04

## DEC-012
- **Decision**: Supplier `payableBalance` may go negative (payments, credit adjustments, supplier returns are not clamped at 0). A negative balance is a credit owed by the supplier.
- **Why**: The prototype clamped at 0, which silently loses money on over-payments and credit notes.
- **Alternatives considered**: Clamp (prototype); reject over-payment.
- **Impact**: Frontend should display negative payables as "credit".
- **Date**: 2026-12-04

## DEC-013
- **Decision**: Alerts are derived from current stock by `evaluateAlerts()` and reconciled (open new / resolve cleared / keep acknowledged) after every stock-changing commit and on alert/workspace/dashboard reads. Deterministic key `kind:medicineId:batchId` with a unique partial index. No outbox table.
- **Why**: Expiry alerts change with time, not only with events, so derivation on read is needed anyway. Post-commit refresh never rolls back a committed transaction (failure contract).
- **Alternatives considered**: Outbox + worker queue.
- **Impact**: shortcut — evaluation is O(batches) per call; move to a scheduled job if a store exceeds ~10k batches. Email digests remain unimplemented.
- **Date**: 2026-12-04

## DEC-014
- **Decision**: Stock-safety refinements over the prototype: (a) voids and customer returns add units to the batch's `quarantinedQty` instead of quarantining the whole batch; (b) disposal removes only non-sellable units (whole batch if blocked, else its quarantined units); (c) a receipt for an existing batch number with the same expiry increments that batch; damaged/expired units go to a `<batch>-DMG` quarantined sibling; (d) the server requires `overrideReason` when a line skips an earlier-expiring sellable batch (FEFO), and computes `fefoOverridden` itself.
- **Why**: The prototype blocked a whole batch's sellable stock for one returned strip and allowed disposing sellable stock. FEFO must be enforced server-side, not trusted from the client.
- **Impact**: Frontend already sends `overrideReason` for non-FEFO picks (SalesScreen), so it stays compatible.
- **Date**: 2026-12-04

## DEC-015 (ASSUMPTION)
- **Decision**: Only `SUSPENDED` entitlements block operational writes. `PENDING_VERIFICATION` stores can operate.
- **Why**: Matches BR-004 and the frontend (`isStoreSuspended`). The PRD text available does not say whether unverified stores may transact.
- **Impact**: If unverified stores must be read-only, change the guard in `middlewares/auth.ts → allow()` — one line.
- **Date**: 2026-12-04
