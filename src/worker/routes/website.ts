// The Website page: is the site up, how fast, who visits, what was deployed.
import { Hono } from 'hono';
import { z } from 'zod';
import type { Feed, WebsiteResponse, SiteIncident, SiteUrlStatus } from '../../shared/types';
import { logActivity, now, setSetting } from '../lib';
import { readJson } from '../http';
import { refreshSiteData, runSiteChecks, siteUrls } from '../site';
import type { Analytics, Deploy } from '../../shared/types';

const DAY = 86_400_000;
const app = new Hono<{ Bindings: Env }>();

export async function feed<T>(db: D1Database, key: string, conn: string): Promise<Feed<T>> {
  const [row, c] = await Promise.all([
    db.prepare('SELECT value, fetched_at FROM cache WHERE key = ?').bind(key).first<{ value: string; fetched_at: number }>(),
    db.prepare('SELECT status, last_error FROM connections WHERE id = ?').bind(conn).first<{ status: string; last_error: string | null }>(),
  ]);
  const state = (c?.status ?? 'not_connected') as Feed<T>['state'];
  return { state, error: c?.last_error ?? null, fetched_at: row?.fetched_at ?? null, data: row && state !== 'not_connected' ? (JSON.parse(row.value) as T) : null };
}

export async function siteStatus(db: D1Database, t = now()): Promise<SiteUrlStatus[]> {
  const urls = await siteUrls(db);
  return Promise.all(
    urls.map(async (url) => {
      const [last, agg, lastFlip, med] = await db.batch([
        db.prepare('SELECT at, ok, status, ms, error FROM site_checks WHERE url = ? ORDER BY at DESC LIMIT 1').bind(url),
        db.prepare(
          `SELECT SUM(ok AND at >= ?2) AS up1, SUM(at >= ?2) AS n1, SUM(ok AND at >= ?3) AS up7, SUM(at >= ?3) AS n7, SUM(ok) AS up30, COUNT(*) AS n30
           FROM site_checks WHERE url = ?1 AND at >= ?4`,
        ).bind(url, t - DAY, t - 7 * DAY, t - 30 * DAY),
        db.prepare('SELECT MAX(at) AS at FROM site_checks WHERE url = ? AND ok != (SELECT ok FROM site_checks WHERE url = ? ORDER BY at DESC LIMIT 1)').bind(url, url),
        db.prepare('SELECT ms FROM site_checks WHERE url = ? AND ok = 1 AND at >= ? ORDER BY ms').bind(url, t - DAY),
      ]);
      const l = last.results[0] as { at: number; ok: number; status: number | null; ms: number; error: string | null } | undefined;
      const a = agg.results[0] as Record<string, number | null>;
      const flip = (lastFlip.results[0] as { at: number | null }).at;
      const ms = (med.results as Array<{ ms: number }>).map((r) => r.ms);
      const since = flip == null ? null : ((await db.prepare('SELECT MIN(at) AS at FROM site_checks WHERE url = ? AND at > ?').bind(url, flip).first<{ at: number }>())?.at ?? null);
      const ratio = (up: number | null, n: number | null) => (n ? (up ?? 0) / n : null);
      return {
        url,
        checked_at: l?.at ?? null,
        ok: l ? !!l.ok : null,
        status: l?.status ?? null,
        ms: l?.ms ?? null,
        error: l?.error ?? null,
        since,
        uptime_24h: ratio(a.up1, a.n1),
        uptime_7d: ratio(a.up7, a.n7),
        uptime_30d: ratio(a.up30, a.n30),
        median_ms_24h: ms.length ? ms[Math.floor(ms.length / 2)] : null,
      };
    }),
  );
}

async function incidents(db: D1Database, t: number): Promise<SiteIncident[]> {
  const fails = await db
    .prepare('SELECT url, at, error FROM site_checks WHERE ok = 0 AND at >= ? ORDER BY url, at')
    .bind(t - 30 * DAY)
    .all<{ url: string; at: number; error: string | null }>();
  const groups: Array<{ url: string; start: number; last: number; error: string | null; checks: number }> = [];
  for (const f of fails.results) {
    const g = groups[groups.length - 1];
    if (g && g.url === f.url && f.at - g.last <= 11 * 60_000) {
      g.last = f.at;
      g.checks++;
    } else groups.push({ url: f.url, start: f.at, last: f.at, error: f.error, checks: 1 });
  }
  const out = await Promise.all(
    groups.map(async (g) => {
      const up = await db.prepare('SELECT MIN(at) AS at FROM site_checks WHERE url = ? AND ok = 1 AND at > ?').bind(g.url, g.last).first<{ at: number | null }>();
      return { url: g.url, start: g.start, end: up?.at ?? null, error: g.error, checks: g.checks };
    }),
  );
  return out.sort((a, b) => b.start - a.start).slice(0, 20);
}

app.get('/', async (c) => {
  const db = c.env.DB;
  const t = now();
  const [status, series, inc, analytics, deploys] = await Promise.all([
    siteStatus(db, t),
    db.prepare('SELECT at, url, ok, ms FROM site_checks WHERE at >= ? ORDER BY at').bind(t - DAY).all<{ at: number; url: string; ok: number; ms: number }>(),
    incidents(db, t),
    feed<Analytics>(db, 'analytics', 'cf_analytics'),
    feed<Deploy[]>(db, 'deploys', 'github'),
  ]);
  return c.json<WebsiteResponse>({ status, series: series.results, incidents: inc, analytics, deploys });
});

app.post('/check', async (c) => {
  await runSiteChecks(c.env, c.env.DB, new URL(c.req.url).origin);
  await refreshSiteData(c.env, c.env.DB, true);
  return c.json({ ok: true });
});

app.put('/urls', async (c) => {
  const { urls } = z
    .object({ urls: z.array(z.string().trim().url().refine((u) => u.startsWith('https://'), 'https only')).min(1).max(6) })
    .parse(await readJson(c.req.raw));
  const clean = [...new Set(urls)];
  await setSetting(c.env.DB, 'site_urls', clean);
  await logActivity(c.env.DB, { actor: 'eren', kind: 'site.urls', entity_type: 'site', summary: `Watching ${clean.length} pages`, data: { n: clean.length } });
  return c.json({ ok: true, urls: clean });
});

export default app;
