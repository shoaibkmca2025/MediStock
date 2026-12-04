# Medistock — Business Rules

All business rules are enforced server-side in domain services and repositories. Frontend checks are UX convenience only.

## Authentication, Tenancy & Store Control
- **BR-001 (Tenant Isolation)**: Every business record carries `storeId`. Requests derive `storeId` exclusively from the authenticated user's active membership (`VerifiedContext`). Cross-store IDs return safe `404` or `403` without leaking record existence (`FR-AUTH-05`).
- **BR-002 (Last Active Owner Protection)**: The last active `OWNER` of a store cannot be disabled or demoted (`FR-SET-03`).
- **BR-003 (Immediate Revocation)**: Disabling a user or completing a password reset immediately revokes all active sessions for that user (`FR-AUTH-03`, `FR-AUTH-04`).
- **BR-004 (Suspended Store Write Lock)**: A `SUSPENDED` store cannot commit operational writes (sales, receipts, adjustments, catalog edits). Historical reads, exports, and support requests remain allowed (`FR-LIC-03`).
- **BR-005 (Consent-Scoped Ops Access)**: `PLATFORM_OPS` has zero default access to store stock/sales/movements. Inspection requires an open `SupportRequest` with `ownerConsentGranted === true` and non-expired `accessExpiresAt`; resolving revokes access automatically (`FR-AUD-03`).

## Catalog & Suppliers
- **BR-006 (Catalog Identity & Conversion Lock)**: Brand + strength + form distinguish medicines. `packConversion` cannot be modified while any batch for that medicine has `onHandQty > 0` (`FR-CAT-02`).
- **BR-007 (Safe Archive)**: Medicines with unresolved stock (`sum(onHandQty) > 0`) cannot be archived (`FR-CAT-04`). Archived medicines are excluded from new PO/sale selection while remaining in historical reports.
- **BR-008 (Supplier Status & Unique Payment Ref)**: Inactive suppliers cannot receive new POs (`FR-SUP-04`). Supplier payments/credits require positive amount and unique `reference` per store (`FR-SUP-03`).

## Procurement & Inventory
- **BR-009 (Duplicate Invoice Prevention)**: Same `(storeId, supplierId, normalizedInvoiceRef)` cannot be posted twice while an existing receipt is `POSTED` (`FR-PUR-06`).
- **BR-010 (Expiry Interpretation & Conflict)**: `MM/YYYY` resolves per `storeConfig.expiryInterpretation` (`END_OF_MONTH` or `FIRST_OF_MONTH`). Two batches with identical `(storeId, medicineId, batchNumber)` and conflicting `expiryDate` are blocked (`FR-INV-01`).
- **BR-011 (Expired/Damaged Receipt Segregation)**: Units received past expiry or marked damaged/quarantined enter `QUARANTINED` state (`sellableQty = 0`), never sellable stock (`FR-PUR-07`).
- **BR-012 (Sellable Eligibility)**: A batch is sellable iff `!disposed && !recalled && !quarantined && sellableQty > 0 && expiryDate >= storeToday` (`FR-INV-03`). Expired or recalled stock can never be released to sellable (`FR-INV-05`, `FR-INV-08`).
- **BR-013 (Stale Count Snapshot)**: Physical count approval compares `batch.onHandQty` against `count.expectedSnapshotQty`. If changed, the count transitions to `STALE` and requires recount (`FR-INV-04`).
- **BR-014 (Ledger Integrity)**: Every stock mutation appends an immutable `StockMovement` record (`opening + signed movements = closing`). No negative `onHandQty` or `sellableQty` is permitted (`FR-INV-07`, `NFR-05`).

## Sales, Returns & Immutability
- **BR-015 (Atomic FEFO & Commit Revalidation)**: Sales propose FEFO batches (`earliest expiryDate`). Picking a later-expiring batch while an earlier sellable one exists requires an `overrideReason` (server sets `fefoOverridden`). Commit revalidates eligibility, discount limits (`<= storeConfig.maxCounterDiscountPct`), and quantities atomically at commit, and enforce `actionKey` idempotency (`FR-SAL-02..05`).
- **BR-016 (No Hard Delete / Controlled Void)**: Committed sales/receipts/movements cannot be deleted (`FR-RET-05`). Voiding a sale requires `OWNER` approval + reason, creates linked `SALE_VOID` movements (`<receipt>-VOID`), and adds the unreturned units to the batch's `quarantinedQty` for inspection — the rest of the batch stays sellable (`FR-SAL-07`, DEC-014).
- **BR-017 (Customer & Supplier Returns)**: Customer return quantity cannot exceed `soldQty - returnedQty`; returned units default to quarantine (`PENDING_REVIEW`) and cannot be released if expired or recalled (`FR-RET-01`, `FR-RET-02`). Customer-return units are added to the batch's `quarantinedQty` (not the whole batch). Supplier return requires `OWNER` approval, takes quarantined units first, and reduces batch on-hand & supplier payable balance (`FR-RET-03`).

## Alerts, Insights & Licensing
- **BR-018 (Alert Acknowledgment)**: Acknowledging an expired/recall alert records actor & timestamp but never removes the underlying sale block (`FR-ALT-04`).
- **BR-019 (Reorder Formula)**: `target = ceil(max(0, avgDailyNetObserved) * (leadTimeDays + safetyDays))` when `observedDays >= 30`, else `max(minThreshold, demandTarget)`; `rawNeed = max(0, target - sellableStock - inboundQty)`; `suggestedQty = ceil(rawNeed/10)*10` (`FR-ANA-04`).
- **BR-021 (Disposal)**: Only non-sellable units are disposed: the whole batch if it is blocked (expired/recalled/quarantined), otherwise just its `quarantinedQty` (DEC-014).
- **BR-022 (Receipt into existing batch)**: Receiving an existing batch number with the same expiry increments it; a different expiry is `409`. Damaged/expired units go to a quarantined `<batch>-DMG` sibling. Line totals are `acceptedQty × unitCost × (1 − discount) × (1 + tax)`, computed server-side.
- **BR-023 (Supplier payable)**: Receipts add, payments/credits/supplier returns subtract; the balance may go negative (credit) (DEC-012).
- **BR-020 (Unique License Verification)**: External one-time license payment verification requires unique `paymentRef` across stores and activates entitlement atomically (`FR-LIC-01`).
