import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Mail, MessageCircle, Phone, Trash2 } from 'lucide-react';
import type { ActivityRow, LeadRow } from '../../shared/types';
import { INTERESTS, STAGES, type Stage } from '../../shared/leads';
import { Page } from '../components/Shell';
import { Confirm, Empty, LoadError, Panel, SkeletonRows, StageGlyph, Status, useToast } from '../components/ui';
import { NotesTasks } from '../components/NotesTasks';
import { LostDialog } from '../components/LeadDialogs';
import { NewClientDialog } from '../components/ClientDialogs';
import { ApiError, api } from '../lib/api';
import { dateTime, when } from '../lib/format';
import { fromLocalInput, interestKey, sourceKey, stageKey, stageStep, toLocalInput, usePatchLead, whatsappUrl } from '../lib/leads';
import { useI18n, type Key } from '../i18n';
import { activityText } from '../lib/activity';

const HOW = ['email', 'phone', 'whatsapp', 'other'] as const;

function span(t: (k: Key, v?: Record<string, string | number>) => string, ms: number) {
  const h = ms / 3_600_000;
  return h < 1 ? t('t.minutes', { n: Math.max(1, Math.round(ms / 60_000)) }) : h < 48 ? t('t.hours', { n: Math.round(h * 10) / 10 }) : `${Math.round(h / 24)} ${t('c.days')}`;
}

