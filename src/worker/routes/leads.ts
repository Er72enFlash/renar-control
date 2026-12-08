// Leads: list, read, create, edit, stage moves, CSV import.
import { Hono } from 'hono';
import { z } from 'zod';
import type { ImportResult, LeadRow } from '../../shared/types';
import { INTERESTS, STAGES, detectKind, fromDemoRow, fromEnquiryRow, type LeadInput, type Stage } from '../../shared/leads';
import { logActivity, now } from '../lib';
import { HttpError, readJson } from '../http';
import { addLead, importLeads } from '../leads';

const app = new Hono<{ Bindings: Env }>();

const STAGE_NAME: Record<Stage, string> = { new: 'New', contacted: 'Contacted', call: 'Call booked', proposal: 'Proposal', won: 'Won', lost: 'Lost' };

app.get('/', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT id, source, name, email, phone, company, website, instagram, language, interest, substr(message, 1, 300) AS message, stage, lost_reason,
       next_step, next_step_at, call_at, first_reply_at, last_contact_at, sector, budget, problems, wants_call, package, has_business, demo, page, client_id, created_at, updated_at
     FROM leads ORDER BY created_at DESC LIMIT 2000`,
  ).all<LeadRow>();
  return c.json(rows.results);
});

app.get('/:id', async (c) => {
  const row = await c.env.DB.prepare('SELECT * FROM leads WHERE id = ?').bind(c.req.param('id')).first<LeadRow>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  return c.json(row);
});

const opt = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));

const leadIn = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email().max(200).nullable().optional().or(z.literal('').transform(() => null)),
  phone: opt(40),
  company: opt(200),
  website: opt(300),
  language: z.enum(['tr', 'en']).default('tr'),
  interest: z.enum(INTERESTS).default('unknown'),
  message: opt(5000),
  sector: opt(120),
});

app.post('/', async (c) => {
  const b = leadIn.parse(await readJson(c.req.raw));
  const l: LeadInput = {
    source: 'manual', name: b.name, email: b.email ?? null, phone: b.phone ?? null, company: b.company ?? null, website: b.website ?? null,
    language: b.language, interest: b.interest, message: b.message ?? null, stage: 'new', sector: b.sector ?? null, budget: null, problems: null,
    wants_call: null, package: null, has_business: null, demo: null, page: null, created_at: now(), note: null,
  };
  const r = await addLead(c.env, c.env.DB, l, { actor: 'eren', alert: false });
  return c.json({ id: r.id }, 201);
});

const leadPatch = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  email: z.string().trim().toLowerCase().email().max(200).nullable().optional().or(z.literal('').transform(() => null)),
  phone: opt(40),
  company: opt(200),
  website: opt(300),
  instagram: opt(120),
  sector: opt(120),
  budget: opt(120),
  language: z.enum(['tr', 'en']).optional(),
  interest: z.enum(INTERESTS).optional(),
  stage: z.enum(STAGES).optional(),
  lost_reason: opt(500),
  next_step: opt(300),
  next_step_at: z.number().int().nullable().optional(),
  call_at: z.number().int().nullable().optional(),
});

app.patch('/:id', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const raw = (await readJson(c.req.raw)) as Record<string, unknown>;
  const p = leadPatch.parse(raw);
  const lead = await db.prepare('SELECT * FROM leads WHERE id = ?').bind(id).first<LeadRow>();
  if (!lead) return c.json({ error: 'not_found' }, 404);

  // Only fields actually sent are written (zod fills optional fields with null via transform).
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, v] of Object.entries(p)) {
    if (!(k in raw)) continue;
    sets.push(`${k} = ?`);
    vals.push(v ?? null);
  }
  const t = now();
  const moved = p.stage && p.stage !== lead.stage;
  if (moved && lead.first_reply_at == null && p.stage !== 'new' && p.stage !== 'lost') {
    sets.push('first_reply_at = ?');
    vals.push(t);
  }
  if (!sets.length) return c.json({ ok: true });
  sets.push('updated_at = ?');
  vals.push(t);
  await db.prepare(`UPDATE leads SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();

  if (moved) {
    const reason = p.stage === 'lost' && p.lost_reason ? ` (${p.lost_reason})` : '';
    await logActivity(db, { actor: 'eren', kind: 'lead.stage', entity_type: 'lead', entity_id: id, summary: `${lead.name}: ${STAGE_NAME[lead.stage]} → ${STAGE_NAME[p.stage!]}${reason}`, data: { name: lead.name, from: lead.stage, to: p.stage, reason: p.stage === 'lost' ? p.lost_reason ?? null : null } });
  }
  if ('next_step' in raw || 'next_step_at' in raw) {
    const step = p.next_step ?? lead.next_step;
    if (step) await logActivity(db, { actor: 'eren', kind: 'lead.next_step', entity_type: 'lead', entity_id: id, summary: `${lead.name}: next step “${step}”`, data: { name: lead.name, step } });
  }
  return c.json({ ok: true });
});

