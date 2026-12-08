// Instagram (Instagram API with Instagram Login): profile numbers and recent posts with their insights.
// The long-lived token lasts 60 days. We refresh it weekly and keep the newest copy in D1,
// so Eren only has to paste a token once (as the INSTAGRAM_TOKEN secret).
import type { IgMedia, Instagram } from '../shared/types';
import { log, now, secret, setConnection } from './lib';
import { cached } from './site';

const GRAPH = 'https://graph.instagram.com';
const DAY = 86_400_000;

class IgError extends Error {
  constructor(message: string, readonly code: number | null) {
    super(message);
  }
}

async function ig<T>(path: string, token: string, params: Record<string, string> = {}): Promise<T> {
  const u = new URL(`${GRAPH}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set('access_token', token);
  const res = await fetch(u, { signal: AbortSignal.timeout(15_000) });
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message: string; code: number } };
  if (!res.ok || body.error) throw new IgError(body.error?.message ?? `Instagram ${res.status}`, body.error?.code ?? null);
  return body;
}

/** Tokens to try, newest first: the refreshed copy in D1, then the secret. */
async function tokens(env: Env, db: D1Database): Promise<string[]> {
  const stored = await db.prepare("SELECT value FROM cache WHERE key = 'ig_token'").first<{ value: string }>();
  const fromDb = stored ? (JSON.parse(stored.value) as { token: string }).token : null;
  const fromSecret = secret(env, 'INSTAGRAM_TOKEN');
  return [...new Set([fromDb, fromSecret].filter((x): x is string => !!x))];
}

/** Refresh the long-lived token once a week (it must be at least a day old; it lasts 60 days). */
async function refreshToken(db: D1Database, token: string) {
  const row = await db.prepare("SELECT fetched_at FROM cache WHERE key = 'ig_token'").first<{ fetched_at: number }>();
  if (row && now() - row.fetched_at < 7 * DAY) return;
  try {
    const r = await ig<{ access_token: string; expires_in: number }>('refresh_access_token', token, { grant_type: 'ig_refresh_token' });
    await db
      .prepare("INSERT INTO cache (key, value, fetched_at) VALUES ('ig_token', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, fetched_at = excluded.fetched_at")
      .bind(JSON.stringify({ token: r.access_token, expires_at: now() + r.expires_in * 1000 }), now())
      .run();
  } catch (e) {
    log('warn', 'ig_refresh', { error: (e as Error).message });
  }
}

type RawMedia = { id: string; caption?: string; media_type: string; media_product_type?: string; permalink: string; timestamp: string; like_count?: number; comments_count?: number };

async function insights(id: string, token: string): Promise<Record<string, number>> {
  try {
    const r = await ig<{ data: Array<{ name: string; values?: Array<{ value: number }>; total_value?: { value: number } }> }>(`${id}/insights`, token, {
      metric: 'reach,saved,shares,views,total_interactions',
    });
    return Object.fromEntries(r.data.map((m) => [m.name, m.total_value?.value ?? m.values?.[0]?.value ?? 0]));
  } catch (e) {
    // Insights are missing for some posts (very old, or made before the account was Professional).
    log('info', 'ig_media_insights', { id, error: (e as Error).message });
    return {};
  }
}

async function load(db: D1Database, token: string): Promise<Instagram> {
  const me = await ig<{ username: string; name?: string; followers_count?: number; follows_count?: number; media_count?: number }>('me', token, {
    fields: 'user_id,username,name,followers_count,follows_count,media_count',
  });
  const list = await ig<{ data: RawMedia[] }>('me/media', token, {
    fields: 'id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count',
    limit: '18',
  });
  const media: IgMedia[] = [];
  for (const m of list.data) {
    const s = await insights(m.id, token);
    media.push({
      id: m.id,
      caption: m.caption ?? null,
      type: m.media_type,
      product: m.media_product_type ?? null,
      permalink: m.permalink,
      at: Date.parse(m.timestamp),
      likes: m.like_count ?? null,
      comments: m.comments_count ?? null,
      reach: s.reach ?? null,
      saved: s.saved ?? null,
      shares: s.shares ?? null,
      views: s.views ?? null,
      interactions: s.total_interactions ?? null,
    });
  }

  // Our own follower history: one point per day.
  const hist = await db.prepare("SELECT value FROM cache WHERE key = 'ig_followers'").first<{ value: string }>();
  let points = hist ? (JSON.parse(hist.value) as Instagram['followers_history']) : [];
  if (me.followers_count != null) {
    const today = new Date(now() + 3 * 3_600_000).toISOString().slice(0, 10);
    points = [...points.filter((p) => p.date !== today), { date: today, n: me.followers_count }].slice(-120);
    await db
      .prepare("INSERT INTO cache (key, value, fetched_at) VALUES ('ig_followers', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, fetched_at = excluded.fetched_at")
      .bind(JSON.stringify(points), now())
      .run();
  }

  return {
    username: me.username,
    name: me.name ?? null,
    followers: me.followers_count ?? null,
    follows: me.follows_count ?? null,
    media_count: me.media_count ?? null,
    media,
    followers_history: points,
  };
}

/** Refresh Instagram into the cache (cron every 30 min, or "Refresh" on the Content page). */
export async function refreshInstagram(env: Env, db: D1Database, force = false) {
  const list = await tokens(env, db);
  if (!list.length) {
    await setConnection(db, 'instagram', { status: 'not_connected' });
    return;
  }
  let lastErr: Error | null = null;
  for (const token of list) {
    try {
      await cached<Instagram>(db, 'instagram', 30 * 60_000, () => load(db, token), force);
      await setConnection(db, 'instagram', { status: 'ok' });
      await refreshToken(db, token);
      return;
    } catch (e) {
      lastErr = e as Error;
      // 190 = token expired or revoked: try the next token.
      if (!(e instanceof IgError && e.code === 190)) break;
    }
  }
  const msg = lastErr instanceof IgError && lastErr.code === 190 ? 'The Instagram token has expired. Make a new one and save it as INSTAGRAM_TOKEN.' : lastErr?.message ?? 'Unknown error';
  await setConnection(db, 'instagram', { status: 'error', error: msg });
}
