import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import '../helpers.ts';
import { parseExpiry, daysUntil, isValidIsoDate } from '../../src/utils/dates.ts';
import { computeReorder } from '../../src/modules/insights/service.ts';
import { isSellable } from '../../src/modules/inventory/domain.ts';
import { rateLimit } from '../../src/middlewares/rateLimit.ts';
import { hashPassword, verifyPassword } from '../../src/utils/security.ts';
import type { Batch } from '../../../src/types/medistock.ts';

describe('expiry parsing (BR-010)', () => {
  it('resolves MM/YYYY per store interpretation', () => {
    assert.equal(parseExpiry('02/2028', 'END_OF_MONTH')?.isoDate, '2028-02-29');
    assert.equal(parseExpiry('02-2027', 'END_OF_MONTH')?.isoDate, '2027-02-28');
    assert.equal(parseExpiry('02/2028', 'FIRST_OF_MONTH')?.isoDate, '2028-02-01');
  });
  it('rejects impossible dates and months', () => {
    assert.equal(parseExpiry('2027-02-31', 'END_OF_MONTH'), null);
    assert.equal(parseExpiry('13/2027', 'END_OF_MONTH'), null);
    assert.equal(parseExpiry('soon', 'END_OF_MONTH'), null);
    assert.equal(isValidIsoDate('2026-12-03'), true);
  });
  it('counts calendar days', () => {
    assert.equal(daysUntil('2026-12-03', '2026-12-03'), 0);
    assert.equal(daysUntil('2026-12-02', '2026-12-03'), -1);
  });
});

describe('sale eligibility (BR-012)', () => {
  const base = { sellableQty: 5, disposed: false, recalled: false, quarantined: false, expiryDate: '2026-12-03' } as Batch;
  it('allows stock expiring today, blocks expired/quarantined/recalled/empty', () => {
    assert.equal(isSellable(base, '2026-12-03'), true);
    assert.equal(isSellable(base, '2026-12-04'), false);
    assert.equal(isSellable({ ...base, quarantined: true }, '2026-12-01'), false);
    assert.equal(isSellable({ ...base, recalled: true }, '2026-12-01'), false);
    assert.equal(isSellable({ ...base, sellableQty: 0 }, '2026-12-01'), false);
  });
});

describe('reorder formula (BR-019)', () => {
  const config = { defaultLeadDays: 5, defaultSafetyDays: 4 };
  it('uses observed demand with >= 30 days of data', () => {
    const r = computeReorder({ avgDailyNetObserved: 4.1, observedDays: 30, minThreshold: 35 }, 20, 0, config);
    assert.equal(r.targetStock, 37); // ceil(4.1 * 9)
    assert.equal(r.rawNeed, 17);
    assert.equal(r.suggestedQty, 20);
    assert.equal(r.usedFallback, false);
  });
  it('falls back to the minimum threshold with < 30 observed days', () => {
    const r = computeReorder({ avgDailyNetObserved: 1, observedDays: 10, minThreshold: 40 }, 5, 10, config);
    assert.equal(r.usedFallback, true);
    assert.equal(r.targetStock, 40);
    assert.equal(r.rawNeed, 25);
    assert.equal(r.suggestedQty, 30);
  });
  it('honours lead-time override and never suggests negative quantities', () => {
    const r = computeReorder({ avgDailyNetObserved: 2, observedDays: 60, minThreshold: 0, leadDaysOverride: 10 }, 500, 0, config);
    assert.equal(r.leadTimeDays, 10);
    assert.equal(r.suggestedQty, 0);
  });
});

describe('rate limiter', () => {
  it('rejects requests over the window budget with 429', () => {
    const limiter = rateLimit(2, 60_000);
    const results: unknown[] = [];
    for (let i = 0; i < 3; i++) limiter({ ip: '1.2.3.4' } as never, {} as never, (err?: unknown) => results.push(err));
    assert.equal(results[0], undefined);
    assert.equal(results[1], undefined);
    assert.equal((results[2] as { status: number }).status, 429);
  });
});

describe('password hashing', () => {
  it('verifies the right password only, with per-hash salt', async () => {
    const a = await hashPassword('correct horse');
    const b = await hashPassword('correct horse');
    assert.notEqual(a, b);
    assert.equal(await verifyPassword('correct horse', a), true);
    assert.equal(await verifyPassword('wrong horse', a), false);
    assert.equal(await verifyPassword('anything', undefined), false);
  });
});
