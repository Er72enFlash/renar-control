import { Hono } from 'hono';
import { z } from 'zod';
import type { AlertRow, AlertRule, Connection, SettingsResponse } from '../../shared/types';
import { getSetting, logActivity, secret, setConnection, setSetting } from '../lib';
import { findChat, sendTelegram } from '../telegram';
import { APP_URL, alertAddress, alertMail, canSendEmail, isEmail, sendMail } from '../email';
import { digestSettings, sendDigest } from '../digest';
import { readJson } from '../http';

const SECRET_NAMES = ['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'OWNER_EMAIL', 'MAKE_API_TOKEN', 'TELEGRAM_BOT_TOKEN', 'WEBHOOK_SECRET', 'CALCOM_WEBHOOK_SECRET', 'CF_API_TOKEN', 'GITHUB_TOKEN', 'INSTAGRAM_TOKEN'] as const;

const app = new Hono<{ Bindings: Env }>();

app.get('/', async (c) => {
  const db = c.env.DB;
  const [conns, rules, alerts, tg, to, saved, digest, sentOn] = await Promise.all([
    db.prepare('SELECT * FROM connections ORDER BY id').all<Omit<Connection, 'meta'> & { meta: string | null }>(),
    db.prepare("SELECT * FROM alert_rules ORDER BY CASE id WHEN 'new_lead' THEN 0 WHEN 'lead_waiting' THEN 1 ELSE 2 END, rowid").all<AlertRule>(),
    db.prepare('SELECT id, rule, fired_at, message, delivered, deliver_error FROM alerts ORDER BY fired_at DESC LIMIT 30').all<AlertRow>(),
    getSetting<{ chat_id: string; chat_title: string }>(db, 'telegram'),
    alertAddress(c.env, db),
    getSetting<string>(db, 'alert_email'),
    digestSettings(db),
    getSetting<string>(db, 'digest_last'),
  ]);
  const body: SettingsResponse = {
    connections: conns.results.map((r) => ({ ...r, meta: r.meta ? JSON.parse(r.meta) : null })),
    rules: rules.results,
    alerts: alerts.results,
    secrets: Object.fromEntries(SECRET_NAMES.map((n) => [n, !!secret(c.env, n)])),
    telegram: { chat_id: tg?.chat_id ?? null, chat_title: tg?.chat_title ?? null },
    email: { to, saved: !!saved, binding: canSendEmail(c.env), digest, digest_sent_on: sentOn },
  };
  return c.json(body);
});

const ruleIn = z.object({ enabled: z.boolean().optional(), threshold: z.number().min(0.1).max(48).nullable().optional() });
// ops_80: a share of the limit (0.1–1); lead_waiting: hours (1–48).
const thresholdOk = (id: string, v: number | null) => v == null || (id === 'lead_waiting' ? v >= 1 && v <= 48 : v <= 1);

app.patch('/rules/:id', async (c) => {
  const id = z.enum(['new_lead', 'lead_waiting', 'run_failed', 'scenario_off', 'site_down', 'ops_80']).parse(c.req.param('id'));
  const p = ruleIn.parse(await readJson(c.req.raw));
  if (p.threshold !== undefined && !thresholdOk(id, p.threshold)) return c.json({ error: 'bad_threshold' }, 400);
  const db = c.env.DB;
  if (p.enabled !== undefined) await db.prepare('UPDATE alert_rules SET enabled = ? WHERE id = ?').bind(p.enabled ? 1 : 0, id).run();
  if (p.threshold !== undefined) await db.prepare('UPDATE alert_rules SET threshold = ? WHERE id = ?').bind(p.threshold, id).run();
  await logActivity(db, { actor: 'eren', kind: 'settings.alert_rule', summary: `Alert rule ${id} updated` });
  return c.json({ ok: true });
});

app.put('/make-limit', async (c) => {
  const { limit } = z.object({ limit: z.number().int().min(1).max(10_000_000).nullable() }).parse(await readJson(c.req.raw));
  await setSetting(c.env.DB, 'make_ops_limit', limit);
  await logActivity(c.env.DB, { actor: 'eren', kind: 'settings.make_limit', summary: limit ? `Monthly ops limit set to ${limit}` : 'Monthly ops limit reset to plan' });
  return c.json({ ok: true });
});

// ---------- email (main alert channel) ----------

app.put('/email', async (c) => {
  const { to } = z.object({ to: z.string().trim().toLowerCase().max(200).refine(isEmail, 'Not an email address') }).parse(await readJson(c.req.raw));
  await setSetting(c.env.DB, 'alert_email', to);
  await logActivity(c.env.DB, { actor: 'eren', kind: 'settings.email', summary: `Alerts now go to ${to}`, data: { to } });
  return c.json({ ok: true, to });
});

app.post('/email/test', async (c) => {
  const to = await alertAddress(c.env, c.env.DB);
  if (!to) return c.json({ error: 'No alert address yet. Save one first.' }, 400);
  try {
    await sendMail(c.env, to, alertMail(`<b>Test alert</b>\nAlerts from Renar Control reach this inbox.\n${APP_URL}/settings`));
    await setConnection(c.env.DB, 'email', { status: 'ok', meta: { to } });
    return c.json({ ok: true, to });
  } catch (e) {
    const err = (e as Error).message;
    await setConnection(c.env.DB, 'email', { status: 'error', error: err });
    return c.json({ error: err }, 502);
  }
});

const digestIn = z.object({ enabled: z.boolean().optional(), lang: z.enum(['tr', 'en']).optional() });

app.put('/digest', async (c) => {
  const p = digestIn.parse(await readJson(c.req.raw));
  const next = { ...(await digestSettings(c.env.DB)), ...p };
  await setSetting(c.env.DB, 'digest', next);
  await logActivity(c.env.DB, { actor: 'eren', kind: 'settings.digest', summary: next.enabled ? `Morning email on (${next.lang})` : 'Morning email off', data: next });
  return c.json({ ok: true, ...next });
});

app.post('/digest/send', async (c) => {
  try {
    const r = await sendDigest(c.env, c.env.DB, { force: true });
    if (!r.sent) return c.json({ error: r.reason === 'no_address' ? 'No alert address yet. Save one first.' : 'This Worker cannot send email yet.' }, 400);
    return c.json({ ok: true, to: r.to });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 502);
  }
});

// ---------- Telegram (optional) ----------

app.post('/telegram/find', async (c) => {
  try {
    const found = await findChat(c.env, c.env.DB);
    if (!found) return c.json({ found: false });
    await logActivity(c.env.DB, { actor: 'eren', kind: 'settings.telegram', summary: `Telegram connected (${found.chat_title})` });
    return c.json({ found: true, ...found });
  } catch (e) {
    await setConnection(c.env.DB, 'telegram', { status: 'error', error: (e as Error).message });
    return c.json({ error: (e as Error).message }, 502);
  }
});

app.post('/telegram/test', async (c) => {
  try {
    await sendTelegram(c.env, c.env.DB, '<b>Renar Control</b>\nTest alert. Alerts reach you here.');
    await setConnection(c.env.DB, 'telegram', { status: 'ok' });
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 502);
  }
});

export default app;
