// The Inbox page: hello@ emails and website form messages in one list.
import { Hono } from 'hono';
import { z } from 'zod';
import type { InboxItem, InboxListRow, InboxResponse } from '../../shared/types';
import { INBOX_VIEWS } from '../../shared/inbox';
import { readJson } from '../http';
import { logActivity, now } from '../lib';
import { markContacted } from '../followups';
import { addLead } from '../leads';
import { APP_URL } from '../email';

const app = new Hono<{ Bindings: Env }>();

const LIST_COLS = `i.id, i.kind, i.status, i.auto, i.from_email, i.from_name, i.subject, i.snippet, i.lead_id, i.client_id,
  l.name AS lead_name, l.stage AS lead_stage, c.name AS client_name, i.received_at, i.read_at, i.done_at,
  (i.attachments IS NOT NULL) AS has_files`;
const FROM = 'FROM inbox i LEFT JOIN leads l ON l.id = i.lead_id LEFT JOIN clients c ON c.id = i.client_id';

const WHERE: Record<(typeof INBOX_VIEWS)[number], string> = {
  open: "i.status = 'open' AND i.auto = 0",
  auto: "i.status = 'open' AND i.auto = 1",
  done: "i.status = 'done'",
  spam: "i.status = 'spam'",
};

/** Mail a person wrote that still waits for Eren (Today page, digest, rail count). */
export async function openMail(db: D1Database, limit = 20) {
  // A new lead's first email already shows as "waiting for a reply"; don't list it twice.
  const r = await db
    .prepare(`SELECT ${LIST_COLS} ${FROM} WHERE ${WHERE.open} AND i.kind = 'email' AND NOT (l.id IS NOT NULL AND l.first_reply_at IS NULL AND l.stage = 'new') ORDER BY i.received_at LIMIT ?`)
    .bind(limit * 3)
    .all<InboxListRow>();
  // One row per person: their oldest unanswered email.
  const seen = new Set<string>();
  return r.results.filter((x) => {
    const k = x.from_email ?? x.id;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, limit);
}

app.get('/', async (c) => {
  const db = c.env.DB;
  const view = z.enum(INBOX_VIEWS).catch('open').parse(c.req.query('view'));
  const q = (c.req.query('q') ?? '').trim().slice(0, 80);
  const like = `%${q.replace(/[%_]/g, '')}%`;
  const search = q ? ' AND (i.from_email LIKE ?1 OR i.from_name LIKE ?1 OR i.subject LIKE ?1 OR i.body LIKE ?1)' : '';
  const order = view === 'open' ? 'i.received_at' : 'i.received_at DESC';
  const list = db.prepare(`SELECT ${LIST_COLS} ${FROM} WHERE ${WHERE[view]}${search} ORDER BY ${order} LIMIT 300`);
  const [items, counts, conn, ig] = await db.batch([
    q ? list.bind(like) : list,
    db.prepare(
      `SELECT COALESCE(SUM(status = 'open' AND auto = 0), 0) AS open, COALESCE(SUM(status = 'open' AND auto = 1), 0) AS auto,
              COALESCE(SUM(status = 'done'), 0) AS done, COALESCE(SUM(status = 'spam'), 0) AS spam FROM inbox`,
    ),
    db.prepare("SELECT MAX(received_at) AS at FROM inbox WHERE kind = 'email'"),
    db.prepare("SELECT status FROM connections WHERE id = 'instagram_dm'"),
  ]);
  const last = (conn.results[0] as { at: number | null }).at;
  return c.json<InboxResponse>({
    items: items.results as InboxListRow[],
    counts: counts.results[0] as InboxResponse['counts'],
    email_connected: last != null,
    last_email_at: last,
    instagram: (ig.results[0] as { status: string } | undefined)?.status === 'ok',
  });
});

app.get('/:id', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const row = await db
    .prepare(`SELECT ${LIST_COLS}, i.to_email, i.body, i.message_id, i.attachments ${FROM} WHERE i.id = ?`)
    .bind(id)
    .first<InboxListRow & { to_email: string | null; body: string | null; message_id: string | null; attachments: string | null }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  const t = now();
  const [thread, lead] = await db.batch([
    row.from_email
      ? db.prepare(`SELECT ${LIST_COLS} ${FROM} WHERE i.from_email = ? AND i.id != ? AND i.status != 'spam' ORDER BY i.received_at DESC LIMIT 10`).bind(row.from_email, id)
      : db.prepare(`SELECT ${LIST_COLS} ${FROM} WHERE 0`),
    db.prepare('SELECT id, name, source, stage, language, company, sector, phone, email, call_at, first_reply_at FROM leads WHERE id = ?').bind(row.lead_id ?? ''),
    ...(row.read_at ? [] : [db.prepare('UPDATE inbox SET read_at = ? WHERE id = ?').bind(t, id)]),
  ]);
  let attachments: InboxItem['attachments'] = [];
  try { attachments = row.attachments ? JSON.parse(row.attachments) : []; } catch { attachments = []; }
  return c.json<InboxItem>({
    ...row,
    read_at: row.read_at ?? t,
    attachments,
    thread: thread.results as InboxListRow[],
    lead: (lead.results[0] as InboxItem['lead']) ?? null,
  });
});

