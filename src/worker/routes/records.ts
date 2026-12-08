// Notes, tasks and activity that can hang off any record.
import { Hono } from 'hono';
import { z } from 'zod';
import type { ActivityRow, NoteRow, TaskRow } from '../../shared/types';
import { logActivity, newId, now } from '../lib';
import { readJson } from '../http';

function safeParse(s: string) {
  try {
    return JSON.parse(s) as Record<string, unknown>;
  } catch {
    return null;
  }
}

const entityType = z.enum(['lead', 'client', 'project', 'scenario', 'post', 'site']);
const app = new Hono<{ Bindings: Env }>();

// ---------- notes ----------

app.get('/notes', async (c) => {
  const type = entityType.parse(c.req.query('entity_type'));
  const id = z.string().min(1).max(64).parse(c.req.query('entity_id'));
  const rows = await c.env.DB.prepare('SELECT * FROM notes WHERE entity_type = ? AND entity_id = ? ORDER BY created_at DESC').bind(type, id).all<NoteRow>();
  return c.json(rows.results);
});

const noteIn = z.object({ entity_type: entityType, entity_id: z.string().min(1).max(64), body: z.string().trim().min(1).max(20_000) });

app.post('/notes', async (c) => {
  const n = noteIn.parse(await readJson(c.req.raw));
  const t = now();
  const id = newId('n');
  await c.env.DB.prepare('INSERT INTO notes (id, entity_type, entity_id, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, n.entity_type, n.entity_id, n.body, t, t).run();
  await logActivity(c.env.DB, { actor: 'eren', kind: 'note.added', entity_type: n.entity_type, entity_id: n.entity_id, summary: 'Note added' });
  return c.json({ id }, 201);
});

app.patch('/notes/:id', async (c) => {
  const { body } = z.object({ body: z.string().trim().min(1).max(20_000) }).parse(await readJson(c.req.raw));
  await c.env.DB.prepare('UPDATE notes SET body = ?, updated_at = ? WHERE id = ?').bind(body, now(), c.req.param('id')).run();
  return c.json({ ok: true });
});

app.delete('/notes/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM notes WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

// ---------- tasks ----------

app.get('/tasks', async (c) => {
  const type = c.req.query('entity_type');
  const id = c.req.query('entity_id');
  const db = c.env.DB;
  const rows = type && id
    ? await db.prepare('SELECT * FROM tasks WHERE entity_type = ? AND entity_id = ? ORDER BY done_at IS NOT NULL, due_at IS NULL, due_at, created_at').bind(entityType.parse(type), id).all<TaskRow>()
    : await db.prepare('SELECT * FROM tasks WHERE done_at IS NULL ORDER BY due_at IS NULL, due_at, created_at LIMIT 200').all<TaskRow>();
  return c.json(rows.results);
});

const taskIn = z.object({
  title: z.string().trim().min(1).max(500),
  due_at: z.number().int().nullable().optional(),
  entity_type: entityType.nullable().optional(),
  entity_id: z.string().max(64).nullable().optional(),
});

app.post('/tasks', async (c) => {
  const t = taskIn.parse(await readJson(c.req.raw));
  const id = newId('t');
  await c.env.DB.prepare('INSERT INTO tasks (id, entity_type, entity_id, title, due_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, t.entity_type ?? null, t.entity_id ?? null, t.title, t.due_at ?? null, now())
    .run();
  return c.json({ id }, 201);
});

const taskPatch = z.object({ title: z.string().trim().min(1).max(500).optional(), due_at: z.number().int().nullable().optional(), done: z.boolean().optional() });

app.patch('/tasks/:id', async (c) => {
  const p = taskPatch.parse(await readJson(c.req.raw));
  const db = c.env.DB;
  const id = c.req.param('id');
  const task = await db.prepare('SELECT * FROM tasks WHERE id = ?').bind(id).first<TaskRow>();
  if (!task) return c.json({ error: 'not_found' }, 404);
  await db
    .prepare('UPDATE tasks SET title = ?, due_at = ?, done_at = ? WHERE id = ?')
    .bind(p.title ?? task.title, p.due_at !== undefined ? p.due_at : task.due_at, p.done === undefined ? task.done_at : p.done ? now() : null, id)
    .run();
  if (p.done && !task.done_at) {
    await logActivity(db, { actor: 'eren', kind: 'task.done', entity_type: task.entity_type, entity_id: task.entity_id, summary: `Done: ${task.title}`, data: { title: task.title } });
  }
  return c.json({ ok: true });
});

app.delete('/tasks/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM tasks WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

// ---------- activity ----------

app.get('/activity', async (c) => {
  const limit = Math.min(200, Number(c.req.query('limit') ?? 50) || 50);
  const before = Number(c.req.query('before') ?? 0) || Number.MAX_SAFE_INTEGER;
  const type = c.req.query('entity_type');
  const id = c.req.query('entity_id');
  const db = c.env.DB;
  const cols = 'id, at, actor, kind, entity_type, entity_id, summary, data';
  // A client's history includes its projects'.
  const rows = type === 'client' && id
    ? await db.prepare(`SELECT ${cols} FROM activity WHERE ((entity_type = 'client' AND entity_id = ?1) OR (entity_type = 'project' AND entity_id IN (SELECT id FROM projects WHERE client_id = ?1))) AND at < ?2 ORDER BY at DESC LIMIT ?3`).bind(id, before, limit).all<ActivityRow & { data: string | null }>()
    : type && id
    ? await db.prepare('SELECT id, at, actor, kind, entity_type, entity_id, summary, data FROM activity WHERE entity_type = ? AND entity_id = ? AND at < ? ORDER BY at DESC LIMIT ?').bind(type, id, before, limit).all<ActivityRow & { data: string | null }>()
    : await db.prepare('SELECT id, at, actor, kind, entity_type, entity_id, summary, data FROM activity WHERE at < ? ORDER BY at DESC LIMIT ?').bind(before, limit).all<ActivityRow & { data: string | null }>();
  return c.json(rows.results.map((r) => ({ ...r, data: r.data ? safeParse(r.data) : null })));
});

export default app;
