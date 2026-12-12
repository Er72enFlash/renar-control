// The inbox: hello@ emails arrive here through Email Routing ("Send to a Worker"), and website
// form messages are added when a lead with a message is created. Every email is still forwarded
// to Gmail first, so nothing is lost if storing fails.
import PostalMime from 'postal-mime';
import { cleanBody, htmlToText, isAutoMail, PRUNE_DAYS, snippetOf } from '../shared/inbox';
import { alertAddress } from './email';
import { log, logActivity, newId, now, setConnection, truncate } from './lib';

const DAY = 86_400_000;
/** Bigger emails are forwarded but stored from their headers only (the text is in Gmail). */
const PARSE_MAX = 8 * 1024 * 1024;
const OWN_DOMAIN = /@renarstudio\.com$/i;

const lower = (s: string | null | undefined) => (s ?? '').trim().toLowerCase() || null;

/** The newest lead and the client with this email address, if any. */
export async function matchSender(db: D1Database, email: string | null) {
  if (!email) return { lead_id: null, client_id: null };
  const [lead, client] = await db.batch([
    db.prepare('SELECT id, client_id FROM leads WHERE lower(email) = ? ORDER BY created_at DESC LIMIT 1').bind(email),
    db.prepare('SELECT id FROM clients WHERE lower(email) = ? ORDER BY created_at DESC LIMIT 1').bind(email),
  ]);
  const l = lead.results[0] as { id: string; client_id: string | null } | undefined;
  const c = client.results[0] as { id: string } | undefined;
  return { lead_id: l?.id ?? null, client_id: c?.id ?? l?.client_id ?? null };
}

export interface StoredMail {
  from_email: string | null;
  from_name: string | null;
  to_email: string | null;
  subject: string | null;
  body: string;
  message_id: string | null;
  attachments: Array<{ name: string; type: string; size: number }>;
  auto: boolean;
  received_at: number;
}

