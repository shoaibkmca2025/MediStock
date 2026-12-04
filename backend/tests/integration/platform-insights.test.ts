import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { COUNTER, INVENTORY, OPS, OWNER, getDb, login, resetData } from '../helpers.ts';

describe('platform operations (FR-LIC-01..03, FR-AUD-03)', () => {
  before(resetData);

  it('verifies a pending license once; a reused payment reference is rejected', async () => {
    const ops = await login(OPS);
    const reused = await ops.post('/platform/entitlements/STR-06/verify', { paymentRef: 'neft-utr-9941200' });
    assert.equal(reused.status, 409, 'STR-04 already uses this reference');
    const ok = await ops.post('/platform/entitlements/STR-06/verify', { paymentRef: 'IMPS-411902331' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.status, 'ACTIVE');
    assert.equal((await ops.post('/platform/entitlements/STR-06/verify', { paymentRef: 'IMPS-411902331' })).status, 409);
  });

  it('inspection requires active owner consent; every attempt is audited; resolve revokes access', async () => {
    const ops = await login(OPS);
    const denied = await ops.get('/platform/support-requests/SUPREQ-014/inspect');
    assert.equal(denied.status, 403);

    const owner = await login(OWNER);
    assert.equal((await owner.patch('/store/support-requests/SUPREQ-014/consent', { grant: true })).status, 200);
    const allowed = await ops.get('/platform/support-requests/SUPREQ-014/inspect');
    assert.equal(allowed.status, 200);
    assert.ok(allowed.body.data.batches.length > 0);

    const db = await getDb();
    await db.collection('support_requests').updateOne({ id: 'SUPREQ-014' }, { $set: { accessExpiresAt: '2000-01-01T00:00:00.000Z' } });
    assert.equal((await ops.get('/platform/support-requests/SUPREQ-014/inspect')).status, 403, 'expired consent');

    assert.equal((await ops.post('/platform/support-requests/SUPREQ-014/resolve', { note: 'Archive delivered' })).status, 200);
    const audits = await db.collection('audit_events').find({ action: 'SUPPORT_INSPECTION', storeId: 'STR-04' }).toArray();
    assert.deepEqual(audits.map((a) => a.outcome).sort(), ['DENIED', 'DENIED', 'SUCCESS']);

    const ownerAudit = await owner.get('/audit?action=SUPPORT_INSPECTION');
    assert.equal(ownerAudit.body.data.total, 3, 'owner can see ops access to their store');
  });
});

describe('alerts, insights & reports (FR-ALT, FR-ANA, FR-REP)', () => {
  before(resetData);

  it('derives alerts from stock; acknowledging does not lift the sale block (BR-018)', async () => {
    const inv = await login(INVENTORY);
    const alerts = (await inv.get('/alerts')).body.data as { id: string; kind: string; batchId?: string; medicineId: string; resolved: boolean }[];
    const open = alerts.filter((a) => !a.resolved);
    assert.ok(open.some((a) => a.kind === 'EXPIRED' && a.batchId === 'BAT-12'));
    assert.ok(open.some((a) => a.kind === 'STOCKOUT' && a.medicineId === 'MED-05'));
    assert.ok(open.some((a) => a.kind === 'NEAR_EXPIRY' && a.batchId === 'BAT-01'));

    const expired = open.find((a) => a.kind === 'EXPIRED' && a.batchId === 'BAT-12')!;
    const ack = await inv.post(`/alerts/${expired.id}/acknowledge`);
    assert.equal(ack.status, 200);
    assert.equal(ack.body.data.acknowledgedBy, 'Ravi Kulkarni');
    const counter = await login(COUNTER);
    const sale = await counter.post('/sales', { actionKey: 'ack-check-0001', lines: [{ medicineId: 'MED-09', batchId: 'BAT-12', qty: 1 }] });
    assert.equal(sale.status, 409);
    const again = (await inv.get('/alerts?kind=EXPIRED')).body.data.find((a: { id: string }) => a.id === expired.id);
    assert.equal(again.resolved, false, 'acknowledged alert keeps its identity and stays open');
  });

  it('dashboard, trends, reorder and valuation respond with explainable figures', async () => {
    const owner = await login(OWNER);
    const dash = await owner.get('/insights/dashboard');
    assert.equal(dash.status, 200);
    assert.equal(dash.body.data.storeDate, '2026-12-03');

    const trends = (await owner.get('/insights/trends')).body.data;
    assert.ok(trends.find((m: { monthKey: string }) => m.monthKey === '2026-11'));

    const reorder = (await owner.get('/insights/reorder?medicineId=MED-05')).body.data;
    assert.equal(reorder.length, 1);
    // Dolo: 28 observed days → fallback to min 40 vs ceil(6.4 × 9)=58 → target 58; inbound 60 on PO-219.
    assert.equal(reorder[0].usedFallback, true);
    assert.equal(reorder[0].targetStock, 58);
    assert.equal(reorder[0].inboundQty, 60);
    assert.equal(reorder[0].suggestedQty, 0);

    const valuation = (await owner.get('/reports/valuation')).body.data;
    assert.ok(valuation.totalCostValue > 0);
    assert.ok(valuation.byState.EXPIRED.units >= 36);

    const counter = await login(COUNTER);
    assert.equal((await counter.get('/insights/reorder')).status, 403);
  });

  it('settings validation rejects unsafe thresholds (FR-SET-02)', async () => {
    const owner = await login(OWNER);
    assert.equal((await owner.patch('/store/config', { maxCounterDiscountPct: 40 })).status, 422);
    assert.equal((await owner.patch('/store/config', { nearExpiryDays: -1 })).status, 422);
    assert.equal((await owner.patch('/store/config', { emailDigestEnabled: true, digestRecipient: '' })).status, 422);
    const ok = await owner.patch('/store/config', { nearExpiryDays: 45, storeId: 'STR-99' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.storeId, 'STR-04', 'storeId is not client-editable');
  });
});
