import { describe, expect, it } from 'vitest';
import { DAY, findNudges, quietDays, type NudgeLead, type NudgeQuote } from '../src/shared/followups';
import { fillReply, suggestReply, DEFAULT_REPLIES, REPLY_SEED_VERSION } from '../src/shared/replies';

const T = Date.UTC(2026, 11, 11, 9, 0); // 11 Dec 2026, 12:00 İstanbul
const TODAY = '2026-12-11';
const lead = (p: Partial<NudgeLead> = {}): NudgeLead => ({
  id: 'l1', name: 'Ayşe', company: null, sector: null, language: 'tr', phone: null, email: null, stage: 'contacted',
  created_at: T - 10 * DAY, first_reply_at: T - 9 * DAY, last_contact_at: T - 4 * DAY, call_at: null, next_step_at: null, ...p,
});
const quote = (p: Partial<NudgeQuote> = {}): NudgeQuote => ({
  id: 'q1', number: 'RS-2026-001', lead_id: 'l1', to_name: 'Ayşe', to_company: null, to_email: null, language: 'tr', status: 'sent',
  sent_at: T - 4 * DAY, followed_up_at: null, snooze_until: null, valid_until: '2026-12-25', phone: null, ...p,
});

describe('follow-ups', () => {
  it('flags an open lead with no contact for 3 days', () => {
    const n = findNudges([lead()], [], T, TODAY);
    expect(n.map((x) => [x.kind, x.lead_id])).toEqual([['quiet', 'l1']]);
    expect(quietDays(n[0], T)).toBe(4);
  });
  it('leaves recent, planned, new, won and lost leads alone', () => {
    expect(findNudges([lead({ last_contact_at: T - 2 * DAY })], [], T, TODAY)).toEqual([]);
    expect(findNudges([lead({ next_step_at: T + DAY })], [], T, TODAY)).toEqual([]);
    expect(findNudges([lead({ call_at: T + DAY })], [], T, TODAY)).toEqual([]);
    for (const stage of ['new', 'won', 'lost']) expect(findNudges([lead({ stage })], [], T, TODAY)).toEqual([]);
  });
  it('counts a call that already happened as contact', () => {
    expect(findNudges([lead({ call_at: T - 2 * DAY })], [], T, TODAY)).toEqual([]);
  });
  it('attaches the sent quote to a quiet lead', () => {
    const n = findNudges([lead({ stage: 'proposal' })], [quote()], T, TODAY);
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ kind: 'quiet', lead_id: 'l1', quote_id: 'q1', quote_number: 'RS-2026-001' });
  });
  it('puts a quote that runs out tomorrow first, once per lead', () => {
    const n = findNudges([lead({ stage: 'proposal' }), lead({ id: 'l2', name: 'Can', last_contact_at: T - 6 * DAY })], [quote({ valid_until: '2026-12-12' })], T, TODAY);
    expect(n.map((x) => [x.kind, x.lead_id])).toEqual([['quote_expiring', 'l1'], ['quiet', 'l2']]);
  });
  it('does not repeat "runs out" right after a follow-up', () => {
    expect(findNudges([lead({ stage: 'proposal', last_contact_at: T - 3_600_000 })], [quote({ valid_until: TODAY })], T, TODAY)).toEqual([]);
  });
  it('chases a quote without a lead, and respects snooze and follow-up', () => {
    const q = quote({ lead_id: null, to_name: 'Mavi Cafe' });
    expect(findNudges([], [q], T, TODAY).map((x) => [x.kind, x.quote_id, x.name])).toEqual([['quote_quiet', 'q1', 'Mavi Cafe']]);
    expect(findNudges([], [{ ...q, snooze_until: T + DAY }], T, TODAY)).toEqual([]);
    expect(findNudges([], [{ ...q, followed_up_at: T - DAY }], T, TODAY)).toEqual([]);
    expect(findNudges([], [{ ...q, status: 'accepted' }], T, TODAY)).toEqual([]);
  });
});

describe('quote follow-up text', () => {
  it('suggests the quote follow-up when a quote is out', () => {
    expect(suggestReply({ source: 'enquiry', stage: 'proposal', call_at: null, first_reply_at: 1 }, true)).toBe('quote');
    expect(suggestReply({ source: 'enquiry', stage: 'proposal', call_at: Date.now() + DAY, first_reply_at: 1 }, true)).toBe('call');
  });
  it('drops the valid-until line when there is no date', () => {
    const tpl = DEFAULT_REPLIES.find((r) => r.key === 'quote' && r.language === 'tr')!;
    const v = { name: 'Ayşe', language: 'tr' as const };
    expect(fillReply(tpl.body, v, { quote_number: 'RS-2026-001', valid_until: '25 Aralık 2026' })).toContain('Teklif 25 Aralık 2026 tarihine kadar geçerli.');
    const s = fillReply(tpl.body, v, { quote_number: 'RS-2026-001', valid_until: '' });
    expect(s).not.toContain('geçerli');
    expect(s).not.toContain('{');
    expect(s).not.toMatch(/\n{3}/);
  });
  it('bumps the seed version for the new texts', () => {
    expect(REPLY_SEED_VERSION).toBeGreaterThanOrEqual(2);
  });
});
