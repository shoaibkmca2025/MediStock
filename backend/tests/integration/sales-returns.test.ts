import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { COUNTER, INVENTORY, OWNER, getDb, key, login, resetData } from '../helpers.ts';

const line = (batchId: string, qty: number, extra: Record<string, unknown> = {}) => ({ medicineId: 'MED-01', batchId, qty, ...extra });

describe('counter sales (FR-SAL-01..07)', () => {
  beforeEach(resetData);

  it('commits with server-side pricing, receipt snapshot, ledger and idempotent replay', async () => {
    const counter = await login(COUNTER);
    const actionKey = key('sale');
    const res = await counter.post('/sales', { actionKey, paymentMode: 'UPI', lines: [line('BAT-01', 2, { discountPct: 5, unitPrice: 1 })] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const sale = res.body.data.sale;
    assert.equal(sale.lines[0].unitPrice, 204.5, 'price comes from the catalog, not the client');
    assert.equal(sale.netTotal, 388.55); // 409 − 20.45
    assert.equal(sale.storeNameSnapshot, 'Shree Ganesh Medicals');
    assert.ok(sale.storeAddressSnapshot && sale.receiptFooterSnapshot);

    const replay = await counter.post('/sales', { actionKey, lines: [line('BAT-01', 2)] });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.data.sale.receiptNumber, sale.receiptNumber);
    const db = await getDb();
    assert.equal((await db.collection('batches').findOne({ id: 'BAT-01' }))?.onHandQty, 40, 'stock decremented once');

    const status = await counter.get(`/actions/${actionKey}?kind=SALE`);
    assert.equal(status.body.data.committed, true);
    assert.equal((await counter.get(`/actions/${key('none')}?kind=SALE`)).body.data.committed, false);
  });

  it('commits the saved server draft when no lines are sent, then clears it', async () => {
    const owner = await login(OWNER);
    const draft = await owner.get('/sales/draft'); // seeded: MED-01 / BAT-01 × 2
    assert.equal(draft.body.data.lines.length, 1);
    assert.equal((await owner.post('/sales', { actionKey: key('sale') })).status, 201);
    assert.equal((await owner.get('/sales/draft')).body.data.lines.length, 0);
  });

  it('rejects discounts above the store limit (FR-SAL-04)', async () => {
    const counter = await login(COUNTER);
    const res = await counter.post('/sales', { actionKey: key('sale'), lines: [line('BAT-01', 1, { discountPct: 15 })] });
    assert.equal(res.status, 422);
    assert.equal(res.body.errors?.[0].field, 'lines.0.discountPct');
  });

  it('blocks expired and quarantined batches at commit (FR-SAL-03)', async () => {
    const counter = await login(COUNTER);
    const expired = await counter.post('/sales', { actionKey: key('sale'), lines: [{ medicineId: 'MED-09', batchId: 'BAT-12', qty: 1 }] });
    assert.equal(expired.status, 409);
    const quarantined = await counter.post('/sales', { actionKey: key('sale'), lines: [{ medicineId: 'MED-08', batchId: 'BAT-10', qty: 1 }] });
    assert.equal(quarantined.status, 409);
  });

  it('enforces FEFO unless an override reason is given (FR-SAL-02)', async () => {
    const counter = await login(COUNTER);
    const noReason = await counter.post('/sales', { actionKey: key('sale'), lines: [line('BAT-02', 1)] });
    assert.equal(noReason.status, 422);
    const withReason = await counter.post('/sales', { actionKey: key('sale'), lines: [line('BAT-02', 1, { overrideReason: 'Customer requested longer expiry' })] });
    assert.equal(withReason.status, 201);
    assert.equal(withReason.body.data.sale.lines[0].fefoOverridden, true);
  });

  it('concurrent commits for the last units never oversell (NFR-05)', async () => {
    const owner = await login(OWNER);
    const db = await getDb();
    await db.collection('batches').updateOne({ id: 'BAT-07' }, { $set: { onHandQty: 1, sellableQty: 1 } });
    const clients = await Promise.all([login(COUNTER), login(OWNER), owner]);
    const results = await Promise.all(
      clients.map((c) => c.post('/sales', { actionKey: key('race'), lines: [{ medicineId: 'MED-04', batchId: 'BAT-07', qty: 1 }] }))
    );
    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 409, 409], JSON.stringify(results.map((r) => r.body.message)));
    const batch = await db.collection('batches').findOne({ id: 'BAT-07' });
    assert.equal(batch?.sellableQty, 0);
    assert.equal(batch?.onHandQty, 0);
  });

  it('owner void reverses via SALE_VOID into quarantine; only owner may void (FR-SAL-07)', async () => {
    const counter = await login(COUNTER);
    const sale = (await counter.post('/sales', { actionKey: key('sale'), lines: [line('BAT-01', 4)] })).body.data.sale;
    assert.equal((await counter.post(`/sales/${sale.id}/void`, { reason: 'Wrong patient' })).status, 403);
    const owner = await login(OWNER);
    assert.equal((await owner.post(`/sales/${sale.id}/void`, { reason: '' })).status, 422);
    const voided = await owner.post(`/sales/${sale.id}/void`, { reason: 'Billing error' });
    assert.equal(voided.status, 200);
    assert.equal(voided.body.data.status, 'VOIDED');
    const db = await getDb();
    const batch = await db.collection('batches').findOne({ id: 'BAT-01' });
    assert.equal(batch?.onHandQty, 42);
    assert.equal(batch?.sellableQty, 38, 'reversed units are not directly sellable');
    assert.equal(batch?.quarantinedQty, 4);
    assert.ok(await db.collection('stock_movements').findOne({ type: 'SALE_VOID', sourceRef: `${sale.receiptNumber}-VOID`, deltaQty: 4 }));
    assert.equal((await owner.post(`/sales/${sale.id}/void`, { reason: 'again' })).status, 409);
  });
});

