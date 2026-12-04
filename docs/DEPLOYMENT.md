# Medistock — Deployment & Operations

## Environment variables
All are listed with safe defaults in `.env.example` and validated at startup by `backend/src/config/env.ts` (invalid config → process exits with the variable name, never its value).

| Variable | Default | Notes |
|---|---|---|
| `NODE_ENV` | `development` | `production` enables Secure cookies, HSTS and the safety checks below |
| `PORT` | `4000` | API port |
| `MONGODB_URI` | – | Replica-set URI (Atlas or self-hosted `rs`). **Required in production.** Unset locally → in-process replica set (first run downloads `mongod`, ~100 MB, cached) |
| `MONGODB_DB` | `medistock` | Database name |
| `SESSION_IDLE_MINUTES` / `SESSION_TTL_HOURS` | `30` / `12` | Idle and absolute session lifetime |
| `AUTH_RATE_LIMIT_MAX` / `API_RATE_LIMIT_MAX` | `20` / `600` | Per IP: auth per 15 min, API per minute |
| `TRUST_PROXY` | `false` | `true` behind one trusted proxy/load balancer |
| `LOG_LEVEL` | `info` | `debug` \| `info` \| `warn` \| `error` |
| `ALLOW_DEMO_AUTH`, `EXPOSE_DEV_TOKENS`, `SEED_DEMO_DATA`, `REFERENCE_DATE` | off | Dev/demo only — **production refuses to start if any is set** |
| `SEED_DEMO_PASSWORD` | – | Password for seeded demo users (≥ 8 chars) |
| `GEMINI_API_KEY`, `APP_URL` | – | Frontend (AI Studio); not read by the backend |

There is no session/JWT signing secret: sessions are random opaque tokens stored hashed (DEC-003).

## Commands
| Purpose | Command |
|---|---|
| Install | `npm install` |
| Frontend dev (Vite, :3000) | `npm run dev` |
| Backend dev (watch, :4000) | `npm run dev:server` (set `SEED_DEMO_DATA=true`, `SEED_DEMO_PASSWORD=…`, `REFERENCE_DATE=2026-12-03` in `.env` for the demo store) |
| Type-check frontend + backend | `npm run lint` |
| Backend tests | `npm run test:backend` |
| Build frontend | `npm run build` → `dist/` |
| Build backend | `npm run build:server` → `dist-server/server.js` (esbuild bundle, deps external) |
| Start backend (prod) | `NODE_ENV=production MONGODB_URI=… npm run start:server` |

## Topology
- Same origin (DEC-011): serve the built frontend and proxy `/api/*` to the backend from one host (reverse proxy or platform routing). Cookies are `SameSite=Lax`; cross-origin calls are not supported.
- Local dev: Vite dev-server proxy `/api → http://localhost:4000` — **not yet configured** (Phase 6, TODO).
- MongoDB must be a replica set (transactions). Indexes are created idempotently on every startup.
- One API instance until the rate limiter moves to a shared store (see SECURITY.md).

## Health, shutdown, logs
- `GET /api/v1/health` — liveness. `GET /api/v1/ready` — pings MongoDB, `503 NOT_READY` when unavailable.
- `SIGINT`/`SIGTERM` close the HTTP server, then the DB connection.
- JSON logs on stdout: `timestamp, level, msg, correlationId, method, path, statusCode, durationMs, storeId, userId`. Every response carries `X-Correlation-Id`, which error bodies repeat for support lookups.
