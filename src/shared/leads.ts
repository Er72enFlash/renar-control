// Lead vocabulary and the mapping from the two Google Sheets / the Make push.
// Shared by the Worker (import, webhook) and the app (CSV parsing, labels).

export const STAGES = ['new', 'contacted', 'call', 'proposal', 'won', 'lost'] as const;
export type Stage = (typeof STAGES)[number];
export const OPEN_STAGES: Stage[] = ['new', 'contacted', 'call', 'proposal'];

export const SOURCES = ['enquiry', 'demo', 'calcom', 'manual', 'email'] as const;
export type Source = (typeof SOURCES)[number];

export const INTERESTS = ['website', 'automation', 'both', 'unknown'] as const;
export type Interest = (typeof INTERESTS)[number];

/** Fields a lead can be created with. Everything is optional except name + source. */
export interface LeadInput {
  source: Source;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  website: string | null;
  language: 'tr' | 'en';
  interest: Interest;
  message: string | null;
  stage: Stage;
  sector: string | null;
  budget: string | null;
  problems: string | null;
  wants_call: number | null;
  package: string | null;
  has_business: string | null;
  demo: string | null;
  page: string | null;
  created_at: number;
  note: string | null; // the sheet's own "Notes" column becomes a note
}

// ---------- small helpers ----------

const clean = (v: unknown, max = 2000): string | null => {
  if (v == null) return null;
  const s = String(v).replace(/\u0000/g, '').trim();
  return s ? s.slice(0, max) : null;
};

