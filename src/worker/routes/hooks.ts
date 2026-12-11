// Inbound webhooks. These skip Cloudflare Access (a bypass rule for /hooks/*),
// so every request must prove itself with an HMAC signature or the shared key.
import { Hono } from 'hono';
import { fromMakePush, validEmail, type LeadInput } from '../../shared/leads';
import { log, logActivity, now, safeEqual, secret, setConnection } from '../lib';
import { addLead } from '../leads';
import { esc, fireAlert } from '../alerts';
import { buildDigest } from '../digest';

const MAX = 64 * 1024;
const app = new Hono<{ Bindings: Env }>();

export async function hmacHex(key: string, body: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Read the raw body (capped) and check its signature. Returns the body, or null when it fails. */
async function signedBody(req: Request, key: string | null, header: string | null): Promise<string | null> {
  if (!key || !header) return null;
  if (Number(req.headers.get('content-length') ?? 0) > MAX) return null;
  const body = await req.text();
  if (body.length > MAX) return null;
  const want = await hmacHex(key, body);
  const got = header.trim().toLowerCase().replace(/^sha256=/, '');
  return (await safeEqual(want, got)) ? body : null;
}

const appUrl = (req: Request) => new URL(req.url).origin;

/**
 * Record why a hook was refused, so Settings (and Claude) can see it.
 * Only for requests that carry a signature header, so random scans don't write to D1.
 */
async function refused(db: D1Database, id: 'make_webhook' | 'calcom', why: string) {
  await setConnection(db, id, { status: 'error', error: why }).catch(() => {});
}

// ---------- Make → new lead ----------

app.post('/lead', async (c) => {
  const key = secret(c.env, 'WEBHOOK_SECRET');
  const sig = c.req.header('X-Renar-Signature') ?? null;
  if (!key) {
    if (sig) await refused(c.env.DB, 'make_webhook', 'WEBHOOK_SECRET is not set in Cloudflare');
    return c.json({ error: 'not_configured' }, 503);
  }
  const body = await signedBody(c.req.raw, key, sig);
  if (body == null) {
    log('warn', 'hook_bad_signature', { hook: 'lead' });
    if (sig) await refused(c.env.DB, 'make_webhook', 'Signature does not match: the Make key renar_control and WEBHOOK_SECRET differ');
    return c.json({ error: 'bad_signature' }, 401);
  }
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(body);
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  const lead = fromMakePush(data, now());
  if (!lead || (lead.email && !validEmail(lead.email))) {
    await refused(c.env.DB, 'make_webhook', 'A lead arrived but had no name or a bad email');
    return c.json({ error: 'invalid_lead' }, 400);
  }
  const r = await addLead(c.env, c.env.DB, lead, { actor: 'make', alert: true, appUrl: appUrl(c.req.raw) });
  await setConnection(c.env.DB, 'make_webhook', { status: 'ok', error: null });
  return c.json({ ok: true, id: r.id, duplicate: r.duplicate });
});

// ---------- Cal.com → bookings ----------

interface CalPayload {
  triggerEvent?: string;
  payload?: {
    uid?: string;
    title?: string;
    startTime?: string;
    additionalNotes?: string;
    attendees?: Array<{ name?: string; email?: string; language?: { locale?: string } }>;
    responses?: Record<string, { value?: unknown }>;
  };
}

const callTime = (ms: number) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(ms);

app.post('/calcom', async (c) => {
  const key = secret(c.env, 'CALCOM_WEBHOOK_SECRET');
  const sig = c.req.header('X-Cal-Signature-256') ?? null;
  if (!key) {
    if (sig) await refused(c.env.DB, 'calcom', 'CALCOM_WEBHOOK_SECRET is not set in Cloudflare');
    return c.json({ error: 'not_configured' }, 503);
  }
  const body = await signedBody(c.req.raw, key, sig);
  if (body == null) {
    log('warn', 'hook_bad_signature', { hook: 'calcom' });
    if (sig) await refused(c.env.DB, 'calcom', 'Signature does not match: the Cal.com secret and CALCOM_WEBHOOK_SECRET differ');
    return c.json({ error: 'bad_signature' }, 401);
  }
  let ev: CalPayload;
  try {
    ev = JSON.parse(body);
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  const db = c.env.DB;
  await setConnection(db, 'calcom', { status: 'ok', error: null });
  const kind = ev.triggerEvent ?? '';
  const p = ev.payload ?? {};
  const who = p.attendees?.[0];
  const email = who?.email?.trim().toLowerCase() ?? null;
  const uid = p.uid ?? null;
  const start = p.startTime ? Date.parse(p.startTime) : NaN;
  if (!['BOOKING_CREATED', 'BOOKING_RESCHEDULED', 'BOOKING_CANCELLED'].includes(kind)) return c.json({ ok: true, ignored: kind || 'ping' });
  if (!email) return c.json({ ok: true, ignored: 'no_attendee' });

  // The lead this booking belongs to: by booking, else the most recent open lead with that email.
  let lead = await db
    .prepare(
      `SELECT id, name, stage FROM leads WHERE (booking_uid = ?1 AND ?1 IS NOT NULL) OR lower(email) = ?2
       ORDER BY booking_uid = ?1 DESC, stage IN ('new', 'contacted', 'call', 'proposal') DESC, created_at DESC LIMIT 1`,
    )
    .bind(uid, email)
    .first<{ id: string; name: string; stage: string }>();

  const link = `${appUrl(c.req.raw)}/leads/`;
  if (kind === 'BOOKING_CANCELLED') {
    if (!lead) return c.json({ ok: true, ignored: 'unknown_lead' });
    await db.prepare(`UPDATE leads SET call_at = NULL, booking_uid = NULL, stage = CASE WHEN stage = 'call' THEN 'contacted' ELSE stage END, updated_at = ? WHERE id = ?`).bind(now(), lead.id).run();
    await logActivity(db, { actor: 'calcom', kind: 'lead.call_cancelled', entity_type: 'lead', entity_id: lead.id, summary: `${lead.name}: call cancelled`, data: { name: lead.name } });
    await fireAlert(c.env, db, 'new_lead', `cal:${uid}:cancel`, `<b>Call cancelled</b>\n${esc(lead.name)}\n${link}${lead.id}`);
    return c.json({ ok: true, id: lead.id });
  }
  if (Number.isNaN(start)) return c.json({ error: 'no_start_time' }, 400);

  if (!lead) {
    const notes = p.additionalNotes ?? (p.responses?.notes?.value as string | undefined) ?? null;
    const l: LeadInput = {
      source: 'calcom', name: (who?.name ?? email).slice(0, 120), email, phone: null, company: null, website: null,
      language: who?.language?.locale?.startsWith('en') ? 'en' : 'tr', interest: 'unknown', message: notes ? String(notes).slice(0, 5000) : null,
      stage: 'call', sector: null, budget: null, problems: null, wants_call: 1, package: null, has_business: null, demo: null, page: null,
      created_at: now(), note: null,
    };
    const r = await addLead(c.env, db, l, { actor: 'calcom', alert: false });
    lead = { id: r.id, name: l.name, stage: 'call' };
  }
  await db
    .prepare(`UPDATE leads SET call_at = ?, booking_uid = ?, stage = CASE WHEN stage IN ('new', 'contacted') THEN 'call' ELSE stage END, wants_call = 1, updated_at = ? WHERE id = ?`)
    .bind(start, uid, now(), lead.id)
    .run();
  const moved = kind === 'BOOKING_RESCHEDULED';
  await logActivity(db, { actor: 'calcom', kind: moved ? 'lead.call_moved' : 'lead.call_booked', entity_type: 'lead', entity_id: lead.id, summary: `${lead.name}: call ${moved ? 'moved to' : 'booked for'} ${callTime(start)}`, data: { name: lead.name, start } });
  await fireAlert(c.env, db, 'new_lead', `cal:${uid ?? lead.id}:${kind}:${start}`, `<b>${moved ? 'Call moved' : 'Call booked'}</b>\n${esc(lead.name)}\n${callTime(start)}\n${link}${lead.id}`);
  return c.json({ ok: true, id: lead.id });
});

// ---------- daily email (Make fetches this at 08:30 and sends it with Gmail) ----------

app.get('/digest', async (c) => {
  const key = secret(c.env, 'WEBHOOK_SECRET');
  const got = c.req.header('X-Renar-Key');
  if (!key || !got || !(await safeEqual(key, got))) return c.json({ error: 'unauthorized' }, 401);
  const lang = c.req.query('lang') === 'en' ? 'en' : 'tr';
  return c.json(await buildDigest(c.env, appUrl(c.req.raw), lang));
});

export default app;
