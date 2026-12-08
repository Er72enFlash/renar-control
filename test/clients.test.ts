import { describe, expect, it } from 'vitest';
import { PACKAGE_DAYS, addDays, defaultChecklist, istanbulToday, packageFromInterest } from '../src/shared/clients';

describe('clients vocabulary', () => {
  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-25', 14)).toBe('2027-01-08');
    expect(addDays('2026-02-20', 10)).toBe('2026-03-02');
  });

  it('uses İstanbul time for today', () => {
    // 22:30 UTC on 8 Dec is 01:30 on 9 Dec in İstanbul
    expect(istanbulToday(Date.parse('2026-12-08T22:30:00Z'))).toBe('2026-12-09');
    expect(istanbulToday(Date.parse('2026-12-08T20:30:00Z'))).toBe('2026-12-08');
  });

  it('picks the package from the lead interest', () => {
    expect(packageFromInterest('automation')).toBe('automation');
    expect(packageFromInterest('both')).toBe('both');
    expect(packageFromInterest('unknown')).toBe('website');
    expect(packageFromInterest(null)).toBe('website');
  });

  it('builds a checklist that starts with kickoff and ends with handover', () => {
    for (const pkg of ['website', 'automation', 'both'] as const) {
      for (const lang of ['tr', 'en'] as const) {
        const list = defaultChecklist(pkg, lang);
        expect(list.length).toBeGreaterThan(5);
        expect(new Set(list).size).toBe(list.length);
        expect(list[list.length - 1]).toMatch(lang === 'en' ? /^Handover/ : /^Teslim/);
      }
    }
    expect(defaultChecklist('both', 'en').length).toBe(defaultChecklist('website', 'en').length + defaultChecklist('automation', 'en').length - 2);
  });

  it('matches the delivery times on the website', () => {
    expect(PACKAGE_DAYS).toEqual({ website: 14, automation: 14, both: 21 });
  });
});
