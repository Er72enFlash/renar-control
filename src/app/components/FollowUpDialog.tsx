// Follow up (or reply) without leaving Today: the right text, ready to send, plus "snooze 2 days".
import { Link } from 'wouter';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Nudge } from '../../shared/types';
import { suggestReply, type ReplyKey } from '../../shared/replies';
import { quietDays } from '../../shared/followups';
import { istanbulToday } from '../../shared/clients';
import { api } from '../lib/api';
import { useI18n } from '../i18n';
import { Composer, quoteVars, type How, type Recipient } from './ReplyBox';
import { Modal, useToast } from './ui';

/** What the dialog is about: a nudge from the follow-up list, or a new lead waiting for a first reply. */
export type FollowUp =
  | { type: 'nudge'; n: Nudge }
  | { type: 'waiting'; lead: Recipient & { id: string; source: string; stage: string; call_at: number | null; first_reply_at: number | null } };

export function FollowUpDialog({ item, onClose }: { item: FollowUp | null; onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const refresh = () => {
    for (const k of [['today'], ['leads'], ['lead'], ['quotes'], ['activity']]) qc.invalidateQueries({ queryKey: k });
  };
  const target = item?.type === 'nudge' ? { lead_id: item.n.lead_id, quote_id: item.n.quote_id } : item ? { lead_id: item.lead.id, quote_id: null } : {};
  const done = useMutation({
    mutationFn: (how: How) => api.post('/followups/done', { ...target, how }),
    onSuccess: () => { toast('ok', t(item?.type === 'waiting' ? 'ld.replied_ok' : 'fu.done')); refresh(); onClose(); },
    onError: (e) => toast('bad', (e as Error).message),
  });
  const snooze = useMutation({
    mutationFn: () => api.post('/followups/snooze', { ...target, step: t('fu.snooze_step') }),
    onSuccess: () => { toast('ok', t('fu.snoozed')); refresh(); onClose(); },
    onError: (e) => toast('bad', (e as Error).message),
  });

  if (!item) return <Modal open={false} onClose={onClose} labelId="fu-title"><span /></Modal>;

  const to: Recipient = item.type === 'nudge' ? item.n : item.lead;
  const name = to.name;
  let suggest: ReplyKey;
  let why: string;
  let extra: Record<string, string> = {};
  let href: string | null;
  if (item.type === 'nudge') {
    const n = item.n;
    suggest = n.quote_number ? 'quote' : 'followup';
    extra = n.quote_number ? quoteVars({ number: n.quote_number, valid_until: n.valid_until, language: n.language }) : {};
    why =
      n.kind === 'quote_expiring'
        ? t(n.valid_until && n.valid_until > istanbulToday(Date.now()) ? 'fu.why_expiring_tomorrow' : 'fu.why_expiring_today', { number: n.quote_number ?? '' })
        : t(n.quote_number ? 'fu.why_quote_quiet' : 'fu.why_quiet', { n: quietDays(n, Date.now()), number: n.quote_number ?? '' });
    href = n.lead_id ? `/leads/${n.lead_id}` : n.quote_id ? `/quotes/${n.quote_id}` : null;
  } else {
    suggest = suggestReply(item.lead);
    why = t('fu.why_waiting');
    href = `/leads/${item.lead.id}`;
  }

  return (
    <Modal open onClose={onClose} labelId="fu-title" wide>
      <div className="dlg-body dlg-scroll">
        <h2 id="fu-title">{t(item.type === 'waiting' ? 'fu.reply_title' : 'fu.title', { name })}</h2>
        <p>
          {why}
          {href && <> · <Link href={href} onClick={onClose}>{t(item.type === 'nudge' && !item.n.lead_id ? 'fu.open_quote' : 'fu.open_lead')}</Link></>}
        </p>
        <Composer to={to} suggest={suggest} extra={extra} onSent={(how) => done.mutate(how)} rows={9} />
        <p className="hint">{t('fu.hint')}</p>
      </div>
      <div className="dlg-foot">
        {item.type === 'nudge' && (
          <button type="button" className="btn btn-ghost" style={{ marginRight: 'auto' }} onClick={() => snooze.mutate()} aria-busy={snooze.isPending}>{t('fu.snooze')}</button>
        )}
        <button type="button" className="btn" onClick={() => done.mutate('other')} aria-busy={done.isPending && done.variables === 'other'}>{t('fu.mark_done')}</button>
        <button type="button" className="btn" onClick={onClose}>{t('c.close')}</button>
      </div>
    </Modal>
  );
}
