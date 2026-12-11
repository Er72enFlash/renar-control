// Clients and their projects (with a checklist per project).
import { Hono } from 'hono';
import { z } from 'zod';
import type { ChecklistItem, ClientDetail, ClientListRow, ClientRow, LeadRow, ProjectDetail, ProjectListRow, ProjectRow } from '../../shared/types';
import { PACKAGES, PACKAGE_DAYS, PROJECT_STATUSES, addDays, defaultChecklist, istanbulToday, type Package, type ProjectStatus } from '../../shared/clients';
import { logActivity, newId, now } from '../lib';
import { HttpError, readJson } from '../http';

const opt = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const email = z.string().trim().toLowerCase().email().max(200).nullable().optional().or(z.literal('').transform(() => null));
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().or(z.literal('').transform(() => null));
const lang = z.enum(['tr', 'en']);

const STATUS_NAME: Record<ProjectStatus, string> = { onboarding: 'Onboarding', in_progress: 'In progress', review: 'Client review', handed_over: 'Handed over', paused: 'Paused' };

const PROJECT_LIST_SQL = `SELECT p.*, c.name AS client_name,
    (SELECT COUNT(*) FROM project_checklist k WHERE k.project_id = p.id AND k.done_at IS NOT NULL) AS done,
    (SELECT COUNT(*) FROM project_checklist k WHERE k.project_id = p.id) AS total
  FROM projects p JOIN clients c ON c.id = p.client_id`;

