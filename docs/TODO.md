# Medistock — Backend TODO

## Done (2026-12-04)
- [x] Phase 0 — context system in `/docs`
- [x] Phase 1 — foundation: env validation, JSON logger, error envelope, security headers, rate limiting, MongoDB connection + indexes + transactions, demo seed, `/health` + `/ready`
- [x] Phase 2 — auth (sessions, CSRF, idle timeout, reauth, logout), invitations, recovery (dev), store config, staff roles + last-owner guard, platform ops (license, suspension, consented support inspection)
- [x] Phase 3 — catalog (CRUD, pack lock, archive guard, bulk import), suppliers + payments, purchase orders, atomic idempotent receipts
- [x] Phase 4 — opening stock, quarantine/release/recall/dispose, ledger, counts with stale detection, drafts, FEFO sales with concurrency guard, voids, customer + supplier returns, action status
- [x] Phase 5 — alerts, dashboard, trends, reorder, valuation, reconciliation, export audit, audit query
- [x] Backend tests (58), lint, production bundle

## Needs a decision (blocked)
- [ ] **Store provisioning / onboarding.** No endpoint creates a new store + first owner + entitlement. Options: platform ops provisions after payment verification, or owner self-signup creating a `PENDING_VERIFICATION` store. Today stores exist only via seed.
- [ ] **Email provider** for password-recovery links (and later digests, invitations). Until then recovery is dev-only (`EXPOSE_DEV_TOKENS`), see DEC-010.

## Phase 6 — frontend integration (next)
- [ ] Vite dev proxy `/api → http://localhost:4000`; serve `dist/` + API on one origin in production
- [ ] Typed fetch client (`src/api/`) that sends `credentials: 'same-origin'` and `X-CSRF-Token`, handles `401 SESSION_EXPIRED` → reauth modal, keeps `actionKey` on retries
- [ ] Replace `MedistockContext` localStorage mutations with API calls; hydrate from `GET /store/workspace`
- [ ] Auth screen: password login; demo persona buttons only when `ALLOW_DEMO_AUTH`; invitation accept needs a password field
- [ ] Settings: show the one-time `inviteToken`; staff toggles use `PATCH /store/staff/:id/active|role`
- [ ] Display negative supplier payable as credit (DEC-012)
- [ ] CSV exports: neutralise `= + - @ \t \r` (FR-REP-03), then `POST /reports/export-audit`

## Later
- [ ] Recompute `avgDailyNetObserved`, `observedDays`, `stockoutDays` from sales (scheduled job) — reorder currently uses seeded values
- [ ] P1 margin report (FR-REP)
- [ ] Rate limiter on a shared store (Redis) before running more than one instance
- [ ] Move alert evaluation to a scheduled job if a store exceeds ~10k batches (DEC-013)
- [ ] Email digests (`emailDigestEnabled`)
