import type { Medicine } from '../../../../src/types/medistock.ts';
import { withTransaction } from '../../config/database.ts';
import { escapeRegex, newId, tenant } from '../../db/repo.ts';
import type { VerifiedContext } from '../../types/context.ts';
import { conflict, notFound, rejected } from '../../utils/errors.ts';
import { recordAudit } from '../audit/service.ts';

export type MedicineInput = Omit<Medicine, 'id' | 'avgDailyNetObserved' | 'observedDays' | 'stockoutDays' | 'archived'>;

/** BR-006: brand + strength + form identify a medicine within a store. */
export const medicineIdentityKey = (m: Pick<Medicine, 'brandName' | 'strength' | 'form'>) =>
  [m.brandName, m.strength, m.form].map((s) => s.trim().toLowerCase()).join('|');

async function onHandTotal(storeId: string, medicineId: string): Promise<number> {
  const [row] = await tenant(storeId)('batches').aggregate<{ total: number }>([
    { $match: { medicineId } },
    { $group: { _id: null, total: { $sum: '$onHandQty' } } },
  ]);
  return row?.total ?? 0;
}

export function listMedicines(ctx: VerifiedContext, opts: { q?: string; includeArchived?: boolean }) {
  const filter: Record<string, unknown> = opts.includeArchived ? {} : { archived: false };
  if (opts.q) {
    const rx = { $regex: escapeRegex(opts.q), $options: 'i' };
    filter.$or = [{ brandName: rx }, { genericName: rx }, { sku: rx }, { barcode: rx }];
  }
  return tenant(ctx.storeId)<Medicine>('medicines').find(filter, { brandName: 1 });
}

async function assertUnique(ctx: VerifiedContext, input: Pick<Medicine, 'brandName' | 'strength' | 'form' | 'sku'>, exceptId?: string) {
  const t = tenant(ctx.storeId)<Medicine>('medicines');
  const notSelf = exceptId ? { id: { $ne: exceptId } } : {};
  const dup = await t.findOne({ ...notSelf, $or: [{ identityKey: medicineIdentityKey(input) }, { sku: input.sku }] });
  if (dup) {
    throw conflict(
      dup.sku === input.sku
        ? `SKU ${input.sku} is already used by ${dup.brandName}.`
        : `${dup.brandName} (${dup.strength}, ${dup.form}) already exists in the catalog.`
    );
  }
}

export async function createMedicine(ctx: VerifiedContext, input: MedicineInput) {
  await assertUnique(ctx, input);
  const medicine: Medicine = { ...input, id: newId('MED'), avgDailyNetObserved: 0, observedDays: 0, stockoutDays: 0, archived: false };
  await withTransaction(async (session) => {
    await tenant(ctx.storeId, session)('medicines').insert({ ...medicine, identityKey: medicineIdentityKey(medicine) });
    await recordAudit(ctx, { action: 'CATALOG_ITEM_CREATED', entity: `${medicine.brandName} (${medicine.strength})` }, session);
  });
  return medicine;
}

export async function updateMedicine(ctx: VerifiedContext, id: string, patch: Partial<MedicineInput>) {
  const t = tenant(ctx.storeId)<Medicine>('medicines');
  const existing = await t.findOne({ id });
  if (!existing) throw notFound('Medicine');
  const next = { ...existing, ...patch };
  if (patch.packConversion !== undefined && patch.packConversion !== existing.packConversion && (await onHandTotal(ctx.storeId, id)) > 0) {
    throw rejected('Pack conversion cannot change while open batch stock exists. Create a new SKU or deplete stock first (FR-CAT-02).', 'packConversion');
  }
  await assertUnique(ctx, next, id);
  return withTransaction(async (session) => {
    const updated = await tenant(ctx.storeId, session)<Medicine>('medicines').findOneAndUpdate(
      { id },
      { $set: { ...patch, identityKey: medicineIdentityKey(next) } }
    );
    await recordAudit(ctx, { action: 'CATALOG_ITEM_UPDATED', entity: id, reason: Object.keys(patch).join(', ') }, session);
    return updated;
  });
}

/** BR-007: archive only when no on-hand stock remains; history stays intact. */
export async function setArchived(ctx: VerifiedContext, id: string, archived: boolean) {
  if (archived) {
    const stock = await onHandTotal(ctx.storeId, id);
    if (stock > 0) throw rejected(`Cannot archive: ${stock} units of unresolved on-hand stock remain (FR-CAT-04).`);
  }
  return withTransaction(async (session) => {
    const updated = await tenant(ctx.storeId, session)<Medicine>('medicines').findOneAndUpdate({ id }, { $set: { archived } });
    if (!updated) throw notFound('Medicine');
    await recordAudit(ctx, { action: archived ? 'CATALOG_ITEM_ARCHIVED' : 'CATALOG_ITEM_RESTORED', entity: id }, session);
    return updated;
  });
}

/** FR-CAT-05: rows that already exist (by SKU or identity) are skipped, so retries never duplicate. */
export async function bulkImport(ctx: VerifiedContext, rows: MedicineInput[]) {
  return withTransaction(async (session) => {
    const t = tenant(ctx.storeId, session)<Medicine & { identityKey: string }>('medicines');
    const existing = await t.find({});
    const skus = new Set(existing.map((m) => m.sku.toLowerCase()));
    const keys = new Set(existing.map((m) => m.identityKey));
    const toInsert: (Medicine & { identityKey: string })[] = [];
    const skipped: { row: number; sku: string; reason: string }[] = [];
    rows.forEach((row, index) => {
      const key = medicineIdentityKey(row);
      if (skus.has(row.sku.toLowerCase()) || keys.has(key)) {
        skipped.push({ row: index + 1, sku: row.sku, reason: 'Duplicate SKU or medicine identity' });
        return;
      }
      skus.add(row.sku.toLowerCase());
      keys.add(key);
      toInsert.push({ ...row, id: newId('MED'), identityKey: key, avgDailyNetObserved: 0, observedDays: 0, stockoutDays: 0, archived: false });
    });
    await t.insertMany(toInsert);
    await recordAudit(ctx, { action: 'CATALOG_BULK_IMPORT', entity: `${toInsert.length} imported, ${skipped.length} skipped` }, session);
    return { imported: toInsert.length, skipped };
  });
}
