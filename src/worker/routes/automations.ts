import { Hono } from 'hono';
import { z } from 'zod';
import type { AutomationsResponse, Budget, Connection, RunRow, ScenarioDetailResponse, ScenarioRow, UsageDay } from '../../shared/types';
import { getSetting, logActivity, now } from '../lib';
import { makeScenarioUrl, syncMake, toggleScenario, MakeError } from '../make';
import { readJson } from '../http';

const DAY = 86_400_000;

export async function loadConnection(db: D1Database, id: string): Promise<Connection> {
  const r = await db.prepare('SELECT * FROM connections WHERE id = ?').bind(id).first<Omit<Connection, 'meta'> & { meta: string | null }>();
  if (!r) return { id, status: 'not_connected', last_sync_at: null, last_ok_at: null, last_error: null, meta: null };
  return { ...r, meta: r.meta ? JSON.parse(r.meta) : null };
}

function scenarioQuery(where = '') {
  return `
    SELECT s.id, s.name, s.is_active, s.is_invalid, s.scheduling, s.dlq_count, s.last_edit_at, s.description, s.runbook, s.watched,
      (SELECT started_at FROM scenario_runs r WHERE r.scenario_id = s.id ORDER BY started_at DESC LIMIT 1) AS last_run_at,
      (SELECT status FROM scenario_runs r WHERE r.scenario_id = s.id ORDER BY started_at DESC LIMIT 1) AS last_run_status,
      COALESCE(SUM(CASE WHEN r.started_at >= ?1 THEN 1 END), 0) AS runs_24h,
      COALESCE(SUM(CASE WHEN r.started_at >= ?1 AND r.status = 'error' THEN 1 END), 0) AS fails_24h,
      COALESCE(SUM(CASE WHEN r.started_at >= ?2 THEN 1 END), 0) AS runs_7d,
      COALESCE(SUM(CASE WHEN r.started_at >= ?2 AND r.status = 'error' THEN 1 END), 0) AS fails_7d,
      COALESCE(SUM(CASE WHEN r.started_at >= ?3 THEN r.centicredits END), 0) / 100.0 AS ops_cycle
    FROM scenarios s
    LEFT JOIN scenario_runs r ON r.scenario_id = s.id AND r.started_at >= MIN(?2, ?3)
    WHERE s.deleted = 0 ${where}
    GROUP BY s.id
    ORDER BY s.is_active DESC, last_run_at DESC NULLS LAST, s.name`;
}

export function computeBudget(conn: Connection, usage: UsageDay[], overrideLimit: number | null, t = now()): Budget {
  const m = (conn.meta ?? {}) as { plan?: string; limit?: number; used?: number; last_reset_at?: number; next_reset_at?: number };
  const limit = overrideLimit ?? m.limit ?? null;
  const used = m.used ?? null;
  // Average over the last 7 full calendar days (days with no use count as 0), not before the cycle began.
  const today = new Date(t).toISOString().slice(0, 10);
  const from = new Date(Math.max(t - 7 * DAY, m.last_reset_at ?? t - 7 * DAY)).toISOString().slice(0, 10);
  const days = Math.round((Date.parse(today) - Date.parse(from)) / DAY);
  const sum = usage.filter((u) => u.date >= from && u.date < today).reduce((s, u) => s + u.centicredits / 100, 0);
  const dailyAvg = days >= 1 ? sum / days : null;
  let projected: number | null = null;
  let runsOut: number | null = null;
  if (used != null && dailyAvg != null && m.next_reset_at) {
    const daysLeft = Math.max(0, (m.next_reset_at - t) / DAY);
    projected = used + dailyAvg * daysLeft;
    if (limit && dailyAvg > 0 && projected > limit) runsOut = t + ((limit - used) / dailyAvg) * DAY;
    if (limit && used >= limit) runsOut = t;
  }
  return {
    plan: m.plan ?? null,
    limit,
    used,
    last_reset_at: m.last_reset_at ?? null,
    next_reset_at: m.next_reset_at ?? null,
    daily_avg_7d: dailyAvg,
    projected_end: projected,
    runs_out_at: runsOut,
    override_limit: overrideLimit,
  };
}

const app = new Hono<{ Bindings: Env }>();

