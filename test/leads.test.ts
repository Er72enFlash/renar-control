import { describe, expect, it } from 'vitest';
import { csvToObjects, detectKind, fromDemoRow, fromEnquiryRow, fromMakePush, parseCsv, parseIstanbul, toInterest, toStage } from '../src/shared/leads';
import { hmacHex } from '../src/worker/routes/hooks';
import { endOfIstanbulDay } from '../src/worker/routes/today';

describe('parseCsv', () => {
  it('handles quotes, commas and newlines inside fields', () => {
    expect(parseCsv('a,b\n"x, y","line1\nline2"\n"say ""hi""",\n')).toEqual([['a', 'b'], ['x, y', 'line1\nline2'], ['say "hi"', '']]);
  });
  it('strips the BOM and blank lines, accepts CRLF', () => {
    expect(parseCsv('﻿a,b\r\n1,2\r\n\r\n')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('parseIstanbul', () => {
  it('reads sheet times as UTC+3', () => {
    expect(parseIstanbul('2026-12-06 01:59')).toBe(Date.parse('2026-12-05T22:59:00Z'));
    expect(parseIstanbul('2026-12-03 20:58:26')).toBe(Date.parse('2026-12-03T17:58:26Z'));
    expect(parseIstanbul('2026-12-03T17:58:26.000Z')).toBe(Date.parse('2026-12-03T17:58:26Z'));
    expect(parseIstanbul('')).toBeNull();
    expect(parseIstanbul('soon')).toBeNull();
  });
});

describe('sheet mapping', () => {
  const enquiries = 'Status,Received,Name,Email,Phone,Has a business,Sector,Business / website,Looking for,Problems,Budget,Message,Wants a call,Package clicked,Language,Notes\n' +
    'New,2026-12-07 19:17,Ayşe Kaya,AYSE@Example.com,,No,Retail & e-commerce,www.ayse.com,website,Bookings and no-shows,,"Hi, need a site",yes,,tr,called once\n' +
    'Lost,,No Date,x@y.com,,,,,,,,,,,,\n';
  const demo = 'created_at,name,email,demo,lang,page\n2026-12-03 22:14:05,=1+1,renar@example.com,dental,en,sec-test\n';

  it('detects which tab a CSV came from', () => {
    expect(detectKind(csvToObjects(enquiries).headers)).toBe('enquiries');
    expect(detectKind(csvToObjects(demo).headers)).toBe('demo_leads');
    expect(detectKind(['foo', 'bar'])).toBeNull();
  });

  it('maps an Enquiries row', () => {
    const [row, bad] = csvToObjects(enquiries).rows;
    const l = fromEnquiryRow(row)!;
    expect(l).toMatchObject({
      source: 'enquiry', name: 'Ayşe Kaya', email: 'ayse@example.com', phone: null, website: 'www.ayse.com', company: null,
      interest: 'website', wants_call: 1, stage: 'new', language: 'tr', message: 'Hi, need a site', note: 'called once',
      created_at: Date.parse('2026-12-07T16:17:00Z'),
    });
    expect(fromEnquiryRow(bad)).toBeNull(); // no date
  });

  it('maps a demo row and keeps formula-looking text as plain text', () => {
    const l = fromDemoRow(csvToObjects(demo).rows[0])!;
    expect(l).toMatchObject({ source: 'demo', name: '=1+1', demo: 'dental', language: 'en', interest: 'automation', page: 'sec-test' });
  });

  it('maps the Make push for both forms', () => {
    const t = Date.parse('2026-12-08T09:00:00Z');
    expect(fromMakePush({ form: 'contact', name: 'Ali', email: 'ali@x.com', need: 'automation', call: 'no', lang: 'en', received: '2026-12-08 12:00' }, t)).toMatchObject({
      source: 'enquiry', interest: 'automation', wants_call: 0, language: 'en', created_at: t,
    });
    expect(fromMakePush({ demo: 'realestate', name: 'Bo', email: 'bo@x.com', lang: 'tr' }, t)).toMatchObject({ source: 'demo', demo: 'realestate', created_at: t });
  });

  it('reads stage and interest words in both languages', () => {
    expect(toStage('Contacted')).toBe('contacted');
    expect(toStage('Teklif gönderildi')).toBe('proposal');
    expect(toStage('Lost')).toBe('lost');
    expect(toStage('')).toBe('new');
    expect(toInterest('unsure')).toBe('unknown');
    expect(toInterest('Otomasyon')).toBe('automation');
  });
});

describe('webhook signature', () => {
  it('matches the HMAC-SHA256 test vector (RFC 4231 case 2)', async () => {
    expect(await hmacHex('Jefe', 'what do ya want for nothing?')).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
  });
});

describe('endOfIstanbulDay', () => {
  it('ends the day at 21:00 UTC', () => {
    expect(endOfIstanbulDay(Date.parse('2026-12-08T09:00:00Z'))).toBe(Date.parse('2026-12-08T21:00:00Z'));
    expect(endOfIstanbulDay(Date.parse('2026-12-08T22:30:00Z'))).toBe(Date.parse('2026-12-09T21:00:00Z'));
  });
});
