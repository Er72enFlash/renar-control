// Website watch: uptime checks every 5 minutes, Cloudflare Web Analytics, GitHub deploys.
import { fireAlert, esc } from './telegram';
import { getSetting, log, now, secret, setConnection } from './lib';
import type { Analytics, Deploy } from '../shared/types';

const DAY = 86_400_000;
export const DEFAULT_URLS = ['https://renarstudio.com/', 'https://renarstudio.com/tr/'];
export const SITE_REPO = 'Er72enFlash/renar-studio';
export const APP_REPO = 'Er72enFlash/renar-control';
export const CF_ACCOUNT = '5af2886b71f5deb4776957fba3b17830';
export const SITE_HOST = 'renarstudio.com';

export async function siteUrls(db: D1Database): Promise<string[]> {
  return (await getSetting<string[]>(db, 'site_urls')) ?? DEFAULT_URLS;
}

/** One check: GET the page, follow redirects, 10 s timeout. 2xx/3xx = up. */
export async function checkUrl(url: string): Promise<{ ok: boolean; status: number | null; ms: number; error: string | null }> {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: { 'user-agent': 'RenarControl-Uptime/1.0', 'cache-control': 'no-cache' },
      signal: AbortSignal.timeout(10_000),
    });
    // Read the body so the time includes the whole page, then drop it.
    await res.arrayBuffer();
    const ms = Date.now() - t0;
    return { ok: res.status < 400, status: res.status, ms, error: res.status < 400 ? null : `HTTP ${res.status}` };
  } catch (e) {
    const err = e as Error;
    return { ok: false, status: null, ms: Date.now() - t0, error: err.name === 'TimeoutError' ? 'Timed out after 10 s' : err.message };
  }
}

/**
 * Check every watched URL and store the result.
 * Alerts after 2 failed checks in a row, and once more when the page is back.
 */
export async function runSiteChecks(env: Env, db: D1Database, appUrl = 'https://control.renarstudio.com') {
  const urls = await siteUrls(db);
  const t = now();
  const results = await Promise.all(urls.map(async (url) => ({ url, ...(await checkUrl(url)) })));
  await db.batch(
    results.map((r) =>
      db.prepare('INSERT INTO site_checks (at, url, ok, status, ms, error) VALUES (?, ?, ?, ?, ?, ?)').bind(t, r.url, r.ok ? 1 : 0, r.status, r.ms, r.error),
    ),
  );

  for (const r of results) {
    const recent = await db
      .prepare('SELECT at, ok FROM site_checks WHERE url = ? ORDER BY at DESC LIMIT 3')
      .bind(r.url)
      .all<{ at: number; ok: number }>();
    const [a, b] = recent.results;
    if (!r.ok && a && b && !a.ok && !b.ok) {
      // Find when this outage started, so one outage = one alert.
      const lastUp = await db.prepare('SELECT MAX(at) AS at FROM site_checks WHERE url = ? AND ok = 1').bind(r.url).first<{ at: number | null }>();
      const start = await db
        .prepare('SELECT MIN(at) AS at FROM site_checks WHERE url = ? AND ok = 0 AND at > ?')
        .bind(r.url, lastUp?.at ?? 0)
        .first<{ at: number }>();
      await fireAlert(
        env,
        db,
        'site_down',
        `site_down:${r.url}:${start?.at ?? t}`,
        `<b>Site down</b>\n${esc(r.url)}\n${esc(r.error ?? 'No answer')}\n\n<a href="${appUrl}/website">Open Website</a>`,
      );
    }
    if (r.ok && a?.ok && b && !b.ok) {
      // Back up: only tell Eren if we had told him it was down.
      const down = await db
        .prepare("SELECT dedupe_key FROM alerts WHERE rule = 'site_down' AND dedupe_key LIKE ? ORDER BY fired_at DESC LIMIT 1")
        .bind(`site_down:${r.url}:%`)
        .first<{ dedupe_key: string }>();
      if (down) await fireAlert(env, db, 'site_down', `site_up:${down.dedupe_key}`, `<b>Site back up</b>\n${esc(r.url)} answers again (${r.ms} ms).`);
    }
  }

  // Keep 90 days.
  if (new Date(t).getUTCMinutes() < 5) await db.prepare('DELETE FROM site_checks WHERE at < ?').bind(t - 90 * DAY).run();
  return results;
}

// ---------- cache helper ----------

export async function cached<T>(db: D1Database, key: string, maxAgeMs: number, load: () => Promise<T>, force = false): Promise<{ value: T; fetched_at: number }> {
  if (!force) {
    const row = await db.prepare('SELECT value, fetched_at FROM cache WHERE key = ?').bind(key).first<{ value: string; fetched_at: number }>();
    if (row && now() - row.fetched_at < maxAgeMs) return { value: JSON.parse(row.value) as T, fetched_at: row.fetched_at };
  }
  const value = await load();
  const t = now();
  await db
    .prepare('INSERT INTO cache (key, value, fetched_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, fetched_at = excluded.fetched_at')
    .bind(key, JSON.stringify(value), t)
    .run();
  return { value, fetched_at: t };
}

// ---------- Cloudflare Web Analytics (GraphQL, Account Analytics: Read) ----------


type Group = { count: number; sum: { visits: number }; dimensions: Record<string, string> };

