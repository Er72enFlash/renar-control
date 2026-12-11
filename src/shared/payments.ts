// Payments (ödemeler): what each client owes, when it is due, and whether it came in.
// Dates are İstanbul days as YYYY-MM-DD, so "late" means the due day has passed in İstanbul.
import { addDays } from './clients';

/** A late payment shows on Today again this many days after a reminder. */
export const REMIND_EVERY_DAYS = 3;
const DAY = 86_400_000;

export type PayState = 'paid' | 'late' | 'today' | 'soon' | 'later' | 'nodate';

export interface PaymentLike {
  amount: number;
  currency: string;
  due_date: string | null;
  paid_date: string | null;
  reminded_at?: number | null;
}

/** paid · late (due day passed) · today · soon (within 7 days) · later · nodate. */
export function payState(p: Pick<PaymentLike, 'due_date' | 'paid_date'>, today: string): PayState {
  if (p.paid_date) return 'paid';
  if (!p.due_date) return 'nodate';
  if (p.due_date < today) return 'late';
  if (p.due_date === today) return 'today';
  if (p.due_date <= addDays(today, 7)) return 'soon';
  return 'later';
}

/** Whole days late (0 when not late). */
export function daysLate(due: string | null, today: string) {
  if (!due || due >= today) return 0;
  return Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${due}T12:00:00Z`)) / DAY);
}

/** Should it be on Today? Due today, or late and not reminded in the last few days. */
export function needsAction(p: PaymentLike, today: string, t: number) {
  const s = payState(p, today);
  if (s === 'today') return true;
  if (s !== 'late') return false;
  return !p.reminded_at || t - p.reminded_at >= REMIND_EVERY_DAYS * DAY;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Split a total into a deposit and the rest. pct 100 = all at once; 0 = all at the end. */
export function splitPlan(total: number, depositPct: number): { deposit: number; rest: number } {
  const pct = Math.min(100, Math.max(0, depositPct));
  const deposit = r2((total * pct) / 100);
  return { deposit, rest: r2(total - deposit) };
}

export const PLAN_LABELS: Record<'tr' | 'en', { deposit: string; rest: string; full: string }> = {
  tr: { deposit: 'Kapora', rest: 'Kalan ödeme', full: 'Proje ödemesi' },
  en: { deposit: 'Deposit', rest: 'Final payment', full: 'Project payment' },
};

/** Sums per currency, TRY first. */
export function sumBy(rows: Array<Pick<PaymentLike, 'amount' | 'currency'>>): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.currency, r2((m.get(r.currency) ?? 0) + r.amount));
  return [...m.entries()].sort(([a], [b]) => (a === 'TRY' ? -1 : b === 'TRY' ? 1 : a.localeCompare(b)));
}

export interface MoneySummary {
  in_month: Array<[string, number]>; // paid this İstanbul month
  owed: Array<[string, number]>;     // not paid yet
  late: Array<[string, number]>;     // not paid and past due
  late_n: number;
  owed_n: number;
  in_n: number;
}

export function moneySummary(rows: PaymentLike[], today: string): MoneySummary {
  const month = today.slice(0, 7);
  const paid = rows.filter((r) => r.paid_date && r.paid_date.startsWith(month));
  const open = rows.filter((r) => !r.paid_date);
  const late = open.filter((r) => r.due_date && r.due_date < today);
  return { in_month: sumBy(paid), owed: sumBy(open), late: sumBy(late), late_n: late.length, owed_n: open.length, in_n: paid.length };
}
