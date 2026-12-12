// Inbox helpers shared by the Worker (storing hello@ emails) and the app (showing them).

export const INBOX_VIEWS = ['open', 'auto', 'done', 'spam'] as const;
export type InboxView = (typeof INBOX_VIEWS)[number];

/** Longest body kept in D1. Anything longer stays complete in Gmail. */
export const BODY_MAX = 20_000;

/** Spam and finished notifications are removed after this many days. */
export const PRUNE_DAYS = 60;

type Header = { key: string; value: string };

const NOREPLY = /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounce|notifications?|newsletter|info-noreply)[^@]*@/i;

/**
 * True for mail nobody waits an answer to: newsletters, receipts, automatic replies, bounces.
 * These go to "Bildirimler" so the open list stays the mail a person wrote.
 */
export function isAutoMail(headers: Header[], from: string | null): boolean {
  const h = (k: string) => headers.find((x) => x.key.toLowerCase() === k)?.value.trim().toLowerCase() ?? '';
  const auto = h('auto-submitted');
  if (auto && auto !== 'no') return true;
  if (h('list-unsubscribe') || h('list-id')) return true;
  if (/^(bulk|list|junk|auto_reply)$/.test(h('precedence'))) return true;
  if (h('x-autoreply') || h('x-autorespond')) return true;
  return !!from && NOREPLY.test(from);
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', pound: '£', copy: '©', reg: '®', trade: '™',
  hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', laquo: '«', raquo: '»',
};

/** Readable text from an HTML-only email. Nothing from it is ever rendered as HTML. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head|title)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t ]+\n/g, '\n')
    .replace(/[ \t ]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function cleanBody(text: string): string {
  const s = text.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').replace(/\n{4,}/g, '\n\n\n').trim();
  return s.length > BODY_MAX ? s.slice(0, BODY_MAX).trimEnd() + '\n…' : s;
}

export function snippetOf(text: string, n = 160): string {
  const { main } = splitQuoted(text);
  const s = (main || text).replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
}

// "On Mon, 9 Dec 2026 at 10:00, Ali <a@b.c> wrote:" / "9 Ara 2026 Pzt, 10:00 tarihinde Ali şunu yazdı:"
const QUOTE_HEAD = /^(On .{4,200} wrote:|.{4,200} (tarihinde|tarihinde şunu yazdı|şunu yazdı).*:|-{2,} ?(Original Message|Orijinal ileti|Forwarded message|İletilen ileti) ?-{2,}|From: .+)$/i;

/** The new part of a reply and the quoted history under it (shown folded). */
export function splitQuoted(text: string): { main: string; quoted: string } {
  const lines = text.split('\n');
  let cut = -1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (QUOTE_HEAD.test(l) && i > 0) { cut = i; break; }
    // two quoted lines in a row start the history
    if (l.startsWith('>') && (lines[i + 1] ?? '').trim().startsWith('>') && i > 0) { cut = i; break; }
  }
  if (cut < 0) return { main: text.trim(), quoted: '' };
  return { main: lines.slice(0, cut).join('\n').trim(), quoted: lines.slice(cut).join('\n').trim() };
}

/** Turkish letters or a .tr address → Turkish; otherwise English. */
export function guessLang(text: string, email: string | null): 'tr' | 'en' {
  if (email && /\.tr$/i.test(email.trim())) return 'tr';
  const tr = (text.match(/[çğışöüÇĞİŞÖÜ]/g) ?? []).length;
  if (tr >= 2) return 'tr';
  return /\b(merhaba|teşekkür|tesekkur|selam|iyi günler|rica)\b/i.test(text) ? 'tr' : 'en';
}

export function replySubject(subject: string | null, lang: 'tr' | 'en'): string {
  const s = (subject ?? '').trim();
  if (!s) return lang === 'tr' ? 'Mesajınız hakkında · Renar Studio' : 'About your message · Renar Studio';
  return /^(re|ynt|yanıt|aw|sv)\s*:/i.test(s) ? s : `Re: ${s}`;
}

/** Opens this exact email in Gmail (attachments, full history). */
export function gmailLink(messageId: string | null): string | null {
  if (!messageId) return null;
  const id = messageId.trim().replace(/^<|>$/g, '');
  return id ? `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(`rfc822msgid:${id}`)}` : null;
}
