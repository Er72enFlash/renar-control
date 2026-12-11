// Reports: one İstanbul month of real numbers, the month before for comparison, and a 12-month trend.
// Every number is counted from D1; a source with no data gives null, never a made-up zero.
import { Hono } from 'hono';
import type { ReportMonth, ReportsResponse } from '../../shared/types';
import { istanbulToday } from '../../shared/clients';
import { moneySummary, sumBy, type PaymentLike } from '../../shared/payments';
import { now } from '../lib';

const app = new Hono<{ Bindings: Env }>();
const TR = 3 * 3_600_000; // İstanbul is UTC+3 all year

/** 'YYYY-MM' plus n months. */
export function addMonths(month: string, n: number) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** First and last+1 millisecond of an İstanbul month. */
export function monthRange(month: string): [number, number] {
  return [Date.parse(`${month}-01T00:00:00Z`) - TR, Date.parse(`${addMonths(month, 1)}-01T00:00:00Z`) - TR];
}

export function median(xs: number[]) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const i = s.length >> 1;
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
}

async function monthStats(db: D1Database, month: string): Promise<ReportMonth> {
  const [a, b] = monthRange(month);
  const like = `${month}%`;
  const [leads, sources, replies, calls, quotes, accepted, clients, started, done, money, posts, credits, failed, uptime] = await db.batch([
    db.prepare(`SELECT COALESCE(SUM(source != 'demo'), 0) AS leads, COALESCE(SUM(source = 'demo'), 0) AS demo FROM leads WHERE created_at >= ? AND created_at < ?`).bind(a, b),
    db.prepare(`SELECT source, COUNT(*) AS n FROM leads WHERE created_at >= ? AND created_at < ? GROUP BY source ORDER BY n DESC`).bind(a, b),
    db.prepare(`SELECT first_reply_at - created_at AS ms FROM leads WHERE source != 'demo' AND first_reply_at IS NOT NULL AND created_at >= ? AND created_at < ?`).bind(a, b),
    db.prepare(`SELECT COUNT(*) AS n FROM leads WHERE call_at >= ? AND call_at < ? AND stage != 'lost'`).bind(a, b),
    db.prepare(
      `SELECT COALESCE(SUM(sent_at >= ?1 AND sent_at < ?2), 0) AS sent,
              COALESCE(SUM(status = 'accepted' AND decided_at >= ?1 AND decided_at < ?2), 0) AS accepted,
              COALESCE(SUM(status = 'declined' AND decided_at >= ?1 AND decided_at < ?2), 0) AS declined
       FROM quotes`,
    ).bind(a, b),
    db.prepare(`SELECT total AS amount, currency FROM quotes WHERE status = 'accepted' AND decided_at >= ? AND decided_at < ?`).bind(a, b),
    db.prepare(`SELECT COUNT(*) AS n FROM clients WHERE created_at >= ? AND created_at < ?`).bind(a, b),
    db.prepare(`SELECT COUNT(*) AS n FROM projects WHERE start_date LIKE ?`).bind(like),
    db.prepare(`SELECT handed_over_at, due_date FROM projects WHERE handed_over_at >= ? AND handed_over_at < ?`).bind(a, b),
    db.prepare(`SELECT amount, currency FROM payments WHERE paid_date LIKE ?`).bind(like),
    db.prepare(`SELECT COUNT(*) AS n FROM posts WHERE stage = 'posted' AND posted_at >= ? AND posted_at < ?`).bind(a, b),
    db.prepare(`SELECT COUNT(*) AS days, COALESCE(SUM(centicredits), 0) AS cc FROM make_usage_daily WHERE date LIKE ?`).bind(like),
    db.prepare(`SELECT COUNT(*) AS n FROM scenario_runs WHERE status = 'error' AND started_at >= ? AND started_at < ?`).bind(a, b),
    db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(ok), 0) AS ok FROM site_checks WHERE at >= ? AND at < ?`).bind(a, b),
  ]);
  const one = <T,>(r: D1Result) => r.results[0] as T;
  const ms = (replies.results as Array<{ ms: number }>).map((r) => r.ms);
  const med = median(ms);
  const q = one<{ sent: number; accepted: number; declined: number }>(quotes);
  const handed = done.results as Array<{ handed_over_at: number; due_date: string | null }>;
  const paid = money.results as Array<{ amount: number; currency: string }>;
  const cr = one<{ days: number; cc: number }>(credits);
  const up = one<{ n: number; ok: number }>(uptime);
  const l = one<{ leads: number; demo: number }>(leads);
  return {
    month,
    leads: l.leads,
    demo: l.demo,
    sources: sources.results as ReportMonth['sources'],
    first_reply_hours: med == null ? null : med / 3_600_000,
    replied_n: ms.length,
    calls: one<{ n: number }>(calls).n,
    quotes_sent: q.sent,
    quotes_accepted: q.accepted,
    quotes_declined: q.declined,
    accepted_value: sumBy(accepted.results as Array<{ amount: number; currency: string }>),
    clients_new: one<{ n: number }>(clients).n,
    projects_started: one<{ n: number }>(started).n,
    projects_done: handed.length,
    projects_on_time: handed.filter((p) => !p.due_date || istanbulToday(p.handed_over_at) <= p.due_date).length,
    money_in: sumBy(paid),
    money_in_n: paid.length,
    posts: one<{ n: number }>(posts).n,
    make_credits: cr.days ? cr.cc / 100 : null,
    failed_runs: one<{ n: number }>(failed).n,
    uptime: up.n ? up.ok / up.n : null,
  };
}

/** Last 12 months up to `month`: leads (not demo), money in (TRY) and new clients. */
async function trend(db: D1Database, month: string) {
  const first = addMonths(month, -11);
  const [a] = monthRange(first);
  const [, b] = monthRange(month);
  const m = (col: string) => `strftime('%Y-%m', (${col} + ${TR}) / 1000, 'unixepoch')`;
  const [leads, money, clients] = await db.batch([
    db.prepare(`SELECT ${m('created_at')} AS month, COUNT(*) AS n FROM leads WHERE source != 'demo' AND created_at >= ? AND created_at < ? GROUP BY month`).bind(a, b),
    db.prepare(`SELECT substr(paid_date, 1, 7) AS month, SUM(amount) AS n FROM payments WHERE currency = 'TRY' AND paid_date >= ? AND paid_date < ? GROUP BY month`).bind(`${first}-01`, `${addMonths(month, 1)}-01`),
    db.prepare(`SELECT ${m('created_at')} AS month, COUNT(*) AS n FROM clients WHERE created_at >= ? AND created_at < ? GROUP BY month`).bind(a, b),
  ]);
  const map = (r: D1Result) => new Map((r.results as Array<{ month: string; n: number }>).map((x) => [x.month, x.n]));
  const L = map(leads), M = map(money), C = map(clients);
  return Array.from({ length: 12 }, (_, i) => {
    const k = addMonths(first, i);
    return { month: k, leads: L.get(k) ?? 0, money_in: Math.round((M.get(k) ?? 0) * 100) / 100, clients_new: C.get(k) ?? 0 };
  });
}

/** The earliest month anything was recorded, so the month picker does not go back into nothing. */
async function firstMonth(db: D1Database): Promise<string | null> {
  const r = await db
    .prepare(
      `SELECT MIN(t) AS t FROM (
         SELECT MIN(created_at) AS t FROM leads UNION ALL SELECT MIN(created_at) FROM clients UNION ALL SELECT MIN(created_at) FROM quotes
         UNION ALL SELECT MIN(created_at) FROM payments UNION ALL SELECT MIN(posted_at) FROM posts WHERE stage = 'posted'
       )`,
    )
    .first<{ t: number | null }>();
  return r?.t ? istanbulToday(r.t).slice(0, 7) : null;
}

app.get('/', async (c) => {
  const db = c.env.DB;
  const t = now();
  const current = istanbulToday(t).slice(0, 7);
  const asked = c.req.query('month');
  const month = asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked <= current ? asked : current;
  const [m, prev, tr, first, open] = await Promise.all([
    monthStats(db, month),
    monthStats(db, addMonths(month, -1)),
    trend(db, month),
    firstMonth(db),
    db.prepare('SELECT amount, currency, due_date, paid_date FROM payments WHERE paid_date IS NULL').all<PaymentLike>(),
  ]);
  const s = moneySummary(open.results, istanbulToday(t));
  return c.json<ReportsResponse>({ month: m, prev, trend: tr, owed: s.owed, late: s.late, first_month: first });
});

export default app;
