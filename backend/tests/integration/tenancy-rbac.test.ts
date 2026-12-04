import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { COUNTER, INVENTORY, OPS, OWNER, createSecondStore, getDb, key, login, resetData, type Client } from '../helpers.ts';

describe('tenant isolation (FR-AUTH-05, BR-001)', () => {
  let storeB: Client;
  before(async () => {
    await resetData();
    storeB = await createSecondStore();
  });

  it('a user from another store cannot read or mutate Store A records', async () => {
    const owner = await login(OWNER);

    const batchesB = await storeB.get('/inventory/batches');
    assert.equal(batchesB.status, 200);
    assert.deepEqual(batchesB.body.data.map((b: { id: string }) => b.id), ['BAT-B1']);

    // Store A ids are invisible to Store B (404, never 403, so existence does not leak).
    assert.equal((await storeB.post('/inventory/batches/BAT-01/quarantine', { reason: 'probe' })).status, 404);
    assert.equal((await storeB.post('/sales/SAL-914/void', { reason: 'probe' })).status, 404);
    assert.equal((await storeB.patch('/store/staff/USR-02/active', { active: false })).status, 404);
    assert.equal((await owner.post('/inventory/batches/BAT-B1/quarantine', { reason: 'probe' })).status, 404);
  });

  it('ignores client-supplied storeId in bodies', async () => {
    const res = await storeB.post('/suppliers', { name: 'Injected', contactName: 'X', phone: '1', storeId: 'STR-04' });
    assert.equal(res.status, 201);
    const db = await getDb();
    const doc = await db.collection('suppliers').findOne({ name: 'Injected' });
    assert.equal(doc?.storeId, 'STR-05');
  });
});

describe('role permissions (PRD §15)', () => {
  before(resetData);

  it('COUNTER cannot edit catalog, post receipts, approve counts or read audit; denial is audited', async () => {
    const counter = await login(COUNTER);
    const res = await counter.post('/catalog/medicines', {
      brandName: 'X', genericName: 'X', strength: '1mg', form: 'Tablet', category: 'X', baseUnit: 'tablet',
      packLabel: 'Strip', packConversion: 10, salePrice: 10, minThreshold: 1, sku: 'X-1',
    });
    assert.equal(res.status, 403);
    assert.equal((await counter.post('/purchases/receipts', {})).status, 403);
    assert.equal((await counter.post('/inventory/counts/CNT-2026-0089/review', { decision: 'APPROVE' })).status, 403);
    assert.equal((await counter.get('/audit')).status, 403);
    const db = await getDb();
    assert.ok(await db.collection('audit_events').findOne({ action: 'PERMISSION_DENIED', actorName: 'Neha Shinde' }));
  });

  it('INVENTORY cannot void sales, approve returns, or change settings', async () => {
    const inv = await login(INVENTORY);
    assert.equal((await inv.post('/sales/SAL-914/void', { reason: 'x' })).status, 403);
    assert.equal((await inv.post('/returns/supplier', { supplierId: 'SUP-01', batchId: 'BAT-12', qty: 1, reason: 'x' })).status, 403);
    assert.equal((await inv.patch('/store/config', { nearExpiryDays: 10 })).status, 403);
  });

  it('PLATFORM_OPS has no default access to store stock or sales (BR-005)', async () => {
    const ops = await login(OPS);
    assert.equal((await ops.get('/inventory/batches')).status, 403);
    assert.equal((await ops.get('/sales')).status, 403);
    assert.equal((await ops.get('/store/workspace')).status, 403);
    assert.equal((await ops.get('/platform/overview')).status, 200);
    const owner = await login(OWNER);
    assert.equal((await owner.get('/platform/overview')).status, 403);
  });

  it('workspace only includes sections the role may see', async () => {
    const counter = await login(COUNTER);
    const ws = (await counter.get('/store/workspace')).body.data;
    assert.ok(ws.batches.length > 0);
    assert.deepEqual(ws.suppliers, []);
    assert.deepEqual(ws.auditEvents, []);
    assert.equal(ws.staff.length, 1, 'non-owners only see themselves');
    assert.doesNotMatch(JSON.stringify(ws), /passwordHash|tokenHash/);
  });
});

describe('suspended store write lock (FR-LIC-03, BR-004)', () => {
  before(resetData);

  it('blocks operational writes but allows reads, drafts, exports and support requests', async () => {
    const ops = await login(OPS);
    assert.equal((await ops.post('/platform/entitlements/STR-04/suspension', { suspend: true, reason: 'Chargeback investigation' })).status, 200);

    const owner = await login(OWNER);
    const sale = await owner.post('/sales', { actionKey: key('sale'), lines: [{ medicineId: 'MED-01', batchId: 'BAT-01', qty: 1 }] });
    assert.equal(sale.status, 403);
    assert.equal(sale.body.code, 'STORE_SUSPENDED');
    assert.equal((await owner.get('/sales')).status, 200);
    assert.equal((await owner.put('/sales/draft', { draftId: 'D-1', paymentMode: 'Cash', lines: [] })).status, 200);
    assert.equal((await owner.post('/reports/export-audit', { report: 'sales', rowCount: 3 })).status, 201);
    assert.equal((await owner.post('/store/support-requests', { type: 'INCIDENT', description: 'Why suspended?' })).status, 201);

    assert.equal((await ops.post('/platform/entitlements/STR-04/suspension', { suspend: false, reason: 'Resolved' })).status, 200);
    const retry = await owner.post('/sales', { actionKey: key('sale'), lines: [{ medicineId: 'MED-01', batchId: 'BAT-01', qty: 1 }] });
    assert.equal(retry.status, 201);
  });
});
