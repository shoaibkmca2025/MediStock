# Medistock — Project Context

## Overview
- **Project Name**: Medistock
- **Purpose**: City-first pharmacy inventory, wholesaler procurement, FEFO counter sales, controlled returns, and explainable monthly reorder intelligence workspace.
- **Target Users**: Independent medical store owners (`OWNER`), counter operators (`COUNTER`), purchasing/inventory operators (`INVENTORY`), and platform operations administrators (`PLATFORM_OPS`).

## Core Modules
1. **Identity & Tenancy (`AUTH`, `SET`)**: Opaque session auth, password hashing, single-use staff invitations, password recovery, store configuration, RBAC, and strict store-level tenant isolation.
2. **License & Platform Operations (`LIC`, `OPS`)**: One-time license verification, store activation/suspension, time-limited consent-based support requests, and platform audit.
3. **Catalog & Suppliers (`CAT`, `SUP`)**: Medicine definitions (brand/generic, strength, form, pack-to-base conversion, archive rules) and wholesaler directory, payable balances, payments/credits.
4. **Procurement & Receiving (`PUR`)**: Purchase orders (draft, sent externally, partial, closed/cancelled), atomic purchase receipts, duplicate invoice detection, damaged/expired quarantine/rejection.
5. **Batch Inventory & Ledger (`INV`)**: Batch-level stock states (`SELLABLE`, `NEAR_EXPIRY`, `QUARANTINED`, `EXPIRED`, `RECALLED`, `DISPOSED`), append-only stock movement ledger, physical counts with stale-snapshot detection, recall, and disposal.
6. **Sales & Returns (`SAL`, `RET`)**: FEFO batch allocation, atomic sales with concurrency & idempotency (`actionKey`), receipt generation, owner-approved voids, customer returns (default quarantine), and supplier returns.
7. **Insights, Alerts & Reporting (`ALT`, `ANA`, `REP`, `AUD`)**: Low-stock/stockout/expiry/recall alerts, monthly net sales with data-coverage context, explainable reorder formula, inventory valuation, formula-safe CSV exports, and immutable audit trail.

## Technology Stack
- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS 4 (`src/`).
- **Backend**: Node.js 22+, Express 4, TypeScript, Zod (`backend/src/`), modular monolith. Tests: `node:test` + in-process MongoDB replica set.
- **Database**: MongoDB native driver (shared collections with mandatory `storeId` tenant boundary, replica-set transactions).
- **Async**: none. Alerts are derived and reconciled after commits (DEC-013). No Redis/queue yet.

## Authentication & Authorization Strategy
- **Auth (ADR-04)**: Opaque server-side revocable sessions stored in DB and delivered via `HttpOnly; SameSite=Lax` cookie, with CSRF protection and configurable idle timeout (30 min default).
- **Authz**: Server-derived `VerifiedContext` (`userId`, `storeId`, `role`, `permissions`, `entitlementStatus`). Never trust client-supplied `userId`, `role`, or `storeId`. Strict RBAC matrix + owner-approval rules + suspended-store write lock.

## Current Status & Constraints
- **Phase**: Backend Phases 1–5 complete (all P0 API modules, 58 passing tests). Next: Phase 6 — wire the frontend (still on `localStorage` + `seedData.ts`) to `/api/v1`.
- **Open decisions**: store provisioning/onboarding flow; email provider (password recovery is blocked in production). See TODO.md.
- **Constraints**:
  - MERN stack, single-store tenancy per one-time verified license, INR (`Asia/Kolkata`).
  - No patient profiles/diagnoses, no live wholesaler APIs, no online payment processing for medicine sales, no offline commits, no hard deletion of committed transactions.
