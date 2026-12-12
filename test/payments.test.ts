import { describe, expect, it } from 'vitest';
import { daysLate, moneySummary, needsAction, payState, splitPlan, sumBy } from '../src/shared/payments';
import { addMonths, median, monthRange } from '../src/worker/routes/reports';
import { DEFAULT_REPLIES, REPLY_SEED_VERSION, fillReply } from '../src/shared/replies';

const today = '2026-12-11';
const t = Date.parse('2026-12-11T09:00:00Z');
const DAY = 86_400_000;

describe('payment state', () => {
  it('reads paid, late, today, soon, later and no date', () => {
    expect(payState({ due_date: '2026-12-01', paid_date: '2026-12-02' }, today)).toBe('paid');
    expect(payState({ due_date: '2026-12-10', paid_date: null }, today)).toBe('late');
    expect(payState({ due_date: today, paid_date: null }, today)).toBe('today');
    expect(payState({ due_date: '2026-12-18', paid_date: null }, today)).toBe('soon');
    expect(payState({ due_date: '2026-12-19', paid_date: null }, today)).toBe('later');
    expect(payState({ due_date: null, paid_date: null }, today)).toBe('nodate');
  });

  it('counts days late across a month end', () => {
    expect(daysLate('2026-11-29', today)).toBe(12);
    expect(daysLate(today, today)).toBe(0);
    expect(daysLate(null, today)).toBe(0);
  });

  it('puts a late payment on Today until it is reminded, then again 3 days later', () => {
    const p = { amount: 100, currency: 'TRY', due_date: '2026-12-05', paid_date: null as string | null, reminded_at: null as number | null };
    expect(needsAction(p, today, t)).toBe(true);
    expect(needsAction({ ...p, reminded_at: t - DAY }, today, t)).toBe(false);
    expect(needsAction({ ...p, reminded_at: t - 3 * DAY }, today, t)).toBe(true);
    expect(needsAction({ ...p, paid_date: today }, today, t)).toBe(false);
    expect(needsAction({ ...p, due_date: today, reminded_at: t }, today, t)).toBe(true); // due today always shows
    expect(needsAction({ ...p, due_date: '2026-12-12' }, today, t)).toBe(false);
  });
});

describe('payment plan', () => {
  it('splits so the parts add up to the total', () => {
    expect(splitPlan(45000, 50)).toEqual({ deposit: 22500, rest: 22500 });
    expect(splitPlan(10000.01, 30)).toEqual({ deposit: 3000, rest: 7000.01 });
    expect(splitPlan(9000, 100)).toEqual({ deposit: 9000, rest: 0 });
    expect(splitPlan(9000, 0)).toEqual({ deposit: 0, rest: 9000 });
  });
});

describe('money summary', () => {
  it('sums per currency with TRY first, and only this month for money in', () => {
    const rows = [
      { amount: 1000, currency: 'TRY', due_date: '2026-12-01', paid_date: '2026-12-03' },
      { amount: 500, currency: 'TRY', due_date: '2026-11-01', paid_date: '2026-11-03' },
      { amount: 200, currency: 'EUR', due_date: '2026-12-09', paid_date: null },
      { amount: 300, currency: 'TRY', due_date: '2026-12-20', paid_date: null },
    ];
    const s = moneySummary(rows, today);
    expect(s.in_month).toEqual([['TRY', 1000]]);
    expect(s.owed).toEqual([['TRY', 300], ['EUR', 200]]);
    expect(s.late).toEqual([['EUR', 200]]);
    expect(s.late_n).toBe(1);
    expect(sumBy([])).toEqual([]);
  });
});

describe('report months', () => {
  it('steps months across a year', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-12', -11)).toBe('2026-01');
  });

  it('uses İstanbul midnight for month edges', () => {
    const [a, b] = monthRange('2026-12');
    expect(new Date(a).toISOString()).toBe('2026-11-30T21:00:00.000Z');
    expect(new Date(b).toISOString()).toBe('2026-12-31T21:00:00.000Z');
  });

  it('takes the median of even and odd lists', () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe('payment reminder text', () => {
  it('is a new seed version so existing databases get it', () => {
    expect(REPLY_SEED_VERSION).toBeGreaterThanOrEqual(3);
    expect(DEFAULT_REPLIES.filter((r) => r.key === 'payment').map((r) => r.language).sort()).toEqual(['en', 'tr']);
  });

  it('fills amount and date, and drops the date line when there is none', () => {
    const tpl = DEFAULT_REPLIES.find((r) => r.key === 'payment' && r.language === 'tr')!;
    const v = { name: 'ayşe yılmaz', company: 'Yılmaz Dişçilik', language: 'tr' as const };
    const out = fillReply(tpl.body, v, { payment_label: 'Kapora', amount: '₺22.500', due_date: '5 Aralık 2026' });
    expect(out).toContain('Merhaba Ayşe,');
    expect(out).toContain('Kapora, ₺22.500');
    expect(out).toContain('Son ödeme tarihi: 5 Aralık 2026');
    const noDate = fillReply(tpl.body, v, { payment_label: 'Kapora', amount: '₺22.500', due_date: '' });
    expect(noDate).not.toContain('Son ödeme tarihi');
    expect(noDate).not.toContain('{');
  });
});
