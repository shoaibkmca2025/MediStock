# Medistock — Changelog

## [2026-12-04] Backend API v1
### Added
- `backend/`: Express + TypeScript modular monolith on MongoDB (replica-set transactions), served under `/api/v1`.
- Auth: opaque revocable sessions (HttpOnly cookie + CSRF header), scrypt passwords, idle timeout + reauthentication, logout, password recovery (dev-only delivery), staff invitations, gated demo login.
- Tenant-scoped repository enforcing `storeId` on every query; deny-by-default RBAC matching the frontend role matrix; suspended-store write lock; audited permission denials.
- Modules: store/staff/support, catalog (+ bulk import), inventory (opening stock, quarantine, release, recall, disposal, ledger, counts), suppliers/payments, purchase orders, atomic idempotent receipts, FEFO sales with conditional stock decrement, voids, customer/supplier returns, action status, alerts, dashboard, trends, reorder, valuation, reconciliation, audit query/export audit, platform ops (license verification, suspension, consent-gated inspection).
- Demo seed reusing `src/data/seedData.ts`; 58 backend tests (`npm run test:backend`) on a real in-process replica set.
- Scripts: `dev:server`, `build:server`, `start:server`, `test:backend`; backend included in `npm run lint`.
- Dependencies: `mongodb`, `zod`; dev: `mongodb-memory-server`.

### Changed
- `docs/*` rewritten to match the implementation; decisions DEC-008…DEC-015 (DEC-002 superseded).
- `.env.example` lists backend variables; `.gitignore` ignores `dist-server/`; root `tsconfig.json` excludes `backend/`.

### Behaviour differences from the frontend prototype
- Prices, totals, FEFO and discount limits are enforced server-side; client values are ignored.
- Voids and customer returns quarantine only the returned units, not the whole batch; disposal removes only non-sellable units (DEC-014).
- Supplier payable can go negative (credit) instead of clamping at 0 (DEC-012).

## [2026-12-04] Context system
### Added
- AI context system in `/docs` derived from PRD v1.0, Architecture v1.0 and the existing React frontend.
