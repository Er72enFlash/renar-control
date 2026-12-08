// Email through Cloudflare's own send_email binding (Email Routing on renarstudio.com).
// Free when the address it sends to is a verified destination address in Email Routing.
import { getSetting, secret } from './lib';

export const FROM = { email: 'alerts@renarstudio.com', name: 'Renar Control' };
export const APP_URL = 'https://control.renarstudio.com';

export interface Mail {
  subject: string;
  html: string;
  text: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (s: string) => EMAIL_RE.test(s);

/** Where alerts and the morning email go: the address saved in Settings, else the Access login. */
export async function alertAddress(env: Env, db: D1Database): Promise<string | null> {
  const saved = await getSetting<string>(db, 'alert_email');
  if (saved && isEmail(saved)) return saved;
  const owner = secret(env, 'OWNER_EMAIL');
  return owner && isEmail(owner) ? owner : null;
}

export function canSendEmail(env: Env): boolean {
  return typeof (env as { EMAIL?: SendEmail }).EMAIL?.send === 'function';
}

export async function sendMail(env: Env, to: string, mail: Mail): Promise<string> {
  if (!canSendEmail(env)) throw new Error('The EMAIL binding is missing');
  const res = await env.EMAIL.send({ from: FROM, to, subject: mail.subject, html: mail.html, text: mail.text });
  return res.messageId;
}

const h = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const plain = (s: string) => unesc(s.replace(/<[^>]+>/g, '')).trim();
const isUrl = (s: string) => /^https?:\/\/\S+$/.test(s.trim());

function linkLabel(url: string): string {
  const host = new URL(url).hostname;
  if (host.startsWith('control.') || host === '127.0.0.1' || host === 'localhost') return 'Open in Renar Control';
  if (host.endsWith('make.com')) return 'Open in Make';
  return `Open ${host}`;
}

/** The outer frame shared by every Renar Control email: navy bar, white card. */
export function frame(title: string, subtitle: string, inner: string, lang = 'en'): string {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(title)}</title></head>
<body style="margin:0;background:#F5F6F8;font-family:Arial,Helvetica,sans-serif;color:#0B1222">
<div style="max-width:600px;margin:0 auto;padding:16px">
<div style="background:#0B1222;color:#EEF3FC;padding:16px 20px;border-radius:8px 8px 0 0"><div style="font-size:15px;font-weight:600">Renar <span style="color:#8794AB">Control</span></div>${subtitle ? `<div style="font-size:13px;color:#AEB9CC;margin-top:2px">${h(subtitle)}</div>` : ''}</div>
<div style="background:#ffffff;border:1px solid #E4E7ED;border-top:0;border-radius:0 0 8px 8px;padding:4px 20px 22px">
${inner}
</div></div></body></html>`;
}

/**
 * Turn an alert (the short Telegram-style HTML the app builds: <b>title</b> on line 1,
 * escaped details below, bare links on their own lines) into an email.
 */
export function alertMail(message: string, at = Date.now()): Mail {
  const lines = message.split('\n').map((l) => l.trim()).filter(Boolean);
  const title = plain(lines[0] ?? 'Alert');
  const rest = lines.slice(1);
  const links = rest.filter(isUrl);
  const body = rest.filter((l) => !isUrl(l));
  const second = body[0] ? plain(body[0]) : '';
  const subject = (second && second.length <= 60 ? `${title} · ${second}` : title).slice(0, 120);
  const when = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(at);

  const inner = [
    `<h1 style="margin:18px 0 8px;font-size:18px;line-height:1.3;color:#0B1222">${h(title)}</h1>`,
    // body lines are already escaped by the code that built the alert; keep their <b> tags
    ...body.map((l) => `<p style="margin:0 0 6px;font-size:14px;line-height:1.5;color:#2B3650">${l.replace(/<(?!\/?b>)[^>]*>/g, '')}</p>`),
    links.length
      ? `<p style="margin:18px 0 0">${links
          .map((u, i) => `<a href="${h(u)}" style="display:inline-block;margin:0 8px 8px 0;${i === 0 ? 'background:#5EC8FF;color:#0B1222' : 'background:#ffffff;color:#0B1222;border:1px solid #C9D0DC'};text-decoration:none;font-weight:600;font-size:14px;padding:10px 16px;border-radius:6px">${h(linkLabel(u))}</a>`)
          .join('')}</p>`
      : '',
    `<p style="margin:20px 0 0;font-size:12px;color:#8794AB">You get this because alerts are on in Renar Control → Settings.</p>`,
  ].join('\n');

  const text = [title, '', ...body.map(plain), '', ...links, '', `Renar Control · ${when}`].join('\n').replace(/\n{3,}/g, '\n\n');
  return { subject, html: frame(subject, when, inner), text };
}
