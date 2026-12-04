import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { INVENTORY, OWNER, getDb, key, login, resetData } from '../helpers.ts';

const receiptBody = (overrides: Record<string, unknown> = {}) => ({
  poId: 'PO-219',
  supplierId: 'SUP-01',
  supplierInvoiceRef: 'MHV/2026/9001',
  actionKey: key('rcpt'),
  lines: [
    { medicineId: 'MED-05', batchNumber: 'dlo-7001', expiryLabel: '10/2028', acceptedQty: 60, quarantinedQty: 0, rejectedQty: 0, unitCost: 26.4, discountPct: 0, taxPct: 12 },
  ],
  ...overrides,
});

describe('purchase receipts (FR-PUR-03, 05..08)', () => {
  beforeEach(resetData);

  it('commits atomically: batch, ledger, PO progress, payable — and replays idempotently', async () => {
    const inv = await login(INVENTORY);
    const body = receiptBody({ lineTotal: 1 }); // client-sent totals are ignored
    const first = await inv.post('/purchases/receipts', body);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const receipt = first.body.data.receipt;
    assert.equal(receipt.invoiceTotal, 1774.08); // 60 × 26.4 × 1.12, computed server-side

    const replay = await inv.post('/purchases/receipts', body);
    assert.equal(replay.status, 200);
    assert.equal(replay.body.data.replayed, true);
    assert.equal(replay.body.data.receipt.receiptNumber, receipt.receiptNumber);

    const db = await getDb();
    const batch = await db.collection('batches').findOne({ storeId: 'STR-04', batchNumber: 'DLO-7001' });
    assert.equal(batch?.onHandQty, 60, 'stock counted once');
    assert.equal(batch?.expiryDate, '2028-10-31');
    assert.equal(await db.collection('stock_movements').countDocuments({ sourceRef: receipt.receiptNumber }), 1);
    const supplier = await db.collection('suppliers').findOne({ id: 'SUP-01' });
    assert.equal(supplier?.payableBalance, 28450 + 1774.08, 'payable increased once');
    const po = await db.collection('purchase_orders').findOne({ id: 'PO-219' });
    assert.equal(po?.status, 'PARTIAL');
    assert.equal(po?.lines[0].receivedQty, 60);
  });

  it('blocks a duplicate supplier invoice (normalized) with 409', async () => {
    const inv = await login(INVENTORY);
    assert.equal((await inv.post('/purchases/receipts', receiptBody())).status, 201);
    const dup = await inv.post('/purchases/receipts', receiptBody({ supplierInvoiceRef: 'mhv-2026-9001' }));
    assert.equal(dup.status, 409);
    assert.match(dup.body.message, /Duplicate supplier invoice/);
  });

  it('routes expired and damaged units to quarantine, never sellable', async () => {
    const inv = await login(INVENTORY);
    const res = await inv.post('/purchases/receipts', receiptBody({
      lines: [
        { medicineId: 'MED-05', batchNumber: 'OLD-1', expiryLabel: '2026-11-01', acceptedQty: 5, quarantinedQty: 0, rejectedQty: 0, unitCost: 20, discountPct: 0, taxPct: 0 },
        { medicineId: 'MED-06', batchNumber: 'SHL-9', expiryLabel: '2028-01-31', acceptedQty: 10, quarantinedQty: 3, rejectedQty: 1, unitCost: 100, discountPct: 10, taxPct: 0 },
      ],
    }));
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const db = await getDb();
    const expired = await db.collection('batches').findOne({ batchNumber: 'OLD-1-DMG' });
    assert.equal(expired?.sellableQty, 0);
    assert.equal(expired?.quarantinedQty, 5);
    const damaged = await db.collection('batches').findOne({ batchNumber: 'SHL-9-DMG' });
    assert.equal(damaged?.quarantined, true);
    assert.equal(damaged?.onHandQty, 3);
    const good = await db.collection('batches').findOne({ batchNumber: 'SHL-9' });
    assert.equal(good?.sellableQty, 10);
    assert.equal(await db.collection('batches').countDocuments({ batchNumber: 'OLD-1' }), 0);
  });

  it('rejects a conflicting expiry for an existing batch (FR-INV-01)', async () => {
    const owner = await login(OWNER);
    const res = await owner.post('/purchases/receipts', receiptBody({
      poId: undefined,
      lines: [{ medicineId: 'MED-01', batchNumber: 'BTH-4821A', expiryLabel: '2027-01-31', acceptedQty: 5, quarantinedQty: 0, rejectedQty: 0, unitCost: 150, discountPct: 0, taxPct: 0 }],
    }));
    assert.equal(res.status, 409);
    assert.match(res.body.message, /Conflicting expiry/);
  });

  it('refuses receiving against a DRAFT order and requires an active supplier for new POs', async () => {
    const owner = await login(OWNER);
    const draftReceipt = await owner.post('/purchases/receipts', receiptBody({ poId: 'PO-218', supplierId: 'SUP-02' }));
    assert.equal(draftReceipt.status, 409);
    assert.equal((await owner.patch('/suppliers/SUP-02/active', { active: false })).status, 200);
    const po = await owner.post('/purchases/orders', { supplierId: 'SUP-02', expectedDate: '2026-12-10', lines: [{ medicineId: 'MED-01', orderedQty: 10, unitCostEstimate: 150 }] });
    assert.equal(po.status, 422);
  });

  it('supplier payments require a unique reference', async () => {
    const owner = await login(OWNER);
    const pay = await owner.post('/suppliers/SUP-01/payments', { amount: 1000, reference: 'UTR-555', type: 'PAYMENT' });
    assert.equal(pay.status, 201);
    assert.equal((await owner.post('/suppliers/SUP-03/payments', { amount: 5, reference: 'utr-555', type: 'PAYMENT' })).status, 409);
    assert.equal((await owner.post('/suppliers/SUP-01/payments', { amount: -5, reference: 'UTR-556', type: 'PAYMENT' })).status, 422);
  });
});

