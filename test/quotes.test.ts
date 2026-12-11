import { describe, expect, it } from 'vitest';
import { fillReply, suggestReply, DEFAULT_REPLIES } from '../src/shared/replies';
import { packageItem, quoteNumber, quoteText, quoteTotals, toolItem } from '../src/shared/quotes';

describe('ready-made replies', () => {
  it('fills the first name, topic and booking link', () => {
    const tpl = DEFAULT_REPLIES.find((r) => r.key === 'first' && r.language === 'tr')!;
    const s = fillReply(tpl.body, { name: 'ayşe yılmaz', company: 'Gül Diş', sector: null, language: 'tr' });
    expect(s).toContain('Merhaba Ayşe,');
    expect(s).toContain('Talebinizi okudum (Gül Diş).');
    expect(s).toContain('https://cal.com/renarstudio/proje-on-degerlendirmesi');
  });
  it('leaves the topic out when there is none and keeps unknown words', () => {
    expect(fillReply('Hi {first_name}{about}. {mystery}', { name: 'Tom', language: 'en' })).toBe('Hi Tom. {mystery}');
  });
  it('suggests by where the lead is', () => {
    const base = { source: 'enquiry', stage: 'new', call_at: null, first_reply_at: null };
    expect(suggestReply(base)).toBe('first');
    expect(suggestReply({ ...base, source: 'demo' })).toBe('demo');
    expect(suggestReply({ ...base, first_reply_at: 1 })).toBe('followup');
    expect(suggestReply({ ...base, stage: 'call' })).toBe('call');
    expect(suggestReply({ ...base, call_at: Date.now() + 86_400_000 })).toBe('call');
  });
  it('has every starting reply in both languages', () => {
    for (const key of ['first', 'demo', 'call', 'followup']) {
      expect(DEFAULT_REPLIES.filter((r) => r.key === key).map((r) => r.language).sort()).toEqual(['en', 'tr']);
    }
  });
});

describe('quotes', () => {
  it('adds work lines, takes the discount, adds VAT and keeps tool costs out', () => {
    const t = quoteTotals(
      [
        { kind: 'work', qty: 1, unit_price: 30000 },
        { kind: 'work', qty: 2, unit_price: 2500 },
        { kind: 'tool', qty: 1, unit_price: 900 },
      ],
      5000,
      0.2,
    );
    expect(t).toEqual({ work: 35000, discount: 5000, net: 30000, vat: 6000, total: 36000, tools: 900 });
  });
  it('never lets the discount go below zero', () => {
    expect(quoteTotals([{ kind: 'work', qty: 1, unit_price: 100 }], 500, 0).total).toBe(0);
  });
  it('numbers quotes by year', () => {
    expect(quoteNumber(2026, 7)).toBe('RS-2026-007');
  });
  it('starts package lines with no price, so nothing is made up', () => {
    expect(packageItem('website', 'tr').unit_price).toBe(0);
    expect(packageItem('both', 'en').title).toBe('Website + automation');
    expect(toolItem('tr').kind).toBe('tool');
  });
  it('writes the quote as a message', () => {
    const s = quoteText({
      number: 'RS-2026-001', to_name: 'Ayşe Yılmaz', language: 'tr', currency: 'TRY', intro: 'Teklifim aşağıda.', terms: 'Fiyat sabittir.\nSüreler tahminidir.',
      valid_until: '2026-12-25', discount: 0, vat_rate: 0.2,
      items: [{ kind: 'work', title: 'Web sitesi', qty: 1, unit_price: 30000 }, { kind: 'tool', title: 'Araç giderleri', qty: 1, unit_price: 0 }],
    });
    expect(s.startsWith('Merhaba Ayşe,')).toBe(true);
    expect(s).toContain('Teklif RS-2026-001');
    expect(s).toMatch(/• Web sitesi: ₺30\.000/);
    expect(s).toContain('KDV %20');
    expect(s).toMatch(/Toplam: ₺36\.000/);
    expect(s).toContain('• Araç giderleri\n'); // no price yet → no "₺0"
    expect(s).toContain('25 Aralık 2026');
    expect(s).toContain('• Süreler tahminidir.');
  });
});
