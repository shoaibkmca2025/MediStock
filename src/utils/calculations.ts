import { Batch, BatchState, Medicine, PurchaseOrder, StoreConfig } from '../types/medistock';

export const APP_REFERENCE_DATE = '2026-12-03';

export function formatINR(amount: number, showDecimals = false): string {
  const abs = Math.abs(amount);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(abs);
  return `${amount < 0 ? '-' : ''}₹${formatted}`;
}

export function formatDateShort(isoDate: string): string {
  if (!isoDate) return 'Unknown';
  const d = new Date(isoDate.length === 10 ? `${isoDate}T00:00:00` : isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTimeIST(isoTimestamp: string): string {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return isoTimestamp;
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatDateTimeIST(isoTimestamp: string): string {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return isoTimestamp;
  const datePart = d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${datePart}, ${timePart} IST`;
}

export function daysUntilDate(isoDate: string, referenceDate = APP_REFERENCE_DATE): number {
  const target = new Date(`${isoDate}T00:00:00Z`).getTime();
  const ref = new Date(`${referenceDate}T00:00:00Z`).getTime();
  return Math.ceil((target - ref) / (1000 * 60 * 60 * 24));
}

export function parseMonthOrDateExpiry(
  raw: string,
  interpretation: 'END_OF_MONTH' | 'FIRST_OF_MONTH'
): { valid: boolean; isoDate: string; label: string } {
  const trimmed = raw.trim();
  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { valid: true, isoDate: trimmed, label: formatDateShort(trimmed) };
  }
  // MM/YYYY or MM-YYYY
  const m = trimmed.match(/^(\d{2})[/-](\d{4})$/);
  if (m) {
    const month = parseInt(m[1], 10);
    const year = parseInt(m[2], 10);
    if (month >= 1 && month <= 12) {
      if (interpretation === 'FIRST_OF_MONTH') {
        const iso = `${year}-${String(month).padStart(2, '0')}-01`;
        return { valid: true, isoDate: iso, label: `${m[1]}/${m[2]}` };
      }
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const iso = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      return { valid: true, isoDate: iso, label: `${m[1]}/${m[2]}` };
    }
  }
  return { valid: false, isoDate: '', label: trimmed };
}

export function getBatchState(batch: Batch, nearExpiryDays: number, referenceDate = APP_REFERENCE_DATE): BatchState {
  if (batch.disposed || (batch.onHandQty === 0 && batch.disposedQty > 0)) return 'DISPOSED';
  if (batch.recalled) return 'RECALLED';
  const days = daysUntilDate(batch.expiryDate, referenceDate);
  if (days < 0) return 'EXPIRED';
  if (batch.quarantined) return 'QUARANTINED';
  if (days <= nearExpiryDays) return 'NEAR_EXPIRY';
  return 'SELLABLE';
}

export function isBatchEligibleForSale(batch: Batch, referenceDate = APP_REFERENCE_DATE): boolean {
  if (batch.disposed || batch.recalled || batch.quarantined) return false;
  if (batch.sellableQty <= 0) return false;
  return daysUntilDate(batch.expiryDate, referenceDate) >= 0;
}

export function getEligibleBatchesFEFO(
  batches: Batch[],
  medicineId: string,
  referenceDate = APP_REFERENCE_DATE
): Batch[] {
  return batches
    .filter((b) => b.medicineId === medicineId && isBatchEligibleForSale(b, referenceDate))
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
}

export interface ReorderCalculation {
  medicine: Medicine;
  sellableStock: number;
  inboundQty: number;
  leadTimeDays: number;
  safetyDays: number;
  usedFallback: boolean;
  rawNeed: number;
  suggestedQty: number;
}

export function computeReorderSuggestion(
  medicine: Medicine,
  batches: Batch[],
  purchaseOrders: PurchaseOrder[],
  config: StoreConfig
): ReorderCalculation {
  const sellableStock = batches
    .filter((b) => b.medicineId === medicine.id && isBatchEligibleForSale(b))
    .reduce((sum, b) => sum + b.sellableQty, 0);

  const inboundQty = purchaseOrders
    .filter((po) => po.status === 'SENT' || po.status === 'PARTIAL')
    .reduce((sum, po) => {
      const line = po.lines.find((l) => l.medicineId === medicine.id);
      if (!line) return sum;
      return sum + Math.max(0, line.orderedQty - line.receivedQty);
    }, 0);

  const leadTimeDays = medicine.leadDaysOverride ?? config.defaultLeadDays;
  const safetyDays = config.defaultSafetyDays;
  const usedFallback = medicine.observedDays < 30;

  // PRD §19 Analytics business rules:
  // Proposed reorder quantity = max(0, ceil(avgDailyNet * (leadTime + safetyDays)) - sellable - inbound)
  // Owner-configured minimum threshold is fallback when fewer than 30 usable observed days exist.
  let targetStock = 0;
  if (usedFallback) {
    const demandTarget = Math.ceil(Math.max(0, medicine.avgDailyNetObserved) * (leadTimeDays + safetyDays));
    targetStock = Math.max(medicine.minThreshold, demandTarget);
  } else {
    targetStock = Math.ceil(Math.max(0, medicine.avgDailyNetObserved) * (leadTimeDays + safetyDays));
  }

  const rawNeed = Math.max(0, targetStock - sellableStock - inboundQty);
  // Round up to clean orderable lot of 10 strips when > 0, or exact pack unit
  const suggestedQty = rawNeed > 0 ? Math.ceil(rawNeed / 10) * 10 : 0;

  return {
    medicine,
    sellableStock,
    inboundQty,
    leadTimeDays,
    safetyDays,
    usedFallback,
    rawNeed,
    suggestedQty,
  };
}

export function escapeCSVCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  // FR-REP-03: escape formula-like values (=, +, -, @, tab, CR)
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function downloadCSV(filename: string, headers: string[], rows: (string | number | null | undefined)[][]): void {
  const csvLines = [
    headers.map(escapeCSVCell).join(','),
    ...rows.map((row) => row.map(escapeCSVCell).join(',')),
  ];
  const blob = new Blob([csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