/** Insert a project and its default checklist. Returns the statements so callers can batch them with other writes. */
function projectInserts(db: D1Database, p: { id: string; client_id: string; name: string; package: Package; start_date: string; due_date: string | null; lang: 'tr' | 'en' }, t: number) {
  const due = p.due_date ?? addDays(p.start_date, PACKAGE_DAYS[p.package]);
  return [
    db.prepare('INSERT INTO projects (id, client_id, name, package, status, start_date, due_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(p.id, p.client_id, p.name, p.package, 'onboarding', p.start_date, due, t, t),
    ...defaultChecklist(p.package, p.lang).map((label, i) =>
      db.prepare('INSERT INTO project_checklist (id, project_id, label, position) VALUES (?, ?, ?, ?)').bind(newId('k'), p.id, label, i),
    ),
  ];
}

const PKG_NAME: Record<Package, Record<'tr' | 'en', string>> = {
  website: { tr: 'Web sitesi', en: 'Website' },
  automation: { tr: 'Otomasyon', en: 'Automation' },
  both: { tr: 'Web sitesi + otomasyon', en: 'Website + automation' },
};

const projectIn = z.object({
  package: z.enum(PACKAGES),
  name: opt(160),
  start_date: isoDate,
  due_date: isoDate,
  lang: lang.default('tr'),
});

// ======================= clients =======================

export const clients = new Hono<{ Bindings: Env }>();

clients.get('/', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT c.*,
       (SELECT COUNT(*) FROM projects p WHERE p.client_id = c.id) AS projects,
       (SELECT COUNT(*) FROM projects p WHERE p.client_id = c.id AND p.status IN ('onboarding', 'in_progress', 'review')) AS open_projects,
       (SELECT MIN(p.due_date) FROM projects p WHERE p.client_id = c.id AND p.status IN ('onboarding', 'in_progress', 'review')) AS next_due
     FROM clients c ORDER BY c.created_at DESC LIMIT 1000`,
  ).all<ClientListRow>();
  return c.json(rows.results);
});

const clientIn = z.object({
  name: z.string().trim().min(1).max(160),
  contact_name: opt(120),
  email,
  phone: opt(40),
  instagram: opt(120),
  website: opt(300),
  language: lang.default('tr'),
  lead_id: z.string().max(64).nullable().optional(),
  project: projectIn.nullable().optional(),
});

clients.post('/', async (c) => {
  const db = c.env.DB;
  const b = clientIn.parse(await readJson(c.req.raw));
  const t = now();
  const id = newId('c');
  let lead: Pick<LeadRow, 'id' | 'name' | 'stage' | 'client_id'> | null = null;
  if (b.lead_id) {
    lead = await db.prepare('SELECT id, name, stage, client_id FROM leads WHERE id = ?').bind(b.lead_id).first();
    if (!lead) throw new HttpError(404, 'lead_not_found');
    if (lead.client_id) throw new HttpError(409, 'already_client');
  }
  const stmts = [
    db.prepare('INSERT INTO clients (id, name, contact_name, email, phone, instagram, website, language, lead_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, b.name, b.contact_name, b.email ?? null, b.phone, b.instagram, b.website, b.language, lead?.id ?? null, t, t),
  ];
  if (lead) {
    stmts.push(db.prepare("UPDATE leads SET client_id = ?, stage = 'won', updated_at = ? WHERE id = ?").bind(id, t, lead.id));
    // Quotes made for the lead now belong to the client too (payments start from them).
    stmts.push(db.prepare('UPDATE quotes SET client_id = ? WHERE lead_id = ? AND client_id IS NULL').bind(id, lead.id));
  }
  let projectId: string | null = null;
  if (b.project) {
    projectId = newId('p');
    const pl = b.project.lang;
    stmts.push(...projectInserts(db, { id: projectId, client_id: id, name: b.project.name ?? PKG_NAME[b.project.package][pl], package: b.project.package, start_date: b.project.start_date ?? istanbulToday(t), due_date: b.project.due_date ?? null, lang: pl }, t));
  }
  await db.batch(stmts);

  await logActivity(db, { actor: 'eren', kind: 'client.created', entity_type: 'client', entity_id: id, summary: `New client: ${b.name}`, data: { name: b.name, from_lead: !!lead } });
  if (lead) {
    if (lead.stage !== 'won') await logActivity(db, { actor: 'eren', kind: 'lead.stage', entity_type: 'lead', entity_id: lead.id, summary: `${lead.name}: → Won`, data: { name: lead.name, from: lead.stage, to: 'won' } });
    await logActivity(db, { actor: 'eren', kind: 'lead.client', entity_type: 'lead', entity_id: lead.id, summary: `${lead.name}: became a client`, data: { name: lead.name, client_id: id } });
  }
  if (projectId) await logActivity(db, { actor: 'eren', kind: 'project.created', entity_type: 'project', entity_id: projectId, summary: `Project started for ${b.name}`, data: { name: b.name, client_id: id, package: b.project!.package } });
  return c.json({ id, project_id: projectId }, 201);
});

clients.get('/:id', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const client = await db.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first<ClientRow>();
  if (!client) return c.json({ error: 'not_found' }, 404);
  const [projects, lead] = await Promise.all([
    db.prepare(`${PROJECT_LIST_SQL} WHERE p.client_id = ? ORDER BY p.created_at DESC`).bind(id).all<ProjectListRow>(),
    client.lead_id ? db.prepare('SELECT id, name, stage, created_at FROM leads WHERE id = ?').bind(client.lead_id).first<ClientDetail['lead']>() : null,
  ]);
  return c.json<ClientDetail>({ client, projects: projects.results, lead: lead ?? null });
});

const clientPatch = clientIn.omit({ lead_id: true, project: true }).partial();

clients.patch('/:id', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const raw = (await readJson(c.req.raw)) as Record<string, unknown>;
  const p = clientPatch.parse(raw);
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, v] of Object.entries(p)) {
    if (!(k in raw)) continue;
    sets.push(`${k} = ?`);
    vals.push(v ?? null);
  }
  if (!sets.length) return c.json({ ok: true });
  const r = await db.prepare(`UPDATE clients SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).bind(...vals, now(), id).run();
  if (!r.meta.changes) return c.json({ error: 'not_found' }, 404);
  return c.json({ ok: true });
});

