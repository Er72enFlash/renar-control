// Follow-ups (load + act) and the "lead still waiting" alert.
import { DAY, SNOOZE_DAYS, findNudges, type Nudge, type NudgeLead, type NudgeQuote } from '../shared/followups';
import { istanbulToday } from '../shared/clients';
import { logActivity, now } from './lib';
import { esc, fireAlert } from './alerts';
import { closeLeadMessages } from './inbox';

export async function loadNudges(db: D1Database, t = now()): Promise<Nudge[]> {
  const [leads, quotes] = await db.batch([
    db.prepare(
      `SELECT id, name, company, sector, language, phone, email, stage, created_at, first_reply_at, last_contact_at, call_at, next_step_at
       FROM leads WHERE stage IN ('contacted', 'call', 'proposal')`,
    ),
    db.prepare(
      `SELECT q.id, q.number, q.lead_id, q.to_name, q.to_company, q.to_email, q.language, q.status, q.sent_at, q.followed_up_at, q.snooze_until, q.valid_until, c.phone
       FROM quotes q LEFT JOIN clients c ON c.id = q.client_id WHERE q.status = 'sent'`,
    ),
  ]);
  return findNudges(leads.results as NudgeLead[], quotes.results as NudgeQuote[], t, istanbulToday(t));
}

export type How = 'email' | 'phone' | 'whatsapp' | 'other';

/** "I replied / followed up just now": first reply + last contact, New → Contacted. */
export async function markContacted(db: D1Database, id: string, how: How, t = now()) {
  const lead = await db.prepare('SELECT name FROM leads WHERE id = ?').bind(id).first<{ name: string }>();
  if (!lead) return false;
  await db
    .prepare(`UPDATE leads SET first_reply_at = COALESCE(first_reply_at, ?1), last_contact_at = ?1, stage = CASE WHEN stage = 'new' THEN 'contacted' ELSE stage END, updated_at = ?1 WHERE id = ?2`)
    .bind(t, id)
    .run();
  await closeLeadMessages(db, id, t);
  await logActivity(db, { actor: 'eren', kind: 'lead.contacted', entity_type: 'lead', entity_id: id, summary: `${lead.name}: contacted by ${how}`, data: { name: lead.name, how } });
  return true;
}

export async function quoteFollowedUp(db: D1Database, id: string, how: How, t = now()) {
  const q = await db.prepare('SELECT number, to_name, client_id FROM quotes WHERE id = ?').bind(id).first<{ number: string; to_name: string; client_id: string | null }>();
  if (!q) return false;
  await db.prepare('UPDATE quotes SET followed_up_at = ?, snooze_until = NULL WHERE id = ?').bind(t, id).run();
  await logActivity(db, {
    actor: 'eren', kind: 'quote.followed_up', entity_type: q.client_id ? 'client' : null, entity_id: q.client_id,
    summary: `Quote ${q.number} for ${q.to_name}: followed up by ${how}`, data: { number: q.number, name: q.to_name, how, quote_id: id },
  });
  return true;
}

/** 09:00 İstanbul, SNOOZE_DAYS from now. */
export function snoozeUntil(t: number) {
  const day = istanbulToday(t + SNOOZE_DAYS * DAY);
  return Date.parse(`${day}T06:00:00Z`);
}

/**
 * One email when a lead has waited `threshold` hours (default 4) for a first reply.
 * Only between 09:00 and 22:00 İstanbul; a lead that crosses the line at night is sent at 09:00.
 */
export async function checkWaiting(env: Env, db: D1Database, appUrl: string, t = now()) {
  const hour = new Date(t + 3 * 3_600_000).getUTCHours();
  if (hour < 9 || hour >= 22) return 0;
  const rule = await db.prepare("SELECT enabled, threshold FROM alert_rules WHERE id = 'lead_waiting'").first<{ enabled: number; threshold: number | null }>();
  if (!rule?.enabled) return 0;
  const hours = rule.threshold ?? 4;
  const rows = await db
    .prepare(
      `SELECT id, name, sector, created_at FROM leads
       WHERE stage = 'new' AND first_reply_at IS NULL AND source != 'demo' AND created_at <= ? AND created_at >= ?
       ORDER BY created_at LIMIT 10`,
    )
    .bind(t - hours * 3_600_000, t - 2 * DAY)
    .all<{ id: string; name: string; sector: string | null; created_at: number }>();
  let n = 0;
  for (const l of rows.results) {
    const waited = Math.floor((t - l.created_at) / 3_600_000);
    const lines = [`<b>Still waiting for a reply · ${waited} h</b>`, esc(l.name), l.sector ? esc(l.sector) : null, 'Reply in one click on the lead page.', `${appUrl}/leads/${l.id}#reply`];
    if (await fireAlert(env, db, 'lead_waiting', `lead_waiting:${l.id}`, lines.filter(Boolean).join('\n'))) n++;
  }
  return n;
}
