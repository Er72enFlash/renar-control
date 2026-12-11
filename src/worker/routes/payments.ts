// Payments: add one, add a plan (deposit + rest) from an accepted quote, mark paid, remind, delete.
import { Hono } from 'hono';
import { z } from 'zod';
import type { PaymentListRow } from '../../shared/types';
import { PLAN_LABELS, needsAction, splitPlan } from '../../shared/payments';
import { addDays, istanbulToday } from '../../shared/clients';
import { money } from '../../shared/quotes';
import { logActivity, newId, now } from '../lib';
import { HttpError, readJson } from '../http';

const app = new Hono<{ Bindings: Env }>();

const LIST_SQL = `SELECT p.*, c.name AS client_name, c.contact_name, c.phone, c.email, c.language,
    pr.name AS project_name, q.number AS quote_number
  FROM payments p JOIN clients c ON c.id = p.client_id
  LEFT JOIN projects pr ON pr.id = p.project_id LEFT JOIN quotes q ON q.id = p.quote_id`;

export async function listPayments(db: D1Database, f: { client_id?: string; project_id?: string; quote_id?: string } = {}) {
  const where: string[] = [];
  const vals: string[] = [];
  for (const k of ['client_id', 'project_id', 'quote_id'] as const) {
    if (f[k]) { where.push(`p.${k} = ?`); vals.push(f[k]!); }
  }
  const sql = `${LIST_SQL} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY p.paid_date IS NOT NULL, COALESCE(p.due_date, '9999'), p.created_at LIMIT 2000`;
  return (await db.prepare(sql).bind(...vals).all<PaymentListRow>()).results;
}

/** Payments for Today and the morning email: due today, or late and not reminded lately. */
export async function paymentsDue(db: D1Database, t = now()) {
  const today = istanbulToday(t);
  const rows = (await db.prepare(`${LIST_SQL} WHERE p.paid_date IS NULL AND p.due_date IS NOT NULL AND p.due_date <= ? ORDER BY p.due_date LIMIT 50`).bind(today).all<PaymentListRow>()).results;
  return rows.filter((r) => needsAction(r, today, t));
}

app.get('/', async (c) => c.json(await listPayments(c.env.DB, { client_id: c.req.query('client_id'), project_id: c.req.query('project_id'), quote_id: c.req.query('quote_id') })));

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const currency = z.enum(['TRY', 'EUR', 'USD', 'GBP']);
const amount = z.number().positive().max(100_000_000);
const opt = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const links = {
  client_id: z.string().min(1).max(64),
  project_id: z.string().max(64).nullable().optional(),
  quote_id: z.string().max(64).nullable().optional(),
};

/** Check the client exists and the project/quote belong to it. */
async function checkLinks(db: D1Database, b: { client_id: string; project_id?: string | null; quote_id?: string | null }) {
  const client = await db.prepare('SELECT name FROM clients WHERE id = ?').bind(b.client_id).first<{ name: string }>();
  if (!client) throw new HttpError(404, 'client_not_found');
  if (b.project_id && !(await db.prepare('SELECT 1 FROM projects WHERE id = ? AND client_id = ?').bind(b.project_id, b.client_id).first())) throw new HttpError(400, 'project_not_of_client');
  if (b.quote_id && !(await db.prepare('SELECT 1 FROM quotes WHERE id = ?').bind(b.quote_id).first())) throw new HttpError(404, 'quote_not_found');
  return client;
}