app.get('/', async (c) => {
  const db = c.env.DB;
  const t = now();
  const conn = await loadConnection(db, 'make');
  const cycleStart = (conn.meta as { last_reset_at?: number } | null)?.last_reset_at ?? t - 30 * DAY;
  const [scen, usage, errors, override, recentRows] = await Promise.all([
    db.prepare(scenarioQuery()).bind(t - DAY, t - 7 * DAY, cycleStart).all<ScenarioRow>(),
    db.prepare('SELECT date, operations, centicredits FROM make_usage_daily WHERE date >= ? ORDER BY date').bind(new Date(t - 31 * DAY).toISOString().slice(0, 10)).all<UsageDay>(),
    db
      .prepare(
        `SELECT r.id, r.scenario_id, s.name AS scenario_name, r.started_at, r.duration_ms, r.status, r.operations, r.centicredits, r.error_name, r.error_message
         FROM scenario_runs r JOIN scenarios s ON s.id = r.scenario_id
         WHERE r.status = 'error' AND r.started_at >= ? ORDER BY r.started_at DESC LIMIT 50`,
      )
      .bind(t - 30 * DAY)
      .all<RunRow>(),
    getSetting<number | null>(db, 'make_ops_limit'),
    db
      .prepare(
        `SELECT scenario_id, id, status, started_at FROM (
           SELECT scenario_id, id, status, started_at, ROW_NUMBER() OVER (PARTITION BY scenario_id ORDER BY started_at DESC) AS rn
           FROM scenario_runs WHERE started_at >= ?) WHERE rn <= 30 ORDER BY scenario_id, started_at DESC`,
      )
      .bind(t - 30 * DAY)
      .all<{ scenario_id: number; id: string; status: RunRow['status']; started_at: number }>(),
  ]);
  // Fallback when Make's daily usage is missing: sum the synced runs per İstanbul day.
  let usageDays = usage.results;
  if (!usageDays.some((u) => Date.parse(u.date) >= cycleStart - DAY)) {
    const fromRuns = await db
      .prepare(
        `SELECT date(started_at / 1000, 'unixepoch', '+3 hours') AS date, SUM(operations) AS operations, SUM(centicredits) AS centicredits
         FROM scenario_runs WHERE started_at >= ? GROUP BY 1 ORDER BY 1`,
      )
      .bind(t - 31 * DAY)
      .all<UsageDay>();
    usageDays = fromRuns.results;
  }
  const recent: AutomationsResponse['recent'] = {};
  for (const r of recentRows.results) (recent[r.scenario_id] ??= []).push({ id: r.id, status: r.status, started_at: r.started_at });
  const body: AutomationsResponse = {
    recent,
    connection: conn,
    scenarios: scen.results,
    usage: usageDays,
    errors: errors.results,
    budget: computeBudget(conn, usageDays, override ?? null, t),
  };
  return c.json(body);
});

app.post('/sync', async (c) => {
  const conn = await loadConnection(c.env.DB, 'make');
  if (conn.last_sync_at && now() - conn.last_sync_at < 20_000) return c.json({ ok: true, skipped: true });
  const res = await syncMake(c.env, c.env.DB);
  return c.json(res, res.ok || res.error === 'not_connected' ? 200 : 502);
});

app.get('/:id{[0-9]+}', async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param('id'));
  const t = now();
  const conn = await loadConnection(db, 'make');
  const cycleStart = (conn.meta as { last_reset_at?: number } | null)?.last_reset_at ?? t - 30 * DAY;
  const scenario = await db.prepare(scenarioQuery('AND s.id = ?4')).bind(t - DAY, t - 7 * DAY, cycleStart, id).first<ScenarioRow>();
  if (!scenario) return c.json({ error: 'not_found' }, 404);
  const [runs, events] = await Promise.all([
    db.prepare('SELECT id, scenario_id, started_at, duration_ms, status, operations, centicredits, error_name, error_message FROM scenario_runs WHERE scenario_id = ? ORDER BY started_at DESC LIMIT 200').bind(id).all<RunRow>(),
    db.prepare('SELECT * FROM scenario_events WHERE scenario_id = ? ORDER BY at DESC LIMIT 50').bind(id).all(),
  ]);
  const body: ScenarioDetailResponse = {
    scenario,
    runs: runs.results,
    events: events.results as unknown as ScenarioDetailResponse['events'],
    make_url: makeScenarioUrl(c.env, id),
  };
  return c.json(body);
});

const patchSchema = z.object({ runbook: z.string().max(20_000).nullable().optional(), watched: z.boolean().optional() });

app.patch('/:id{[0-9]+}', async (c) => {
  const id = Number(c.req.param('id'));
  const body = patchSchema.parse(await readJson(c.req.raw));
  const db = c.env.DB;
  if (body.runbook !== undefined) {
    await db.prepare('UPDATE scenarios SET runbook = ? WHERE id = ?').bind(body.runbook?.trim() || null, id).run();
    await logActivity(db, { actor: 'eren', kind: 'scenario.runbook', entity_type: 'scenario', entity_id: String(id), summary: 'Runbook updated' });
  }
  if (body.watched !== undefined) await db.prepare('UPDATE scenarios SET watched = ? WHERE id = ?').bind(body.watched ? 1 : 0, id).run();
  return c.json({ ok: true });
});

const toggleSchema = z.object({ on: z.boolean() });

app.post('/:id{[0-9]+}/toggle', async (c) => {
  const id = Number(c.req.param('id'));
  const { on } = toggleSchema.parse(await readJson(c.req.raw));
  try {
    const active = await toggleScenario(c.env, c.env.DB, id, on);
    return c.json({ ok: true, is_active: active });
  } catch (e) {
    const status = e instanceof MakeError && e.status === 403 ? 403 : 502;
    return c.json({ error: (e as Error).message }, status);
  }
});

export default app;
