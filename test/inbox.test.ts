import { describe, expect, it } from 'vitest';
import { cleanBody, gmailLink, guessLang, htmlToText, isAutoMail, replySubject, snippetOf, splitQuoted, BODY_MAX } from '../src/shared/inbox';
import { parseAddress } from '../src/worker/inbox';

const hd = (o: Record<string, string>) => Object.entries(o).map(([key, value]) => ({ key, value }));

describe('isAutoMail', () => {
  it('flags newsletters, auto replies and no-reply senders', () => {
    expect(isAutoMail(hd({ 'List-Unsubscribe': '<mailto:x@y.z>' }), 'shop@x.com')).toBe(true);
    expect(isAutoMail(hd({ 'Auto-Submitted': 'auto-replied' }), 'ali@x.com')).toBe(true);
    expect(isAutoMail(hd({ Precedence: 'bulk' }), 'ali@x.com')).toBe(true);
    expect(isAutoMail([], 'no-reply@bank.com')).toBe(true);
    expect(isAutoMail([], 'MAILER-DAEMON@mx.com')).toBe(true);
  });
  it('keeps mail a person wrote', () => {
    expect(isAutoMail(hd({ 'Auto-Submitted': 'no' }), 'ali@kaya.com')).toBe(false);
    expect(isAutoMail([], 'noreen@x.com')).toBe(false);
    expect(isAutoMail([], null)).toBe(false);
  });
});

describe('htmlToText', () => {
  it('drops scripts and tags, keeps lines and decodes entities', () => {
    const t = htmlToText('<style>p{}</style><h1>Hi</h1><p>Total: &euro;12&nbsp;&amp; more<br>Line&#33;</p><script>alert(1)</script><ul><li>One</li></ul>');
    expect(t).toBe('Hi\nTotal: €12 & more\nLine!\n• One');
    expect(t).not.toContain('alert');
  });
});

describe('splitQuoted', () => {
  it('folds the history under an English or Turkish reply line', () => {
    expect(splitQuoted('Thanks!\n\nOn Fri, 11 Dec 2026 at 10:00, Eren <e@x.com> wrote:\n> hi')).toEqual({ main: 'Thanks!', quoted: 'On Fri, 11 Dec 2026 at 10:00, Eren <e@x.com> wrote:\n> hi' });
    expect(splitQuoted('Tamam\n\nEren <e@x.com>, 11 Ara 2026 Cum, 10:00 tarihinde şunu yazdı:\n> selam').main).toBe('Tamam');
    expect(splitQuoted('Hi\n> a\n> b').main).toBe('Hi');
  });
  it('leaves a plain message whole', () => {
    expect(splitQuoted('Just one line > not a quote')).toEqual({ main: 'Just one line > not a quote', quoted: '' });
  });
});

describe('small helpers', () => {
  it('snippet uses the new part only', () => {
    expect(snippetOf('Yes please\n\nOn Mon, 1 Dec 2026, A <a@b.c> wrote:\n> old')).toBe('Yes please');
    expect(snippetOf('a '.repeat(200), 20).length).toBe(20);
  });
  it('caps long bodies', () => {
    expect(cleanBody('x'.repeat(BODY_MAX + 50)).length).toBeLessThanOrEqual(BODY_MAX + 2);
    expect(cleanBody('a\r\nb\u0000')).toBe('a\nb');
  });
  it('guesses the language', () => {
    expect(guessLang('Merhaba, fiyat öğrenebilir miyim?', 'a@b.com')).toBe('tr');
    expect(guessLang('Hello there', 'ali@firma.com.tr')).toBe('tr');
    expect(guessLang('Hello, how much is a website?', 'a@b.com')).toBe('en');
  });
  it('reply subject adds Re: once', () => {
    expect(replySubject('Fiyat', 'tr')).toBe('Re: Fiyat');
    expect(replySubject('RE: Fiyat', 'tr')).toBe('RE: Fiyat');
    expect(replySubject(null, 'en')).toBe('About your message · Renar Studio');
  });
  it('Gmail link finds the exact message', () => {
    expect(gmailLink('<abc@x.com>')).toBe('https://mail.google.com/mail/u/0/#search/rfc822msgid%3Aabc%40x.com');
    expect(gmailLink(null)).toBeNull();
  });
  it('parses a From header', () => {
    expect(parseAddress('"Ali Kaya" <ali@x.com>')).toEqual({ name: 'Ali Kaya', address: 'ali@x.com' });
    expect(parseAddress('ali@x.com')).toEqual({ name: null, address: 'ali@x.com' });
  });
});
