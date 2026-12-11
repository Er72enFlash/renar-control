// Ready-made replies (templates, kind lead_reply). The starting set is written on first read.
import { Hono } from 'hono';
import { z } from 'zod';
import { DEFAULT_REPLIES, REPLY_SEED_VERSION, type ReplyTemplate } from '../../shared/replies';
import { getSetting, logActivity, newId, now, setSetting } from '../lib';
import { readJson } from '../http';

const app = new Hono<{ Bindings: Env }>();
const KIND = 'lead_reply';

async function list(db: D1Database) {
  return (
    await db.prepare('SELECT id, name, language, subject, body, position FROM templates WHERE kind = ? ORDER BY language DESC, position, name').bind(KIND).all<ReplyTemplate>()
  ).results;
}

app.get('/', async (c) => {
  const db = c.env.DB;
  let rows = await list(db);
  // Write the starting texts once; later versions add only their new ones (deleted ones stay deleted).
  const seeded = (await getSetting<number>(db, 'reply_seed')) ?? (rows.length ? 1 : 0);
  if (seeded < REPLY_SEED_VERSION) {
    const t = now();
    const add = DEFAULT_REPLIES.filter((r) => (r.v ?? 1) > seeded);
    if (add.length) {
      await db.batch(
        add.map((r) =>
          db
            .prepare('INSERT OR IGNORE INTO templates (id, kind, name, language, subject, body, position, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(`tpl_${r.key}_${r.language}`, KIND, r.name, r.language, r.subject, r.body, r.position, t),
        ),
      );
    }
    await setSetting(db, 'reply_seed', REPLY_SEED_VERSION);
    rows = await list(db);
  }
  return c.json(rows);
});

const tplIn = z.object({
  name: z.string().trim().min(1).max(80),
  language: z.enum(['tr', 'en']),
  subject: z.string().trim().max(200).nullable().optional().transform((v) => v || null),
  body: z.string().trim().min(1).max(5000),
  position: z.number().int().min(0).max(999).optional(),
});

app.post('/', async (c) => {
  const b = tplIn.parse(await readJson(c.req.raw));
  const id = newId('tpl');
  const pos = b.position ?? ((await c.env.DB.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM templates WHERE kind = ?').bind(KIND).first<{ p: number }>())?.p ?? 0);
  await c.env.DB.prepare('INSERT INTO templates (id, kind, name, language, subject, body, position, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, KIND, b.name, b.language, b.subject ?? null, b.body, pos, now())
    .run();
  await logActivity(c.env.DB, { actor: 'eren', kind: 'template.saved', summary: `Reply template added: ${b.name}`, data: { name: b.name } });
  return c.json({ id }, 201);
});

app.put('/:id', async (c) => {
  const b = tplIn.parse(await readJson(c.req.raw));
  const r = await c.env.DB.prepare('UPDATE templates SET name = ?, language = ?, subject = ?, body = ?, position = COALESCE(?, position), updated_at = ? WHERE id = ? AND kind = ?')
    .bind(b.name, b.language, b.subject ?? null, b.body, b.position ?? null, now(), c.req.param('id'), KIND)
    .run();
  if (!r.meta.changes) return c.json({ error: 'not_found' }, 404);
  await logActivity(c.env.DB, { actor: 'eren', kind: 'template.saved', summary: `Reply template saved: ${b.name}`, data: { name: b.name } });
  return c.json({ ok: true });
});

app.delete('/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM templates WHERE id = ? AND kind = ?').bind(c.req.param('id'), KIND).run();
  return c.json({ ok: true });
});

export default app;
