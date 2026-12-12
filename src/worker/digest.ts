// The 08:30 email. The Worker sends it itself (cron) to the alert address.
import type { DigestSettings, UsageDay } from '../shared/types';
import { getSetting, log, now, setConnection, setSetting } from './lib';
import { APP_URL, alertAddress, canSendEmail, sendMail } from './email';
import { computeBudget, loadConnection } from './routes/automations';
import { contentRhythm, endOfIstanbulDay, todayData } from './routes/today';
import { istanbulToday } from '../shared/clients';
import { quietDays } from '../shared/followups';
import { daysLate, moneySummary, type PaymentLike } from '../shared/payments';
import { money } from '../shared/quotes';

const DAY = 86_400_000;
const TZ = 'Europe/Istanbul';

const DAY_MS = 86_400_000;

const COPY = {
  tr: {
    subject_busy: (parts: string[]) => `Bugün: ${parts.join(', ')}`,
    subject_clear: 'Bugün: her şey yolunda',
    waiting: (n: number) => `${n} aday yanıt bekliyor`,
    calls: (n: number) => `${n} görüşme`,
    followups: (n: number) => `${n} takip`,
    failed: (n: number) => `${n} hatalı çalışma`,
    payments: (n: number) => `${n} ödeme`,
    mail: (n: number) => `${n} e-posta`,
    mail_row: 'E-posta',
    pay_late_row: 'Ödeme gecikti',
    pay_today_row: 'Ödeme bugün',
    pay_late_meta: (n: number) => `${n} gün`,
    money_in: 'Bu ay gelen',
    owed: 'Alacak (ödenmemiş)',
    h_needs: 'Seni bekleyenler',
    h_numbers: 'Sayılar',
    h_calls: 'Görüşmeler',
    none: 'Bugün seni bekleyen bir şey yok.',
    waiting_row: 'Yanıt bekliyor',
    followup_row: 'Takip',
    quiet_row: 'Ses yok',
    quiet_text: (name: string, days: number, quote: string | null) => `${name} · ${days} gündür ses yok${quote ? ` · teklif ${quote}` : ''}`,
    expiring_row: 'Teklif bitiyor',
    expiring_text: (name: string, quote: string, tomorrow: boolean) => `${name} · ${quote} ${tomorrow ? 'yarın' : 'bugün'} bitiyor`,
    task_row: 'Görev',
    project_row: 'Proje teslimi',
    post_row: 'Paylaşım günü',
    post_text: (n: string) => `Son gönderi ${n}. Bugün için hazır gönderi yok.`,
    failed_row: 'Hatalı çalışma',
    new_24h: 'Son 24 saatte yeni aday',
    leads_7d: 'Bu hafta aday',
    first_reply: 'İlk yanıt (medyan)',
    make: 'Make kredisi',
    runs_out: (d: string) => `${d} tarihinde biter`,
    wont_run_out: 'bu dönem bitmez',
    not_connected: 'bağlı değil',
    hours: (h: string) => `${h} sa`,
    minutes: (m: number) => `${m} dk`,
    open: 'Renar Control’ü aç',
    since: (d: string) => d,
    demo: 'demo denedi',
  },
  en: {
    subject_busy: (parts: string[]) => `Today: ${parts.join(', ')}`,
    subject_clear: 'Today: all clear',
    waiting: (n: number) => `${n} ${n === 1 ? 'lead' : 'leads'} waiting for a reply`,
    calls: (n: number) => `${n} ${n === 1 ? 'call' : 'calls'}`,
    followups: (n: number) => `${n} ${n === 1 ? 'follow-up' : 'follow-ups'}`,
    failed: (n: number) => `${n} failed ${n === 1 ? 'run' : 'runs'}`,
    payments: (n: number) => `${n} ${n === 1 ? 'payment' : 'payments'}`,
    mail: (n: number) => `${n} ${n === 1 ? 'email' : 'emails'}`,
    mail_row: 'Email',
    pay_late_row: 'Payment late',
    pay_today_row: 'Payment due',
    pay_late_meta: (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`,
    money_in: 'Paid this month',
    owed: 'Owed to you',
    h_needs: 'Needs you',
    h_numbers: 'Numbers',
    h_calls: 'Calls',
    none: 'Nothing needs you today.',
    waiting_row: 'Waiting for reply',
    followup_row: 'Follow up',
    quiet_row: 'Gone quiet',
    quiet_text: (name: string, days: number, quote: string | null) => `${name} · no contact for ${days} ${days === 1 ? 'day' : 'days'}${quote ? ` · quote ${quote}` : ''}`,
    expiring_row: 'Quote runs out',
    expiring_text: (name: string, quote: string, tomorrow: boolean) => `${name} · ${quote} runs out ${tomorrow ? 'tomorrow' : 'today'}`,
    task_row: 'Task',
    project_row: 'Project due',
    post_row: 'Post day',
    post_text: (n: string) => `Last post ${n}. Nothing is ready for today.`,
    failed_row: 'Failed run',
    new_24h: 'New leads, last 24 h',
    leads_7d: 'Leads this week',
    first_reply: 'First reply (median)',
    make: 'Make credits',
    runs_out: (d: string) => `runs out ${d}`,
    wont_run_out: 'will not run out this cycle',
    not_connected: 'not connected',
    hours: (h: string) => `${h} h`,
    minutes: (m: number) => `${m} min`,
    open: 'Open Renar Control',
    since: (d: string) => d,
    demo: 'tried a demo',
  },
};

const h = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

export async function buildDigest(env: Env, appUrl: string, lang: 'tr' | 'en') {
  const db = env.DB;
  const t = now();
  const L = COPY[lang];
  const locale = lang === 'tr' ? 'tr-TR' : 'en-GB';
  const fDate = new Intl.DateTimeFormat(locale, { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
  const fShort = new Intl.DateTimeFormat(locale, { timeZone: TZ, day: 'numeric', month: 'short' });
  const fTime = new Intl.DateTimeFormat(locale, { timeZone: TZ, weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const fNum = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });

  const [today, tasks, failed, new24, conn, usage, override, rhythm, pays] = await Promise.all([
    todayData(db, t),
    db.prepare('SELECT title, due_at FROM tasks WHERE done_at IS NULL AND due_at IS NOT NULL AND due_at <= ? ORDER BY due_at LIMIT 20').bind(endOfIstanbulDay(t)).all<{ title: string; due_at: number }>(),
    db
      .prepare(`SELECT s.name, COUNT(*) AS n FROM scenario_runs r JOIN scenarios s ON s.id = r.scenario_id WHERE r.status = 'error' AND r.started_at >= ? GROUP BY s.id ORDER BY n DESC`)
      .bind(t - DAY)
      .all<{ name: string; n: number }>(),
    db.prepare('SELECT COUNT(*) AS n FROM leads WHERE created_at >= ?').bind(t - DAY).first<{ n: number }>(),
    loadConnection(db, 'make'),
    db.prepare('SELECT date, operations, centicredits FROM make_usage_daily WHERE date >= ? ORDER BY date').bind(new Date(t - 9 * DAY).toISOString().slice(0, 10)).all<UsageDay>(),
    getSetting<number | null>(db, 'make_ops_limit'),
    contentRhythm(db, t),
    db.prepare('SELECT amount, currency, due_date, paid_date FROM payments WHERE paid_date IS NULL OR paid_date >= ?').bind(`${istanbulToday(t).slice(0, 7)}-01`).all<PaymentLike>(),
  ]);
  const budget = computeBudget(conn, usage.results, override, t);
  const callsToday = today.calls.filter((x) => x.call_at! <= endOfIstanbulDay(t));
  const failedN = failed.results.reduce((s, r) => s + r.n, 0);

  // ---- subject ----
  const parts = [
    today.waiting.length ? L.waiting(today.waiting.length) : null,
    callsToday.length ? L.calls(callsToday.length) : null,
    today.followups.length + today.nudges.length ? L.followups(today.followups.length + today.nudges.length) : null,
    today.mail.length ? L.mail(today.mail.length) : null,
    today.payments.length ? L.payments(today.payments.length) : null,
    failedN ? L.failed(failedN) : null,
  ].filter(Boolean) as string[];
  const subject = parts.length ? L.subject_busy(parts) : L.subject_clear;

  // ---- rows ----
  type Row = { tag: string; tone: 'bad' | 'warn' | 'idle'; text: string; meta: string; href?: string };
  const needs: Row[] = [
    ...today.waiting.map<Row>((l) => ({
      tag: L.waiting_row,
      tone: t - l.created_at > 4 * 3_600_000 ? 'bad' : 'warn',
      text: l.name + (l.source === 'demo' ? ` · ${L.demo}` : l.sector ? ` · ${l.sector}` : ''),
      meta: L.since(fShort.format(l.created_at)),
      href: `${appUrl}/leads/${l.id}`,
    })),
    ...today.mail.map<Row>((m) => ({
      tag: L.mail_row,
      tone: t - m.received_at > DAY_MS ? 'bad' : 'warn',
      text: `${m.from_name || m.from_email || '—'}${m.subject ? ` · ${m.subject.length > 70 ? `${m.subject.slice(0, 69)}…` : m.subject}` : ''}`,
      meta: fShort.format(m.received_at),
      href: `${appUrl}/inbox/${m.id}`,
    })),
    ...today.payments.map<Row>((p) => {
      const late = daysLate(p.due_date, istanbulToday(t));
      return {
        tag: late ? L.pay_late_row : L.pay_today_row,
        tone: late ? 'bad' : 'warn',
        text: `${p.client_name} · ${p.label} · ${money(p.amount, p.currency, lang)}`,
        meta: late ? L.pay_late_meta(late) : '',
        href: `${appUrl}/payments#${p.id}`,
      };
    }),
    ...today.nudges.map<Row>((n) => {
      const href = n.lead_id ? `${appUrl}/leads/${n.lead_id}#reply` : `${appUrl}/quotes/${n.quote_id}`;
      return n.kind === 'quote_expiring'
        ? { tag: L.expiring_row, tone: 'bad', text: L.expiring_text(n.name, n.quote_number ?? '', n.valid_until !== istanbulToday(t)), meta: '', href }
        : { tag: L.quiet_row, tone: 'warn', text: L.quiet_text(n.name, quietDays(n, t), n.quote_number), meta: fShort.format(n.last_touch), href };
    }),
    ...today.followups.map<Row>((l) => ({ tag: L.followup_row, tone: l.next_step_at! < t ? 'bad' : 'warn', text: `${l.name}${l.next_step ? ` · ${l.next_step}` : ''}`, meta: fShort.format(l.next_step_at!), href: `${appUrl}/leads/${l.id}` })),
    ...today.projects_due.map<Row>((p) => ({ tag: L.project_row, tone: p.due_date! < istanbulToday(t) ? 'bad' : 'warn', text: `${p.client_name} · ${p.name}`, meta: fShort.format(Date.parse(`${p.due_date}T12:00:00Z`)), href: `${appUrl}/projects/${p.id}` })),
    ...(rhythm && !rhythm.planned && rhythm.next <= istanbulToday(t)
      ? [{ tag: L.post_row, tone: rhythm.next < istanbulToday(t) ? 'bad' : 'warn', text: L.post_text(rhythm.last_at ? fShort.format(rhythm.last_at) : '—'), meta: '', href: `${appUrl}/content` } as Row]
      : []),
    ...tasks.results.map<Row>((x) => ({ tag: L.task_row, tone: x.due_at < t ? 'bad' : 'warn', text: x.title, meta: fShort.format(x.due_at) })),
    ...failed.results.map<Row>((f) => ({ tag: L.failed_row, tone: 'bad', text: f.name, meta: `× ${f.n}`, href: `${appUrl}/automations` })),
  ];
  const tone = { bad: '#BF2A2A', warn: '#8F5600', idle: '#4B5873' };
  const cell = 'padding:9px 0;border-bottom:1px solid #E4E7ED;font-size:14px;vertical-align:top';
  const rowHtml = (r: Row) =>
    `<tr><td style="${cell};width:150px;color:${tone[r.tone]};font-weight:600;white-space:nowrap">&#9679;&nbsp;${h(r.tag)}</td><td style="${cell};color:#0B1222">${r.href ? `<a href="${h(r.href)}" style="color:#0B1222;text-decoration:none">${h(r.text)}</a>` : h(r.text)}</td><td style="${cell};color:#616D84;text-align:right;white-space:nowrap">${h(r.meta)}</td></tr>`;

  const ratio = budget.limit && budget.used != null ? budget.used / budget.limit : null;
  const makeVal =
    ratio == null
      ? L.not_connected
      : `${fNum.format(budget.used!)} / ${fNum.format(budget.limit!)} (${Math.round(ratio * 100)}%) · ${budget.runs_out_at ? L.runs_out(fShort.format(budget.runs_out_at)) : L.wont_run_out}`;
  const numbers: Array<[string, string]> = [
    [L.new_24h, String(new24?.n ?? 0)],
    [L.leads_7d, String(today.leads_7d)],
    [L.first_reply, today.first_reply_hours == null ? '—' : today.first_reply_hours < 1 ? L.minutes(Math.max(1, Math.round(today.first_reply_hours * 60))) : L.hours(fNum.format(today.first_reply_hours))],
    [L.make, makeVal],
  ];
  // Money only once there is any; never a made-up zero.
  if (pays.results.length) {
    const ms = moneySummary(pays.results, istanbulToday(t));
    const fmt = (xs: Array<[string, number]>) => xs.map(([c, n]) => money(n, c, lang)).join(' + ') || '—';
    numbers.push([L.money_in, fmt(ms.in_month)], [L.owed, fmt(ms.owed)]);
  }

  const section = (title: string, inner: string) =>
    `<h2 style="margin:26px 0 6px;font-size:13px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#4B5873">${h(title)}</h2>${inner}`;

  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(subject)}</title></head>
