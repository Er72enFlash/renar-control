// Optional Telegram alerts (email is the main channel, see alerts.ts). Bot token is a Secret; the chat id is found by the app and stored in D1.
import { getSetting, now, secret, setConnection } from './lib';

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

/** Telegram is optional now: only used when the bot token and a chat are both set. */
export async function telegramReady(env: Env, db: D1Database): Promise<boolean> {
  if (!secret(env, 'TELEGRAM_BOT_TOKEN')) return false;
  const cfg = await getSetting<{ chat_id: string }>(db, 'telegram');
  return !!cfg?.chat_id;
}