/** "I replied / called just now": sets first reply + last contact, moves New → Contacted. */
app.post('/:id/contacted', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const { how } = z.object({ how: z.enum(['email', 'phone', 'whatsapp', 'other']).default('other') }).parse(await readJson(c.req.raw));
  const lead = await db.prepare('SELECT name, stage FROM leads WHERE id = ?').bind(id).first<Pick<LeadRow, 'name' | 'stage'>>();
  if (!lead) return c.json({ error: 'not_found' }, 404);
  const t = now();
  await db
    .prepare(`UPDATE leads SET first_reply_at = COALESCE(first_reply_at, ?1), last_contact_at = ?1, stage = CASE WHEN stage = 'new' THEN 'contacted' ELSE stage END, updated_at = ?1 WHERE id = ?2`)
    .bind(t, id)
    .run();
  await logActivity(db, { actor: 'eren', kind: 'lead.contacted', entity_type: 'lead', entity_id: id, summary: `${lead.name}: contacted by ${how}`, data: { name: lead.name, how } });
  return c.json({ ok: true });
});

app.delete('/:id', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const lead = await db.prepare('SELECT name FROM leads WHERE id = ?').bind(id).first<{ name: string }>();
  if (!lead) return c.json({ ok: true });
  await db.batch([
    db.prepare('DELETE FROM leads WHERE id = ?').bind(id),
    db.prepare("DELETE FROM notes WHERE entity_type = 'lead' AND entity_id = ?").bind(id),
    db.prepare("DELETE FROM tasks WHERE entity_type = 'lead' AND entity_id = ?").bind(id),
    db.prepare("DELETE FROM activity WHERE entity_type = 'lead' AND entity_id = ?").bind(id),
  ]);
  await logActivity(db, { actor: 'eren', kind: 'lead.deleted', summary: `Lead deleted: ${lead.name}`, data: { name: lead.name } });
  return c.json({ ok: true });
});

// ---------- CSV import (the app parses the file; rows arrive as objects keyed by header) ----------

const importIn = z.object({
  dry_run: z.boolean().default(true),
  headers: z.array(z.string().max(80)).max(60),
  rows: z.array(z.record(z.string().max(80), z.string().max(6000))).max(5000),
});

app.post('/import', async (c) => {
  const b = importIn.parse(await readJson(c.req.raw, 4 * 1024 * 1024));
  const kind = detectKind(b.headers);
  if (!kind) throw new HttpError(400, 'unknown_sheet');
  const map = kind === 'enquiries' ? fromEnquiryRow : fromDemoRow;
  const items: LeadInput[] = [];
  let invalid = 0;
  for (const r of b.rows) {
    const l = map(r);
    if (l) items.push(l);
    else invalid++;
  }
  const r = await importLeads(c.env.DB, items, b.dry_run);
  if (!b.dry_run && r.created) {
    await logActivity(c.env.DB, { actor: 'eren', kind: 'lead.import', summary: `Imported ${r.created} leads from the ${kind === 'enquiries' ? 'Enquiries' : 'demo Leads'} sheet`, data: { n: r.created, kind } });
  }
  return c.json<ImportResult>({ kind, total: b.rows.length, created: r.created, duplicates: r.duplicates, invalid, dry_run: b.dry_run });
});

export default app;
