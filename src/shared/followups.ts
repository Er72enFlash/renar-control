// Who to chase: open leads and sent quotes that have gone quiet, and quotes about to run out.
// Pure, so the Today page, the morning email and the tests all use the same rules.
import { addDays } from './clients';

export const DAY = 86_400_000;
export const QUIET_DAYS = 3;   // no contact for this long → follow up
export const SNOOZE_DAYS = 2;

export type NudgeKind = 'quiet' | 'quote_quiet' | 'quote_expiring';

export interface Nudge {
  key: string;
  kind: NudgeKind;
  lead_id: string | null;
  quote_id: string | null;
  name: string;
  company: string | null;
  sector: string | null;
  language: 'tr' | 'en';
  phone: string | null;
  email: string | null;
  quote_number: string | null;
  valid_until: string | null;   // YYYY-MM-DD
  last_touch: number;           // last time anything happened with them
}

export interface NudgeLead {
  id: string;
  name: string;
  company: string | null;
  sector: string | null;
  language: 'tr' | 'en';
  phone: string | null;
  email: string | null;
  stage: string;
  created_at: number;
  first_reply_at: number | null;
  last_contact_at: number | null;
  call_at: number | null;
  next_step_at: number | null;
}

export interface NudgeQuote {
  id: string;
  number: string;
  lead_id: string | null;
  to_name: string;
  to_company: string | null;
  to_email: string | null;
  language: 'tr' | 'en';
  status: string;
  sent_at: number | null;
  followed_up_at: number | null;
  snooze_until: number | null;
  valid_until: string | null;
  phone: string | null;          // the client's, for quotes without a lead
}

const OPEN = ['contacted', 'call', 'proposal'];

/** `today` is the İstanbul date (YYYY-MM-DD) for `t`. */
export function findNudges(leads: NudgeLead[], quotes: NudgeQuote[], t: number, today: string): Nudge[] {
  const byLead = new Map(leads.map((l) => [l.id, l]));
  const sent = quotes.filter((q) => q.status === 'sent');
  const out = new Map<string, Nudge>();
  const fromLead = (l: NudgeLead, kind: NudgeKind, touch: number, q?: NudgeQuote): Nudge => ({
    key: `${kind}:${l.id}`, kind, lead_id: l.id, quote_id: q?.id ?? null, name: l.name, company: l.company, sector: l.sector, language: l.language,
    phone: l.phone, email: l.email, quote_number: q?.number ?? null, valid_until: q?.valid_until ?? null, last_touch: touch,
  });
  const leadTouch = (l: NudgeLead) => Math.max(l.created_at, l.first_reply_at ?? 0, l.last_contact_at ?? 0, l.call_at && l.call_at <= t ? l.call_at : 0);
  // A lead with a next step (due or planned) is already on the list another way; an upcoming or just-held call is too.
  const planned = (l: NudgeLead) => l.next_step_at != null || (l.call_at != null && l.call_at > t - DAY);

  // 1. Open leads with no contact for QUIET_DAYS.
  for (const l of leads) {
    if (!OPEN.includes(l.stage) || planned(l)) continue;
    const touch = leadTouch(l);
    if (t - touch < QUIET_DAYS * DAY) continue;
    const q = sent.filter((x) => x.lead_id === l.id).sort((a, b) => (b.sent_at ?? 0) - (a.sent_at ?? 0))[0];
    if (q?.snooze_until && q.snooze_until > t) continue;
    out.set(l.id, fromLead(l, 'quiet', touch, q));
  }

  // 2. Sent quotes: about to run out (today or tomorrow), or quiet when there is no lead to follow.
  for (const q of sent) {
    if (q.snooze_until && q.snooze_until > t) continue;
    const l = q.lead_id ? byLead.get(q.lead_id) : undefined;
    if (l && !OPEN.includes(l.stage)) continue;
    const touch = Math.max(q.sent_at ?? 0, q.followed_up_at ?? 0, l ? leadTouch(l) : 0);
    const expiring = !!q.valid_until && q.valid_until >= today && q.valid_until <= addDays(today, 1) && t - touch > DAY;
    if (expiring) {
      const n = l
        ? fromLead(l, 'quote_expiring', touch, q)
        : { ...quoteNudge(q, touch), kind: 'quote_expiring' as const, key: `quote_expiring:${q.id}` };
      out.set(l ? l.id : q.id, n);
    } else if (!l && t - touch >= QUIET_DAYS * DAY) {
      out.set(q.id, quoteNudge(q, touch));
    }
  }

  const rank = (n: Nudge) => (n.kind === 'quote_expiring' ? 0 : 1);
  return [...out.values()].sort((a, b) => rank(a) - rank(b) || a.last_touch - b.last_touch);
}

function quoteNudge(q: NudgeQuote, touch: number): Nudge {
  return {
    key: `quote_quiet:${q.id}`, kind: 'quote_quiet', lead_id: null, quote_id: q.id, name: q.to_name, company: q.to_company, sector: null,
    language: q.language, phone: q.phone, email: q.to_email, quote_number: q.number, valid_until: q.valid_until, last_touch: touch,
  };
}

/** Whole days since the last touch (at least 1). */
export const quietDays = (n: Pick<Nudge, 'last_touch'>, t: number) => Math.max(1, Math.floor((t - n.last_touch) / DAY));
