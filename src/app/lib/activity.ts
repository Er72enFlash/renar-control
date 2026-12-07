// Activity lines in the reader's language. Falls back to the stored English summary.
import type { ActivityRow, LeadRow } from '../../shared/types';
import type { Key } from '../i18n';
import { dateTime } from './format';
import { leadSummary, stageKey } from './leads';

type T = (k: Key, v?: Record<string, string | number>) => string;

export function activityText(a: ActivityRow, t: T, locale: string, withName = true): string {
  const d = (a.data ?? {}) as Record<string, unknown>;
  const name = typeof d.name === 'string' ? d.name : '';
  const who = (s: string) => (withName && name ? `${name}: ${s}` : s);
  switch (a.kind) {
    case 'lead.created': {
      if (!name) break;
      const what = leadSummary(d as unknown as LeadRow, t);
      return withName ? t('act.lead_created', { name }) + (what ? ` (${what})` : '') : t('act.lead_created_self') + (what ? ` (${what})` : '');
    }
    case 'lead.stage':
      if (!d.to) break;
      return who(`${t(stageKey(d.from as LeadRow['stage']))} → ${t(stageKey(d.to as LeadRow['stage']))}${d.reason ? ` (${d.reason})` : ''}`);
    case 'lead.contacted':
      return who(t('act.contacted', { how: t(`ld.how.${(d.how as string) ?? 'other'}` as Key) }));
    case 'lead.next_step':
      if (!d.step) break;
      return who(t('act.next_step', { step: String(d.step) }));
    case 'lead.call_booked':
    case 'lead.call_moved':
      if (typeof d.start !== 'number') break;
      return who(t(a.kind === 'lead.call_booked' ? 'act.call_booked' : 'act.call_moved', { date: dateTime(locale, d.start) }));
    case 'lead.call_cancelled':
      return who(t('act.call_cancelled'));
    case 'lead.deleted':
      return t('act.deleted', { name });
    case 'lead.import':
      if (typeof d.n !== 'number') break;
      return t('act.import', { n: d.n, sheet: t(d.kind === 'enquiries' ? 'im.kind.enquiries' : 'im.kind.demo_leads') });
    case 'note.added':
      return t('act.note');
    case 'task.done':
      if (!d.title) break;
      return t('act.task_done', { title: String(d.title) });
  }
  return withName || !name ? a.summary : a.summary.replace(`${name}: `, '');
}