async function getRow(db: D1Database, id: string) {
  return db.prepare('SELECT id, kind, status, from_email, from_name, subject, lead_id, client_id FROM inbox WHERE id = ?').bind(id)
    .first<{ id: string; kind: string; status: string; from_email: string | null; from_name: string | null; subject: string | null; lead_id: string | null; client_id: string | null }>();
}

const who = (r: { from_name: string | null; from_email: string | null }) => r.from_name || r.from_email || 'unknown';

/** Done, back to open, spam, or not spam. Spam also catches the sender's future mail. */
app.post('/:id/status', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const { status } = z.object({ status: z.enum(['open', 'done', 'spam']) }).parse(await readJson(c.req.raw));
  const row = await getRow(db, id);
  if (!row) return c.json({ error: 'not_found' }, 404);
  const t = now();
  const stmts = [db.prepare('UPDATE inbox SET status = ?, done_at = ?, read_at = COALESCE(read_at, ?) WHERE id = ?').bind(status, status === 'done' ? t : null, t, id)];
  if (row.status === 'spam' && status !== 'spam' && row.from_email) {
    // "Not spam": release the sender's other mail too.
    stmts.push(db.prepare("UPDATE inbox SET status = 'open' WHERE from_email = ? AND status = 'spam'").bind(row.from_email));
  }
  await db.batch(stmts);
  if (status === 'spam') await logActivity(db, { actor: 'eren', kind: 'inbox.spam', summary: `Marked as spam: ${who(row)}`, data: { name: who(row) } });
  return c.json({ ok: true });
});

/** Close many at once (e.g. all notifications). */
app.post('/done', async (c) => {
  const db = c.env.DB;
  const { ids } = z.object({ ids: z.array(z.string().max(40)).min(1).max(300) }).parse(await readJson(c.req.raw));
  const t = now();
  await db.batch(ids.map((id) => db.prepare("UPDATE inbox SET status = 'done', done_at = ?, read_at = COALESCE(read_at, ?) WHERE id = ? AND status = 'open'").bind(t, t, id)));
  return c.json({ ok: true, n: ids.length });
});

/** "I answered it": closes the message and, for a lead, counts as the reply. */
app.post('/:id/replied', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const { how } = z.object({ how: z.enum(['email', 'phone', 'whatsapp', 'other']).default('email') }).parse(await readJson(c.req.raw));
  const row = await getRow(db, id);
  if (!row) return c.json({ error: 'not_found' }, 404);
  const t = now();
  await db.prepare("UPDATE inbox SET status = 'done', done_at = ?, read_at = COALESCE(read_at, ?) WHERE id = ?").bind(t, t, id).run();
  if (row.lead_id) await markContacted(db, row.lead_id, how, t);
  else
    await logActivity(db, {
      actor: 'eren', kind: 'inbox.replied', entity_type: row.client_id ? 'client' : null, entity_id: row.client_id,
      summary: `Replied to ${who(row)} by ${how}`, data: { name: who(row), how },
    });
  return c.json({ ok: true });
});

/** Turn an email into a lead (or link it to an existing one with the same address). */
app.post('/:id/lead', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const p = z
    .object({ name: z.string().trim().min(1).max(120), company: z.string().trim().max(120).nullish(), language: z.enum(['tr', 'en']) })
    .parse(await readJson(c.req.raw));
  const row = await db.prepare('SELECT id, kind, from_email, subject, body, received_at, lead_id FROM inbox WHERE id = ?').bind(id)
    .first<{ id: string; kind: string; from_email: string | null; subject: string | null; body: string | null; received_at: number; lead_id: string | null }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.lead_id) return c.json({ id: row.lead_id, existing: true });
  const message = [row.subject, row.body].filter(Boolean).join('\n\n').slice(0, 2000) || null;
  const { id: leadId } = await addLead(
    c.env, db,
    {
      source: 'email', name: p.name, email: row.from_email, phone: null, company: p.company || null, website: null, language: p.language,
      interest: 'unknown', message, stage: 'new', sector: null, budget: null, problems: null, wants_call: null, package: null,
      has_business: null, demo: null, page: null, created_at: row.received_at, note: null,
    },
    { actor: 'eren', alert: false, appUrl: APP_URL, inbox: false },
  );
  // Every email from this address now belongs to the lead.
  if (row.from_email) await db.prepare('UPDATE inbox SET lead_id = ? WHERE from_email = ? AND lead_id IS NULL').bind(leadId, row.from_email).run();
  else await db.prepare('UPDATE inbox SET lead_id = ? WHERE id = ?').bind(leadId, id).run();
  return c.json({ id: leadId, existing: false });
});

app.delete('/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM inbox WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

export default app;