describe('returns (FR-RET-01..05)', () => {
  beforeEach(resetData);

  it('customer return is bounded by sold − returned and defaults to quarantine', async () => {
    const counter = await login(COUNTER);
    const tooMany = await counter.post('/returns/customer', { saleId: 'SAL-913', saleLineId: 'SL-913-2', qty: 2, reason: 'x', condition: 'INTACT' });
    assert.equal(tooMany.status, 422, 'line had 2 sold, 1 already returned');
    const ok = await counter.post('/returns/customer', { saleId: 'SAL-914', saleLineId: 'SL-914-1', qty: 2, reason: 'Doctor changed prescription', condition: 'INTACT' });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.data.disposition, 'PENDING_REVIEW');
    const db = await getDb();
    const batch = await db.collection('batches').findOne({ id: 'BAT-01' });
    assert.equal(batch?.quarantinedQty, 2);
    assert.equal(batch?.sellableQty, 42);
    assert.equal((await db.collection('sales').findOne({ id: 'SAL-914' }))?.status, 'PARTIALLY_RETURNED');

    const owner = await login(OWNER);
    assert.equal((await counter.post(`/returns/customer/${ok.body.data.id}/review`, { disposition: 'RELEASED_SELLABLE' })).status, 403);
    const released = await owner.post(`/returns/customer/${ok.body.data.id}/review`, { disposition: 'RELEASED_SELLABLE', refundRef: 'UPI-REF-1' });
    assert.equal(released.status, 200);
    const after = await db.collection('batches').findOne({ id: 'BAT-01' });
    assert.equal(after?.sellableQty, 44);
    assert.equal(after?.quarantinedQty, 0);
    assert.equal((await owner.post(`/returns/customer/${ok.body.data.id}/review`, { disposition: 'DISPOSED' })).status, 409);
  });

  it('expired-condition returns can never be released to sellable', async () => {
    const counter = await login(COUNTER);
    const ret = await counter.post('/returns/customer', { saleId: 'SAL-914', saleLineId: 'SL-914-2', qty: 1, reason: 'Box expired', condition: 'EXPIRED' });
    const owner = await login(OWNER);
    assert.equal((await owner.post(`/returns/customer/${ret.body.data.id}/review`, { disposition: 'RELEASED_SELLABLE' })).status, 422);
    assert.equal((await owner.post(`/returns/customer/${ret.body.data.id}/review`, { disposition: 'DISPOSED' })).status, 200);
  });

  it('supplier return reduces on-hand (quarantined first) and the payable', async () => {
    const owner = await login(OWNER);
    const res = await owner.post('/returns/supplier', { supplierId: 'SUP-03', batchId: 'BAT-14', qty: 22, reason: 'Expired stock credit note' });
    assert.equal(res.status, 201);
    const db = await getDb();
    assert.equal((await db.collection('batches').findOne({ id: 'BAT-14' }))?.onHandQty, 0);
    assert.equal((await db.collection('suppliers').findOne({ id: 'SUP-03' }))?.payableBalance, 12600 - 22 * 102);
    assert.equal((await owner.post('/returns/supplier', { supplierId: 'SUP-03', batchId: 'BAT-14', qty: 1, reason: 'x' })).status, 422);
  });

  it('committed records have no delete endpoints (FR-RET-05)', async () => {
    const inv = await login(INVENTORY);
    const res = await inv.request('DELETE', '/sales/SAL-914');
    assert.equal(res.status, 404);
  });
});