export async function loadAnalytics(env: Env): Promise<Analytics> {
  const token = secret(env, 'CF_API_TOKEN');
  if (!token) throw new Error('not_connected');
  const end = new Date();
  const start = new Date(end.getTime() - 29 * DAY);
  const d = (x: Date) => x.toISOString().slice(0, 10);
  const filter = `{ AND: [{ date_geq: $start, date_leq: $end }, { requestHost_like: "%${SITE_HOST}" }] }`;
  const query = `query ($account: string!, $start: Date!, $end: Date!) {
    viewer { accounts(filter: { accountTag: $account }) {
      days: rumPageloadEventsAdaptiveGroups(filter: ${filter}, limit: 40, orderBy: [date_ASC]) { count sum { visits } dimensions { date } }
      pages: rumPageloadEventsAdaptiveGroups(filter: ${filter}, limit: 8, orderBy: [count_DESC]) { count sum { visits } dimensions { requestPath } }
      refs: rumPageloadEventsAdaptiveGroups(filter: ${filter}, limit: 8, orderBy: [sum_visits_DESC]) { count sum { visits } dimensions { refererHost } }
      countries: rumPageloadEventsAdaptiveGroups(filter: ${filter}, limit: 6, orderBy: [sum_visits_DESC]) { count sum { visits } dimensions { countryName } }
      devices: rumPageloadEventsAdaptiveGroups(filter: ${filter}, limit: 4, orderBy: [sum_visits_DESC]) { count sum { visits } dimensions { deviceType } }
    } }
  }`;
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables: { account: CF_ACCOUNT, start: d(start), end: d(end) } }),
  });
  const body = (await res.json()) as { data?: { viewer: { accounts: Array<Record<string, Group[]>> } }; errors?: Array<{ message: string }> | null };
  if (!res.ok || body.errors?.length) throw new Error(body.errors?.[0]?.message ?? `Cloudflare API ${res.status}`);
  const acc = body.data?.viewer.accounts[0];
  if (!acc) throw new Error('This token cannot read the account analytics');
  return {
    days: acc.days.map((g) => ({ date: g.dimensions.date, visits: g.sum.visits, views: g.count })),
    pages: acc.pages.map((g) => ({ path: g.dimensions.requestPath || '/', views: g.count })),
    referrers: acc.refs.map((g) => ({ host: g.dimensions.refererHost || '', visits: g.sum.visits })),
    countries: acc.countries.map((g) => ({ name: g.dimensions.countryName || '', visits: g.sum.visits })),
    devices: acc.devices.map((g) => ({ name: g.dimensions.deviceType || '', visits: g.sum.visits })),
  };
}

// ---------- GitHub (fine-grained token, read only) ----------


async function gh<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`https://api.github.com/${path}`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'renar-control', 'x-github-api-version': '2022-11-28' },
  });
  if (!res.ok) throw new Error(res.status === 404 ? `GitHub cannot see ${path.split('/').slice(1, 3).join('/')}` : `GitHub ${res.status}`);
  return (await res.json()) as T;
}

export async function loadDeploys(env: Env): Promise<Deploy[]> {
  const token = secret(env, 'GITHUB_TOKEN');
  if (!token) throw new Error('not_connected');
  const out: Deploy[] = [];
  for (const repo of [SITE_REPO, APP_REPO]) {
    const meta = await gh<{ default_branch: string }>(token, `repos/${repo}`);
    const commits = await gh<Array<{ sha: string; html_url: string; commit: { message: string; committer: { date: string } } }>>(
      token,
      `repos/${repo}/commits?sha=${encodeURIComponent(meta.default_branch)}&per_page=5`,
    );
    for (const c of commits) {
      let build: Deploy['build'] = 'none';
      let build_url: string | null = null;
      try {
        const runs = await gh<{ check_runs: Array<{ name: string; status: string; conclusion: string | null; details_url: string }> }>(
          token,
          `repos/${repo}/commits/${c.sha}/check-runs`,
        );
        const r = runs.check_runs.find((x) => x.name.startsWith('Workers Builds')) ?? runs.check_runs[0];
        if (r) {
          build = r.status !== 'completed' ? 'running' : r.conclusion === 'success' ? 'success' : 'failure';
          build_url = r.details_url;
        }
      } catch (e) {
        log('warn', 'gh_checks', { error: (e as Error).message });
      }
      out.push({ repo, sha: c.sha.slice(0, 7), message: c.commit.message.split('\n')[0], at: Date.parse(c.commit.committer.date), url: c.html_url, build, build_url });
    }
  }
  return out;
}

/** Refresh analytics + deploys into the cache (called by cron every 30 min) and record connection state. */
export async function refreshSiteData(env: Env, db: D1Database, force = false) {
  for (const [id, key, ttl, load] of [
    ['cf_analytics', 'analytics', 30 * 60_000, () => loadAnalytics(env)],
    ['github', 'deploys', 10 * 60_000, () => loadDeploys(env)],
  ] as const) {
    try {
      await cached<unknown>(db, key, ttl, load as () => Promise<unknown>, force);
      await setConnection(db, id, { status: 'ok' });
    } catch (e) {
      const msg = (e as Error).message;
      await setConnection(db, id, msg === 'not_connected' ? { status: 'not_connected' } : { status: 'error', error: msg });
    }
  }
}
