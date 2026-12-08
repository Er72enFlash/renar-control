import { Hono } from 'hono';
import { z } from 'zod';
import type { AlertRow, AlertRule, Connection, SettingsResponse } from '../../shared/types';
import { getSetting, logActivity, secret, setConnection, setSetting } from '../lib';
import { findChat, sendTelegram } from '../telegram';
import { readJson } from '../http';

const SECRET_NAMES = ['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'OWNER_EMAIL', 'MAKE_API_TOKEN', 'TELEGRAM_BOT_TOKEN', 'WEBHOOK_SECRET', 'CALCOM_WEBHOOK_SECRET', 'CF_API_TOKEN', 'GITHUB_TOKEN', 'INSTAGRAM_TOKEN'] as const;

const app = new Hono<{ Bindings: Env }>();

app.get('/', async (c) => {
  const db = c.env.DB;
  const [conns, rules, alerts, tg] = await Promise.all([
    db.prepare('SELECT * FROM connections ORDER BY id').all<Omit<Connection, 'meta'> & { meta: string | null }>(),
    db.prepare('SELECT * FROM alert_rules').all<AlertRule>(),
    db.prepare('SELECT id, rule, fired_at, message, delivered, deliver_error FROM alerts ORDER BY fired_at DESC LIMIT 30').all<AlertRow>(),
    getSetting<{ chat_id: string; chat_title: string }>(db, 'telegram'),
  ]);
  const body: SettingsResponse = {
    connections: conns.results.map((r) => ({ ...r, meta: r.meta ? JSON.parse(r.meta) : null })),
    rules: rules.results,
    alerts: alerts.results,
    secrets: Object.fromEntries(SECRET_NAMES.map((n) => [n, !!secret(c.env, n)])),
    telegram: { chat_id: tg?.chat_id ?? null, chat_title: tg?.chat_title ?? null },
  };
  return c.json(body);
});

const ruleIn = z.object({ enabled: z.boolean().optional(), threshold: z.number().min(0.1).max(1).nullable().optional() });

app.patch('/rules/:id', async (c) => {
  const id = z.enum(['new_lead', 'run_failed', 'scenario_off', 'site_down', 'ops_80']).parse(c.req.param('id'));
  const p = ruleIn.parse(await readJson(c.req.raw));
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
