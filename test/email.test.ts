import { describe, expect, it } from 'vitest';
import { alertMail, isEmail } from '../src/worker/email';

describe('alert emails', () => {
  it('turns a lead alert into subject, buttons and plain text', () => {
    const m = alertMail('<b>New enquiry</b>\nAyşe &amp; Co\n“Need a site &lt;soon&gt;”\nhttps://control.renarstudio.com/leads/l1', Date.UTC(2026, 11, 8, 9, 0));
    expect(m.subject).toBe('New enquiry · Ayşe & Co');
    expect(m.html).toContain('href="https://control.renarstudio.com/leads/l1"');
    expect(m.html).toContain('Open in Renar Control');
    expect(m.html).toContain('Need a site &lt;soon&gt;'); // still escaped in HTML
    expect(m.text).toContain('“Need a site <soon>”');
    expect(m.text).toContain('https://control.renarstudio.com/leads/l1');
    expect(m.text).not.toContain('<b>');
  });

  it('labels Make links and keeps long second lines out of the subject', () => {
    const m = alertMail(`<b>Run failed</b> · Renar Demo\nRuntimeError: ${'x'.repeat(80)}\nhttps://eu1.make.com/2269625/scenarios/1/logs/abc`);
    expect(m.subject).toBe('Run failed · Renar Demo');
    expect(m.html).toContain('Open in Make');
  });

  it('strips tags other than <b> from body lines', () => {
    const m = alertMail('<b>X</b>\n<i>hi</i> <b>there</b>');
    expect(m.html).toContain('hi <b>there</b>');
    expect(m.html).not.toContain('<i>');
  });

  it('checks addresses', () => {
    expect(isEmail('eren@example.com')).toBe(true);
    expect(isEmail('eren@example')).toBe(false);
    expect(isEmail('a b@example.com')).toBe(false);
  });
});
