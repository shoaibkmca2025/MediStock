# Medistock — API Contract (`/api/v1`)

Source of truth: `backend/src/modules/*/routes.ts` (Zod schemas there are authoritative for field limits).

## Conventions
- JSON only, same-origin. Session cookie `medistock_sid` (HttpOnly, SameSite=Lax, Secure in prod).
- Every `POST/PUT/PATCH/DELETE` on an authenticated route must send `X-CSRF-Token` (from login / `me` / reauth responses).
- `storeId`, `userId`, `role` always come from the session. Any such field in a body/query is ignored.
- Success: `{ success: true, data, message?, reference? }` · Error: `{ success: false, message, code, correlationId, errors: [{ field, message }] }` (see ERROR_HANDLING.md).
- Cross-store ids → `404`. Missing permission → `403 FORBIDDEN` (audited). Write on suspended store → `403 STORE_SUSPENDED` unless marked *(suspended OK)*.
- Unknown body fields are stripped. Money is computed server-side; client totals/prices are ignored.

## Health
| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/health` | Public | Liveness `{ status: 'ok' }` |
| GET | `/ready` | Public | DB ping; `503 NOT_READY` if down |

## Auth `/auth` (login, demo-login, reauth, recovery, accept are rate-limited)
| Method | Path | Auth | Request | Response `data` |
|---|---|---|---|---|
| POST | `/auth/login` | Public | `{ email, password }` | `SessionView` + sets cookie. Wrong creds/disabled → generic `401` |
| POST | `/auth/demo-login` | Public, only if `ALLOW_DEMO_AUTH=true` (else `404`) | `{ userId }` | `SessionView` |
| POST | `/auth/logout` | Session | – | `null`; session revoked, cookie cleared |
| GET | `/auth/me` | Session | – | `SessionView` |
| POST | `/auth/reauthenticate` | Cookie (idle-expired OK) | `{ password }` (optional only in demo mode) | `SessionView` with **new** `csrfToken` |
| POST | `/auth/recovery/request` | Public | `{ email }` | `{}` always (`{ devToken }` only if `EXPOSE_DEV_TOKENS`) |
| POST | `/auth/recovery/reset` | Public | `{ token, newPassword(8..128) }` | `null`; token single-use; all user sessions revoked. Bad/used token → `400` |
| POST | `/auth/invitations/accept` | Public | `{ token, password(8..128) }` | `201 { user }`. Bad/used/expired → `400`; email exists → `409` |

`SessionView = { user: StaffMember, storeConfig: StoreConfig|null, entitlement: StoreEntitlement|null, permissions: Permission[], csrfToken }` (`null` store fields for PLATFORM_OPS).

## Store `/store`
| Method | Path | Permission | Request | Response `data` |
|---|---|---|---|---|
| GET | `/store/workspace` | VIEW_DASHBOARD \| VIEW_INVENTORY \| MAKE_SALE | – | Role-filtered workspace: `storeConfig, entitlements, staff, invitations, medicines, batches, movements(≤500), counts, suppliers, purchaseOrders, receipts, supplierPayments, sales(≤300), returns, alerts, monthlyMetrics, auditEvents(≤200), supportRequests, saleDraft`. Sections the role can't see are `[]`/`null`. |
| GET | `/store/config` | VIEW_DASHBOARD \| MANAGE_SETTINGS | – | `StoreConfig` |
| PATCH | `/store/config` | MANAGE_SETTINGS | partial `StoreConfig` (no `storeId`) | `StoreConfig` |
| GET | `/store/staff` | MANAGE_SETTINGS | – | `StaffMember[]` |
| POST | `/store/invitations` | MANAGE_SETTINGS | `{ name, email, role: OWNER\|COUNTER\|INVENTORY }` | `201 { invitation, inviteToken }` (token shown once, DEC-010). Existing user / active invite → `409` |
| PATCH | `/store/staff/:id/active` | MANAGE_SETTINGS | `{ active }` | `StaffMember`; disabling revokes sessions; last owner → `422` |
| PATCH | `/store/staff/:id/role` | MANAGE_SETTINGS | `{ role }` | `StaffMember`; demoting last owner → `422` |
| GET | `/store/support-requests` | MANAGE_SETTINGS | – | `SupportRequest[]` |
| POST | `/store/support-requests` | MANAGE_SETTINGS *(suspended OK)* | `{ type: DATA_CORRECTION\|EXPORT_ARCHIVE\|BACKUP_RESTORE\|ACCOUNT_CLOSURE\|INCIDENT, description }` | `201 SupportRequest` |
| PATCH | `/store/support-requests/:id/consent` | MANAGE_SETTINGS *(suspended OK)* | `{ grant }` | `SupportRequest` (grant = 4h access) |

## Catalog `/catalog`
| Method | Path | Permission | Request | Response |
|---|---|---|---|---|
| GET | `/catalog/medicines?q=&includeArchived=` | VIEW_INVENTORY | – | `Medicine[]` |
| POST | `/catalog/medicines` | EDIT_CATALOG | `{ brandName, genericName, strength, form: Tablet\|Capsule\|Syrup\|Injection\|Ointment\|Drops, category, baseUnit, packLabel, packConversion, salePrice, minThreshold, sku, barcode?, leadDaysOverride? }` | `201 Medicine`; same brand+strength+form or SKU → `409` |
| PATCH | `/catalog/medicines/:id` | EDIT_CATALOG | partial of the above | `Medicine`; `packConversion` change with stock → `422` |
| POST | `/catalog/medicines/:id/archive` | ARCHIVE_CATALOG | `{ archived: boolean = true }` | `Medicine`; archiving with on-hand stock → `422` |
| POST | `/catalog/medicines/bulk-import` | EDIT_CATALOG | `{ rows: MedicineInput[] (1..1000, baseUnit defaults 'unit') }` | `201 { imported, skipped: [{ row, sku, reason }] }` |

## Inventory `/inventory`
| Method | Path | Permission | Request | Response |
|---|---|---|---|---|
| GET | `/inventory/batches?q=&state=` | VIEW_INVENTORY | – | `(Batch & { state })[]` |
| POST | `/inventory/opening-stock` | EDIT_CATALOG | `{ medicineId, batchNumber, expiryRaw (YYYY-MM-DD\|MM/YYYY), qty, unitCost, mrp }` | `201 Batch`; existing batch → `409` |
| POST | `/inventory/batches/:id/quarantine` | QUARANTINE_SUBMIT | `{ reason }` | `Batch` |
| POST | `/inventory/batches/:id/release` | QUARANTINE_RELEASE | `{ reason }` | `Batch`; expired/recalled → `422` |
| POST | `/inventory/batches/:id/dispose` | DISPOSE_STOCK | `{ reason }` | `Batch`; sellable-only batch → `422` |
| POST | `/inventory/batches/:id/recall` | RECALL_MANAGE | `{ recall: boolean, reason }` | `Batch` |
| GET | `/inventory/movements?q=&type=&batchId=&from=&to=&page=&limit=` | VIEW_INVENTORY | – | `{ items: StockMovement[], page, limit, total }` |
| GET | `/inventory/counts` | VIEW_INVENTORY | – | `PhysicalCount[]` |
| POST | `/inventory/counts` | SUBMIT_COUNT | `{ batchId, actualCountQty, reason }` | `201 PhysicalCount` |
| POST | `/inventory/counts/:id/review` | APPROVE_COUNT | `{ decision: APPROVE\|REJECT\|RECOUNT }` | `PhysicalCount`; stale snapshot → `409` (count marked `STALE`) |

## Suppliers `/suppliers` & Purchases `/purchases`
| Method | Path | Permission | Request | Response |
|---|---|---|---|---|
| GET | `/suppliers` | VIEW_PURCHASES | – | `Supplier[]` |
| POST | `/suppliers` | EDIT_PO | `{ name, contactName, phone, email?, gstin?, city? }` | `201 Supplier` |
| PATCH | `/suppliers/:id/active` | EDIT_PO | `{ active }` | `Supplier` |
| GET | `/suppliers/payments` | VIEW_PURCHASES | – | `SupplierPayment[]` |
| POST | `/suppliers/:id/payments` | RECORD_SUPPLIER_PAYMENT | `{ amount>0, reference, type: PAYMENT\|CREDIT_ADJUSTMENT, notes? }` | `201 SupplierPayment`; reused reference → `409` |
| GET | `/purchases/orders` | VIEW_PURCHASES | – | `PurchaseOrder[]` |
| POST | `/purchases/orders` | EDIT_PO | `{ supplierId (active), expectedDate, notes?, lines: [{ medicineId, orderedQty, unitCostEstimate }] }` | `201 PurchaseOrder (DRAFT)` |
| POST | `/purchases/orders/:id/mark-sent` | EDIT_PO | – | `PurchaseOrder`; only from DRAFT |
| POST | `/purchases/orders/:id/cancel-remainder` | EDIT_PO | – | `PurchaseOrder` → `CLOSED` (some received) or `CANCELLED` |
| GET | `/purchases/receipts` | VIEW_PURCHASES | – | `PurchaseReceipt[]` |
| POST | `/purchases/receipts` | POST_RECEIPT | `{ poId?, supplierId, supplierInvoiceRef, actionKey, lines: [{ medicineId, batchNumber, expiryLabel, acceptedQty, quarantinedQty, rejectedQty, unitCost, discountPct, taxPct }] }` | `201 { receipt, replayed:false }` or `200 { receipt, replayed:true }` for a repeated `actionKey`. Duplicate invoice / expiry conflict / PO not SENT\|PARTIAL → `409` |

## Sales `/sales`, Returns `/returns`, Actions `/actions`
| Method | Path | Permission | Request | Response |
|---|---|---|---|---|
| GET | `/sales/draft` | MAKE_SALE | – | `SaleDraft` (per user) |
| PUT | `/sales/draft` | MAKE_SALE *(suspended OK)* | `{ draftId, paymentMode, lines: SaleDraftLine[] }` | `SaleDraft` |
| GET | `/sales?q=` | MAKE_SALE | – | `SaleRecord[]` |
| POST | `/sales` | MAKE_SALE | `{ actionKey, paymentMode?: Cash\|UPI\|Card, lines?: [{ medicineId, batchId, qty, discountPct?, overrideReason? }] }` (omit `lines` to commit the saved draft) | `201 { sale, replayed:false }` / `200 { sale, replayed:true }`. Blocked/insufficient batch → `409`; discount over limit or FEFO skip without `overrideReason` → `422` |
| POST | `/sales/:id/void` | VOID_SALE | `{ reason }` | `SaleRecord (VOIDED)`; units → batch quarantine |
| GET | `/returns` | MAKE_SALE \| VIEW_PURCHASES \| DRAFT_RETURN | – | `ReturnRecord[]` |
| POST | `/returns/customer` | DRAFT_RETURN | `{ saleId, saleLineId, qty, reason, condition }` | `201 ReturnRecord (PENDING_REVIEW)`; qty > sold−returned → `422` |
| POST | `/returns/customer/:id/review` | APPROVE_RETURN | `{ disposition: RELEASED_SELLABLE\|QUARANTINED\|DISPOSED, refundRef? }` | `ReturnRecord`; releasing expired/recalled → `422` |
| POST | `/returns/supplier` | APPROVE_RETURN | `{ supplierId, batchId, qty, reason }` | `201 ReturnRecord (DISPATCHED_SUPPLIER)` |
| GET | `/actions/:actionKey?kind=SALE\|RECEIPT` | MAKE_SALE (SALE) / POST_RECEIPT (RECEIPT) | – | `{ committed, reference?, record? }` — uncertain-commit recovery |

## Alerts, Insights, Reports, Audit
| Method | Path | Permission | Response |
|---|---|---|---|
| GET | `/alerts?kind=` | VIEW_ALERTS | `AlertItem[]` (re-evaluated on read) |
| POST | `/alerts/:id/acknowledge` | ACK_ALERT *(suspended OK)* | `AlertItem`; sale blocks unaffected |
| GET | `/insights/dashboard` | VIEW_DASHBOARD | `{ storeDate, todaySales, stock, openAlerts, pendingCounts, pendingReturns, payablesTotal }` |
| GET | `/insights/trends?monthKey=&category=` | VIEW_INSIGHTS | `MonthlyMetric[]` (current month `isPartial`) |
| GET | `/insights/reorder?category=&medicineId=` | VIEW_INSIGHTS | `[{ medicineId, …, sellableStock, inboundQty, leadTimeDays, safetyDays, usedFallback, targetStock, rawNeed, suggestedQty }]` |
| GET | `/reports/valuation` | VIEW_INSIGHTS | `{ totalCostValue, sellableValueAtMrp, byState, byMedicine }` |
| GET | `/reports/reconciliation?from=&to=` (both required) | VIEW_INSIGHTS | `[{ medicineId, opening, byType, net, closing }]` |
| POST | `/reports/export-audit` | EXPORT_REPORTS *(suspended OK)* | body `{ report, rowCount }` → `201 AuditEvent` (CSV is generated client-side) |
| GET | `/audit?actor=&action=&from=&to=&page=&limit=` | VIEW_STORE_AUDIT | `{ items: AuditEvent[], page, limit, total }` (includes PLATFORM events about this store) |

## Platform `/platform` (PLATFORM_OPS only)
| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/platform/overview` | – | `{ entitlements, supportRequests, auditEvents (PLATFORM) }` — no store stock/sales |
| POST | `/platform/entitlements/:storeId/verify` | `{ paymentRef }` | `StoreEntitlement (ACTIVE)`; not pending or ref used elsewhere → `409` |
| POST | `/platform/entitlements/:storeId/suspension` | `{ suspend, reason }` | `StoreEntitlement` |
| GET | `/platform/support-requests/:id/inspect` | – | `{ request, store, summary, batches, recentMovements }`; requires active unexpired owner consent else `403` (audited either way) |
| POST | `/platform/support-requests/:id/resolve` | `{ note }` | `SupportRequest (RESOLVED)`; consent revoked |
