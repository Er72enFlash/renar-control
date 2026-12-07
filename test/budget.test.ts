import { describe, expect, it } from 'vitest';
import { computeBudget } from '../src/worker/routes/automations';
import { isRun, runStatus } from '../src/worker/make';
import type { Connection, UsageDay } from '../src/shared/types';

const DAY = 86_400_000;
const T = Date.parse('2026-12-07T12:00:00Z');

function conn(meta: Record<string, unknown> | null): Connection {
  return { id: 'make', status: 'ok', last_sync_at: T, last_ok_at: T, last_error: null, meta };
}
function days(n: number, credits: number, end = T): UsageDay[] {
  return Array.from({ length: n }, (_, i) => ({
    date: new Date(end - (i + 1) * DAY).toISOString().slice(0, 10),
    operations: credits,
    centicredits: credits * 100,
  }));
}

describe('runStatus', () => {
  it('maps Make status codes', () => {
    expect(runStatus(1)).toBe('success');
    expect(runStatus(2)).toBe('warning');
    expect(runStatus(3)).toBe('error');
  });
});

describe('isRun', () => {
  it('accepts finished executions and rejects change events', () => {
    expect(isRun({ status: 1, eventType: 'EXECUTION_END' } as never)).toBe(true);
    expect(isRun({ status: 3, operations: 4 } as never)).toBe(true);
    expect(isRun({ type: 'modify' } as never)).toBe(false);
    expect(isRun({ type: 'stop', eventType: 'EXECUTION_END' } as never)).toBe(false);
  });
});

describe('computeBudget', () => {
  const meta = { plan: 'Core', limit: 10_000, used: 800, last_reset_at: T - 20 * DAY, next_reset_at: T + 10 * DAY };

  it('averages over calendar days, counting empty days as zero', () => {
    // only 2 of the last 7 days had use: 70 credits total -> 10/day, not 35/day
    const usage = [...days(1, 35), { date: new Date(T - 5 * DAY).toISOString().slice(0, 10), operations: 35, centicredits: 3500 }];
    const b = computeBudget(conn(meta), usage, null, T);
    expect(b.daily_avg_7d).toBeCloseTo(10);
    expect(b.projected_end).toBeCloseTo(900);
    expect(b.runs_out_at).toBeNull();
  });

  it('does not reach back before the cycle start', () => {
    const fresh = { ...meta, last_reset_at: T - 3 * DAY, used: 300 };
    const b = computeBudget(conn(fresh), days(7, 100), null, T);
    expect(b.daily_avg_7d).toBeCloseTo(100); // 3 days of 100, not 7
  });

  it('forecasts the run-out date when the pace exceeds the limit', () => {
    const b = computeBudget(conn({ ...meta, used: 9_000 }), days(7, 200), null, T);
    expect(b.projected_end).toBeCloseTo(11_000);
    expect(b.runs_out_at).toBe(T + 5 * DAY);
  });

  it('says it has run out when used >= limit', () => {
    const b = computeBudget(conn({ ...meta, used: 10_000 }), days(7, 1), null, T);
    expect(b.runs_out_at).toBe(T);
  });

  it('prefers the manual limit override', () => {
    const b = computeBudget(conn(meta), days(7, 100), 1_500, T);
    expect(b.limit).toBe(1_500);
    expect(b.override_limit).toBe(1_500);
    expect(b.runs_out_at).toBe(T + 7 * DAY);
  });

  it('is honest when Make is not connected', () => {
    const b = computeBudget(conn(null), [], null, T);
    expect(b).toMatchObject({ limit: null, used: null, projected_end: null, runs_out_at: null });
  });
});
