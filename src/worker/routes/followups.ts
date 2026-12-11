// Follow-ups: list, "done" (sent a follow-up) and "snooze 2 days".
import { Hono } from 'hono';
import { z } from 'zod';
import { loadNudges, markContacted, quoteFollowedUp, snoozeUntil } from '../followups';
import { logActivity, now } from '../lib';
import { readJson } from '../http';

const app = new Hono<{ Bindings: Env }>();

app.get('/', async (c) => c.json(await loadNudges(c.env.DB)));

const target = z.object({ lead_id: z.string().max(40).nullable().optional(), quote_id: z.string().max(40).nullable().optional() });

app.post('/done', async (c) => {
  const b = target.extend({ how: z.enum(['email', 'phone', 'whatsapp', 'other']).default('other') }).parse(await readJson(c.req.raw));
  const t = now();
  let ok = false;
  if (b.lead_id) ok = await markContacted(c.env.DB, b.lead_id, b.how, t);
  if (b.quote_id) ok = (await quoteFollowedUp(c.env.DB, b.quote_id, b.how, t)) || ok;
  return ok ? c.json({ ok: true }) : c.json({ error: 'not_found' }, 404);
});

app.post('/snooze', async (c) => {
  const b = target.extend({ step: z.string().trim().min(1).max(300) }).parse(await readJson(c.req.raw));
  const db = c.env.DB;
  const t = now();
  const until = snoozeUntil(t);
  if (b.lead_id) {
    // A lead is snoozed by giving it a next step; it comes back on Today when that is due.
    const lead = await db.prepare('SELECT name FROM leads WHERE id = ?').bind(b.lead_id).first<{ name: string }>();
    if (!lead) return c.json({ error: 'not_found' }, 404);
    await db.prepare('UPDATE leads SET next_step = ?, next_step_at = ?, updated_at = ? WHERE id = ?').bind(b.step, until, t, b.lead_id).run();
    await logActivity(db, { actor: 'eren', kind: 'lead.next_step', entity_type: 'lead', entity_id: b.lead_id, summary: `${lead.name}: next step “${b.step}”`, data: { name: lead.name, step: b.step } });
  }
  if (b.quote_id) await db.prepare('UPDATE quotes SET snooze_until = ? WHERE id = ?').bind(until, b.quote_id).run();
  return c.json({ ok: true, until });
});

export default app;
