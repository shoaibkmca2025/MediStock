# Medistock — Input & Business Validation Rules

Every body and query is parsed with Zod in `backend/src/modules/*/routes.ts` (`parse()` in `utils/http.ts`) before reaching a service. Shared field builders live in `utils/schemas.ts`. Failures → `422 VALIDATION_ERROR` with `errors: [{ field: 'lines.0.qty', message }]`. Rules that need DB state (stock, limits, FEFO, sold − returned) are checked in services inside the commit transaction.

## Global Sanitizers & Constraints
- Unknown fields are stripped (Zod default), which also drops `$`-operator and `__proto__` keys; the `simple` query parser yields flat strings only.
- Strings are trimmed; required text is non-empty with a max length; emails are lower-cased (max 254).
- Ids ≤ 64 chars; `actionKey` 8–100 chars; quantities are positive integers; money is finite and ≥ 0; list `limit` is capped.
- Batch numbers and supplier invoice refs are normalised for comparison (`normalizedInvoiceRef`: alphanumerics upper-cased).

## Domain Validation Rules
- **Auth**:
  - `email`: valid email format, max 254 chars.
  - `password`: non-empty on login; min 8 chars, max 128 chars on password reset / invite acceptance.
- **Store Config**:
  - `storeName`, `gstin`, `dlNumber`: non-empty trimmed strings.
  - `nearExpiryDays >= 1`, `defaultLeadDays >= 1`, `defaultSafetyDays >= 0`, `taxRatePct >= 0 && <= 28`, `maxCounterDiscountPct >= 0 && <= 25`.
  - `expiryInterpretation`: `'END_OF_MONTH' | 'FIRST_OF_MONTH'`.
  - `digestRecipient`: valid email required when `emailDigestEnabled === true`.
- **Catalog**:
  - `brandName`, `strength`, `category`, `baseUnit`, `packLabel`: required non-empty strings.
  - `form`: enum `['Tablet', 'Capsule', 'Syrup', 'Injection', 'Ointment', 'Drops']`.
  - `packConversion`: integer >= 1. `salePrice > 0`, `minThreshold >= 0`.
- **Inventory & Counts**:
  - `expiryRaw` / `expiryLabel`: must match `YYYY-MM-DD` (valid calendar date) or `MM/YYYY` / `MM-YYYY`.
  - `openingStock`: `qty` integer >= 1, `unitCost >= 0`, `mrp >= 0`.
  - `physicalCount`: `actualCountQty` integer >= 0, `reason` non-empty string.
  - `quarantine` / `release` / `dispose` / `recall`: `reason` non-empty string.
- **Procurement & Suppliers**:
  - `supplier.name`, `phone`: required; `email` optional valid email; `city` optional.
  - `supplierPayment`: `amount > 0`, `reference` non-empty, `type` in `['PAYMENT', 'CREDIT_ADJUSTMENT']`.
  - `purchaseOrder`: active `supplierId`, `expectedDate` `YYYY-MM-DD`, 1–200 lines, each medicine once, each `orderedQty >= 1` integer, active (non-archived) medicines.
  - `purchaseReceipt`: `supplierInvoiceRef` non-empty, `actionKey` non-empty, `lines.length >= 1`, at least one quantity > 0 across lines, all quantities `>= 0`, `unitCost >= 0`, `discountPct` `0..100`, `taxPct` `0..28`.
- **Sales & Returns**:
  - `sale`: `actionKey`, `paymentMode` in `['Cash', 'UPI', 'Card']`, 1–100 lines (or the saved draft), each `qty` integer 1–10000, `discountPct >= 0` and `<= storeConfig.maxCounterDiscountPct`, `overrideReason` required when a line skips an earlier-expiring sellable batch.
  - `voidSale`: `reason` non-empty string.
  - `customerReturn`: `qty` integer `>= 1` and `<= (line.qty - line.returnedQty)`, `condition` in `['INTACT', 'DAMAGED_PACK', 'EXPIRED', 'RECALLED']`, `reason` non-empty.
  - `supplierReturn`: `qty` integer `>= 1` and `<= batch.onHandQty`, `reason` non-empty.
- **Platform Ops**:
  - `verifyLicense`: `paymentRef` non-empty trimmed string.
  - `suspension`: `reason` non-empty trimmed string.
  - `resolveSupport`: `note` non-empty trimmed string.
