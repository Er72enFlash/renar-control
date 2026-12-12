// Creating leads from every source, with de-duplication and the new-lead alert.
import type { LeadInput } from '../shared/leads';
import { logActivity, newId, now, truncate } from './lib';
import { esc, fireAlert } from './alerts';
import { addFormMessage } from './inbox';

/** The same person submitting the same form within 3 minutes is one lead (sheet row + live push). */
const SAME_WINDOW = 3 * 60_000;

const COLS = [
  'id', 'source', 'name', 'email', 'phone', 'company', 'website', 'language', 'interest', 'message', 'stage',
  'sector', 'budget', 'problems', 'wants_call', 'package', 'has_business', 'demo', 'page', 'created_at', 'updated_at',
] as const;

function insertStmt(db: D1Database, id: string, l: LeadInput) {
  const v: Record<(typeof COLS)[number], unknown> = {
    id, source: l.source, name: l.name, email: l.email, phone: l.phone, company: l.company, website: l.website,
    language: l.language, interest: l.interest, message: l.message, stage: l.stage, sector: l.sector, budget: l.budget,
    problems: l.problems, wants_call: l.wants_call, package: l.package, has_business: l.has_business, demo: l.demo,
    page: l.page, created_at: l.created_at, updated_at: now(),
  };
  return db.prepare(`INSERT INTO leads (${COLS.join(', ')}) VALUES (${COLS.map(() => '?').join(', ')})`).bind(...COLS.map((c) => v[c] ?? null));
}

interface Existing { source: string; email: string | null; name: string; demo: string | null; created_at: number }

function isDuplicate(l: LeadInput, existing: Existing[]) {
  return existing.some(
    (e) =>
      e.source === l.source &&
      Math.abs(e.created_at - l.created_at) < SAME_WINDOW &&
      (e.demo ?? null) === (l.demo ?? null) &&
      (l.email ? (e.email ?? '').toLowerCase() === l.email : e.name === l.name),
  );
}

export const createdData = (l: LeadInput) => ({ name: l.name, source: l.source, demo: l.demo, sector: l.sector, company: l.company, interest: l.interest, wants_call: l.wants_call });

export function describe(l: Pick<LeadInput, 'source' | 'demo' | 'sector' | 'interest' | 'wants_call'>) {
  if (l.source === 'demo') return l.demo === 'dental' ? 'tried the dental demo' : l.demo === 'realestate' ? 'tried the real-estate demo' : 'tried a demo';
  const bits = [l.sector, l.interest !== 'unknown' ? `wants ${l.interest === 'both' ? 'website + automation' : l.interest}` : null, l.wants_call ? 'asked for a call' : null];
  return bits.filter(Boolean).join(' · ');
}

/** One lead from a live source (Make push, Cal.com, manual). Fires the new-lead alert unless told not to. */
export async function addLead(
  env: Env,
  db: D1Database,
  l: LeadInput,
  opts: { actor: string; alert: boolean; appUrl?: string; inbox?: boolean },
): Promise<{ id: string; duplicate: boolean }> {
  const near = await db
    .prepare('SELECT id, source, email, name, demo, created_at FROM leads WHERE source = ? AND created_at BETWEEN ? AND ?')
    .bind(l.source, l.created_at - SAME_WINDOW, l.created_at + SAME_WINDOW)
    .all<Existing & { id: string }>();
  const dup = near.results.find((e) => isDuplicate(l, [e]));
  if (dup) return { id: dup.id, duplicate: true };

  const id = newId('l');
  const stmts = [insertStmt(db, id, l)];
  if (l.note) stmts.push(db.prepare('INSERT INTO notes (id, entity_type, entity_id, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(newId('n'), 'lead', id, l.note, l.created_at, l.created_at));
  await db.batch(stmts);
  await logActivity(db, { actor: opts.actor, kind: 'lead.created', entity_type: 'lead', entity_id: id, summary: `New lead: ${l.name}${describe(l) ? ` (${describe(l)})` : ''}`, data: createdData(l), at: l.created_at });
  // A form message also shows in the Inbox (not demo signups, and not a lead made from an email).
  if (opts.inbox !== false && l.source !== 'demo' && l.message) await addFormMessage(db, { id, name: l.name, email: l.email, message: l.message, created_at: l.created_at });

  if (opts.alert) {
    const head = l.source === 'demo' ? 'New demo signup' : l.source === 'calcom' ? 'New lead from Cal.com' : 'New enquiry';
    const lines = [`<b>${head}</b>`, esc(l.name), describe(l) ? esc(describe(l)) : null, l.message ? `“${esc(truncate(l.message, 180))}”` : null, opts.appUrl ? `${opts.appUrl}/leads/${id}` : null];
    await fireAlert(env, db, 'new_lead', `lead:${id}`, lines.filter(Boolean).join('\n'));
  }
  return { id, duplicate: false };
}

/** Many rows from a CSV. No alerts; duplicates (already imported or pushed live) are skipped. */
export async function importLeads(db: D1Database, items: LeadInput[], dryRun: boolean) {
  if (!items.length) return { created: 0, duplicates: 0 };
  const min = Math.min(...items.map((i) => i.created_at)) - SAME_WINDOW;
  const max = Math.max(...items.map((i) => i.created_at)) + SAME_WINDOW;
  const existing = (
    await db.prepare('SELECT source, email, name, demo, created_at FROM leads WHERE created_at BETWEEN ? AND ?').bind(min, max).all<Existing>()
  ).results;

  const fresh: LeadInput[] = [];
  let duplicates = 0;
  for (const l of items) {
    if (isDuplicate(l, existing)) duplicates++;
    else {
      fresh.push(l);
      existing.push({ source: l.source, email: l.email, name: l.name, demo: l.demo, created_at: l.created_at }); // also de-dupe within the file
    }
  }
  if (dryRun || !fresh.length) return { created: fresh.length, duplicates };

  const stmts: D1PreparedStatement[] = [];
  for (const l of fresh) {
    const id = newId('l');
    stmts.push(insertStmt(db, id, l));
    stmts.push(
      db
        .prepare('INSERT INTO activity (at, actor, kind, entity_type, entity_id, summary, data) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(l.created_at, 'import', 'lead.created', 'lead', id, `New lead: ${l.name}${describe(l) ? ` (${describe(l)})` : ''}`, JSON.stringify(createdData(l))),
    );
    if (l.note) stmts.push(db.prepare('INSERT INTO notes (id, entity_type, entity_id, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(newId('n'), 'lead', id, l.note, l.created_at, l.created_at));
  }
  for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
  return { created: fresh.length, duplicates };
}
