import type {
  AlertItem,
  AuditEvent,
  Batch,
  Medicine,
  MonthlyMetric,
  PhysicalCount,
  PurchaseOrder,
  ReturnRecord,
  SaleRecord,
  StockMovement,
  StoreConfig,
  Supplier,
} from '../../../../src/types/medistock.ts';
import { escapeRegex, round2, tenant } from '../../db/repo.ts';
import type { VerifiedContext } from '../../types/context.ts';
import { addDays, daysInMonth, monthKeyOf } from '../../utils/dates.ts';
import { recordAudit } from '../audit/service.ts';
import { refreshAlerts } from '../alerts/service.ts';
import { batchState, getStoreConfig, isSellable, todayFor } from '../inventory/domain.ts';

/** Calendar date of an instant in the store's timezone. */
const storeDateOf = (iso: string, timezone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date(iso));

/**
 * BR-019 / PRD §19: target = ceil(avgDailyNet × (lead + safety)); with < 30 observed days the owner's
 * minimum threshold is the floor. Need = target − sellable − inbound, rounded up to lots of 10.
 */
export function computeReorder(
  medicine: Pick<Medicine, 'avgDailyNetObserved' | 'observedDays' | 'minThreshold' | 'leadDaysOverride'>,
  sellableStock: number,
  inboundQty: number,
  config: Pick<StoreConfig, 'defaultLeadDays' | 'defaultSafetyDays'>
) {
  const leadTimeDays = medicine.leadDaysOverride ?? config.defaultLeadDays;
  const safetyDays = config.defaultSafetyDays;
  const usedFallback = medicine.observedDays < 30;
  const demandTarget = Math.ceil(Math.max(0, medicine.avgDailyNetObserved) * (leadTimeDays + safetyDays));
  const targetStock = usedFallback ? Math.max(medicine.minThreshold, demandTarget) : demandTarget;
  const rawNeed = Math.max(0, targetStock - sellableStock - inboundQty);
  return {
    sellableStock,
    inboundQty,
    leadTimeDays,
    safetyDays,
    usedFallback,
    targetStock,
    rawNeed,
    suggestedQty: rawNeed > 0 ? Math.ceil(rawNeed / 10) * 10 : 0,
  };
}

async function stockContext(ctx: VerifiedContext) {
  const t = tenant(ctx.storeId);
  const [config, medicines, batches] = await Promise.all([
    getStoreConfig(ctx.storeId),
    t<Medicine>('medicines').find({}),
    t<Batch>('batches').find({}),
  ]);
  return { t, config, today: todayFor(config), medicines, batches };
}

export async function reorderSuggestions(ctx: VerifiedContext, opts: { category?: string; medicineId?: string }) {
  const { t, config, today, medicines, batches } = await stockContext(ctx);
  const openOrders = await t<PurchaseOrder>('purchase_orders').find({ status: { $in: ['SENT', 'PARTIAL'] } });
  return medicines
    .filter((m) => !m.archived && (!opts.category || m.category === opts.category) && (!opts.medicineId || m.id === opts.medicineId))
    .map((m) => {
      const sellable = batches.filter((b) => b.medicineId === m.id && isSellable(b, today)).reduce((s, b) => s + b.sellableQty, 0);
      const inbound = openOrders
        .flatMap((po) => po.lines)
        .filter((l) => l.medicineId === m.id)
        .reduce((s, l) => s + Math.max(0, l.orderedQty - l.receivedQty), 0);
      return { medicineId: m.id, brandName: m.brandName, category: m.category, avgDailyNetObserved: m.avgDailyNetObserved, observedDays: m.observedDays, minThreshold: m.minThreshold, ...computeReorder(m, sellable, inbound, config) };
    })
    .sort((a, b) => b.suggestedQty - a.suggestedQty);
}

export async function dashboard(ctx: VerifiedContext) {
  await refreshAlerts(ctx.storeId);
  const { t, config, today, medicines, batches } = await stockContext(ctx);
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 36 * 3_600_000).toISOString();
  const [recentSales, alerts, pendingCounts, pendingReturns, suppliers] = await Promise.all([
    t<SaleRecord>('sales').find({ committedAt: { $gte: since }, status: { $ne: 'VOIDED' } }),
    t<AlertItem>('alerts').find({ resolved: false }),
    t<PhysicalCount>('physical_counts').count({ status: 'PENDING' }),
    t<ReturnRecord>('returns').count({ disposition: 'PENDING_REVIEW' }),
    t<Supplier>('suppliers').find({}),
  ]);
  const todaySales = recentSales.filter((s) => storeDateOf(s.committedAt, config.timezone) === today);
  const alertCounts: Record<string, number> = {};
  for (const a of alerts) alertCounts[a.kind] = (alertCounts[a.kind] ?? 0) + 1;
  return {
    storeDate: today,
    todaySales: { count: todaySales.length, netTotal: round2(todaySales.reduce((s, x) => s + x.netTotal, 0)) },
    stock: {
      activeMedicines: medicines.filter((m) => !m.archived).length,
      sellableValueAtMrp: round2(batches.filter((b) => isSellable(b, today)).reduce((s, b) => s + b.sellableQty * b.mrp, 0)),
      onHandCost: round2(batches.reduce((s, b) => s + b.onHandQty * b.unitCost, 0)),
    },
    openAlerts: alertCounts,
    pendingCounts,
    pendingReturns,
    payablesTotal: round2(suppliers.reduce((s, x) => s + x.payableBalance, 0)),
  };
}

