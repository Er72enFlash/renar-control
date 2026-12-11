// Quotes: made from a lead or client, edited with line items, sent, accepted or declined.
// Sending moves the lead to "Proposal"; accepting moves it to "Won".
import { Hono } from 'hono';
import { z } from 'zod';
import type { ClientRow, LeadRow, QuoteDetailResponse, QuoteItemRow, QuoteListRow, QuoteRow } from '../../shared/types';
import { PACKAGES, addDays, istanbulToday, packageFromInterest, type Package } from '../../shared/clients';
import { DEFAULT_INTRO, DEFAULT_TERMS, ITEM_KINDS, QUOTE_STATUSES, packageItem, quoteNumber, quoteTotals, toolItem, type QuoteItemInput } from '../../shared/quotes';
import { logActivity, newId, now } from '../lib';
import { readJson } from '../http';

const app = new Hono<{ Bindings: Env }>();

const STATUS_NAME = { draft: 'Draft', sent: 'Sent', accepted: 'Accepted', declined: 'Declined' } as const;

app.get('/', async (c) => {
  const lead = c.req.query('lead_id');
  const client = c.req.query('client_id');
  const where = lead ? 'WHERE q.lead_id = ?' : client ? 'WHERE q.client_id = ?' : '';
  const stmt = c.env.DB.prepare(
    `SELECT q.*, l.name AS lead_name, cl.name AS client_name FROM quotes q
     LEFT JOIN leads l ON l.id = q.lead_id LEFT JOIN clients cl ON cl.id = q.client_id ${where}
     ORDER BY q.created_at DESC LIMIT 500`,
  );
  const rows = await (lead || client ? stmt.bind(lead ?? client) : stmt).all<QuoteListRow>();
  return c.json(rows.results);
});

async function nextNumber(db: D1Database, t: number) {
  const year = Number(istanbulToday(t).slice(0, 4));
  const row = await db.prepare("SELECT number FROM quotes WHERE number LIKE ? ORDER BY number DESC LIMIT 1").bind(`RS-${year}-%`).first<{ number: string }>();
  const last = row ? Number(row.number.split('-')[2]) || 0 : 0;
  return quoteNumber(year, last + 1);
}

