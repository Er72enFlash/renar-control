import { describe, expect, it, vi } from 'vitest';

const fired: Array<{ rule: string; key: string; msg: string }> = [];
vi.mock('../src/worker/alerts', () => ({
  esc: (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;'),
  fireAlert: async (_env: unknown, _db: unknown, rule: string, key: string, msg: string) => {
    fired.push({ rule, key, msg });
    return true;
  },
}));
const { checkWaiting } = await import('../src/worker/followups');

/** A tiny stand-in for D1: the rule row, then the waiting leads (checked against the bound times). */
function fakeDb(rule: { enabled: number; threshold: number | null }, leads: Array<{ id: string; name: string; sector: string | null; created_at: number }>) {
  const binds: unknown[][] = [];
  return {
    binds,
    db: {
      prepare: (sql: string) => {
        const stmt = {
          args: [] as unknown[],
          bind: (...a: unknown[]) => { stmt.args = a; binds.push(a); return stmt; },
          first: async () => (sql.includes('alert_rules') ? rule : null),
          all: async () => {
            const [maxCreated, minCreated] = stmt.args as number[];
            return { results: leads.filter((l) => l.created_at <= maxCreated && l.created_at >= minCreated) };
          },
        };
        return stmt;
      },
    } as unknown as D1Database,
  };
}

const H = 3_600_000;
const NOON = Date.UTC(2026, 11, 11, 9, 0); // 12:00 İstanbul
const NIGHT = Date.UTC(2026, 11, 11, 20, 0); // 23:00 İstanbul
const leads = [
  { id: 'a', name: 'Zeynep', sector: 'Güzellik salonu', created_at: NOON - 5 * H },
  { id: 'b', name: 'Too new', sector: null, created_at: NOON - 2 * H },
  { id: 'c', name: 'Too old', sector: null, created_at: NOON - 3 * 24 * H },
];

describe('lead waiting alert', () => {
  it('emails once per lead that waited past the threshold, with a link to the reply box', async () => {
    fired.length = 0;
    const { db } = fakeDb({ enabled: 1, threshold: 4 }, leads);
    expect(await checkWaiting({} as Env, db, 'https://control.renarstudio.com', NOON)).toBe(1);
    expect(fired).toHaveLength(1);
    expect(fired[0].rule).toBe('lead_waiting');
    expect(fired[0].key).toBe('lead_waiting:a');
    expect(fired[0].msg).toContain('Still waiting for a reply · 5 h');
    expect(fired[0].msg).toContain('https://control.renarstudio.com/leads/a#reply');
  });
  it('uses the hours set in Settings', async () => {
    fired.length = 0;
    const { db } = fakeDb({ enabled: 1, threshold: 8 }, leads);
    expect(await checkWaiting({} as Env, db, 'x', NOON)).toBe(0);
  });
  it('stays quiet at night and when switched off', async () => {
    fired.length = 0;
    expect(await checkWaiting({} as Env, fakeDb({ enabled: 1, threshold: 4 }, leads).db, 'x', NIGHT)).toBe(0);
    expect(await checkWaiting({} as Env, fakeDb({ enabled: 0, threshold: 4 }, leads).db, 'x', NOON)).toBe(0);
    expect(fired).toHaveLength(0);
  });
});
