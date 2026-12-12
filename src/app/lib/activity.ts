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
    case 'settings.email':
      if (typeof d.to !== 'string') break;
      return t('st.email_saved', { to: d.to });
    case 'settings.digest':
      if (typeof d.enabled !== 'boolean') break;
      return d.enabled ? t('act.digest_on') : t('act.digest_off');
    case 'client.created':
      return withName ? t('act.client_created', { name }) : t('act.client_created_self');
    case 'lead.client':
      return who(t('act.lead_client'));
    case 'project.created': {
      const pkg = typeof d.package === 'string' ? t(`pr.pkg.${d.package}` as Key) : '';
      return withName ? t('act.project_created', { name: `${name}${pkg ? ` · ${pkg}` : ''}` }) : `${t('act.project_created_self')}${pkg ? ` · ${pkg}` : ''}`;
    }
    case 'project.status':
      if (!d.to) break;
      return `${withName && name ? `${name} · ` : ''}${d.project ?? ''}: ${t(`pr.status.${d.from}` as Key)} → ${t(`pr.status.${d.to}` as Key)}`;
    case 'client.deleted':
      return t('act.client_deleted', { name });
    case 'project.deleted':
      return t('act.project_deleted', { name: `${name}${d.project ? ` · ${d.project}` : ''}` });
    case 'post.created':
      return t('act.post_created', { name });
    case 'post.stage':
      if (!d.to) break;
      return `${name}: ${t(`co.stage.${d.from}` as Key)} → ${t(`co.stage.${d.to}` as Key)}`;
    case 'quote.created':
      if (!d.number) break;
      return withName && name ? t('act.quote_created', { number: String(d.number), name }) : t('act.quote_created_self', { number: String(d.number) });
    case 'quote.status':
      if (!d.status) break;
      return `${t('act.quote', { number: String(d.number ?? '') })}${withName && name ? ` · ${name}` : ''}: ${t(`qt.status.${d.status}` as Key)}`;
    case 'quote.followed_up':
      return `${t('act.quote', { number: String(d.number ?? '') })}${withName && name ? ` · ${name}` : ''}: ${t('act.followed_up', { how: t(`ld.how.${(d.how as string) ?? 'other'}` as Key) })}`;
    case 'quote.deleted':
      return t('act.quote_deleted', { number: String(d.number ?? '') });
    case 'inbox.email':
    case 'inbox.replied':
    case 'inbox.spam': {
      if (typeof d.name !== 'string') break;
      const k = a.kind === 'inbox.email' ? 'act.inbox_email' : a.kind === 'inbox.replied' ? 'act.inbox_replied' : 'act.inbox_spam';
      return t(k, { name: d.name }) + (a.kind === 'inbox.email' && typeof d.subject === 'string' && d.subject ? `: ${d.subject}` : '');
    }
    case 'payment.added':
    case 'payment.paid':
    case 'payment.unpaid':
    case 'payment.reminded':
    case 'payment.deleted': {
      if (!d.label) break;
      const amt = typeof d.amount === 'number' && typeof d.currency === 'string' ? ` · ${new Intl.NumberFormat(locale, { style: 'currency', currency: d.currency, maximumFractionDigits: d.amount % 1 ? 2 : 0 }).format(d.amount)}` : '';
      const k = a.kind === 'payment.added' ? 'act.pay_added' : a.kind === 'payment.paid' ? 'act.pay_paid' : a.kind === 'payment.unpaid' ? 'act.pay_unpaid' : a.kind === 'payment.reminded' ? 'act.pay_reminded' : 'act.pay_deleted';
      return who(t(k, { label: String(d.label), how: t(`ld.how.${(d.how as string) ?? 'other'}` as Key) }) + (a.kind === 'payment.reminded' || a.kind === 'payment.deleted' ? '' : amt));
    }
    case 'payment.plan':
      if (typeof d.n !== 'number') break;
      return who(t('act.pay_plan', { n: d.n }));
    case 'template.saved':
      return t('act.template_saved', { name });
    case 'note.added':
      return t('act.note');
    case 'task.done':
      if (!d.title) break;
      return t('act.task_done', { title: String(d.title) });
  }
  return withName || !name ? a.summary : a.summary.replace(`${name}: `, '');
}
