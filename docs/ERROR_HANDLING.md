# Medistock — Error Handling Standard

All errors flow through a centralized Express error middleware (`backend/src/middlewares/errorHandler.ts`). Controllers never fabricate ad-hoc error shapes or swallow errors.

## Uniform Error Response Format
```json
{
  "success": false,
  "message": "Human-readable safe summary",
  "code": "VALIDATION_ERROR",
  "correlationId": "REQ-...",
  "errors": [
    { "field": "lines.0.qty", "message": "Too small: expected number to be >0" }
  ]
}
```

## Standard `AppError` Codes & HTTP Statuses
| HTTP | `code` | Usage |
|---|---|---|
| 400 | `BAD_REQUEST` | Malformed JSON; invalid or used recovery/invitation token |
| 401 | `UNAUTHORIZED` | Missing/invalid session cookie or invalid login credentials |
| 401 | `SESSION_EXPIRED` | Session timed out (frontend preserves local drafts) |
| 403 | `FORBIDDEN` | Missing RBAC permission (audited), CSRF mismatch, support inspection without consent |
| 403 | `STORE_SUSPENDED` | Store entitlement is `SUSPENDED` for operational writes |
| 404 | `NOT_FOUND` | Missing resource or cross-tenant ID (prevents existence leak) |
| 409 | `CONFLICT` | Duplicate invoice / payment ref / SKU / batch / license ref, stale count snapshot, insufficient or blocked stock, conflicting batch expiry, invalid state transition (e.g. voiding twice). Raw duplicate-key errors map here too |
| 422 | `VALIDATION_ERROR` | Schema/field validation failure or business rule rejection (e.g. unauthorized discount, pack conversion locked, cannot archive with stock) |
| 413 | `PAYLOAD_TOO_LARGE` | Body over 1 MB |
| 429 | `RATE_LIMITED` | Too many auth/recovery/API requests |
| 500 | `INTERNAL_ERROR` | Unhandled server/DB error. Generic message; a `debug` field is added outside production only |
| 503 | `NOT_READY` | `/ready` when MongoDB is unreachable |

## Operational Rules
- Services throw `AppError` via helpers in `utils/errors.ts` (`badRequest`, `unauthorized`, `sessionExpired`, `forbidden`, `notFound`, `conflict`, `rejected`). Async handlers are wrapped with `ah()` so rejections reach the handler.
- 5xx are logged at `error` with the stack and `correlationId`; 4xx at `debug`. Bodies, tokens and passwords are never logged.
- Raw MongoDB errors and stacks are never returned.
- Any error inside `withTransaction` aborts the whole commit — no partial stock mutation. Post-commit alert refresh failures are logged and do not fail the request.