clients.delete('/:id', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const client = await db.prepare('SELECT name FROM clients WHERE id = ?').bind(id).first<{ name: string }>();
  if (!client) return c.json({ ok: true });
  const pids = (await db.prepare('SELECT id FROM projects WHERE client_id = ?').bind(id).all<{ id: string }>()).results.map((r) => r.id);
  const stmts = [
    ...pids.flatMap((pid) => [
      db.prepare('DELETE FROM project_checklist WHERE project_id = ?').bind(pid),
      db.prepare('DELETE FROM milestones WHERE project_id = ?').bind(pid),
      db.prepare("DELETE FROM notes WHERE entity_type = 'project' AND entity_id = ?").bind(pid),
      db.prepare("DELETE FROM tasks WHERE entity_type = 'project' AND entity_id = ?").bind(pid),
      db.prepare("DELETE FROM activity WHERE entity_type = 'project' AND entity_id = ?").bind(pid),
    ]),
    db.prepare('DELETE FROM payments WHERE client_id = ?').bind(id),
    db.prepare('DELETE FROM projects WHERE client_id = ?').bind(id),
    db.prepare("DELETE FROM notes WHERE entity_type = 'client' AND entity_id = ?").bind(id),
    db.prepare("DELETE FROM tasks WHERE entity_type = 'client' AND entity_id = ?").bind(id),
    db.prepare("DELETE FROM activity WHERE entity_type = 'client' AND entity_id = ?").bind(id),
    db.prepare('UPDATE leads SET client_id = NULL WHERE client_id = ?').bind(id),
    db.prepare('DELETE FROM clients WHERE id = ?').bind(id),
  ];
  await db.batch(stmts);
  await logActivity(db, { actor: 'eren', kind: 'client.deleted', summary: `Client deleted: ${client.name}`, data: { name: client.name } });
  return c.json({ ok: true });
});

// ======================= projects =======================

export const projects = new Hono<{ Bindings: Env }>();

projects.get('/', async (c) => {
  const rows = await c.env.DB.prepare(`${PROJECT_LIST_SQL} ORDER BY p.due_date IS NULL, p.due_date, p.created_at DESC LIMIT 1000`).all<ProjectListRow>();
  return c.json(rows.results);
});

projects.post('/', async (c) => {
  const db = c.env.DB;
  const b = projectIn.extend({ client_id: z.string().min(1).max(64) }).parse(await readJson(c.req.raw));
  const client = await db.prepare('SELECT name FROM clients WHERE id = ?').bind(b.client_id).first<{ name: string }>();
  if (!client) throw new HttpError(404, 'client_not_found');
  const t = now();
  const id = newId('p');
  await db.batch(projectInserts(db, { id, client_id: b.client_id, name: b.name ?? PKG_NAME[b.package][b.lang], package: b.package, start_date: b.start_date ?? istanbulToday(t), due_date: b.due_date ?? null, lang: b.lang }, t));
  await logActivity(db, { actor: 'eren', kind: 'project.created', entity_type: 'project', entity_id: id, summary: `Project started for ${client.name}`, data: { name: client.name, client_id: b.client_id, package: b.package } });
  return c.json({ id }, 201);
});

async function projectDetail(db: D1Database, id: string): Promise<ProjectDetail | null> {
  const [p, list] = await db.batch([
    db.prepare(`${PROJECT_LIST_SQL} WHERE p.id = ?`).bind(id),
    db.prepare('SELECT * FROM project_checklist WHERE project_id = ? ORDER BY position, rowid').bind(id),
  ]);
  const project = p.results[0] as ProjectListRow | undefined;
  return project ? { project, checklist: list.results as ChecklistItem[] } : null;
}

projects.get('/:id', async (c) => {
  const d = await projectDetail(c.env.DB, c.req.param('id'));
  return d ? c.json(d) : c.json({ error: 'not_found' }, 404);
});

const projectPatch = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  package: z.enum(PACKAGES).optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  start_date: isoDate,
  due_date: isoDate,
  handover_notes: opt(10_000),
});

