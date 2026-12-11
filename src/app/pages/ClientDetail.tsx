import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, MessageCircle, Phone, Plus, Trash2 } from 'lucide-react';
import type { ActivityRow, ClientDetail as Detail, ClientRow } from '../../shared/types';
import { Page } from '../components/Shell';
import { Confirm, Empty, LoadError, Panel, SkeletonRows, useToast } from '../components/ui';
import { NotesTasks } from '../components/NotesTasks';
import { QuotesPanel } from '../components/QuotesPanel';
import { PaymentsPanel } from '../components/Payments';
import { NewProjectDialog } from '../components/ClientDialogs';
import { ApiError, api } from '../lib/api';
import { dateTime, when } from '../lib/format';
import { DueWord, ProjectStatusWord, Progress, pkgKey } from '../lib/clients';
import { stageKey, whatsappUrl } from '../lib/leads';
import { activityText } from '../lib/activity';
import { useI18n, type Key } from '../i18n';

export default function ClientDetail({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [, navigate] = useLocation();
  const q = useQuery({ queryKey: ['client', id], queryFn: () => api.get<Detail>(`/clients/${id}`) });
  const timeline = useQuery({ queryKey: ['activity', 'client', id], queryFn: () => api.get<ActivityRow[]>(`/activity?entity_type=client&entity_id=${encodeURIComponent(id)}&limit=100`) });
  const [editing, setEditing] = useState(false);
  const [newProject, setNewProject] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const labels = { today: t('c.today'), yesterday: t('c.yesterday') };
  const onErr = (e: unknown) => toast('bad', (e as Error).message);

  const patch = useMutation({
    mutationFn: (p: Partial<ClientRow>) => api.patch(`/clients/${id}`, p),
    onSuccess: () => {
      toast('ok', t('c.saved'));
      setEditing(false);
      qc.invalidateQueries({ queryKey: ['client', id] });
      qc.invalidateQueries({ queryKey: ['clients'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: onErr,
  });
  const del = useMutation({
    mutationFn: () => api.del(`/clients/${id}`),
    onSuccess: () => {
      toast('ok', t('cl.deleted'));
      for (const k of ['clients', 'projects', 'leads', 'today', 'activity']) qc.invalidateQueries({ queryKey: [k] });
      navigate('/clients');
    },
    onError: onErr,
  });

  const crumbs = [{ href: '/clients', label: t('nav.clients') }];
  if (q.isError) {
    const gone = q.error instanceof ApiError && q.error.status === 404;
    return (
      <Page title={t('cl.view.clients')} crumbs={crumbs}>
        {gone ? <Panel><Empty title={t('cl.not_found')} /></Panel> : <LoadError error={q.error} onRetry={() => q.refetch()} />}
      </Page>
    );
  }
  if (!q.data) {
    return (
      <Page title="…" crumbs={crumbs}>
        <Panel flush><SkeletonRows rows={6} cols={2} /></Panel>
      </Page>
    );
  }
  const { client: c, projects, lead } = q.data;
  const wa = whatsappUrl(c.phone);
  const site = c.website ? (/^https?:/.test(c.website) ? c.website : `https://${c.website}`) : null;

  const rows: Array<[Key, ReactNode]> = [
    ['cl.f.contact', c.contact_name],
    ['ld.f.email', c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : null],
    ['ld.f.phone', c.phone ? <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>{c.phone}</a> : null],
    ['ld.f.website', site ? <a href={site} target="_blank" rel="noreferrer noopener">{c.website}</a> : null],
    ['ld.f.instagram', c.instagram ? <a href={`https://instagram.com/${c.instagram.replace(/^@/, '')}`} target="_blank" rel="noreferrer noopener">{c.instagram}</a> : null],
    ['ld.f.language', t(c.language === 'en' ? 'ld.lang.en' : 'ld.lang.tr')],
    ['cl.col.since', dateTime(locale, c.created_at)],
    ['cl.from_lead', lead ? <Link href={`/leads/${lead.id}`}>{lead.name} · {t(stageKey(lead.stage))}</Link> : null],
  ];

  return (
    <Page
      title={c.name}
      crumbs={crumbs}
      actions={
        <>
          <button className="btn btn-ghost" onClick={() => setEditing((v) => !v)} aria-pressed={editing}>{t('c.edit')}</button>
          <button className="btn btn-primary" onClick={() => setNewProject(true)}><Plus aria-hidden /><span className="desktop-only">{t('pr.new')}</span></button>
        </>
      }
    >
      <div className="grid-main-side">
        <div style={{ display: 'grid', gap: 20, minWidth: 0 }}>
          <Panel title={t('cl.projects')} sub={projects.length ? String(projects.length) : undefined} flush>
            {projects.length ? (
              <div className="list">
                {projects.map((p) => (
                  <Link key={p.id} href={`/projects/${p.id}`} className="list-item">
                    <ProjectStatusWord s={p.status} />
                    <span className="grow">
                      <span className="title">{p.name}</span> {p.name !== t(pkgKey(p.package)) && <span className="sub hide-sm">{t(pkgKey(p.package))}</span>}
                    </span>
                    <span className="hide-sm"><Progress done={p.done} total={p.total} /></span>
                    <span className="meta"><DueWord p={p} /></span>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="empty-inline actions-row" style={{ alignItems: 'center' }}>
                <span className="grow">{t('cl.no_projects')}</span>
                <button className="btn btn-sm" onClick={() => setNewProject(true)}><Plus aria-hidden />{t('pr.new')}</button>
              </div>
            )}
          </Panel>

          {editing ? (
            <EditForm c={c} busy={patch.isPending} onCancel={() => setEditing(false)} onSave={(p) => patch.mutate(p)} />
          ) : (
            <Panel title={t('cl.details')}>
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

          <Panel title={t('cl.timeline')} flush>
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
              <p className="empty-inline">{t('cl.timeline_empty')}</p>
            )}
          </Panel>
        </div>

        <div style={{ display: 'grid', gap: 20, minWidth: 0 }}>
          {(c.email || wa || c.phone) && (
            <Panel title={t('cl.contact')}>
              <div className="actions-row">
                {c.email && <a className="btn" href={`mailto:${c.email}`}><Mail aria-hidden />{t('ld.email_btn')}</a>}
                {wa && <a className="btn" href={wa} target="_blank" rel="noreferrer noopener"><MessageCircle aria-hidden />{t('ld.whatsapp_btn')}</a>}
                {c.phone && <a className="btn mobile-only" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}><Phone aria-hidden />{t('ld.call_btn')}</a>}
              </div>
            </Panel>
          )}
          <PaymentsPanel clientId={id} language={c.language} restDue={projects.find((p) => p.status !== 'handed_over' && p.due_date)?.due_date ?? null} />
          <QuotesPanel clientId={id} />
          <NotesTasks type="client" id={id} />
          <div>
            <button className="btn btn-ghost btn-danger" onClick={() => setDelOpen(true)}><Trash2 aria-hidden />{t('cl.delete')}</button>
          </div>
        </div>
      </div>

      <NewProjectDialog open={newProject} onClose={() => setNewProject(false)} clientId={id} clientName={c.name} />
      <Confirm open={delOpen} danger title={t('cl.delete_title', { name: c.name })} body={t('cl.delete_body')} confirmLabel={t('c.delete')} busy={del.isPending} onConfirm={() => del.mutate()} onClose={() => setDelOpen(false)} />
    </Page>
  );
}

function EditForm({ c, busy, onSave, onCancel }: { c: ClientRow; busy: boolean; onSave: (p: Partial<ClientRow>) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const field = (k: keyof ClientRow, label: Key, type = 'text', max = 200) => (
    <div className="field">
      <label htmlFor={`ce-${k}`}>{t(label)}</label>
      <input id={`ce-${k}`} name={k} type={type} className="input" defaultValue={(c[k] as string | null) ?? ''} maxLength={max} required={k === 'name'} />
    </div>
  );
  return (
    <Panel title={t('cl.details')}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = Object.fromEntries([...new FormData(e.currentTarget).entries()].map(([k, v]) => [k, String(v)]));
          onSave(f as unknown as Partial<ClientRow>);
        }}
      >
        <div className="form-grid">
          {field('name', 'cl.f.name', 'text', 160)}
          {field('contact_name', 'cl.f.contact', 'text', 120)}
          {field('email', 'ld.f.email', 'email')}
          {field('phone', 'ld.f.phone', 'tel', 40)}
          {field('website', 'ld.f.website', 'text', 300)}
          {field('instagram', 'ld.f.instagram', 'text', 120)}
          <div className="field">
            <label htmlFor="ce-language">{t('ld.f.language')}</label>
            <select id="ce-language" name="language" className="select" defaultValue={c.language}>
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