<body style="margin:0;background:#F5F6F8;font-family:Arial,Helvetica,sans-serif;color:#0B1222">
<div style="max-width:600px;margin:0 auto;padding:16px">
<div style="background:#0B1222;color:#EEF3FC;padding:16px 20px;border-radius:8px 8px 0 0"><div style="font-size:15px;font-weight:600">Renar <span style="color:#8794AB">Control</span></div><div style="font-size:13px;color:#AEB9CC;margin-top:2px">${h(fDate.format(t))}</div></div>
<div style="background:#ffffff;border:1px solid #E4E7ED;border-top:0;border-radius:0 0 8px 8px;padding:4px 20px 22px">
${section(L.h_needs, needs.length ? `<table role="presentation" style="width:100%;border-collapse:collapse">${needs.map(rowHtml).join('')}</table>` : `<p style="margin:8px 0;font-size:14px;color:#13773A">&#9679;&nbsp;${h(L.none)}</p>`)}
${today.calls.length ? section(L.h_calls, `<table role="presentation" style="width:100%;border-collapse:collapse">${today.calls.map((x) => `<tr><td style="${cell}"><a href="${h(`${appUrl}/leads/${x.id}`)}" style="color:#0B1222;text-decoration:none">${h(x.name)}</a></td><td style="${cell};color:#616D84;text-align:right">${h(fTime.format(x.call_at!))}</td></tr>`).join('')}</table>`) : ''}
${section(L.h_numbers, `<table role="presentation" style="width:100%;border-collapse:collapse">${numbers.map(([k, v]) => `<tr><td style="${cell};color:#4B5873">${h(k)}</td><td style="${cell};text-align:right;font-weight:600">${h(v)}</td></tr>`).join('')}</table>`)}
<p style="margin:24px 0 0"><a href="${h(appUrl)}" style="display:inline-block;background:#5EC8FF;color:#0B1222;text-decoration:none;font-weight:600;font-size:14px;padding:10px 16px;border-radius:6px">${h(L.open)}</a></p>
</div></div></body></html>`;

  const text = [
    subject,
    '',
    ...(needs.length ? needs.map((r) => `- ${r.tag}: ${r.text} (${r.meta})`) : [L.none]),
    '',
    ...numbers.map(([k, v]) => `${k}: ${v}`),
    '',
    appUrl,
  ].join('\n');

  return { subject, html, text };
}

export const DIGEST_DEFAULT: DigestSettings = { enabled: true, lang: 'tr' };

export async function digestSettings(db: D1Database): Promise<DigestSettings> {
  return { ...DIGEST_DEFAULT, ...((await getSetting<Partial<DigestSettings>>(db, 'digest')) ?? {}) };
}

/** İstanbul wall-clock hour and minute (the city has no DST, UTC+3 all year). */
function istanbulClock(t: number) {
  const d = new Date(t + 3 * 3_600_000);
  return { h: d.getUTCHours(), m: d.getUTCMinutes() };
}

/**
 * Send the morning email once a day, at the first cron tick between 08:30 and 09:00 İstanbul.
 * `force` sends now (Settings → "Send it now"), and does not mark the day as done.
 */
export async function sendDigest(env: Env, db: D1Database, opts: { force?: boolean; t?: number } = {}): Promise<{ sent: boolean; reason?: string; to?: string }> {
  const t = opts.t ?? now();
  const cfg = await digestSettings(db);
  if (!opts.force) {
    if (!cfg.enabled) return { sent: false, reason: 'off' };
    const { h, m } = istanbulClock(t);
    if (h !== 8 || m < 30) return { sent: false, reason: 'not_time' };
    if ((await getSetting<string>(db, 'digest_sent_on')) === istanbulToday(t)) return { sent: false, reason: 'already_sent' };
  }
  const to = await alertAddress(env, db);
  if (!to) return { sent: false, reason: 'no_address' };
  if (!canSendEmail(env)) return { sent: false, reason: 'no_binding' };
  // Mark first so a slow send can never go out twice.
  if (!opts.force) await setSetting(db, 'digest_sent_on', istanbulToday(t));
  try {
    const mail = await buildDigest(env, APP_URL, cfg.lang);
    await sendMail(env, to, mail);
    await setSetting(db, 'digest_last', istanbulToday(t));
    await setConnection(db, 'email', { status: 'ok' });
    return { sent: true, to };
  } catch (e) {
    const err = (e as Error).message;
    log('error', 'digest_not_sent', { err });
    await setConnection(db, 'email', { status: 'error', error: err });
    throw e;
  }
}