/** "2026-12-06 01:59" or "2026-12-03 20:58:26" in İstanbul time (UTC+3, no DST since 2016), or ISO. */
export function parseIstanbul(v: unknown): number | null {
  const s = clean(v, 40);
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (m) {
    const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4].padStart(2, '0')}:${m[5]}:${m[6] ?? '00'}+03:00`);
    return Number.isNaN(t) ? null : t;
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

const EMAIL = /^[^\s@,;<>"'()]+@[^\s@,;<>"'()]+\.[A-Za-z]{2,}$/;
export const validEmail = (e: string | null) => !!e && EMAIL.test(e);

export function toInterest(v: unknown): Interest {
  const s = (clean(v, 60) ?? '').toLowerCase();
  if (/both|ikisi|website.*automation|automation.*website/.test(s)) return 'both';
  if (/web|site/.test(s)) return 'website';
  if (/autom|otomasyon/.test(s)) return 'automation';
  return 'unknown';
}

export function toStage(v: unknown): Stage {
  const s = (clean(v, 40) ?? '').toLocaleLowerCase('tr');
  if (!s || /^(new|yeni)/.test(s)) return 'new';
  if (/contact|replied|iletişim|yanıt/.test(s)) return 'contacted';
  if (/call|meeting|görüşme|toplantı/.test(s)) return 'call';
  if (/propos|quote|teklif/.test(s)) return 'proposal';
  if (/won|client|signed|kazan|müşteri/.test(s)) return 'won';
  if (/lost|closed|no\b|kayb|kapandı|spam/.test(s)) return 'lost';
  return 'new';
}

const yesNo = (v: unknown): number | null => {
  const s = (clean(v, 10) ?? '').toLowerCase();
  if (['yes', 'evet', 'true', '1'].includes(s)) return 1;
  if (['no', 'hayır', 'hayir', 'false', '0'].includes(s)) return 0;
  return null;
};

const lang = (v: unknown): 'tr' | 'en' => ((clean(v, 5) ?? '').toLowerCase().startsWith('en') ? 'en' : 'tr');

const looksLikeUrl = (s: string | null) => !!s && /^(https?:\/\/|www\.)|\.[a-z]{2,}(\/|$)/i.test(s);

// ---------- the two sheet formats ----------

export type ImportKind = 'enquiries' | 'demo_leads';

/** Normalise a header: lower case, no accents/punctuation. */
const hk = (h: string) => h.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();

export function detectKind(headers: string[]): ImportKind | null {
  const h = new Set(headers.map(hk));
  if (h.has('received') && h.has('email') && (h.has('looking for') || h.has('sector'))) return 'enquiries';
  if (h.has('created at') && h.has('email') && h.has('demo')) return 'demo_leads';
  return null;
}

/** Row from the "Enquiries" tab (website contact form). */
export function fromEnquiryRow(row: Record<string, string>): LeadInput | null {
  const g = (name: string) => {
    for (const [k, v] of Object.entries(row)) if (hk(k) === name) return v;
    return undefined;
  };
  const name = clean(g('name'), 120);
  const created = parseIstanbul(g('received'));
  if (!name || !created) return null;
  const biz = clean(g('business website'), 300);
  return {
    source: 'enquiry',
    name,
    email: clean(g('email'), 200)?.toLowerCase() ?? null,
    phone: clean(g('phone'), 40),
    company: looksLikeUrl(biz) ? null : biz,
    website: looksLikeUrl(biz) ? biz : null,
    language: lang(g('language')),
    interest: toInterest(g('looking for')),
    message: clean(g('message'), 5000),
    stage: toStage(g('status')),
    sector: clean(g('sector'), 120),
    budget: clean(g('budget'), 120),
    problems: clean(g('problems'), 500),
    wants_call: yesNo(g('wants a call')),
    package: clean(g('package clicked'), 120),
    has_business: clean(g('has a business'), 40),
    demo: null,
    page: null,
    created_at: created,
    note: clean(g('notes'), 5000),
  };
}

/** Row from the "Leads" tab of "Renar Demo Leads" (people who tried a demo). */
export function fromDemoRow(row: Record<string, string>): LeadInput | null {
  const g = (name: string) => {
    for (const [k, v] of Object.entries(row)) if (hk(k) === name) return v;
    return undefined;
  };
  const name = clean(g('name'), 120);
  const created = parseIstanbul(g('created at'));
  if (!name || !created) return null;
  return {
    source: 'demo',
    name,
    email: clean(g('email'), 200)?.toLowerCase() ?? null,
    phone: null,
    company: null,
    website: null,
    language: lang(g('lang')),
    interest: 'automation',
    message: null,
    stage: 'new',
    sector: null,
    budget: null,
    problems: null,
    wants_call: null,
    package: null,
    has_business: null,
    demo: clean(g('demo'), 40),
    page: clean(g('page'), 200),
    created_at: created,
    note: null,
  };
}

/** Body Make posts to /hooks/lead. Field names are the website form's own. */
export function fromMakePush(b: Record<string, unknown>, nowMs: number): LeadInput | null {
  const s = (k: string) => (b[k] == null ? '' : String(b[k]));
  const created = parseIstanbul(b.received) ?? nowMs;
  if (s('type') === 'demo' || (b.demo != null && s('form') !== 'contact')) {
    return fromDemoRow({ 'created at': new Date(created).toISOString(), name: s('name'), email: s('email'), demo: s('demo'), lang: s('lang'), page: s('page') });
  }
  return fromEnquiryRow({
    status: 'New',
    received: new Date(created).toISOString(),
    name: s('name'),
    email: s('email'),
    phone: s('phone'),
    'has a business': s('biz'),
    sector: s('sector'),
    'business website': s('bizname'),
    'looking for': s('need'),
    problems: s('problem'),
    budget: s('budget'),
    message: s('message'),
    'wants a call': s('call'),
    'package clicked': s('pkg'),
    language: s('lang'),
  });
}

// ---------- CSV (RFC 4180: quotes, doubled quotes, newlines in quotes) ----------

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else q = false;
      } else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

/** CSV text → objects keyed by the header row. */
export function csvToObjects(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const [head = [], ...body] = parseCsv(text);
  const headers = head.map((h) => h.trim());
  const rows = body.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])));
  return { headers, rows };
}