/** Save one email. Returns null for a duplicate (same Message-ID). */
export async function storeMail(db: D1Database, m: StoredMail): Promise<string | null> {
  if (m.message_id) {
    const dup = await db.prepare('SELECT id FROM inbox WHERE message_id = ?').bind(m.message_id).first();
    if (dup) return null;
  }
  const from = lower(m.from_email);
  const [{ lead_id, client_id }, blocked] = await Promise.all([
    matchSender(db, from),
    from ? db.prepare("SELECT 1 FROM inbox WHERE from_email = ? AND status = 'spam' LIMIT 1").bind(from).first() : null,
  ]);
  const id = newId('ib');
  const t = now();
  await db
    .prepare(
      `INSERT INTO inbox (id, kind, status, auto, from_email, from_name, to_email, subject, body, snippet, message_id, attachments, lead_id, client_id, received_at, created_at)
       VALUES (?, 'email', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id, blocked ? 'spam' : 'open', m.auto ? 1 : 0, from, m.from_name?.trim().slice(0, 120) || null, lower(m.to_email),
      m.subject?.trim().slice(0, 300) || null, m.body, snippetOf(m.body), m.message_id,
      m.attachments.length ? JSON.stringify(m.attachments.slice(0, 30)) : null, lead_id, client_id, m.received_at, t,
    )
    .run();
  if (!m.auto && !blocked) {
    await logActivity(db, {
      actor: 'email', kind: 'inbox.email', entity_type: lead_id ? 'lead' : client_id ? 'client' : null, entity_id: lead_id ?? client_id,
      summary: `Email from ${m.from_name || from || 'unknown'}${m.subject ? `: ${truncate(m.subject, 80)}` : ''}`,
      data: { name: m.from_name || from, subject: m.subject, inbox_id: id },
    });
  }
  return id;
}

const header = (h: Headers, k: string) => h.get(k)?.trim() || null;

/** From a header like `"Ali Kaya" <ali@x.com>`. */
export function parseAddress(v: string | null): { name: string | null; address: string | null } {
  if (!v) return { name: null, address: null };
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(v);
  if (m) return { name: m[1].trim() || null, address: m[2].trim() };
  return { name: null, address: v.trim() };
}

/** The Worker's email() handler. */
export async function receiveEmail(message: ForwardableEmailMessage, env: Env) {
  const db = env.DB;
  // 1. A copy to Gmail, as before. Never to our own domain (that would loop).
  try {
    const to = await alertAddress(env, db);
    if (to && !OWN_DOMAIN.test(to)) await message.forward(to);
    else log('warn', 'inbox_no_forward', { reason: to ? 'own_domain' : 'no_address' });
  } catch (e) {
    log('error', 'inbox_forward', { error: (e as Error).message });
  }

  // 2. Keep it in Renar Control.
  const t = now();
  const headerList = [...message.headers].map(([key, value]) => ({ key, value }));
  const hFrom = parseAddress(header(message.headers, 'from'));
  let mail: StoredMail = {
    from_email: hFrom.address ?? message.from,
    from_name: hFrom.name,
    to_email: message.to,
    subject: header(message.headers, 'subject'),
    body: '',
    message_id: header(message.headers, 'message-id'),
    attachments: [],
    auto: isAutoMail(headerList, hFrom.address ?? message.from),
    received_at: t,
  };
  try {
    if (message.rawSize <= PARSE_MAX) {
      const raw = await new Response(message.raw).arrayBuffer();
      const p = await PostalMime.parse(raw);
      const from = p.from && 'address' in p.from ? p.from : null;
      const text = p.text?.trim() ? p.text : p.html ? htmlToText(p.html) : '';
      mail = {
        ...mail,
        from_email: from?.address || mail.from_email,
        from_name: from?.name || mail.from_name,
        subject: p.subject ?? mail.subject,
        body: cleanBody(text),
        message_id: p.messageId ?? mail.message_id,
        attachments: (p.attachments ?? [])
          .filter((a) => a.disposition !== 'inline' || a.filename)
          .map((a) => ({ name: (a.filename || 'file').slice(0, 120), type: a.mimeType || 'application/octet-stream', size: typeof a.content === 'string' ? a.content.length : a.content.byteLength })),
      };
    } else {
      mail.body = '';
    }
  } catch (e) {
    log('error', 'inbox_parse', { error: (e as Error).message });
  }
  try {
    await storeMail(db, mail);
    await setConnection(db, 'inbox', { status: 'ok' });
  } catch (e) {
    log('error', 'inbox_store', { error: (e as Error).message });
  }
}

/** A website form message becomes an inbox item next to its lead. */
export async function addFormMessage(db: D1Database, lead: { id: string; name: string; email: string | null; message: string | null; created_at: number }) {
  const body = lead.message?.trim();
  if (!body) return;
  await db
    .prepare(
      `INSERT OR IGNORE INTO inbox (id, kind, status, from_email, from_name, body, snippet, lead_id, received_at, created_at)
       VALUES (?, 'form', 'open', ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(`ib_${lead.id}`, lower(lead.email), lead.name, cleanBody(body), snippetOf(body), lead.id, lead.created_at, now())
    .run();
}

/** Replying to a lead (anywhere in the app) closes the messages it had sent before. */
export async function closeLeadMessages(db: D1Database, leadId: string, t = now()) {
  await db
    .prepare("UPDATE inbox SET status = 'done', done_at = ?1, read_at = COALESCE(read_at, ?1) WHERE lead_id = ?2 AND status = 'open' AND auto = 0 AND received_at <= ?1")
    .bind(t, leadId)
    .run();
}

/** Spam after 30 days and finished notifications after PRUNE_DAYS: Gmail keeps the originals. */
export async function pruneInbox(db: D1Database, t = now()) {
  await db.batch([
    db.prepare("DELETE FROM inbox WHERE status = 'spam' AND received_at < ?").bind(t - 30 * DAY),
    db.prepare("DELETE FROM inbox WHERE kind = 'email' AND auto = 1 AND status = 'done' AND received_at < ?").bind(t - PRUNE_DAYS * DAY),
  ]);
}