export default function LeadDetail({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [, navigate] = useLocation();
  const q = useQuery({ queryKey: ['lead', id], queryFn: () => api.get<LeadRow>(`/leads/${id}`) });
  const timeline = useQuery({ queryKey: ['activity', 'lead', id], queryFn: () => api.get<ActivityRow[]>(`/activity?entity_type=lead&entity_id=${encodeURIComponent(id)}&limit=100`) });
  const patch = usePatchLead(id);
  const [editing, setEditing] = useState(false);
  const [lostOpen, setLostOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [convert, setConvert] = useState(false);
  const [how, setHow] = useState<(typeof HOW)[number]>('email');
  const [next, setNext] = useState({ step: '', at: '' });
  const [call, setCall] = useState('');
  const labels = { today: t('c.today'), yesterday: t('c.yesterday') };
  const l = q.data;

  useEffect(() => {
    if (!l) return;
    setNext({ step: l.next_step ?? '', at: toLocalInput(l.next_step_at) });
    setCall(toLocalInput(l.call_at));
  }, [l?.next_step, l?.next_step_at, l?.call_at]); // eslint-disable-line react-hooks/exhaustive-deps

  const onErr = (e: unknown) => toast('bad', (e as Error).message);
  const save = (p: Partial<LeadRow>, msg = t('c.saved')) => patch.mutate(p, { onSuccess: () => toast('ok', msg), onError: onErr });

  const replied = useMutation({
    mutationFn: () => api.post(`/leads/${id}/contacted`, { how }),
    onSuccess: () => {
      toast('ok', t('ld.replied_ok'));
      qc.invalidateQueries({ queryKey: ['lead', id] });
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({ queryKey: ['activity'] });
      qc.invalidateQueries({ queryKey: ['today'] });
    },
    onError: onErr,
  });
  const del = useMutation({
    mutationFn: () => api.del(`/leads/${id}`),
    onSuccess: () => {
      toast('ok', t('ld.deleted'));
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({ queryKey: ['today'] });
      navigate('/leads');
    },
    onError: onErr,
  });

  const crumbs = [{ href: '/leads', label: t('ld.title') }];
  if (q.isError) {
    const gone = q.error instanceof ApiError && q.error.status === 404;
    return (
      <Page title={t('ld.title')} crumbs={crumbs}>
        {gone ? <Panel><Empty title={t('ld.not_found')} /></Panel> : <LoadError error={q.error} onRetry={() => q.refetch()} />}
      </Page>
    );
  }
  if (!l) {
    return (
      <Page title="…" crumbs={crumbs}>
        <Panel flush><SkeletonRows rows={6} cols={2} /></Panel>
      </Page>
    );
  }

  const setStage = (s: Stage) => {
    if (s === l.stage) return;
    if (s === 'lost') setLostOpen(true);
    else
      patch.mutate({ stage: s }, {
        onSuccess: () => {
          toast('ok', t('ld.moved', { stage: t(stageKey(s)) }));
          if (s === 'won' && !l.client_id) setConvert(true); // won → offer to start the client + project right away
        },
        onError: onErr,
      });
  };
  const wa = whatsappUrl(l.phone);
  const mailto = l.email ? `mailto:${l.email}` : null;
  const open = l.stage !== 'won' && l.stage !== 'lost';
  const now = Date.now();

  const rows: Array<[Key, ReactNode]> = [
    ['ld.f.email', l.email ? <a href={`mailto:${l.email}`}>{l.email}</a> : null],
    ['ld.f.phone', l.phone ? <a href={`tel:${l.phone.replace(/[^\d+]/g, '')}`}>{l.phone}</a> : null],
    ['ld.f.company', l.company],
    ['ld.f.website', l.website ? <a href={/^https?:/.test(l.website) ? l.website : `https://${l.website}`} target="_blank" rel="noreferrer noopener">{l.website}</a> : null],
    ['ld.f.instagram', l.instagram],
    ['ld.f.sector', l.sector],
    ['ld.f.has_business', l.has_business],
    ['ld.f.interest', l.source === 'demo' ? null : t(interestKey(l.interest))],
    ['ld.f.problems', l.problems],
    ['ld.f.budget', l.budget],
    ['ld.f.wants_call', l.wants_call == null ? null : l.wants_call ? t('c.yes') : t('c.no')],
    ['ld.f.package', l.package],
    ['ld.f.language', t(l.language === 'en' ? 'ld.lang.en' : 'ld.lang.tr')],
    ['ld.f.source', `${t(sourceKey(l.source))}${l.demo ? ` · ${t(l.demo === 'dental' ? 'ld.demo.dental' : 'ld.demo.realestate')}` : ''}`],
    ['ld.f.page', l.page],
    ['ld.f.received', dateTime(locale, l.created_at)],
    ['ld.f.first_reply', l.first_reply_at ? `${dateTime(locale, l.first_reply_at)} · ${t('ld.after', { d: span(t, l.first_reply_at - l.created_at) })}` : <Status tone={open && l.stage === 'new' ? 'warn' : 'idle'}>{t('ld.not_yet')}</Status>],
    ['ld.f.last_contact', l.last_contact_at ? dateTime(locale, l.last_contact_at) : null],
  ];

  const reply = (
          <Panel title={t('ld.actions')}>
            <div style={{ display: 'grid', gap: 12 }}>
              <div className="actions-row">
                {mailto && <a className="btn" href={mailto}><Mail aria-hidden />{t('ld.email_btn')}</a>}
                {wa && <a className="btn" href={wa} target="_blank" rel="noreferrer noopener"><MessageCircle aria-hidden />{t('ld.whatsapp_btn')}</a>}
                {l.phone && <a className="btn mobile-only" href={`tel:${l.phone.replace(/[^\d+]/g, '')}`}><Phone aria-hidden />{t('ld.call_btn')}</a>}
              </div>
              <form className="actions-row" onSubmit={(e) => { e.preventDefault(); replied.mutate(); }}>
                <select className="select" style={{ width: 'auto', flex: 1 }} value={how} onChange={(e) => setHow(e.target.value as (typeof HOW)[number])} aria-label={t('ld.replied_by')}>
                  {HOW.map((h) => <option key={h} value={h}>{t(`ld.how.${h}` as Key)}</option>)}
                </select>
                <button className={`btn ${l.stage === 'new' ? 'btn-primary' : ''}`} aria-busy={replied.isPending}>{t('ld.replied')}</button>
              </form>
            </div>
          </Panel>
  );

  return (
    <Page
      title={l.name}
      crumbs={crumbs}
      actions={
        <>
          <button className="btn btn-ghost" onClick={() => setEditing((v) => !v)} aria-pressed={editing}>
            {t('c.edit')}
          </button>
          {l.client_id ? (
            <Link href={`/clients/${l.client_id}`} className="btn"><Building2 aria-hidden />{t('cl.open_client')}</Link>
          ) : (
            l.stage !== 'lost' && <button className={`btn ${l.stage === 'won' ? 'btn-primary' : ''}`} onClick={() => setConvert(true)}><Building2 aria-hidden /><span className="desktop-only">{t('cl.make_client')}</span></button>
          )}
        </>
      }
    >
      <div className="stepper" role="group" aria-label={t('ld.col.stage')}>
        {STAGES.map((s) => (
          <button key={s} className={s} aria-pressed={l.stage === s} onClick={() => setStage(s)} disabled={patch.isPending}>
            {s !== 'won' && s !== 'lost' && <StageGlyph step={stageStep(s)} />}
            {t(stageKey(s))}
          </button>
        ))}
      </div>
      {l.stage === 'lost' && l.lost_reason && (
        <div className="banner bad"><span className="grow"><b>{t('ld.stage.lost')}:</b> {l.lost_reason}</span></div>
      )}

      {l.stage === 'won' && !l.client_id && (
        <div className="banner ok">
          <Building2 aria-hidden />
          <span className="grow">{t('cl.won_banner')}</span>
          <button className="btn btn-sm btn-primary" onClick={() => setConvert(true)}>{t('cl.make_client')}</button>
        </div>
      )}

      <div className="mobile-block">{reply}</div>

      <div className="grid-main-side">
        <div style={{ display: 'grid', gap: 20, minWidth: 0 }}>
          {editing ? (
            <EditForm l={l} busy={patch.isPending} onCancel={() => setEditing(false)} onSave={(p) => patch.mutate(p, { onSuccess: () => { toast('ok', t('c.saved')); setEditing(false); }, onError: onErr })} />
          ) : (
            <Panel title={t('ld.details')}>
              <dl className="kv">
                {rows.filter(([, v]) => v != null && v !== '').map(([k, v]) => (
                  <div key={k} style={{ display: 'contents' }}>
                    <dt>{t(k)}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </Panel>
          )}

          {l.message && (
            <Panel title={t('ld.message')}>
              <p style={{ whiteSpace: 'pre-wrap' }}>{l.message}</p>
            </Panel>
          )}

          <Panel title={t('ld.timeline')} flush>
            {timeline.data?.length ? (
              <div className="feed">
                {timeline.data.map((a) => (
                  <div key={a.id} className="feed-item">
                    <time title={dateTime(locale, a.at)}>{when(locale, a.at, labels)}</time>
                    <span>{activityText(a, t, locale, false)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="empty-inline">{t('ld.timeline_empty')}</p>
            )}
          </Panel>
        </div>

        <div style={{ display: 'grid', gap: 20, minWidth: 0 }}>
          <div className="desktop-only" style={{ display: 'contents' }}>{reply}</div>
          <Panel title={t('ld.next_step')}>
            <form
              style={{ display: 'grid', gap: 10 }}
              onSubmit={(e) => {
                e.preventDefault();
                save({ next_step: next.step.trim() || null, next_step_at: fromLocalInput(next.at) });
              }}
            >
              {!l.next_step && open && <p className="hint">{t('ld.next_none')}</p>}
              {l.next_step_at && l.next_step_at < now && open && <Status tone="bad">{t('ld.overdue')}</Status>}
              <input className="input" value={next.step} onChange={(e) => setNext((v) => ({ ...v, step: e.target.value }))} placeholder={t('ld.next_placeholder')} aria-label={t('ld.next_step')} maxLength={300} />
              <div className="actions-row">
                <input className="input" type="datetime-local" value={next.at} onChange={(e) => setNext((v) => ({ ...v, at: e.target.value }))} aria-label={t('ld.next_when')} style={{ flex: 1, width: 'auto' }} />
                <button className="btn" aria-busy={patch.isPending}>{t('c.save')}</button>
              </div>
            </form>
          </Panel>

          <Panel title={t('ld.call')}>
            <form style={{ display: 'grid', gap: 10 }} onSubmit={(e) => { e.preventDefault(); save({ call_at: fromLocalInput(call) }); }}>
              {l.call_at ? <Status tone={l.call_at > now ? 'ok' : 'idle'}>{dateTime(locale, l.call_at)}</Status> : <p className="hint">{t('ld.call_none')}</p>}
              <div className="actions-row">
                <input className="input" type="datetime-local" value={call} onChange={(e) => setCall(e.target.value)} aria-label={t('ld.call_set')} style={{ flex: 1, width: 'auto' }} />
                <button className="btn">{t('c.save')}</button>
                {l.call_at && <button type="button" className="btn btn-ghost" onClick={() => save({ call_at: null })}>{t('ld.call_clear')}</button>}
              </div>
            </form>
          </Panel>

          <NotesTasks type="lead" id={id} />

          <div>
            <button className="btn btn-ghost btn-danger" onClick={() => setDelOpen(true)}><Trash2 aria-hidden />{t('ld.delete')}</button>
          </div>
        </div>
      </div>

      <NewClientDialog open={convert} onClose={() => setConvert(false)} lead={l} />
      <LostDialog open={lostOpen} busy={patch.isPending} onClose={() => setLostOpen(false)} onConfirm={(reason) => { setLostOpen(false); save({ stage: 'lost', lost_reason: reason || null }, t('ld.moved', { stage: t('ld.stage.lost') })); }} />
      <Confirm open={delOpen} danger title={t('ld.delete_title', { name: l.name })} body={t('ld.delete_body')} confirmLabel={t('c.delete')} busy={del.isPending} onConfirm={() => del.mutate()} onClose={() => setDelOpen(false)} />
    </Page>
  );
}

function EditForm({ l, busy, onSave, onCancel }: { l: LeadRow; busy: boolean; onSave: (p: Partial<LeadRow>) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const field = (k: keyof LeadRow, label: Key, type = 'text', max = 200) => (
    <div className="field">
      <label htmlFor={`ed-${k}`}>{t(label)}</label>
      <input id={`ed-${k}`} name={k} type={type} className="input" defaultValue={(l[k] as string | null) ?? ''} maxLength={max} required={k === 'name'} />
    </div>
  );
  return (
    <Panel title={t('ld.details')}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = Object.fromEntries([...new FormData(e.currentTarget).entries()].map(([k, v]) => [k, String(v)]));
          onSave(f as unknown as Partial<LeadRow>);
        }}
      >
        <div className="form-grid">
          {field('name', 'ld.f.name', 'text', 120)}
          {field('email', 'ld.f.email', 'email')}
          {field('phone', 'ld.f.phone', 'tel', 40)}
          {field('company', 'ld.f.company')}
          {field('website', 'ld.f.website', 'text', 300)}
          {field('instagram', 'ld.f.instagram', 'text', 120)}
          {field('sector', 'ld.f.sector', 'text', 120)}
          {field('budget', 'ld.f.budget', 'text', 120)}
          <div className="field">
            <label htmlFor="ed-interest">{t('ld.f.interest')}</label>
            <select id="ed-interest" name="interest" className="select" defaultValue={l.interest}>
              {INTERESTS.map((i) => <option key={i} value={i}>{t(interestKey(i))}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="ed-language">{t('ld.f.language')}</label>
            <select id="ed-language" name="language" className="select" defaultValue={l.language}>
              <option value="tr">{t('ld.lang.tr')}</option>
              <option value="en">{t('ld.lang.en')}</option>
            </select>
          </div>
        </div>
        <div className="actions-row" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onCancel}>{t('c.cancel')}</button>
          <button className="btn btn-primary" aria-busy={busy}>{t('c.save')}</button>
        </div>
      </form>
    </Panel>
  );
}
