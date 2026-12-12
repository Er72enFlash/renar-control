// One-click replies: pick a ready-made text, check it, send it on WhatsApp or by email.
// Sending marks the lead as replied, so there is no second click.
import { useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'wouter';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Mail, MessageCircle, Phone } from 'lucide-react';
import type { LeadRow, QuoteListRow, ReplyTemplate } from '../../shared/types';
import { fillReply, suggestReply, type ReplyKey } from '../../shared/replies';
import { docDate } from '../../shared/quotes';
import { api } from '../lib/api';
import { whatsappUrl } from '../lib/leads';
import { useI18n, type Key } from '../i18n';
import { Panel, useToast } from './ui';

const HOW = ['email', 'phone', 'whatsapp', 'other'] as const;
export type How = (typeof HOW)[number];

export function useTemplates() {
  return useQuery({ queryKey: ['templates'], queryFn: () => api.get<ReplyTemplate[]>('/templates'), staleTime: 60_000 });
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export interface Recipient {
  name: string;
  company: string | null;
  sector: string | null;
  language: 'tr' | 'en';
  phone: string | null;
  email: string | null;
}

/** Quote words for the follow-up text; '' drops the line that uses it. */
export function quoteVars(q: { number: string; valid_until: string | null; language: 'tr' | 'en' } | null | undefined): Record<string, string> {
  return q ? { quote_number: q.number, valid_until: q.valid_until ? docDate(q.valid_until, q.language) : '' } : {};
}

/** Template picker + editable text + send buttons. `onSent` runs when WhatsApp or email is opened. */
export function Composer({ to, suggest, extra = {}, onSent, rows = 11, autoFocus, subject: fixedSubject }: { to: Recipient; suggest: ReplyKey; extra?: Record<string, string>; onSent: (how: How) => void; rows?: number; autoFocus?: boolean; subject?: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const uid = useId();
  const tpls = useTemplates();
  // Payment reminders only where a payment is being chased; Eren's own templates always show.
  const all = (tpls.data ?? []).filter((x) => suggest === 'payment' || !x.id.startsWith('tpl_payment_'));
  const mine = all.filter((x) => x.language === to.language);
  const other = all.filter((x) => x.language !== to.language);
  const suggested = useMemo(
    () => mine.find((x) => x.id === `tpl_${suggest}_${to.language}`)?.id ?? mine[0]?.id ?? all[0]?.id ?? '',
    [tpls.data, suggest, to.language], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [tplId, setTplId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const tpl = all.find((x) => x.id === (tplId || suggested));
  const extraKey = JSON.stringify(extra);

  // Fill the text when the template changes; Eren's edits stay until he picks another.
  useEffect(() => {
    if (!tpl) return;
    const v = { name: to.name, company: to.company, sector: to.sector, language: tpl.language };
    setSubject(fixedSubject ?? fillReply(tpl.subject ?? '', v, extra));
    setBody(fillReply(tpl.body, v, extra));
  }, [tpl?.id, tpl?.body, tpl?.subject, to.name, extraKey, fixedSubject]); // eslint-disable-line react-hooks/exhaustive-deps

  const wa = whatsappUrl(to.phone, body.trim() || undefined);
  const mailto = to.email ? `mailto:${to.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null;
  const tel = to.phone ? `tel:${to.phone.replace(/[^\d+]/g, '')}` : null;

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {all.length > 0 && (
        <div className="field">
          <label htmlFor={`${uid}-tpl`}>{t('rp.template')}</label>
          <select id={`${uid}-tpl`} className="select" value={tplId || suggested} onChange={(e) => setTplId(e.target.value)}>
            <optgroup label={t(to.language === 'en' ? 'ld.lang.en' : 'ld.lang.tr')}>
              {mine.map((x) => <option key={x.id} value={x.id}>{x.name}{x.id === suggested ? ` · ${t('rp.suggested')}` : ''}</option>)}
            </optgroup>
            {other.length > 0 && (
              <optgroup label={t(to.language === 'en' ? 'ld.lang.tr' : 'ld.lang.en')}>
                {other.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </optgroup>
            )}
          </select>
        </div>
      )}
      {to.email && (
        <div className="field">
          <label htmlFor={`${uid}-subj`}>{t('rp.subject')}</label>
          <input id={`${uid}-subj`} className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
        </div>
      )}
      <div className="field">
        <label htmlFor={`${uid}-body`}>{t('rp.text')}</label>
        <textarea id={`${uid}-body`} className="textarea reply-text" rows={rows} value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} autoFocus={autoFocus} />
        {!to.email && !wa && <span className="hint">{t('rp.no_contact')}</span>}
      </div>
      <div className="actions-row">
        {wa && (
          <a className="btn btn-primary" href={wa} target="_blank" rel="noreferrer noopener" onClick={() => onSent('whatsapp')}>
            <MessageCircle aria-hidden />{t('rp.send_wa')}
          </a>
        )}
        {mailto && (
          <a className={`btn ${wa ? '' : 'btn-primary'}`} href={mailto} onClick={() => onSent('email')}>
            <Mail aria-hidden />{t('rp.send_email')}
          </a>
        )}
        <button type="button" className="btn" onClick={async () => { const ok = await copyText(body); toast(ok ? 'ok' : 'bad', t(ok ? 'rp.copied' : 'rp.copy_failed')); }}>
          <Copy aria-hidden />{t('rp.copy')}
        </button>
        {tel && <a className="btn mobile-only" href={tel}><Phone aria-hidden />{t('ld.call_btn')}</a>}
      </div>
    </div>
  );
}

export function useLeadQuotes(leadId: string) {
  const qs = `lead_id=${encodeURIComponent(leadId)}`;
  return useQuery({ queryKey: ['quotes', qs], queryFn: () => api.get<QuoteListRow[]>(`/quotes?${qs}`) });
}

export function ReplyBox({ l }: { l: LeadRow }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [how, setHow] = useState<How>('phone');
  const quotes = useLeadQuotes(l.id);
  const sentQuote = (quotes.data ?? []).find((q) => q.status === 'sent');

  const replied = useMutation({
    mutationFn: (h: How) => api.post(`/leads/${l.id}/contacted`, { how: h }),
    onSuccess: () => {
      toast('ok', t('ld.replied_ok'));
      for (const k of [['lead', l.id], ['leads'], ['activity'], ['today']]) qc.invalidateQueries({ queryKey: k });
    },
    onError: (e) => toast('bad', (e as Error).message),
  });

  return (
    <div className="reply-box">
      <Panel title={t('ld.actions')} actions={<Link href="/settings#replies" className="btn btn-ghost btn-sm">{t('rp.edit_templates')}</Link>}>
        <div style={{ display: 'grid', gap: 10 }}>
          <Composer to={l} suggest={suggestReply(l, !!sentQuote)} extra={quoteVars(sentQuote)} onSent={(h) => replied.mutate(h)} />
          <p className="hint">{t('rp.auto_mark')}</p>
          <form className="actions-row" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }} onSubmit={(e) => { e.preventDefault(); replied.mutate(how); }}>
            <select className="select" style={{ width: 'auto', flex: 1 }} value={how} onChange={(e) => setHow(e.target.value as How)} aria-label={t('ld.replied_by')}>
              {HOW.map((h) => <option key={h} value={h}>{t(`ld.how.${h}` as Key)}</option>)}
            </select>
            <button className="btn" aria-busy={replied.isPending}>{t('ld.replied')}</button>
          </form>
        </div>
      </Panel>
    </div>
  );
}
