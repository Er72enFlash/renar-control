// Content: the post pipeline (idea → posted) and Instagram numbers.
import { Hono } from 'hono';
import { z } from 'zod';
import { POST_FORMATS, POST_STAGES, QA_CHECKS, type ContentResponse, type Instagram, type PostRow } from '../../shared/types';
import { logActivity, newId, now } from '../lib';
import { readJson } from '../http';
import { refreshInstagram } from '../instagram';
import { feed } from './website';

const app = new Hono<{ Bindings: Env }>();

type RawPost = Omit<PostRow, 'qa' | 'results'> & { qa: string | null; results: string | null };
const parse = (r: RawPost): PostRow => ({ ...r, qa: r.qa ? JSON.parse(r.qa) : null, results: r.results ? JSON.parse(r.results) : null });

const STAGE_NAME: Record<PostRow['stage'], string> = { idea: 'Idea', script: 'Script', designed: 'Designed', qa_passed: 'QA passed', scheduled: 'Scheduled', posted: 'Posted' };

app.get('/', async (c) => {
  const db = c.env.DB;
  const [posts, instagram] = await Promise.all([
    db.prepare('SELECT id, title, format, stage, planned_date, posted_at, caption_tr, caption_en, qa, results, instagram_url, created_at, updated_at FROM posts ORDER BY created_at DESC LIMIT 1000').all<RawPost>(),
    feed<Instagram>(db, 'instagram', 'instagram'),
  ]);
  return c.json<ContentResponse>({ posts: posts.results.map(parse), instagram });
});

app.post('/instagram/refresh', async (c) => {
  await refreshInstagram(c.env, c.env.DB, true);
  return c.json(await feed<Instagram>(c.env.DB, 'instagram', 'instagram'));
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().or(z.literal('').transform(() => null));
const text = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const count = z.number().int().min(0).max(100_000_000).nullable().optional();

app.post('/posts', async (c) => {
  const b = z
    .object({ title: z.string().trim().min(1).max(200), format: z.enum(POST_FORMATS).default('carousel'), stage: z.enum(POST_STAGES).default('idea'), planned_date: isoDate })
    .parse(await readJson(c.req.raw));
  const t = now();
  const id = newId('po');
  await c.env.DB.prepare('INSERT INTO posts (id, title, format, stage, planned_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, b.title, b.format, b.stage, b.planned_date ?? null, t, t)
    .run();
  await logActivity(c.env.DB, { actor: 'eren', kind: 'post.created', entity_type: 'post', entity_id: id, summary: `Post idea: ${b.title}`, data: { name: b.title } });
  return c.json({ id }, 201);
});

const postPatch = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  format: z.enum(POST_FORMATS).optional(),
  stage: z.enum(POST_STAGES).optional(),
  planned_date: isoDate,
  caption_tr: text(2200),
  caption_en: text(2200),
  instagram_url: z.string().trim().url().max(300).refine((u) => /^https:\/\/(www\.)?instagram\.com\//.test(u), 'instagram_url').nullable().optional().or(z.literal('').transform(() => null)),
  qa: z.partialRecord(z.enum(QA_CHECKS), z.number().int()).nullable().optional(),
  results: z.object({ reach: count, likes: count, comments: count, saves: count, shares: count, follows: count }).nullable().optional(),
});

app.patch('/posts/:id', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const raw = (await readJson(c.req.raw)) as Record<string, unknown>;
  const p = postPatch.parse(raw);
  const cur = await db.prepare('SELECT title, stage, posted_at FROM posts WHERE id = ?').bind(id).first<Pick<PostRow, 'title' | 'stage' | 'posted_at'>>();
  if (!cur) return c.json({ error: 'not_found' }, 404);
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, v] of Object.entries(p)) {
    if (!(k in raw)) continue;
    sets.push(`${k} = ?`);
    vals.push(k === 'qa' || k === 'results' ? (v == null ? null : JSON.stringify(v)) : (v ?? null));
  }
  const t = now();
  const moved = p.stage && p.stage !== cur.stage;
  if (moved && p.stage === 'posted' && !cur.posted_at) {
    sets.push('posted_at = ?');
    vals.push(t);
  } else if (moved && cur.stage === 'posted') {
    sets.push('posted_at = NULL');
  }
  if (!sets.length) return c.json({ ok: true });
  await db.prepare(`UPDATE posts SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).bind(...vals, t, id).run();
  if (moved) {
    await logActivity(db, { actor: 'eren', kind: 'post.stage', entity_type: 'post', entity_id: id, summary: `${cur.title}: ${STAGE_NAME[cur.stage]} → ${STAGE_NAME[p.stage!]}`, data: { name: cur.title, from: cur.stage, to: p.stage } });
  }
  return c.json({ ok: true });
});

app.delete('/posts/:id', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  await db.batch([
    db.prepare('DELETE FROM posts WHERE id = ?').bind(id),
    db.prepare("DELETE FROM notes WHERE entity_type = 'post' AND entity_id = ?").bind(id),
    db.prepare("DELETE FROM tasks WHERE entity_type = 'post' AND entity_id = ?").bind(id),
  ]);
  return c.json({ ok: true });
});

export default app;
