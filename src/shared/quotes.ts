// Quotes (teklifler): one fixed price in Turkish lira, agreed in writing before work starts.
// Package texts are copied from renarstudio.com so the quote says what the site says.
import type { Package } from './clients';

export const QUOTE_STATUSES = ['draft', 'sent', 'accepted', 'declined'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

/** work = Renar Studio's fixed price (in the total); tool = paid by the client to the provider (estimate, not in the total). */
export const ITEM_KINDS = ['work', 'tool'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export interface QuoteItemInput {
  kind: ItemKind;
  title: string;
  detail: string | null;
  qty: number;
  unit_price: number;
}

type L = 'tr' | 'en';

const PKG: Record<Package, Record<L, { title: string; detail: string; time: string }>> = {
  website: {
    tr: { title: 'Web sitesi', time: '1–1,5 hafta', detail: 'Markanıza göre sıfırdan, önce mobil için tasarlanır\nTürkçe ve İngilizce\nİletişim veya randevu formu, Google Haritalar, Search Console\nAlan adı ve barındırma sizin adınıza kurulur' },
    en: { title: 'Website', time: '1–1.5 weeks', detail: 'Designed from scratch for your brand, mobile first\nTurkish and English\nContact or booking form, Google Maps, Search Console\nDomain and hosting set up in your name' },
  },
  automation: {
    tr: { title: 'Otomasyon ve yapay zekâ ajanları', time: '1 hafta', detail: 'Talepler yanıtlanır, kaydedilir ve takip edilir\nRandevu, hatırlatma ve bekleme listesi\nYalnızca onayladığınız bilgilerle yanıt veren bir yapay zekâ ajanı\nBir adım aksarsa anında bildirim' },
    en: { title: 'Automations & AI agents', time: '1 week', detail: 'Enquiries answered, saved and followed up\nBookings, reminders and waitlists\nAn AI agent that answers only from information you approve\nAn alert if any step ever fails' },
  },
  both: {
    tr: { title: 'Web sitesi + otomasyon', time: '2 hafta', detail: 'Web sitesi ve formlarının arkasındaki otomasyon\nBirlikte kurulur ve yayına alınır; muhatabınız tek kişi\nYayından önce gerçek senaryolarınızla test edilir\nYayında ekibinize uygulamalı anlatım' },
    en: { title: 'Website + automation', time: '2 weeks', detail: 'The website and the automation behind its forms\nBuilt and launched together, with one person to talk to\nTested with your real scenarios before launch\nA walkthrough for your team at launch' },
  },
};

/** A package as a quote line. The price starts empty: Eren sets it for each job. */
export function packageItem(p: Package, lang: L): QuoteItemInput {
  const x = PKG[p][lang];
  return { kind: 'work', title: x.title, detail: `${x.detail}\n${lang === 'tr' ? 'Ortalama süre' : 'Typical time'}: ${x.time}`, qty: 1, unit_price: 0 };
}

export function toolItem(lang: L): QuoteItemInput {
  return {
    kind: 'tool',
    title: lang === 'tr' ? 'Araç giderleri (tahmini, aylık)' : 'Tool costs (estimate, monthly)',
    detail: lang === 'tr' ? 'Otomasyon platformu, yapay zekâ kullanımı ve alan adı. Sağlayıcıya doğrudan, sizin adınıza ödenir.' : 'Automation platform, AI usage and domain. Paid directly to the provider, in your name.',
    qty: 1,
    unit_price: 0,
  };
}

export const DEFAULT_TERMS: Record<L, string> = {
  tr: 'Fiyat sabittir ve kapsam değişmedikçe değişmez.\nÇalışma, iki tarafın imzaladığı yazılı sözleşmeyle başlar.\nWeb siteniz, hesaplarınız, otomasyonlarınız ve verileriniz sizindir.\nAraç giderleri sağlayıcıya doğrudan, sizin adınıza ödenir ve toplam fiyata dahil değildir.\nSüreler tahminidir.',
  en: 'The price is fixed and does not change unless the scope does.\nWork starts with a written agreement signed by both sides.\nYou own your website, accounts, automations and data.\nTool costs are paid directly to the provider, in your name, and are not part of the total.\nTimes are estimates.',
};

export const DEFAULT_INTRO: Record<L, string> = {
  tr: 'Görüştüğümüz konular için hazırladığım teklif aşağıdadır.',
  en: 'Here is my proposal for what we discussed.',
};

export interface Totals {
  work: number;     // sum of work lines
  discount: number;
  net: number;      // work − discount
  vat: number;
  total: number;    // net + vat
  tools: number;    // estimate, shown separately
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function quoteTotals(items: Pick<QuoteItemInput, 'kind' | 'qty' | 'unit_price'>[], discount: number, vatRate: number): Totals {
  const sum = (k: ItemKind) => r2(items.filter((i) => i.kind === k).reduce((s, i) => s + (Number(i.qty) || 0) * (Number(i.unit_price) || 0), 0));
  const work = sum('work');
  const d = Math.min(Math.max(0, r2(discount || 0)), work);
  const net = r2(work - d);
  const vat = r2(net * Math.max(0, vatRate || 0));
  return { work, discount: d, net, vat, total: r2(net + vat), tools: sum('tool') };
}

/** RS-2026-003 */
export function quoteNumber(year: number, n: number) {
  return `RS-${year}-${String(n).padStart(3, '0')}`;
}

export function money(n: number, currency: string, lang: L) {
  return new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', { style: 'currency', currency, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
}

/** Words on the quote document and in the message, in the quote's own language. */
export const DOC: Record<L, Record<string, string>> = {
  tr: {
    proposal: 'Teklif', number: 'Teklif no', date: 'Tarih', valid: 'Geçerlilik', to: 'Kime', item: 'Kalem', qty: 'Adet', unit: 'Birim fiyat', amount: 'Tutar',
    subtotal: 'Ara toplam', discount: 'İndirim', vat: 'KDV', total: 'Toplam', tools: 'Sizin ödeyeceğiniz araç giderleri', tools_note: 'Tahminidir, toplam fiyata dahil değildir; sağlayıcıya doğrudan, sizin adınıza ödenir.',
    monthly: 'aylık', terms: 'Koşullar', accept: 'Onaylamak için bu mesajı yanıtlamanız yeterli.', hello: 'Merhaba', bye: 'Sevgiler,\nEren\nRenar Studio', until: 'Bu teklif {date} tarihine kadar geçerlidir.',
  },
  en: {
    proposal: 'Proposal', number: 'Proposal no', date: 'Date', valid: 'Valid until', to: 'To', item: 'Item', qty: 'Qty', unit: 'Unit price', amount: 'Amount',
    subtotal: 'Subtotal', discount: 'Discount', vat: 'VAT', total: 'Total', tools: 'Tool costs you pay directly', tools_note: 'An estimate, not part of the total; paid directly to the provider, in your name.',
    monthly: 'monthly', terms: 'Terms', accept: 'To accept, simply reply to this message.', hello: 'Hi', bye: 'Best,\nEren\nRenar Studio', until: 'This proposal is valid until {date}.',
  },
};

export const vatPct = (rate: number, lang: L) => (lang === 'tr' ? `%${Math.round(rate * 100)}` : `${Math.round(rate * 100)}%`);

export function docDate(iso: string, lang: L) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(y, m - 1, d));
}

export interface QuoteForText {
  number: string;
  to_name: string;
  language: L;
  currency: string;
  intro: string | null;
  terms: string | null;
  valid_until: string | null;
  discount: number;
  vat_rate: number;
  items: Pick<QuoteItemInput, 'kind' | 'title' | 'qty' | 'unit_price'>[];
}

/** The quote as a plain message for email or WhatsApp. */
export function quoteText(q: QuoteForText): string {
  const w = DOC[q.language];
  const m = (n: number) => money(n, q.currency, q.language);
  const tt = quoteTotals(q.items, q.discount, q.vat_rate);
  const first = q.to_name.trim().split(/\s+/)[0] ?? '';
  const line = (i: QuoteForText['items'][number]) => `• ${i.title}${i.qty !== 1 ? ` × ${i.qty}` : ''}${i.unit_price ? `: ${m(i.qty * i.unit_price)}` : ''}`;
  const out: string[] = [`${w.hello} ${first},`, ''];
  if (q.intro) out.push(q.intro, '');
  out.push(`${w.proposal} ${q.number}`);
  out.push(...q.items.filter((i) => i.kind === 'work').map(line));
  if (tt.discount) out.push(`${w.discount}: −${m(tt.discount)}`);
  if (tt.vat) out.push(`${w.vat} ${vatPct(q.vat_rate, q.language)}: ${m(tt.vat)}`);
  out.push(`${w.total}: ${m(tt.total)}`);
  const tools = q.items.filter((i) => i.kind === 'tool');
  if (tools.length) {
    out.push('', `${w.tools} (${w.monthly}):`, ...tools.map(line), w.tools_note);
  }
  if (q.valid_until) out.push('', w.until.replace('{date}', docDate(q.valid_until, q.language)));
  if (q.terms) out.push('', `${w.terms}:`, ...q.terms.split('\n').filter(Boolean).map((s) => `• ${s}`));
  out.push('', w.accept, '', w.bye);
  return out.join('\n');
}