projects.patch('/:id', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const raw = (await readJson(c.req.raw)) as Record<string, unknown>;
  const p = projectPatch.parse(raw);
  const cur = await db.prepare('SELECT p.status, p.name, p.client_id, c.name AS client_name FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = ?')
    .bind(id).first<Pick<ProjectRow, 'status' | 'name' | 'client_id'> & { client_name: string }>();
  if (!cur) return c.json({ error: 'not_found' }, 404);
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, v] of Object.entries(p)) {
    if (!(k in raw)) continue;
    sets.push(`${k} = ?`);
    vals.push(v ?? null);
  }
  const t = now();
  const moved = p.status && p.status !== cur.status;
  if (moved) {
    sets.push('handed_over_at = ?');
    vals.push(p.status === 'handed_over' ? t : null);
  }
  if (!sets.length) return c.json({ ok: true });
  await db.prepare(`UPDATE projects SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).bind(...vals, t, id).run();
  if (moved) {
    await logActivity(db, {
      actor: 'eren', kind: 'project.status', entity_type: 'project', entity_id: id,
      summary: `${cur.client_name} · ${cur.name}: ${STATUS_NAME[cur.status]} → ${STATUS_NAME[p.status!]}`,
      data: { name: cur.client_name, project: cur.name, client_id: cur.client_id, from: cur.status, to: p.status },
    });
  }
  return c.json({ ok: true });
});

projects.delete('/:id', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const cur = await db.prepare('SELECT p.name, c.name AS client_name FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = ?').bind(id).first<{ name: string; client_name: string }>();
  if (!cur) return c.json({ ok: true });
  await db.batch([
    db.prepare('DELETE FROM project_checklist WHERE project_id = ?').bind(id),
    db.prepare('DELETE FROM milestones WHERE project_id = ?').bind(id),
    db.prepare("DELETE FROM notes WHERE entity_type = 'project' AND entity_id = ?").bind(id),
    db.prepare("DELETE FROM tasks WHERE entity_type = 'project' AND entity_id = ?").bind(id),
    db.prepare("DELETE FROM activity WHERE entity_type = 'project' AND entity_id = ?").bind(id),
    db.prepare('UPDATE payments SET project_id = NULL WHERE project_id = ?').bind(id),
    db.prepare('DELETE FROM projects WHERE id = ?').bind(id),
  ]);
  await logActivity(db, { actor: 'eren', kind: 'project.deleted', summary: `Project deleted: ${cur.client_name} · ${cur.name}`, data: { name: cur.client_name, project: cur.name } });
  return c.json({ ok: true });
});

// ---------- checklist ----------

projects.post('/:id/checklist', async (c) => {
  const db = c.env.DB;
  const pid = c.req.param('id');
  const { label } = z.object({ label: z.string().trim().min(1).max(300) }).parse(await readJson(c.req.raw));
  const exists = await db.prepare('SELECT COALESCE(MAX(position), -1) AS pos, COUNT(*) AS n FROM projects p LEFT JOIN project_checklist k ON k.project_id = p.id WHERE p.id = ?').bind(pid).first<{ pos: number; n: number }>();
  if (!exists?.n) return c.json({ error: 'not_found' }, 404);
  const id = newId('k');
  await db.prepare('INSERT INTO project_checklist (id, project_id, label, position) VALUES (?, ?, ?, ?)').bind(id, pid, label, exists.pos + 1).run();
  await db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').bind(now(), pid).run();
  return c.json({ id }, 201);
});

projects.patch('/:id/checklist/:item', async (c) => {
  const db = c.env.DB;
  const raw = (await readJson(c.req.raw)) as Record<string, unknown>;
  const p = z.object({ done: z.boolean().optional(), label: z.string().trim().min(1).max(300).optional() }).parse(raw);
  const t = now();
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (p.done !== undefined) {
    sets.push('done_at = ?');
    vals.push(p.done ? t : null);
  }
  if (p.label !== undefined) {
    sets.push('label = ?');
    vals.push(p.label);
  }
  if (!sets.length) return c.json({ ok: true });
  const r = await db.prepare(`UPDATE project_checklist SET ${sets.join(', ')} WHERE id = ? AND project_id = ?`).bind(...vals, c.req.param('item'), c.req.param('id')).run();
  if (!r.meta.changes) return c.json({ error: 'not_found' }, 404);
  await db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').bind(t, c.req.param('id')).run();
  return c.json({ ok: true });
});

projects.delete('/:id/checklist/:item', async (c) => {
  await c.env.DB.prepare('DELETE FROM project_checklist WHERE id = ? AND project_id = ?').bind(c.req.param('item'), c.req.param('id')).run();
  return c.json({ ok: true });
});
