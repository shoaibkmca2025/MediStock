# Medistock — System Architecture

Derived from `Medistock_SaaS_Architecture` v1.0, as implemented in `backend/`.

## Style
Express modular monolith (one stateless Node process) over one MongoDB replica set. The React app in `src/` is the only client, served from the same origin.

## Request pipeline (`backend/src/app.ts`)
```text
React client ──HTTPS /api/v1, cookie + X-CSRF-Token──►
  1. requestContext   correlation id, security headers, JSON access log
  2. express.json     1 MB limit; query parser 'simple'
  3. /health, /ready  (before rate limiting)
  4. rateLimit        per IP (auth routes have a stricter limiter)
  5. authenticate     cookie → session → user → entitlement ⇒ req.ctx (VerifiedContext); CSRF on writes
  6. allow(perm)      RBAC + suspended-store write lock; denials audited
  7. route handler    parse(zodSchema) → service → send() envelope
  8. errorHandler     AppError / duplicate key / unknown → error envelope
```

## Layout
```text
backend/src/
  config/       env (validated), logger, database (connect, withTransaction)
  db/           indexes, repo (tenant-scoped repository, counters, ids), seed (demo store)
  middlewares/  requestContext, auth, rateLimit, errorHandler
  constants/    permissions (role → permission matrix)
  utils/        errors, http (ah/send/parse), security, dates, schemas
  modules/<m>/  routes.ts (HTTP + Zod) and service.ts (rules + persistence)
     auth · store · catalog · inventory · procurement (suppliers, purchases) · sales (sales, returns, actions)
     alerts · insights (insights, reports, audit) · audit (recordAudit) · platform
```
Routes hold no business rules; services hold no HTTP code (DEC-009).

## Data flow for a commit (sale, receipt, void, return, count approval…)
```text
service ─ withTransaction(session ⇒
            replay check by actionKey (sales/receipts)
            read + validate against current DB state (expiry, FEFO, limits, PO state)
            conditional updates on batches (fail ⇒ 409, whole transaction rolls back)
            insert record + stock_movements + audit_events, $inc counters / monthly_metrics / payables)
        ─ after commit: refreshAlerts(storeId)   (errors logged, never undo the commit)
```
- The transaction callback may be retried by the driver on write conflicts, so it has no external side effects.
- Duplicate-key on `actionKey` (two identical retries racing) ⇒ re-read and return the winner (`replayed: true`).

## Module ownership
| Module | Collections |
|---|---|
| auth | users, sessions, password_recoveries, staff_invitations (accept) |
| store | stores, staff_invitations (create), support_requests (owner side) |
| catalog | medicines |
| inventory | batches, stock_movements, physical_counts |
| procurement | suppliers, supplier_payments, purchase_orders, purchase_receipts |
| sales | sale_drafts, sales, returns, monthly_metrics |
| alerts | alerts |
| insights | read-only aggregates; reports; audit queries |
| platform | store_entitlements, support_requests (ops side) |
| audit | audit_events (append-only, written by all modules) |

## Async & failure contract
- No queue or outbox (DEC-013). Alerts are derived from stock and reconciled after each stock commit and on alert/dashboard/workspace reads. Monthly metrics are updated inside the commit transaction.
- Uncertain commit: the client retries with the same `actionKey` or calls `GET /actions/:actionKey`; both return the committed record if it exists.
- No offline commits. Drafts are saved server-side per user and survive session expiry.
- Not built: email (recovery links, digests), scheduled demand-statistics recomputation — see TODO.md.
