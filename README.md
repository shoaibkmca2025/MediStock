# Medistock

Pharmacy inventory SaaS for independent medical stores: batch and expiry tracking, wholesaler purchasing, FEFO counter sales, controlled returns, and explainable reorder suggestions. One store per license; roles OWNER, COUNTER, INVENTORY and PLATFORM_OPS.

- **Frontend** (`src/`): React 19 + Vite + Tailwind, built in AI Studio. Still runs on `localStorage` demo data; wiring it to the API is the next step (Phase 6 in [docs/TODO.md](docs/TODO.md)).
- **Backend** (`backend/`): Node + Express + TypeScript REST API at `/api/v1`, MongoDB with replica-set transactions, Zod validation, cookie sessions with CSRF protection.

## Requirements
- Node.js 22 or newer
- MongoDB replica set for production (local development and tests start one in-process automatically)

## Setup
```bash
npm install
cp .env.example .env      # then edit; never commit .env
```
For the demo store, set these in `.env`:
```
SEED_DEMO_DATA=true
SEED_DEMO_PASSWORD=<any 8+ chars>
REFERENCE_DATE=2026-12-03
```
Demo logins (with that password): `amit@shreeganeshmed.in` (owner), `neha@shreeganeshmed.in` (counter), `ravi@shreeganeshmed.in` (inventory), `vikram.ops@medistock.in` (platform ops).

## Run
| | Command |
|---|---|
| Frontend (http://localhost:3000) | `npm run dev` |
| Backend (http://localhost:4000/api/v1) | `npm run dev:server` |
| Type-check both | `npm run lint` |
| Backend tests | `npm run test:backend` |
| Production build | `npm run build` and `npm run build:server` |
| Production start | `NODE_ENV=production MONGODB_URI=... npm run start:server` |

The first backend run without `MONGODB_URI` downloads a MongoDB binary (~100 MB, cached).

## Project layout
```
src/                 React app (screens, context, shared types in src/types/medistock.ts)
backend/src/
  config/            env validation, logger, database
  db/                indexes, tenant-scoped repository, demo seed
  middlewares/       security headers, auth + RBAC, rate limit, errors
  modules/<name>/    routes.ts (HTTP + validation) and service.ts (business rules)
backend/tests/       unit + integration tests (real in-process MongoDB)
docs/                project context: requirements, API contract, data model, decisions, security
```

## Documentation
Start with [docs/CONTEXT.md](docs/CONTEXT.md). API endpoints: [docs/API_CONTRACT.md](docs/API_CONTRACT.md). Deployment and environment variables: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Design decisions: [docs/DECISIONS.md](docs/DECISIONS.md).
