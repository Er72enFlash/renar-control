// One-click replies: pick a ready-made text, check it, send it on WhatsApp or by email.
// Sending marks the lead as replied, so there is no second click.
import { useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'wouter';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Mail, MessageCircle, Phone } from 'lucide-react';
import type { LeadRow, ReplyTemplate } from '../../shared/types';
import { fillReply, suggestReply } from '../../shared/replies';
import { api } from '../lib/api';
import { whatsappUrl } from '../lib/leads';
import { useI18n, type Key } from '../i18n';
import { Panel, useToast } from './ui';

const HOW = ['email', 'phone', 'whatsapp', 'other'] as const;
type How = (typeof HOW)[number];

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

export function ReplyBox({ l }: { l: LeadRow }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const uid = useId();
  const tpls = useTemplates();
  const all = tpls.data ?? [];
  const mine = all.filter((x) => x.language === l.language);
  const other = all.filter((x) => x.language !== l.language);
  const suggested = useMemo(() => {
    const key = suggestReply(l);
    return mine.find((x) => x.id === `tpl_${key}_${l.language}`)?.id ?? mine[0]?.id ?? all[0]?.id ?? '';
  }, [tpls.data, l.stage, l.source, l.call_at, l.first_reply_at, l.language]); // eslint-disable-line react-hooks/exhaustive-deps

  const [tplId, setTplId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [how, setHow] = useState<How>('phone');
  const tpl = all.find((x) => x.id === (tplId || suggested));

  // Fill the text when the template (or the lead's name) changes; Eren's edits stay until he picks another.
  useEffect(() => {
    if (!tpl) return;
    const v = { name: l.name, company: l.company, sector: l.sector, language: tpl.language };
    setSubject(fillReply(tpl.subject ?? '', v));
    setBody(fillReply(tpl.body, v));
  }, [tpl?.id, tpl?.body, tpl?.subject, l.name]); // eslint-disable-line react-hooks/exhaustive-deps

  const replied = useMutation({
    mutationFn: (h: How) => api.post(`/leads/${l.id}/contacted`, { how: h }),
    onSuccess: () => {
      toast('ok', t('ld.replied_ok'));
      for (const k of [['lead', l.id], ['leads'], ['activity'], ['today']]) qc.invalidateQueries({ queryKey: k });
    },
    onError: (e) => toast('bad', (e as Error).message),
  });

  const wa = whatsappUrl(l.phone, body.trim() || undefined);
  const mailto = l.email ? `mailto:${l.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null;
  const tel = l.phone ? `tel:${l.phone.replace(/[^\d+]/g, '')}` : null;
  const sent = (h: How) => replied.mutate(h);

  return (
    <Panel title={t('ld.actions')} actions={<Link href="/settings#replies" className="btn btn-ghost btn-sm">{t('rp.edit_templates')}</Link>}>
      <div style={{ display: 'grid', gap: 10 }}>
        {all.length > 0 && (
          <div className="field">
            <label htmlFor={`${uid}-tpl`}>{t('rp.template')}</label>
            <select id={`${uid}-tpl`} className="select" value={tplId || suggested} onChange={(e) => setTplId(e.target.value)}>
              <optgroup label={t(l.language === 'en' ? 'ld.lang.en' : 'ld.lang.tr')}>
                {mine.map((x) => <option key={x.id} value={x.id}>{x.name}{x.id === suggested ? ` · ${t('rp.suggested')}` : ''}</option>)}
              </optgroup>
              {other.length > 0 && (
                <optgroup label={t(l.language === 'en' ? 'ld.lang.tr' : 'ld.lang.en')}>
                  {other.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </optgroup>
              )}
            </select>
          </div>
        )}
        {l.email && (
          <div className="field">
            <label htmlFor={`${uid}-subj`}>{t('rp.subject')}</label>
            <input id={`${uid}-subj`} className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
          </div>
        )}
        <div className="field">
          <label htmlFor={`${uid}-body`}>{t('rp.text')}</label>
          <textarea id={`${uid}-body`} className="textarea" rows={11} value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} />
          {!l.email && !wa && <span className="hint">{t('rp.no_contact')}</span>}
        </div>
        <div className="actions-row">
          {wa && (
            <a className="btn btn-primary" href={wa} target="_blank" rel="noreferrer noopener" onClick={() => sent('whatsapp')}>
              <MessageCircle aria-hidden />{t('rp.send_wa')}
            </a>
          )}
          {mailto && (
            <a className={`btn ${wa ? '' : 'btn-primary'}`} href={mailto} onClick={() => sent('email')}>
              <Mail aria-hidden />{t('rp.send_email')}
            </a>
          )}
          <button type="button" className="btn" onClick={async () => { const ok = await copyText(body); toast(ok ? 'ok' : 'bad', t(ok ? 'rp.copied' : 'rp.copy_failed')); }}>
            <Copy aria-hidden />{t('rp.copy')}
          </button>
          {tel && <a className="btn mobile-only" href={tel}><Phone aria-hidden />{t('ld.call_btn')}</a>}
        </div>
        <p className="hint">{t('rp.auto_mark')}</p>
        <form className="actions-row" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }} onSubmit={(e) => { e.preventDefault(); sent(how); }}>
          <select className="select" style={{ width: 'auto', flex: 1 }} value={how} onChange={(e) => setHow(e.target.value as How)} aria-label={t('ld.replied_by')}>
            {HOW.map((h) => <option key={h} value={h}>{t(`ld.how.${h}` as Key)}</option>)}
          </select>
          <button className="btn" aria-busy={replied.isPending}>{t('ld.replied')}</button>
        </form>
      </div>
    </Panel>
  );
}
