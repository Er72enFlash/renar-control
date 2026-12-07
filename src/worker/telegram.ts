// Telegram alerts. Bot token is a Secret; the chat id is found by the app and stored in D1.
import { getSetting, log, now, secret, setConnection } from './lib';

interface TgChat { id: number; title?: string; first_name?: string; username?: string; type: string }

async function tg<T>(token: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json()) as { ok: boolean; result: T; description?: string };
  if (!data.ok) throw new Error(data.description ?? `telegram ${method} ${res.status}`);
  return data.result;
}

/** Look at the bot's recent messages and pick the private chat that sent /start. */
export async function findChat(env: Env, db: D1Database): Promise<{ chat_id: string; chat_title: string } | null> {
  const token = secret(env, 'TELEGRAM_BOT_TOKEN');
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not set');
  const updates = await tg<Array<{ message?: { chat: TgChat; text?: string } }>>(token, 'getUpdates?limit=50&allowed_updates=["message"]');
  const chats = updates.map((u) => u.message?.chat).filter((c): c is TgChat => !!c && c.type === 'private');
  const chat = chats[chats.length - 1];
  if (!chat) return null;
  const found = { chat_id: String(chat.id), chat_title: chat.first_name ?? chat.username ?? String(chat.id) };
  await db
    .prepare("INSERT INTO settings (key, value, updated_at) VALUES ('telegram', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(JSON.stringify(found), now())
    .run();
  await setConnection(db, 'telegram', { status: 'ok', meta: { chat_title: found.chat_title } });
  return found;
}

export async function sendTelegram(env: Env, db: D1Database, text: string): Promise<void> {
  const token = secret(env, 'TELEGRAM_BOT_TOKEN');
  const cfg = await getSetting<{ chat_id: string }>(db, 'telegram');
  if (!token || !cfg?.chat_id) throw new Error('Telegram is not connected');
  await tg(token, 'sendMessage', { chat_id: cfg.chat_id, text, parse_mode: 'HTML', disable_web_page_preview: true });
}

export function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Record an alert once per dedupe key, then try to deliver it.
 * Returns false when this alert was already fired before.
 */
export async function fireAlert(env: Env, db: D1Database, rule: string, dedupeKey: string, message: string): Promise<boolean> {
  const enabled = await db.prepare('SELECT enabled FROM alert_rules WHERE id = ?').bind(rule).first<{ enabled: number }>();
  if (enabled && !enabled.enabled) return false;
  const ins = await db
    .prepare('INSERT OR IGNORE INTO alerts (rule, dedupe_key, fired_at, message) VALUES (?, ?, ?, ?)')
    .bind(rule, dedupeKey, now(), message)
    .run();
  if (!ins.meta.changes) return false;
  try {
    await sendTelegram(env, db, message);
    await db.prepare('UPDATE alerts SET delivered = 1 WHERE dedupe_key = ?').bind(dedupeKey).run();
  } catch (e) {
    const err = (e as Error).message;
    log('warn', 'alert_not_delivered', { rule, err });
    await db.prepare('UPDATE alerts SET deliver_error = ? WHERE dedupe_key = ?').bind(err, dedupeKey).run();
  }
  return true;
}
