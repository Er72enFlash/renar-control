// Make API: read scenarios, runs and usage. Reading never costs Make operations.
import { fireAlert, esc } from './telegram';
import { log, logActivity, now, secret, setConnection, truncate } from './lib';

const PAGE = 50;

/** MAKE_API_BASE exists only in local .dev.vars (to replay recorded responses). */
export function makeBase(env: Env) {
  const local = secret(env, 'MAKE_API_BASE');
  return local && local.startsWith('http://127.0.0.1') ? local : `https://${env.MAKE_ZONE}`;
}

export function makeUiBase(env: Env) {
  return `https://${env.MAKE_ZONE}`;
}

export function makeScenarioUrl(env: Env, scenarioId: number) {
  return `${makeUiBase(env)}/${env.MAKE_TEAM_ID}/scenarios/${scenarioId}/edit`;
}

export function makeRunUrl(env: Env, scenarioId: number, runId: string) {
  return `${makeUiBase(env)}/${env.MAKE_TEAM_ID}/scenarios/${scenarioId}/logs/${runId}`;
}

export class MakeError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function makeApi<T>(env: Env, path: string, init: RequestInit = {}): Promise<T> {
  const token = secret(env, 'MAKE_API_TOKEN');
  if (!token) throw new MakeError('MAKE_API_TOKEN is not set', 0);
  const res = await fetch(`${makeBase(env)}/api/v2${path}`, {
    ...init,
    headers: { Authorization: `Token ${token}`, Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (!res.ok) {
    let detail = '';
    try {
      const body = (await res.json()) as { message?: string; detail?: string };
      detail = body.detail ?? body.message ?? '';
    } catch {
      /* not JSON */
    }
    throw new MakeError(`Make ${res.status}${detail ? `: ${detail}` : ''}`, res.status);
  }
  return (await res.json()) as T;
}

// ---------- API shapes (only the fields we use) ----------

interface MakeScenario {
  id: number;
  name: string;
  isActive: boolean;
  isinvalid?: boolean;
  isPaused?: boolean;
  scheduling?: { type?: string };
  hookId?: number | null;
  dlqCount?: number;
  lastEdit?: string;
  created?: string;
  description?: string;
}

export interface MakeLog {
  imtId?: string;
  id?: string;
  type?: string;
  eventType?: string;
  status?: number;
  timestamp: string;
  duration?: number;
  operations?: number;
  centicredits?: number;
  transfer?: number;
  error?: { name?: string; message?: string };
  detail?: { reason?: string; author?: { name?: string } };
  authorName?: string | null;
}

interface MakeOrg {
  productName?: string;
  serviceName?: string;
  license?: { operations?: number };
  lastReset?: string;
  nextReset?: string;
  operations?: string;
  centicreditsConsumed?: string;
  unusedCenticredits?: string;
}

const ts = (s?: string | null) => (s ? Date.parse(s) : null);

export function isRun(l: MakeLog): boolean {
  return typeof l.status === 'number' && (l.eventType === 'EXECUTION_END' || typeof l.operations === 'number');
}

export function runStatus(code: number): 'success' | 'warning' | 'error' {
  return code === 3 ? 'error' : code === 2 ? 'warning' : 'success';
}

/** Find the first array of objects in a response like {data:[…]} or {usage:[…]}. */
function firstArray(o: unknown): Record<string, unknown>[] {
  if (Array.isArray(o)) return o as Record<string, unknown>[];
  if (o && typeof o === 'object') {
    for (const v of Object.values(o)) if (Array.isArray(v)) return v as Record<string, unknown>[];
  }
  return [];
}

// ---------- sync ----------

export interface SyncResult {
  ok: boolean;
  scenarios?: number;
  newRuns?: number;
  alerts?: number;
  error?: string;
}

export async function syncMake(env: Env, db: D1Database): Promise<SyncResult> {
  if (!secret(env, 'MAKE_API_TOKEN')) {
    await setConnection(db, 'make', { status: 'not_connected', error: null });
    return { ok: false, error: 'not_connected' };
  }
  const started = now();
  let alerts = 0;
  try {
    // 1. Organisation: plan, limit, used credits, cycle dates.
    const { organization: org } = await makeApi<{ organization: MakeOrg }>(env, `/organizations/${env.MAKE_ORG_ID}`);
    const limit = org.license?.operations ?? null;
    const usedCredits = org.centicreditsConsumed != null ? Number(org.centicreditsConsumed) / 100 : org.operations != null ? Number(org.operations) : null;
    const meta = {
      plan: org.productName ?? org.serviceName ?? null,
      limit,
      used: usedCredits,
      last_reset_at: ts(org.lastReset),
      next_reset_at: ts(org.nextReset),
    };

    // 2. Daily usage (last 30 days).
    try {
      const usage = firstArray(await makeApi<unknown>(env, `/organizations/${env.MAKE_ORG_ID}/usage`));
      const stmts = usage
        .filter((d) => typeof d.date === 'string')
        .map((d) =>
          db
            .prepare(
              'INSERT INTO make_usage_daily (date, operations, centicredits, transfer) VALUES (?, ?, ?, ?) ON CONFLICT(date) DO UPDATE SET operations = excluded.operations, centicredits = excluded.centicredits, transfer = excluded.transfer',
            )
            .bind(String(d.date).slice(0, 10), Number(d.operations ?? 0), Number(d.centicredits ?? Number(d.operations ?? 0) * 100), Number(d.dataTransfer ?? d.transfer ?? 0)),
        );
      if (stmts.length) await db.batch(stmts);
    } catch (e) {
      log('warn', 'make_usage_failed', { error: (e as Error).message });
    }

    // 3. Scenarios.
    const { scenarios } = await makeApi<{ scenarios: MakeScenario[] }>(env, `/scenarios?teamId=${env.MAKE_TEAM_ID}&pg[limit]=200`);
    const known = new Map(
      (await db.prepare('SELECT id, is_active, watched, name FROM scenarios').all<{ id: number; is_active: number; watched: number; name: string }>()).results.map((r) => [r.id, r]),
    );
    const firstSync = known.size === 0;
    const t = now();
    const upserts = scenarios.map((s) =>
      db
        .prepare(
          `INSERT INTO scenarios (id, name, is_active, is_invalid, scheduling, hook_id, dlq_count, last_edit_at, created_at, description, deleted, synced_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0, ?11)
           ON CONFLICT(id) DO UPDATE SET name = ?2, is_active = ?3, is_invalid = ?4, scheduling = ?5, hook_id = ?6, dlq_count = ?7,
             last_edit_at = ?8, description = ?10, deleted = 0, synced_at = ?11`,
        )
        .bind(s.id, s.name, s.isActive ? 1 : 0, s.isinvalid ? 1 : 0, s.scheduling?.type ?? null, s.hookId ?? null, s.dlqCount ?? 0, ts(s.lastEdit), ts(s.created), s.description || null, t),
    );
    const ids = scenarios.map((s) => s.id);
    upserts.push(
      ids.length
        ? db.prepare(`UPDATE scenarios SET deleted = 1 WHERE id NOT IN (${ids.map(() => '?').join(',')})`).bind(...ids)
        : db.prepare('UPDATE scenarios SET deleted = 1'),
    );
    await db.batch(upserts);

    // Scenario switched off outside this app (or by Make itself after errors).
    for (const s of scenarios) {
      const before = known.get(s.id);
      if (before && before.is_active === 1 && !s.isActive && before.watched) {
        await logActivity(db, { actor: 'make', kind: 'scenario.off', entity_type: 'scenario', entity_id: String(s.id), summary: `${s.name} turned off` });
        if (await fireAlert(env, db, 'scenario_off', `off:${s.id}:${t}`, `<b>Scenario turned off</b>\n${esc(s.name)}\n${makeScenarioUrl(env, s.id)}`)) alerts++;
      }
    }

    // 4. Runs. Active scenarios every time; inactive ones only on first sight.
    const lastRuns = new Map(
      (await db.prepare('SELECT scenario_id, MAX(started_at) AS last FROM scenario_runs GROUP BY scenario_id').all<{ scenario_id: number; last: number }>()).results.map((r) => [r.scenario_id, r.last]),
    );
    const toFetch = scenarios.filter((s) => s.isActive || !known.has(s.id) || (known.get(s.id)?.is_active === 1 && !s.isActive));
    let newRuns = 0;
    const alertWindow = t - 60 * 60 * 1000;

    for (const s of toFetch) {
      const lastSeen = lastRuns.get(s.id) ?? 0;
      const pages = lastSeen ? 1 : 3; // backfill a little on first sight
      const logs: MakeLog[] = [];
      for (let p = 0; p < pages; p++) {
        const page = firstArray(await makeApi<unknown>(env, `/scenarios/${s.id}/logs?pg[limit]=${PAGE}&pg[offset]=${p * PAGE}&pg[sortDir]=desc`)) as unknown as MakeLog[];
        logs.push(...page);
        if (page.length < PAGE) break;
        const oldest = Date.parse(page[page.length - 1].timestamp);
        if (lastSeen && oldest < lastSeen) break;
      }

      const stmts: D1PreparedStatement[] = [];
      const failed: MakeLog[] = [];
      for (const l of logs) {
        const at = Date.parse(l.timestamp);
        if (isRun(l)) {
          const id = l.id ?? l.imtId ?? `${s.id}:${at}`;
          const status = runStatus(l.status!);
          stmts.push(
            db
              .prepare(
                `INSERT OR IGNORE INTO scenario_runs (id, scenario_id, started_at, ended_at, duration_ms, status, operations, centicredits, transfer, error_name, error_message)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              )
              .bind(id, s.id, at, l.duration != null ? at + l.duration : null, l.duration ?? null, status, l.operations ?? 0, l.centicredits ?? (l.operations ?? 0) * 100, l.transfer ?? 0, l.error?.name ?? null, l.error?.message ? truncate(l.error.message, 1000) : null),
          );
          if (status === 'error' && at > lastSeen && at > alertWindow && !firstSync) failed.push({ ...l, id });
        } else if (l.imtId) {
          stmts.push(
            db
              .prepare('INSERT OR IGNORE INTO scenario_events (id, scenario_id, at, type, author, detail) VALUES (?, ?, ?, ?, ?, ?)')
              .bind(l.imtId, s.id, at, l.type ?? 'event', l.authorName ?? l.detail?.author?.name ?? null, l.detail?.reason ?? null),
          );
        }
      }
      if (stmts.length) {
        const res = await db.batch(stmts);
        newRuns += res.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
      }

      for (const f of failed) {
        const msg = `<b>Run failed</b> · ${esc(s.name)}\n${esc(f.error?.name ?? 'Error')}: ${esc(truncate(f.error?.message ?? 'no message', 300))}\n${makeRunUrl(env, s.id, f.id!)}`;
        if (await fireAlert(env, db, 'run_failed', `run:${f.id}`, msg)) {
          alerts++;
          await logActivity(db, { actor: 'make', kind: 'scenario.failed', entity_type: 'scenario', entity_id: String(s.id), summary: `${s.name}: run failed (${f.error?.name ?? 'error'})`, at: Date.parse(f.timestamp) });
        }
      }
    }

    // 5. Budget alert (>= threshold of the monthly limit), once per Make cycle.
    const ovr = await db.prepare("SELECT value FROM settings WHERE key = 'make_ops_limit'").first<{ value: string }>();
    const effLimit = ovr ? Number(JSON.parse(ovr.value)) || limit : limit;
    const rule = await db.prepare("SELECT enabled, threshold FROM alert_rules WHERE id = 'ops_80'").first<{ enabled: number; threshold: number | null }>();
    if (effLimit && usedCredits != null && rule?.enabled && usedCredits / effLimit >= (rule.threshold ?? 0.8)) {
      const pct = Math.round((usedCredits / effLimit) * 100);
      if (await fireAlert(env, db, 'ops_80', `ops80:${org.lastReset ?? 'cycle'}`, `<b>Make ops at ${pct}%</b>\n${Math.round(usedCredits).toLocaleString('en')} of ${effLimit.toLocaleString('en')} used. Resets ${org.nextReset?.slice(0, 10) ?? '?'}.`)) alerts++;
    }

    await setConnection(db, 'make', { status: 'ok', error: null, meta });
    log('info', 'make_sync', { ms: now() - started, scenarios: scenarios.length, fetched: toFetch.length, newRuns, alerts });
    return { ok: true, scenarios: scenarios.length, newRuns, alerts };
  } catch (e) {
    const err = (e as Error).message;
    log('error', 'make_sync_failed', { error: err });
    await setConnection(db, 'make', { status: 'error', error: truncate(err, 500) });
    return { ok: false, error: err };
  }
}

export async function toggleScenario(env: Env, db: D1Database, id: number, on: boolean) {
  const res = await makeApi<{ scenario: { id: number; isActive: boolean } }>(env, `/scenarios/${id}/${on ? 'start' : 'stop'}`, { method: 'POST' });
  const active = res.scenario?.isActive ?? on;
  await db.prepare('UPDATE scenarios SET is_active = ?, synced_at = ? WHERE id = ?').bind(active ? 1 : 0, now(), id).run();
  const row = await db.prepare('SELECT name FROM scenarios WHERE id = ?').bind(id).first<{ name: string }>();
  await logActivity(db, { actor: 'eren', kind: 'scenario.toggled', entity_type: 'scenario', entity_id: String(id), summary: `${row?.name ?? id} turned ${active ? 'on' : 'off'}` });
  return active;
}