function itemStmts(db: D1Database, quoteId: string, items: QuoteItemInput[]) {
  return items.map((it, i) =>
    db
      .prepare('INSERT INTO quote_items (id, quote_id, position, kind, title, detail, qty, unit_price) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(newId('qi'), quoteId, i, it.kind, it.title, it.detail, it.qty, it.unit_price),
  );
}

const createIn = z.object({
  lead_id: z.string().max(40).optional(),
  client_id: z.string().max(40).optional(),
  to_name: z.string().trim().max(120).optional(),
  package: z.enum(PACKAGES).optional(),
});

app.post('/', async (c) => {
  const db = c.env.DB;
  const b = createIn.parse(await readJson(c.req.raw));
  const lead = b.lead_id ? await db.prepare('SELECT * FROM leads WHERE id = ?').bind(b.lead_id).first<LeadRow>() : null;
  const clientId = b.client_id ?? lead?.client_id ?? null;
  const client = clientId ? await db.prepare('SELECT * FROM clients WHERE id = ?').bind(clientId).first<ClientRow>() : null;
  if (b.lead_id && !lead) return c.json({ error: 'lead_not_found' }, 404);
  if (b.client_id && !client) return c.json({ error: 'client_not_found' }, 404);

  const lang = (lead?.language ?? client?.language ?? 'tr') as 'tr' | 'en';
  const toName = lead?.name ?? client?.contact_name ?? client?.name ?? b.to_name;
  if (!toName) return c.json({ error: 'to_name_required' }, 400);
  const pkg: Package = b.package ?? packageFromInterest(lead?.interest);
  const items: QuoteItemInput[] = [packageItem(pkg, lang)];
  if (pkg !== 'website') items.push(toolItem(lang));

  const t = now();
  const id = newId('q');
  const number = await nextNumber(db, t);
  await db.batch([
    db
      .prepare(
        `INSERT INTO quotes (id, number, lead_id, client_id, to_name, to_company, to_email, language, currency, status, intro, terms, valid_until, discount, vat_rate, total, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'TRY', 'draft', ?, ?, ?, 0, 0, 0, ?, ?)`,
      )
      .bind(id, number, lead?.id ?? null, client?.id ?? null, toName, lead?.company ?? client?.name ?? null, lead?.email ?? client?.email ?? null, lang, DEFAULT_INTRO[lang], DEFAULT_TERMS[lang], addDays(istanbulToday(t), 14), t, t),
    ...itemStmts(db, id, items),
  ]);
  await logActivity(db, {
    actor: 'eren', kind: 'quote.created', entity_type: lead ? 'lead' : client ? 'client' : null, entity_id: lead?.id ?? client?.id ?? null,
    summary: `Quote ${number} started for ${toName}`, data: { number, name: toName, quote_id: id },
  });
  return c.json({ id, number }, 201);
});

async function detail(db: D1Database, id: string): Promise<QuoteDetailResponse | null> {
  const quote = await db.prepare('SELECT * FROM quotes WHERE id = ?').bind(id).first<QuoteRow>();
  if (!quote) return null;
  const [items, lead, client] = await Promise.all([
    db.prepare('SELECT * FROM quote_items WHERE quote_id = ? ORDER BY position').bind(id).all<QuoteItemRow>(),
    quote.lead_id ? db.prepare('SELECT id, name, phone, stage, client_id FROM leads WHERE id = ?').bind(quote.lead_id).first<NonNullable<QuoteDetailResponse['lead']>>() : null,
    quote.client_id ? db.prepare('SELECT id, name, phone FROM clients WHERE id = ?').bind(quote.client_id).first<NonNullable<QuoteDetailResponse['client']>>() : null,
  ]);
  return { quote, items: items.results, lead: lead ?? null, client: client ?? null };
}

app.get('/:id', async (c) => {
  const d = await detail(c.env.DB, c.req.param('id'));
  return d ? c.json(d) : c.json({ error: 'not_found' }, 404);
});

const opt = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const itemIn = z.object({
  kind: z.enum(ITEM_KINDS).default('work'),
  title: z.string().trim().min(1).max(200),
  detail: opt(2000),
  qty: z.number().min(0).max(100_000).default(1),
  unit_price: z.number().min(0).max(100_000_000).default(0),
});
const patchIn = z.object({
  to_name: z.string().trim().min(1).max(120).optional(),
  to_company: opt(200),
  to_email: z.string().trim().toLowerCase().email().max(200).nullable().optional().or(z.literal('').transform(() => null)),
  language: z.enum(['tr', 'en']).optional(),
  currency: z.enum(['TRY', 'EUR', 'USD', 'GBP']).optional(),
  status: z.enum(QUOTE_STATUSES).optional(),
  intro: opt(3000),
  terms: opt(5000),
  valid_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  discount: z.number().min(0).max(100_000_000).optional(),
  vat_rate: z.number().min(0).max(1).optional(),
  items: z.array(itemIn).max(60).optional(),
});

app.patch('/:id', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const raw = (await readJson(c.req.raw)) as Record<string, unknown>;
  const p = patchIn.parse(raw);
  const cur = await detail(db, id);
  if (!cur) return c.json({ error: 'not_found' }, 404);
  const q = cur.quote;
  const t = now();

  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const k of ['to_name', 'to_company', 'to_email', 'language', 'currency', 'intro', 'terms', 'valid_until', 'discount', 'vat_rate', 'status'] as const) {
    if (!(k in raw)) continue;
    sets.push(`${k} = ?`);
    vals.push(p[k] ?? null);
  }
  const moved = p.status && p.status !== q.status ? p.status : null;
  if (moved === 'sent' && !q.sent_at) { sets.push('sent_at = ?'); vals.push(t); }
  if (moved === 'accepted' || moved === 'declined') { sets.push('decided_at = ?'); vals.push(t); }
  if (moved === 'draft') { sets.push('decided_at = NULL'); }

  const items = p.items ?? cur.items.map((i) => ({ kind: i.kind, title: i.title, detail: i.detail, qty: i.qty, unit_price: i.unit_price }));
  const totals = quoteTotals(items, p.discount ?? q.discount, p.vat_rate ?? q.vat_rate);
  sets.push('total = ?', 'updated_at = ?');
  vals.push(totals.total, t);

  const stmts: D1PreparedStatement[] = [db.prepare(`UPDATE quotes SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id)];
  if (p.items) stmts.push(db.prepare('DELETE FROM quote_items WHERE quote_id = ?').bind(id), ...itemStmts(db, id, p.items));

  // The lead follows the quote: sent → Proposal, accepted → Won.
  const lead = cur.lead;
  let leadTo: 'proposal' | 'won' | null = null;
  if (lead && moved === 'sent' && ['new', 'contacted', 'call'].includes(lead.stage)) leadTo = 'proposal';
  if (lead && moved === 'accepted' && lead.stage !== 'won') leadTo = 'won';
  if (lead && leadTo) {
    stmts.push(
      db
        .prepare('UPDATE leads SET stage = ?1, first_reply_at = COALESCE(first_reply_at, ?2), last_contact_at = CASE WHEN ?1 = \'proposal\' THEN ?2 ELSE last_contact_at END, updated_at = ?2 WHERE id = ?3')
        .bind(leadTo, t, lead.id),
    );
  }
  await db.batch(stmts);

  if (moved) {
    await logActivity(db, {
      actor: 'eren', kind: 'quote.status', entity_type: lead ? 'lead' : q.client_id ? 'client' : null, entity_id: lead?.id ?? q.client_id ?? null,
      summary: `Quote ${q.number} for ${q.to_name}: ${STATUS_NAME[moved]}`, data: { number: q.number, name: q.to_name, status: moved, quote_id: id },
    });
  }
  if (lead && leadTo) {
    await logActivity(db, { actor: 'eren', kind: 'lead.stage', entity_type: 'lead', entity_id: lead.id, summary: `${lead.name}: → ${leadTo === 'won' ? 'Won' : 'Proposal'}`, data: { name: lead.name, from: lead.stage, to: leadTo } });
  }
  return c.json({ ok: true, total: totals.total, lead_stage: leadTo });
});

app.delete('/:id', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const q = await db.prepare('SELECT number, to_name FROM quotes WHERE id = ?').bind(id).first<{ number: string; to_name: string }>();
  if (!q) return c.json({ ok: true });
  await db.batch([
    db.prepare('DELETE FROM quote_items WHERE quote_id = ?').bind(id),
    db.prepare('UPDATE payments SET quote_id = NULL WHERE quote_id = ?').bind(id),
    db.prepare('DELETE FROM quotes WHERE id = ?').bind(id),
  ]);
  await logActivity(db, { actor: 'eren', kind: 'quote.deleted', summary: `Quote ${q.number} deleted`, data: { number: q.number, name: q.to_name } });
  return c.json({ ok: true });
});

export default app;
