// Locale-aware formatting. All times shown in İstanbul time.
export const TZ = 'Europe/Istanbul';

const cache = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat | Intl.RelativeTimeFormat>();
function fmt<T>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make() as never);
  return cache.get(key) as T;
}

export function num(locale: string, n: number | null | undefined, digits = 0) {
  if (n == null || Number.isNaN(n)) return '—';
  return fmt(`n${locale}${digits}`, () => new Intl.NumberFormat(locale, { maximumFractionDigits: digits, minimumFractionDigits: 0 })).format(n);
}

export function pct(locale: string, n: number) {
  return fmt(`p${locale}`, () => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 })).format(n);
}

export function dayKey(ms: number) {
  return fmt('dk', () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })).format(ms);
}

export function shortDate(locale: string, ms: number) {
  return fmt(`sd${locale}`, () => new Intl.DateTimeFormat(locale, { timeZone: TZ, day: 'numeric', month: 'short' })).format(ms);
}

export function dateTime(locale: string, ms: number) {
  return fmt(`dt${locale}`, () => new Intl.DateTimeFormat(locale, { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })).format(ms);
}

export function time(locale: string, ms: number) {
  return fmt(`t${locale}`, () => new Intl.DateTimeFormat(locale, { timeZone: TZ, hour: '2-digit', minute: '2-digit' })).format(ms);
}

/** "3 min ago", "2 h ago", then a date. */
export function ago(locale: string, ms: number, nowMs = Date.now()) {
  const rtf = fmt(`r${locale}`, () => new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' })) as Intl.RelativeTimeFormat;
  const s = Math.round((ms - nowMs) / 1000);
  const a = Math.abs(s);
  if (a < 45) return rtf.format(0, 'second');
  if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  if (a < 86400 * 7) return rtf.format(Math.round(s / 86400), 'day');
  return shortDate(locale, ms);
}

/** Compact "when" for tables: time today, "Yesterday 14:02", else date + time. */
export function when(locale: string, ms: number, labels: { today: string; yesterday: string }, nowMs = Date.now()) {
  const d = dayKey(ms);
  if (d === dayKey(nowMs)) return time(locale, ms);
  if (d === dayKey(nowMs - 86_400_000)) return `${labels.yesterday} ${time(locale, ms)}`;
  return dateTime(locale, ms);
}

export function duration(ms: number | null | undefined) {
  if (ms == null) return '—';
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)} m ${Math.round((ms % 60_000) / 1000)} s`;
}

/** Compact age: "5 dk", "3 sa", "2 gün" (tr) / "5m", "3h", "2d" (en). */
export function age(locale: string, ms: number, nowMs = Date.now()) {
  const s = Math.max(0, (nowMs - ms) / 1000);
  const tr = locale.startsWith('tr');
  if (s < 3600) return tr ? `${Math.max(1, Math.round(s / 60))} dk` : `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return tr ? `${Math.round(s / 3600)} sa` : `${Math.round(s / 3600)}h`;
  return tr ? `${Math.round(s / 86400)} gün` : `${Math.round(s / 86400)}d`;
}