/** FR-ANA-01..03: monthly net sales with data-coverage context; current month is flagged partial. */
export async function trends(ctx: VerifiedContext, opts: { monthKey?: string; category?: string }) {
  const config = await getStoreConfig(ctx.storeId);
  const today = todayFor(config);
  const currentMonth = monthKeyOf(today);
  const metrics = await tenant(ctx.storeId)<MonthlyMetric>('monthly_metrics').find(opts.monthKey ? { monthKey: opts.monthKey } : {}, { monthKey: 1 }, 24);
  return metrics.map((m) => {
    const current = m.monthKey === currentMonth;
    const view = {
      ...m,
      grossSales: round2(m.grossSales),
      returnsAmount: round2(m.returnsAmount),
      netSales: round2(m.netSales),
      totalDays: daysInMonth(m.monthKey),
      observedDays: current ? Math.max(m.observedDays, Number(today.slice(8, 10))) : m.observedDays,
      isPartial: current || m.isPartial,
    };
    if (!opts.category) return view;
    const cat = m.categoryBreakdown?.[opts.category] ?? { netUnits: 0, netSales: 0 };
    return { ...view, netSales: round2(cat.netSales), netUnits: cat.netUnits, categoryBreakdown: { [opts.category]: cat } };
  });
}

/** FR-ANA-05: on-hand valuation at cost by batch state, plus sellable value at MRP. */
export async function valuation(ctx: VerifiedContext) {
  const { config, today, medicines, batches } = await stockContext(ctx);
  const byState: Record<string, { units: number; costValue: number }> = {};
  for (const b of batches) {
    if (b.onHandQty <= 0) continue;
    const state = batchState(b, config.nearExpiryDays, today);
    const row = (byState[state] ??= { units: 0, costValue: 0 });
    row.units += b.onHandQty;
    row.costValue = round2(row.costValue + b.onHandQty * b.unitCost);
  }
  const names = new Map(medicines.map((m) => [m.id, m.brandName]));
  const byMedicine = Object.values(
    batches.reduce<Record<string, { medicineId: string; brandName: string; onHand: number; costValue: number }>>((acc, b) => {
      const row = (acc[b.medicineId] ??= { medicineId: b.medicineId, brandName: names.get(b.medicineId) ?? b.medicineId, onHand: 0, costValue: 0 });
      row.onHand += b.onHandQty;
      row.costValue = round2(row.costValue + b.onHandQty * b.unitCost);
      return acc;
    }, {})
  );
  return {
    storeDate: today,
    totalCostValue: round2(Object.values(byState).reduce((s, r) => s + r.costValue, 0)),
    sellableValueAtMrp: round2(batches.filter((b) => isSellable(b, today)).reduce((s, b) => s + b.sellableQty * b.mrp, 0)),
    byState,
    byMedicine,
  };
}

/** FR-INV-07: opening + signed movements = closing, per medicine, over [from, to]. */
export async function reconciliation(ctx: VerifiedContext, opts: { from: string; to: string }) {
  const end = addDays(opts.to, 1);
  const rows = await tenant(ctx.storeId)<StockMovement>('stock_movements').aggregate<{
    _id: string;
    opening: number;
    movements: { type: string; qty: number }[];
  }>([
    { $match: { timestamp: { $lt: end } } },
    {
      $group: {
        _id: '$medicineId',
        opening: { $sum: { $cond: [{ $lt: ['$timestamp', opts.from] }, '$deltaQty', 0] } },
        movements: { $push: { $cond: [{ $gte: ['$timestamp', opts.from] }, { type: '$type', qty: '$deltaQty' }, '$$REMOVE'] } },
      },
    },
  ]);
  return rows.map((r) => {
    const byType: Record<string, number> = {};
    for (const m of r.movements) byType[m.type] = (byType[m.type] ?? 0) + m.qty;
    const net = r.movements.reduce((s, m) => s + m.qty, 0);
    return { medicineId: r._id, opening: r.opening, byType, net, closing: r.opening + net };
  });
}

/** FR-REP-03: exports are generated client-side (formula-escaped); the server records who exported what. */
export async function auditExport(ctx: VerifiedContext, input: { report: string; rowCount: number }) {
  return recordAudit(ctx, { action: 'REPORT_EXPORTED', entity: input.report, reason: `${input.rowCount} rows (CSV)` });
}

export async function queryAudit(
  ctx: VerifiedContext,
  opts: { actor?: string; action?: string; from?: string; to?: string; page: number; limit: number }
) {
  const filter: Record<string, unknown> = {};
  if (opts.actor) filter.actorName = { $regex: escapeRegex(opts.actor), $options: 'i' };
  if (opts.action) filter.action = opts.action;
  if (opts.from || opts.to) {
    filter.timestamp = { ...(opts.from ? { $gte: opts.from } : {}), ...(opts.to ? { $lt: addDays(opts.to, 1) } : {}) };
  }
  const t = tenant(ctx.storeId)<AuditEvent>('audit_events');
  const [items, total] = await Promise.all([t.find(filter, { timestamp: -1 }, opts.limit, (opts.page - 1) * opts.limit), t.count(filter)]);
  return { items, page: opts.page, limit: opts.limit, total };
}
