// The Today page: lead health and what needs Eren now.
import { Hono } from 'hono';
import type { TodayResponse } from '../../shared/types';
import { now } from '../lib';
import { addDays, istanbulToday } from '../../shared/clients';
import { siteStatus } from './website';
import { loadNudges } from '../followups';
import { paymentsDue } from './payments';
import { openMail } from './inbox';
import type { Analytics, Instagram } from '../../shared/types';

const DAY = 86_400_000;
const TR_OFFSET = 3 * 3_600_000; // İstanbul is UTC+3 all year

/** End of the current İstanbul day, in ms. */
export function endOfIstanbulDay(t: number) {
  return Math.floor((t + TR_OFFSET) / DAY) * DAY + DAY - TR_OFFSET;
}

const app = new Hono<{ Bindings: Env }>();

export async function todayData(db: D1Database, t = now()): Promise<Omit<TodayResponse, 'site' | 'visitors' | 'content'>> {
  const eod = endOfIstanbulDay(t);
  const [counts, replies, waiting, calls, followups, due, open] = await db.batch([
    db.prepare(
      `SELECT COALESCE(SUM(created_at >= ?1), 0) AS n7, COALESCE(SUM(created_at >= ?1 AND source = 'demo'), 0) AS d7, COALESCE(SUM(created_at < ?1), 0) AS p7
       FROM leads WHERE created_at >= ?2`,
    ).bind(t - 7 * DAY, t - 14 * DAY),
    db.prepare(`SELECT first_reply_at - created_at AS ms FROM leads WHERE source != 'demo' AND first_reply_at IS NOT NULL AND created_at >= ? ORDER BY ms`).bind(t - 30 * DAY),
    // Enquiries still waiting for a first reply; demo signups only while fresh (3 days).
    db.prepare(
      `SELECT id, name, source, sector, demo, created_at, company, language, phone, email, stage, call_at, first_reply_at FROM leads
       WHERE stage = 'new' AND first_reply_at IS NULL AND (source != 'demo' OR created_at >= ?)
       ORDER BY created_at LIMIT 30`,
    ).bind(t - 3 * DAY),
    db.prepare(`SELECT id, name, call_at FROM leads WHERE call_at BETWEEN ? AND ? AND stage != 'lost' ORDER BY call_at LIMIT 20`).bind(t - 2 * 3_600_000, t + 7 * DAY),
    db.prepare(
      `SELECT id, name, next_step, next_step_at, stage FROM leads
       WHERE next_step_at IS NOT NULL AND next_step_at <= ? AND stage IN ('new', 'contacted', 'call', 'proposal')
       ORDER BY next_step_at LIMIT 30`,
    ).bind(eod),
    db.prepare(
      `SELECT p.id, p.name, c.name AS client_name, p.due_date, p.status FROM projects p JOIN clients c ON c.id = p.client_id
       WHERE p.status IN ('onboarding', 'in_progress', 'review') AND p.due_date IS NOT NULL AND p.due_date <= ? ORDER BY p.due_date LIMIT 20`,
    ).bind(addDays(istanbulToday(t), 3)),
    db.prepare(`SELECT COUNT(*) AS n FROM projects WHERE status IN ('onboarding', 'in_progress', 'review')`),
  ]);
  const [nudges, payments, mail, inboxOpen] = await Promise.all([
    loadNudges(db, t),
    paymentsDue(db, t),
    openMail(db, 20),
    db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE status = 'open' AND auto = 0").first<{ n: number }>(),
  ]);
  const cnt = counts.results[0] as { n7: number; d7: number; p7: number };
  const ms = (replies.results as Array<{ ms: number }>).map((r) => r.ms);
  const median = ms.length ? (ms.length % 2 ? ms[(ms.length - 1) / 2] : (ms[ms.length / 2 - 1] + ms[ms.length / 2]) / 2) : null;
  return {
    leads_7d: cnt.n7,
    demo_7d: cnt.d7,
    leads_prev_7d: cnt.p7,
    first_reply_hours: median == null ? null : median / 3_600_000,
    replied_n: ms.length,
    waiting: waiting.results as TodayResponse['waiting'],
    calls: calls.results as TodayResponse['calls'],
    followups: followups.results as TodayResponse['followups'],
    nudges,
    projects_due: due.results as TodayResponse['projects_due'],
    projects_open: (open.results[0] as { n: number }).n,
    payments,
    mail,
    inbox_open: inboxOpen?.n ?? 0,
  };
}

/** Posting rhythm: one post every 2 days. Null until there is anything to go by. */
export async function contentRhythm(db: D1Database, t = now()): Promise<TodayResponse['content']> {
  const [posted, ig, planned, any] = await db.batch([
    db.prepare("SELECT MAX(posted_at) AS at FROM posts WHERE stage = 'posted'"),
    db.prepare("SELECT value FROM cache WHERE key = 'instagram' AND EXISTS (SELECT 1 FROM connections WHERE id = 'instagram' AND status = 'ok')"),
    db.prepare("SELECT COUNT(*) AS n FROM posts WHERE stage IN ('qa_passed', 'scheduled') AND planned_date IS NOT NULL AND planned_date <= ?").bind(addDays(istanbulToday(t), 1)),
    db.prepare('SELECT COUNT(*) AS n FROM posts'),
  ]);
  const igRow = ig.results[0] as { value: string } | undefined;
  const igLast = igRow ? Math.max(0, ...(JSON.parse(igRow.value) as Instagram).media.map((m) => m.at)) || null : null;
  const ownLast = (posted.results[0] as { at: number | null }).at;
  const last = Math.max(ownLast ?? 0, igLast ?? 0) || null;
  if (!last && !(any.results[0] as { n: number }).n && !igRow) return null;
  const next = last ? addDays(istanbulToday(last), 2) : istanbulToday(t);
  return { last_at: last, next, planned: (planned.results[0] as { n: number }).n > 0 };
}

app.get('/', async (c) => {
  const db = c.env.DB;
  const t = now();
  const [base, site, cache, conn, content] = await Promise.all([
    todayData(db, t),
    siteStatus(db, t),
    db.prepare("SELECT value FROM cache WHERE key = 'analytics'").first<{ value: string }>(),
    db.prepare("SELECT status FROM connections WHERE id = 'cf_analytics'").first<{ status: string }>(),
    contentRhythm(db, t),
  ]);
  const down = site.filter((s) => s.ok === false);
  let visitors: TodayResponse['visitors'] = null;
  if (cache && conn?.status === 'ok') {
    const a = JSON.parse(cache.value) as Analytics;
    const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    const sum = (from: number, to: number) => a.days.filter((d) => d.date >= iso(t - from * DAY) && d.date <= iso(t - to * DAY)).reduce((n, d) => n + d.visits, 0);
    visitors = { last_7d: sum(6, 0), prev_7d: sum(13, 7) };
  }
  return c.json<TodayResponse>({
    ...base,
    site: site.some((s) => s.checked_at)
      ? { ok: down.length === 0, down: down.map((s) => s.url), checked_at: Math.max(...site.map((s) => s.checked_at ?? 0)), uptime_7d: site[0]?.uptime_7d ?? null }
      : null,
    visitors,
    content,
  });
});

export default app;
