import { env } from '../config/env.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Current calendar date (YYYY-MM-DD) in the store's timezone; REFERENCE_DATE overrides for demo/tests. */
export function storeToday(timezone = 'Asia/Kolkata'): string {
  if (env.REFERENCE_DATE) return env.REFERENCE_DATE;
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
}

export function daysUntil(isoDate: string, today: string): number {
  return Math.round((Date.parse(`${isoDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
}

export const addDays = (isoDate: string, days: number) =>
  new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Parses YYYY-MM-DD or MM/YYYY (MM-YYYY) expiry input per store interpretation (BR-010). */
export function parseExpiry(
  raw: string,
  interpretation: 'END_OF_MONTH' | 'FIRST_OF_MONTH'
): { isoDate: string; label: string } | null {
  const value = raw.trim();
  if (isValidIsoDate(value)) {
    const [y, m, d] = value.split('-');
    return { isoDate: value, label: `${d} ${MONTHS[Number(m) - 1]} ${y}` };
  }
  const match = value.match(/^(\d{2})[/-](\d{4})$/);
  if (!match) return null;
  const month = Number(match[1]);
  const year = Number(match[2]);
  if (month < 1 || month > 12) return null;
  const day = interpretation === 'FIRST_OF_MONTH' ? 1 : new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    isoDate: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    label: `${match[1]}/${match[2]}`,
  };
}

export const monthKeyOf = (iso: string) => iso.slice(0, 7);
export const monthLabel = (monthKey: string) => `${MONTHS[Number(monthKey.slice(5, 7)) - 1]} ${monthKey.slice(0, 4)}`;
export const daysInMonth = (monthKey: string) =>
  new Date(Date.UTC(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)), 0)).getUTCDate();