function insert(db: D1Database, p: { id: string; client_id: string; project_id: string | null; quote_id: string | null; label: string; amount: number; currency: string; due_date: string | null; note: string | null }, t: number) {
  return db
    .prepare('INSERT INTO payments (id, client_id, project_id, quote_id, label, amount, currency, due_date, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(p.id, p.client_id, p.project_id, p.quote_id, p.label, p.amount, p.currency, p.due_date, p.note, t, t);
}

const oneIn = z.object({ ...links, label: z.string().trim().min(1).max(120), amount, currency: currency.default('TRY'), due_date: isoDate.nullable().optional(), note: opt(1000) });

app.post('/', async (c) => {
  const db = c.env.DB;
  const b = oneIn.parse(await readJson(c.req.raw));
  const client = await checkLinks(db, b);
  const t = now();
  const id = newId('pay');
  await insert(db, { id, client_id: b.client_id, project_id: b.project_id ?? null, quote_id: b.quote_id ?? null, label: b.label, amount: b.amount, currency: b.currency, due_date: b.due_date ?? null, note: b.note }, t).run();
  await logActivity(db, {
    actor: 'eren', kind: 'payment.added', entity_type: 'client', entity_id: b.client_id,
    summary: `${client.name}: payment added · ${b.label} ${money(b.amount, b.currency, 'en')}`, data: { name: client.name, label: b.label, amount: b.amount, currency: b.currency },
  });
  return c.json({ id }, 201);
});

const planIn = z.object({
  ...links,
  total: amount,
  currency: currency.default('TRY'),
  deposit_pct: z.number().int().min(0).max(100),
  deposit_due: isoDate.nullable().optional(),
  rest_due: isoDate.nullable().optional(),
  lang: z.enum(['tr', 'en']).default('tr'),
});

/** Deposit + rest in one go. 100 % makes one payment; 0 % makes one payment at the end. */
app.post('/plan', async (c) => {
  const db = c.env.DB;
  const b = planIn.parse(await readJson(c.req.raw));
  const client = await checkLinks(db, b);
  const t = now();
  const today = istanbulToday(t);
  const L = PLAN_LABELS[b.lang];
  const { deposit, rest } = splitPlan(b.total, b.deposit_pct);
  const base = { client_id: b.client_id, project_id: b.project_id ?? null, quote_id: b.quote_id ?? null, currency: b.currency, note: null };
  const parts: Array<{ label: string; amount: number; due_date: string | null }> = [];
  if (deposit > 0 && rest > 0) {
    parts.push({ label: L.deposit, amount: deposit, due_date: b.deposit_due ?? today });
    parts.push({ label: L.rest, amount: rest, due_date: b.rest_due ?? addDays(today, 14) });
  } else {
    parts.push({ label: L.full, amount: b.total, due_date: (deposit > 0 ? b.deposit_due : b.rest_due) ?? today });
  }
  const ids = parts.map(() => newId('pay'));
  await db.batch(parts.map((p, i) => insert(db, { ...base, ...p, id: ids[i] }, t)));
  await logActivity(db, {
    actor: 'eren', kind: 'payment.plan', entity_type: 'client', entity_id: b.client_id,
    summary: `${client.name}: payment plan · ${parts.map((p) => `${p.label} ${money(p.amount, b.currency, 'en')}`).join(', ')}`,
    data: { name: client.name, n: parts.length, total: b.total, currency: b.currency },
  });
  return c.json({ ids }, 201);
});

const patchIn = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  amount: amount.optional(),
  currency: currency.optional(),
  due_date: isoDate.nullable().optional(),
  paid_date: isoDate.nullable().optional(),
  project_id: z.string().max(64).nullable().optional(),
  note: opt(1000),
});

app.patch('/:id', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const raw = (await readJson(c.req.raw)) as Record<string, unknown>;
  const p = patchIn.parse(raw);
  const cur = await db.prepare(`${LIST_SQL} WHERE p.id = ?`).bind(id).first<PaymentListRow>();
  if (!cur) return c.json({ error: 'not_found' }, 404);
  if (p.project_id) await checkLinks(db, { client_id: cur.client_id, project_id: p.project_id });
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const k of ['label', 'amount', 'currency', 'due_date', 'paid_date', 'project_id', 'note'] as const) {
    if (!(k in raw)) continue;
    sets.push(`${k} = ?`);
    vals.push(p[k] ?? null);
  }
  if (!sets.length) return c.json({ ok: true });
  const t = now();
  await db.prepare(`UPDATE payments SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).bind(...vals, t, id).run();
  if ('paid_date' in raw && (p.paid_date ?? null) !== cur.paid_date) {
    const paid = !!p.paid_date;
    await logActivity(db, {
      actor: 'eren', kind: paid ? 'payment.paid' : 'payment.unpaid', entity_type: 'client', entity_id: cur.client_id,
      summary: `${cur.client_name}: ${cur.label} ${money(p.amount ?? cur.amount, p.currency ?? cur.currency, 'en')} ${paid ? 'paid' : 'marked not paid'}`,
      data: { name: cur.client_name, label: cur.label, amount: p.amount ?? cur.amount, currency: p.currency ?? cur.currency },
    });
  }
  return c.json({ ok: true });
});

app.post('/:id/reminded', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const { how } = z.object({ how: z.enum(['email', 'phone', 'whatsapp', 'other']).default('other') }).parse(await readJson(c.req.raw));
  const cur = await db.prepare(`${LIST_SQL} WHERE p.id = ?`).bind(id).first<PaymentListRow>();
  if (!cur) return c.json({ error: 'not_found' }, 404);
  const t = now();
  await db.prepare('UPDATE payments SET reminded_at = ?, updated_at = ? WHERE id = ?').bind(t, t, id).run();
  await logActivity(db, {
    actor: 'eren', kind: 'payment.reminded', entity_type: 'client', entity_id: cur.client_id,
    summary: `${cur.client_name}: reminded about ${cur.label} by ${how}`, data: { name: cur.client_name, label: cur.label, how },
  });
  return c.json({ ok: true });
});

app.delete('/:id', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const cur = await db.prepare(`${LIST_SQL} WHERE p.id = ?`).bind(id).first<PaymentListRow>();
  if (!cur) return c.json({ ok: true });
  await db.prepare('DELETE FROM payments WHERE id = ?').bind(id).run();
  await logActivity(db, {
    actor: 'eren', kind: 'payment.deleted', entity_type: 'client', entity_id: cur.client_id,
    summary: `${cur.client_name}: payment removed · ${cur.label}`, data: { name: cur.client_name, label: cur.label },
  });
  return c.json({ ok: true });
});

export default app;