describe('batch safety & counts (FR-INV-01..08)', () => {
  beforeEach(resetData);

  it('opening stock: duplicate batch blocked; MM/YYYY uses end-of-month', async () => {
    const owner = await login(OWNER);
    const ok = await owner.post('/inventory/opening-stock', { medicineId: 'MED-05', batchNumber: 'dlo-1', expiryRaw: '02/2028', qty: 20, unitCost: 25, mrp: 33.6 });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.data.expiryDate, '2028-02-29');
    const dup = await owner.post('/inventory/opening-stock', { medicineId: 'MED-05', batchNumber: 'DLO-1', expiryRaw: '02/2028', qty: 5, unitCost: 25, mrp: 33.6 });
    assert.equal(dup.status, 409);
  });

  it('expired or recalled stock can never be released (FR-INV-05/08)', async () => {
    const owner = await login(OWNER);
    const expired = await owner.post('/inventory/batches/BAT-12/release', { reason: 'try' });
    assert.equal(expired.status, 422);
    assert.equal((await owner.post('/inventory/batches/BAT-02/recall', { recall: true, reason: 'CDSCO notice 44/2026' })).status, 200);
    const recalled = await owner.post('/inventory/batches/BAT-02/release', { reason: 'try' });
    assert.equal(recalled.status, 422);
    assert.match(recalled.body.message, /recalled/i);
    const sale = await owner.post('/sales', { actionKey: key('sale'), lines: [{ medicineId: 'MED-01', batchId: 'BAT-02', qty: 1, overrideReason: 'x' }] });
    assert.equal(sale.status, 409, 'recalled batch blocked at the counter');
    const alerts = (await owner.get('/alerts?kind=RECALL')).body.data;
    assert.ok(alerts.some((a: { batchId: string; resolved: boolean }) => a.batchId === 'BAT-02' && !a.resolved));
  });

  it('disposal only removes non-sellable units and writes the ledger', async () => {
    const owner = await login(OWNER);
    assert.equal((await owner.post('/inventory/batches/BAT-02/dispose', { reason: 'x' })).status, 422, 'sellable stock cannot be disposed');
    const res = await owner.post('/inventory/batches/BAT-14/dispose', { reason: 'Expired write-off' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.onHandQty, 0);
    assert.equal(res.body.data.disposedQty, 22);
    const db = await getDb();
    assert.ok(await db.collection('stock_movements').findOne({ batchId: 'BAT-14', type: 'DISPOSAL', deltaQty: -22 }));
  });

  it('count approval detects a stale snapshot and requires a recount (FR-INV-04)', async () => {
    const owner = await login(OWNER);
    // Stock moves after the seeded count (expected 42) was submitted.
    const sale = await owner.post('/sales', { actionKey: key('sale'), lines: [{ medicineId: 'MED-01', batchId: 'BAT-01', qty: 2 }] });
    assert.equal(sale.status, 201, JSON.stringify(sale.body));
    const stale = await owner.post('/inventory/counts/CNT-2026-0089/review', { decision: 'APPROVE' });
    assert.equal(stale.status, 409);
    const db = await getDb();
    assert.equal((await db.collection('physical_counts').findOne({ id: 'CNT-2026-0089' }))?.status, 'STALE');

    const inv = await login(INVENTORY);
    const fresh = await inv.post('/inventory/counts', { batchId: 'BAT-01', actualCountQty: 37, reason: 'Recount' });
    assert.equal(fresh.status, 201);
    const approved = await owner.post(`/inventory/counts/${fresh.body.data.id}/review`, { decision: 'APPROVE' });
    assert.equal(approved.status, 200);
    const batch = await db.collection('batches').findOne({ id: 'BAT-01' });
    assert.equal(batch?.onHandQty, 37);
    assert.ok(await db.collection('stock_movements').findOne({ batchId: 'BAT-01', type: 'COUNT_ADJ', deltaQty: -3 }));
  });

  it('pack conversion is locked while stock exists; archive blocked with stock (FR-CAT-02/04)', async () => {
    const owner = await login(OWNER);
    assert.equal((await owner.patch('/catalog/medicines/MED-01', { packConversion: 6 })).status, 422);
    assert.equal((await owner.patch('/catalog/medicines/MED-01', { salePrice: 210 })).status, 200);
    assert.equal((await owner.post('/catalog/medicines/MED-01/archive', { archived: true })).status, 422);
    assert.equal((await owner.post('/catalog/medicines/MED-05/archive', { archived: true })).status, 200, 'no stock → archivable');
  });

  it('catalog rejects duplicate identity/SKU and bulk import skips duplicates on retry', async () => {
    const owner = await login(OWNER);
    const med = { brandName: 'Augmentin 625 Duo Tablet', genericName: 'x', strength: '500mg + 125mg', form: 'Tablet', category: 'Antibiotics', baseUnit: 'tablet', packLabel: 'Strip of 10', packConversion: 10, salePrice: 1, minThreshold: 1, sku: 'NEW-SKU' };
    assert.equal((await owner.post('/catalog/medicines', med)).status, 409);
    const rows = [{ ...med, brandName: 'Cetzine 10mg', strength: '10mg', sku: 'CTZ-10' }];
    const first = await owner.post('/catalog/medicines/bulk-import', { rows });
    assert.equal(first.body.data.imported, 1);
    const retry = await owner.post('/catalog/medicines/bulk-import', { rows });
    assert.equal(retry.body.data.imported, 0);
    assert.equal(retry.body.data.skipped.length, 1);
  });

  it('ledger reconciles: opening + movements = closing = on-hand (BR-014)', async () => {
    const owner = await login(OWNER);
    const opening = await owner.post('/inventory/opening-stock', { medicineId: 'MED-05', batchNumber: 'DLO-9', expiryRaw: '2028-01-31', qty: 20, unitCost: 25, mrp: 33.6 });
    assert.equal(opening.status, 201);
    const sale = await owner.post('/sales', { actionKey: key('sale'), lines: [{ medicineId: 'MED-05', batchId: opening.body.data.id, qty: 3 }] });
    assert.equal(sale.status, 201);
    const res = await owner.get('/reports/reconciliation?from=2020-01-01&to=2030-12-31');
    const row = res.body.data.find((r: { medicineId: string }) => r.medicineId === 'MED-05');
    assert.deepEqual(row, { medicineId: 'MED-05', opening: 0, byType: { OPENING: 20, SALE: -3 }, net: 17, closing: 17 });
    const db = await getDb();
    assert.equal((await db.collection('batches').findOne({ id: opening.body.data.id }))?.onHandQty, 17);
  });
});
