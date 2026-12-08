// Client/project labels and the "when is it due" word.
import type { Package, ProjectStatus } from '../../shared/clients';
import { OPEN_STATUSES, istanbulToday } from '../../shared/clients';
import type { ProjectListRow } from '../../shared/types';
import { Status } from '../components/ui';
import { useI18n, type Key } from '../i18n';

export const pkgKey = (p: Package) => `pr.pkg.${p}` as Key;
export const statusKey = (s: ProjectStatus) => `pr.status.${s}` as Key;

const DAY = 86_400_000;
/** Whole days from today (İstanbul) to an ISO date; negative = past. */
export function daysUntil(iso: string, nowMs = Date.now()) {
  return Math.round((Date.parse(`${iso}T12:00:00Z`) - Date.parse(`${istanbulToday(nowMs)}T12:00:00Z`)) / DAY);
}

export function isoToMs(iso: string) {
  return Date.parse(`${iso}T12:00:00Z`);
}

/** Due date as a status word: late (red), today/soon (amber), later (plain date). */
export function DueWord({ p }: { p: Pick<ProjectListRow, 'due_date' | 'status'> }) {
  const { t, locale } = useI18n();
  if (!p.due_date) return <span className="faint">—</span>;
  const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(isoToMs(p.due_date));
  if (!OPEN_STATUSES.includes(p.status)) return <span className="faint">{date}</span>;
  const n = daysUntil(p.due_date);
  if (n < 0) return <Status tone="bad">{t('pr.late', { n: -n })}</Status>;
  if (n === 0) return <Status tone="warn">{t('pr.due_today')}</Status>;
  if (n <= 3) return <Status tone="warn">{date} · {t('pr.due_in', { n })}</Status>;
  return <span>{date}</span>;
}

/** Status as a word; handed over reads as done (green), paused as idle. */
export function ProjectStatusWord({ s }: { s: ProjectStatus }) {
  const { t } = useI18n();
  return <Status tone={s === 'handed_over' ? 'ok' : s === 'paused' ? 'idle' : s === 'review' ? 'warn' : 'idle'}>{t(statusKey(s))}</Status>;
}

/** Thin progress bar with the count next to it. */
export function Progress({ done, total }: { done: number; total: number }) {
  const r = total ? done / total : 0;
  return (
    <span className="progress" title={`${done}/${total}`}>
      <span className="progress-bar" aria-hidden><i style={{ width: `${Math.round(r * 100)}%` }} /></span>
      <span className="num">{done}/{total}</span>
    </span>
  );
}

export function fmtIso(locale: string, iso: string | null) {
  return iso ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(isoToMs(iso)) : '—';
}
