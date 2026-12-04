# Medistock — Database (MongoDB)

Source of truth: `backend/src/db/indexes.ts` (indexes, created on startup) and the Zod schemas in each `modules/*/routes.ts` (shapes). Domain document shapes mirror `src/types/medistock.ts`; only extra server fields are listed below.

## Rules
- One MongoDB database, shared collections. Every tenant document carries `storeId`; `db/repo.ts → tenant(storeId)` adds it to every filter and insert and strips `_id`/`storeId` from results.
- Requires a **replica set** (multi-document transactions). Dev/tests without `MONGODB_URI` start an in-process single-node replica set (DEC-008).
- Committed records are never deleted: `stock_movements`, `sales`, `returns`, `purchase_receipts`, `supplier_payments`, `audit_events`. Corrections are new linked records.
- Stock decrement is one conditional `updateOne` (`sellableQty >= qty`, not quarantined/recalled/disposed, `expiryDate >= storeToday`) inside the commit transaction — concurrent sales of the last unit cannot go negative.
- Human-readable numbers come from `counters` (`_id: "<storeId>:<PREFIX>"`, `seq`) incremented inside the same transaction → `SAL-2026-0915`, `PUR-…`, `RET-…`, `SRET-…`, `PO-…`, `CNT-…`, `SUP-…`.

## Collections
Every tenant collection marked † has a unique `{ storeId, id }` index.

| Collection | Key server fields (beyond the frontend type) | Indexes |
|---|---|---|
| `stores` | `StoreConfig` + `staffVersion` (bumped in last-owner transactions to force write conflicts) | `storeId` unique |
| `users` | `StaffMember` + `storeId` (`PLATFORM` for ops), `passwordHash` (`salt:hash` scrypt; never returned) | `email` unique; `{storeId,id}` unique |
| `sessions` | `sessionHash` (SHA-256 of cookie token), `userId`, `storeId`, `csrfToken`, `createdAt`, `lastActivityAt`, `expiresAt`, `revokedAt`. Role is **not** stored — re-read from `users` per request | `sessionHash` unique; `userId`; TTL on `expiresAt` |
| `staff_invitations` | `StaffInvitation` with `tokenHash` instead of `token`, `status` PENDING/ACCEPTED | `tokenHash` unique; `{storeId,email,status}` |
| `password_recoveries` | `userId`, `tokenHash`, `expiresAt` (1h), `usedAt`, `superseded` | `tokenHash` unique; TTL 24h after `expiresAt` |
| `store_entitlements` | `StoreEntitlement` + `paymentRefKey` (upper-cased ref) | `storeId` unique; `paymentRefKey` unique (partial, when set) |
| `support_requests` | `SupportRequest` (+ `accessExpiresAt` for 4h consent) | `id` unique; `{storeId,requestedAt}` |
| `counters` | `_id`, `seq` | – |
| `sale_drafts` | `SaleDraft` + `storeId`, `userId` (one per user) | `{storeId,userId}` unique |
| `monthly_metrics` | `MonthlyMetric` maintained by `$inc` inside commit transactions | `{storeId,monthKey}` unique |
| `medicines` † | `Medicine` + `identityKey` (brand + strength + form, lower-case) | `{storeId,sku}` unique; `{storeId,identityKey}` unique |
| `batches` † | `Batch` (`onHandQty = sellableQty + quarantinedQty`) | `{storeId,medicineId,batchNumber}` unique |
| `stock_movements` † | `StockMovement` (append-only) | `{storeId,timestamp}`; `{storeId,batchId,timestamp}` |
| `physical_counts` † | `PhysicalCount` | `{storeId,status,submittedAt}` |
| `suppliers` † | `Supplier` (`payableBalance` may be negative = credit, DEC-012) | – |
| `supplier_payments` † | `SupplierPayment` + `referenceKey` (upper-cased) | `{storeId,referenceKey}` unique |
| `purchase_orders` † | `PurchaseOrder` | `{storeId,createdAt}` |
| `purchase_receipts` † | `PurchaseReceipt` + `normalizedInvoiceRef`, `actionKey` | `{storeId,actionKey}` unique; `{storeId,supplierId,normalizedInvoiceRef}` unique where `status: POSTED` |
| `sales` † | `SaleRecord` + `actionKey`, receipt snapshots (`storeAddressSnapshot`, `storeDlSnapshot`, `receiptFooterSnapshot`) | `{storeId,actionKey}` unique; `{storeId,receiptNumber}` unique; `{storeId,committedAt}` |
| `returns` † | `ReturnRecord` (customer + supplier) | `{storeId,createdAt}` |
| `alerts` † | `AlertItem` + `key` (`kind:medicineId:batchId`) | `{storeId,key}` unique where `resolved: false` |
| `audit_events` † | `AuditEvent` + `storeId` (platform events about a store carry that store's id) | `{storeId,scope,timestamp}` |

## Idempotency
`actionKey` lives on the committed `sales` / `purchase_receipts` document itself (unique index), so the record and its key commit atomically. A repeat returns the original (`200, replayed: true`). No separate idempotency collection.

## Not used (removed from the earlier plan)
`idempotency_records`, `outbox_events` (alerts are derived — DEC-013), Mongoose models.
