// Alerts: recorded once per dedupe key, then sent by email (main) and Telegram (only if set up).
import { log, now, setConnection } from './lib';
import { alertAddress, alertMail, canSendEmail, sendMail } from './email';
import { sendTelegram, telegramReady } from './telegram';

export function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Send one alert on every channel that is set up. Throws when none worked. */
export async function deliverAlert(env: Env, db: D1Database, message: string): Promise<string[]> {
  const sent: string[] = [];
  const errors: string[] = [];
  const to = await alertAddress(env, db);
  if (to && canSendEmail(env)) {
    try {
      await sendMail(env, to, alertMail(message));
      sent.push('email');
      await setConnection(db, 'email', { status: 'ok' });
    } catch (e) {
      const err = (e as Error).message;
      errors.push(`email: ${err}`);
      await setConnection(db, 'email', { status: 'error', error: err });
    }
  } else {
    errors.push(to ? 'email: the EMAIL binding is missing' : 'email: no alert address set');
  }
  if (await telegramReady(env, db)) {
    try {
      await sendTelegram(env, db, message);
      sent.push('telegram');
    } catch (e) {
      errors.push(`telegram: ${(e as Error).message}`);
    }
  }
  if (!sent.length) throw new Error(errors.join('; '));
  return sent;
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
    await deliverAlert(env, db, message);
    await db.prepare('UPDATE alerts SET delivered = 1 WHERE dedupe_key = ?').bind(dedupeKey).run();
  } catch (e) {
    const err = (e as Error).message;
    log('warn', 'alert_not_delivered', { rule, err });
    await db.prepare('UPDATE alerts SET deliver_error = ? WHERE dedupe_key = ?').bind(err, dedupeKey).run();
  }
  return true;
}
