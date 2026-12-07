// Small shared helpers for the Worker.

export type Bindings = Env;

export const now = () => Date.now();

export function newId(prefix = ''): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  const s = Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 16);
  return prefix ? `${prefix}_${s}` : s;
}

/** A secret may be missing in an environment; treat empty as missing. */
export function secret(env: Env, name: keyof Env): string | null {
  const v = (env as unknown as Record<string, unknown>)[name];
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

export function log(level: 'info' | 'warn' | 'error', msg: string, data: Record<string, unknown> = {}) {
  const line = JSON.stringify({ level, msg, ...data });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export async function logActivity(
  db: D1Database,
  a: { actor: string; kind: string; entity_type?: string | null; entity_id?: string | null; summary: string; data?: unknown; at?: number },
) {
  await db
    .prepare('INSERT INTO activity (at, actor, kind, entity_type, entity_id, summary, data) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(a.at ?? now(), a.actor, a.kind, a.entity_type ?? null, a.entity_id ?? null, a.summary, a.data === undefined ? null : JSON.stringify(a.data))
    .run();
}

export async function getSetting<T>(db: D1Database, key: string): Promise<T | null> {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>();
  return row ? (JSON.parse(row.value) as T) : null;
}

export async function setSetting(db: D1Database, key: string, value: unknown) {
  await db
    .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind(key, JSON.stringify(value), now())
    .run();
}

export async function setConnection(
  db: D1Database,
  id: string,
  patch: { status: 'ok' | 'error' | 'not_connected'; error?: string | null; meta?: unknown },
) {
  const t = now();
  await db
    .prepare(
      `INSERT INTO connections (id, status, last_sync_at, last_ok_at, last_error, meta) VALUES (?1, ?2, ?3, CASE WHEN ?2 = 'ok' THEN ?3 END, ?4, ?5)
       ON CONFLICT(id) DO UPDATE SET status = ?2, last_sync_at = ?3,
         last_ok_at = CASE WHEN ?2 = 'ok' THEN ?3 ELSE connections.last_ok_at END,
         last_error = ?4, meta = COALESCE(?5, connections.meta)`,
    )
    .bind(id, patch.status, t, patch.error ?? null, patch.meta === undefined ? null : JSON.stringify(patch.meta))
    .run();
}

/** Constant-time string comparison (hash both first so length does not leak). */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  return crypto.subtle.timingSafeEqual(ha, hb);
}

export function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
