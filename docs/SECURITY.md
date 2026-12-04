# Medistock — Security Policy

Implementation: `backend/src/middlewares/{auth,requestContext,rateLimit,errorHandler}.ts`, `backend/src/utils/security.ts`.

## Authentication & sessions
- **Passwords**: async `crypto.scrypt`, 16-byte random salt, stored as `salt:hash`, compared with `timingSafeEqual`. Unknown emails are checked against a dummy hash so timing does not reveal account existence. Length 8–128.
- **Login failure**: always `401 "Invalid credentials."` for wrong password, unknown email or disabled user. Failures are audited with a masked email (`a***@domain`).
- **Sessions**: opaque 32-byte random token in cookie `medistock_sid` (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production). Only its SHA-256 is stored. Absolute lifetime `SESSION_TTL_HOURS` (TTL index), idle timeout `SESSION_IDLE_MINUTES` → `401 SESSION_EXPIRED`; `POST /auth/reauthenticate` with the password restores it and rotates the CSRF token.
- **Revocation**: logout, staff disable and password reset revoke sessions server-side immediately. Role and active flag are re-read from `users` on every request, so role changes apply on the next call.
- **CSRF**: every non-GET authenticated request must send `X-CSRF-Token` equal to the session-bound token (constant-time compare). `SameSite=Lax` is the second layer.
- **Tokens**: invitation (7 days) and recovery (1 hour) tokens are random, stored as SHA-256, single-use, consumed inside a transaction. A new recovery request supersedes older tokens. Invite tokens are shown once to the inviting owner (DEC-010); recovery tokens are never returned in production.
- **Demo login** (`/auth/demo-login`) exists only when `ALLOW_DEMO_AUTH=true`; production refuses to start with it.

## Authorization & tenant isolation
- **Server-derived identity**: `VerifiedContext` (userId, role, storeId, permissions, entitlement) is built only from the session + DB. `storeId`/`userId`/`role` in bodies or queries are stripped by Zod or overridden by the tenant repository.
- **Deny by default**: every route declares `allow(permission)`; the role → permission matrix is `backend/src/constants/permissions.ts` (mirrors PRD §15 / frontend). Denials return `403` and are audited (`PERMISSION_DENIED`).
- **Object level**: all tenant reads/writes go through `tenant(ctx.storeId)`, which forces `storeId` into the filter. Another store's id → `404` (no existence leak).
- **Platform ops**: `PLATFORM_OPS` has no store permissions. Store data is reachable only via `/platform/support-requests/:id/inspect`, which requires owner consent with an unexpired 4-hour grant; every attempt (allowed or denied) is audited and visible to the store owner.
- **Suspended stores**: writes return `403 STORE_SUSPENDED`, except drafts, alert acknowledgement, exports and support requests (DEC-015).
- **Race safety**: last-owner checks bump `stores.staffVersion` inside the transaction so two concurrent demotions cannot both pass.

## Input & transport
- Zod validates every body/query; unknown keys are stripped, so `$`-operators and `__proto__` never reach MongoDB. Express uses the `simple` query parser (flat strings only, no `q[$ne]=`). Regex search input is escaped. Body limit 1 MB (`413`).
- Money, prices, totals and FEFO decisions are computed server-side; client-sent prices/totals are ignored.
- Headers on every response: `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, `Cache-Control: no-store`, HSTS in production. `X-Powered-By` disabled.
- No CORS: the API is same-origin only (DEC-011).
- **Rate limits** (per IP, fixed window): auth endpoints `AUTH_RATE_LIMIT_MAX` per 15 min, rest of the API `API_RATE_LIMIT_MAX` per minute → `429`. shortcut: in-process memory; move to Redis before running more than one instance.
- CSV exports are generated in the browser; the frontend must neutralise leading `= + - @ \t \r` (FR-REP-03). The server only audits the export.

## Secrets & logging
- Secrets come only from environment variables (`backend/src/config/env.ts`); `.env*` is git-ignored except `.env.example`.
- Never returned: `passwordHash`, `sessionHash`, `tokenHash`, invitation tokens after creation, stack traces (production).
- Logs are JSON with method, path (no query string), status, duration, correlationId. Bodies, cookies, tokens and passwords are never logged.
- Production startup fails if `MONGODB_URI` is missing or any of `ALLOW_DEMO_AUTH`, `EXPOSE_DEV_TOKENS`, `SEED_DEMO_DATA`, `REFERENCE_DATE` is set.
