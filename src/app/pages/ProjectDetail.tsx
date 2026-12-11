import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Trash2, X } from 'lucide-react';
import type { ActivityRow, ChecklistItem, ProjectDetail as Detail, ProjectRow } from '../../shared/types';
import { PACKAGES, PACKAGE_DAYS, addDays, type ProjectStatus } from '../../shared/clients';
import { Page } from '../components/Shell';
import { Confirm, Empty, LoadError, Panel, SkeletonRows, useToast } from '../components/ui';
import { NotesTasks } from '../components/NotesTasks';
import { PaymentsPanel } from '../components/Payments';
import { isTyping } from '../components/DataTable';
import { ApiError, api } from '../lib/api';
import { dateTime, when } from '../lib/format';
import { DueWord, Progress, fmtIso, pkgKey, statusKey } from '../lib/clients';
import { activityText } from '../lib/activity';
import { useI18n } from '../i18n';

const STEPS: ProjectStatus[] = ['onboarding', 'in_progress', 'review', 'handed_over', 'paused'];

export default function ProjectDetail({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [, navigate] = useLocation();
  const key = ['project', id];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Detail>(`/projects/${id}`) });
  const timeline = useQuery({ queryKey: ['activity', 'project', id], queryFn: () => api.get<ActivityRow[]>(`/activity?entity_type=project&entity_id=${encodeURIComponent(id)}&limit=100`) });
  const [delOpen, setDelOpen] = useState(false);
  const [item, setItem] = useState('');
  const [dates, setDates] = useState({ start: '', due: '', pkg: 'website' as ProjectRow['package'], name: '' });
  const [notes, setNotes] = useState('');
  const addRef = useRef<HTMLInputElement>(null);
  const labels = { today: t('c.today'), yesterday: t('c.yesterday') };
  const onErr = (e: unknown) => toast('bad', (e as Error).message);
  const p = q.data?.project;

  useEffect(() => {
    if (!p) return;
    setDates({ start: p.start_date ?? '', due: p.due_date ?? '', pkg: p.package, name: p.name });
    setNotes(p.handover_notes ?? '');
  }, [p?.start_date, p?.due_date, p?.package, p?.name, p?.handover_notes]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshLists = () => {
    for (const k of ['projects', 'clients', 'client', 'today']) qc.invalidateQueries({ queryKey: [k] });
  };

  const patch = useMutation({
    mutationFn: (b: Partial<ProjectRow>) => api.patch(`/projects/${id}`, b),
    onSuccess: (_r, b) => {
      toast('ok', b.status ? t('pr.moved', { status: t(statusKey(b.status)) }) : t('c.saved'));
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: ['activity'] });
      refreshLists();
    },
    onError: onErr,
  });

  // Checklist: optimistic so ticking feels instant.
  const setList = (fn: (xs: ChecklistItem[]) => ChecklistItem[]) =>
    qc.setQueryData<Detail>(key, (d) => {
      if (!d) return d;
      const checklist = fn(d.checklist);
      return { ...d, checklist, project: { ...d.project, done: checklist.filter((x) => x.done_at).length, total: checklist.length } };
    });
  const tick = useMutation({
    mutationFn: (v: { item: string; done: boolean }) => api.patch(`/projects/${id}/checklist/${v.item}`, { done: v.done }),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Detail>(key);
      setList((xs) => xs.map((x) => (x.id === v.item ? { ...x, done_at: v.done ? Date.now() : null } : x)));
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev);
      onErr(e);
    },
    onSettled: refreshLists,
  });
  const addItem = useMutation({
    mutationFn: (label: string) => api.post<{ id: string }>(`/projects/${id}/checklist`, { label }),
    onSuccess: (r, label) => {
      setList((xs) => [...xs, { id: r.id, project_id: id, label, position: xs.length, done_at: null }]);
      setItem('');
      refreshLists();
    },
    onError: onErr,
  });
  const removeItem = useMutation({
    mutationFn: (item: string) => api.del(`/projects/${id}/checklist/${item}`),
    onMutate: (item) => setList((xs) => xs.filter((x) => x.id !== item)),
    onError: (e) => {
      onErr(e);
      qc.invalidateQueries({ queryKey: key });
    },
    onSettled: refreshLists,
  });
  const del = useMutation({
    mutationFn: () => api.del(`/projects/${id}`),
    onSuccess: () => {
      toast('ok', t('pr.deleted'));
      refreshLists();
      navigate(p ? `/clients/${p.client_id}` : '/clients');
    },
    onError: onErr,
  });

  // "a" focuses the add-step box.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'a') {
        e.preventDefault();
        addRef.current?.focus();
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const crumbs = [{ href: '/clients', label: t('nav.clients') }, ...(p ? [{ href: `/clients/${p.client_id}`, label: p.client_name }] : [])];
  if (q.isError) {
    const gone = q.error instanceof ApiError && q.error.status === 404;
    return (
      <Page title={t('cl.view.projects')} crumbs={crumbs}>
        {gone ? <Panel><Empty title={t('pr.not_found')} /></Panel> : <LoadError error={q.error} onRetry={() => q.refetch()} />}
      </Page>
    );
  }
  if (!p || !q.data) {
    return (
      <Page title="…" crumbs={crumbs}>
        <Panel flush><SkeletonRows rows={8} cols={2} /></Panel>
      </Page>
    );
  }
  const list = q.data.checklist;
  const allDone = list.length > 0 && list.every((x) => x.done_at);
  const open = p.status !== 'handed_over' && p.status !== 'paused';

  return (
    <Page title={`${p.client_name} · ${p.name}`} crumbs={crumbs}>
      <div className="stepper" role="group" aria-label={t('pr.col.status')}>
        {STEPS.map((s) => (
          <button key={s} className={s === 'handed_over' ? 'won' : s === 'paused' ? 'paused' : undefined} aria-pressed={p.status === s} onClick={() => s !== p.status && patch.mutate({ status: s })} disabled={patch.isPending}>
            {s === 'handed_over' && <Check aria-hidden />}
            {t(statusKey(s))}
          </button>
        ))}
      </div>

      {allDone && open && (
        <div className="banner ok">
          <Check aria-hidden />
          <span className="grow">{t('pr.all_done')}</span>
          <button className="btn btn-sm btn-primary" onClick={() => patch.mutate({ status: 'handed_over' })} aria-busy={patch.isPending}>{t('pr.mark_handed')}</button>
        </div>
      )}

      <div className="grid-main-side">
        <div style={{ display: 'grid', gap: 20, minWidth: 0 }}>
          <Panel title={t('pr.checklist')} actions={<Progress done={p.done} total={p.total} />} flush>
            <div className="checklist">
              {list.length === 0 && <p className="empty-inline">{t('pr.no_items')}</p>}
              {list.map((x) => (
                <div key={x.id} className={`check-row${x.done_at ? ' done' : ''}`}>
                  <input id={`ck-${x.id}`} type="checkbox" checked={!!x.done_at} onChange={(e) => tick.mutate({ item: x.id, done: e.target.checked })} />
                  <label htmlFor={`ck-${x.id}`} className="grow title">{x.label}</label>
                  {x.done_at && <span className="meta hide-sm" title={dateTime(locale, x.done_at)}>{when(locale, x.done_at, labels)}</span>}
                  <button className="btn btn-ghost btn-sm btn-icon row-tool" onClick={() => removeItem.mutate(x.id)} aria-label={`${t('pr.remove_item')}: ${x.label}`} title={t('pr.remove_item')}><X aria-hidden /></button>
                </div>
              ))}
              <form
                className="check-row add"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (item.trim()) addItem.mutate(item.trim());
                }}
              >
                <input ref={addRef} className="input" value={item} onChange={(e) => setItem(e.target.value)} placeholder={t('pr.add_item')} aria-label={t('pr.add_item')} maxLength={300} title="A" />
              </form>
            </div>
          </Panel>

          <Panel title={t('pr.handover')}>
            <form
              style={{ display: 'grid', gap: 10 }}
              onSubmit={(e) => {
                e.preventDefault();
                patch.mutate({ handover_notes: notes.trim() || null });
              }}
            >
              <p className="hint">{t('pr.handover_hint')}</p>
              <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={10_000} aria-label={t('pr.handover')} style={{ minHeight: 96 }} />
              <div className="actions-row" style={{ justifyContent: 'flex-end' }}>
                <button className="btn" disabled={notes === (p.handover_notes ?? '')} aria-busy={patch.isPending}>{t('c.save')}</button>
              </div>
            </form>
          </Panel>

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
          <Panel title={t('pr.dates')}>
            <dl className="kv" style={{ marginBottom: 14 }}>
              <dt>{t('pr.col.due')}</dt>
              <dd><DueWord p={p} /></dd>
              {p.handed_over_at && (
                <>
                  <dt>{t('pr.status.handed_over')}</dt>
                  <dd>{dateTime(locale, p.handed_over_at)}</dd>
                </>
              )}
              <dt>{t('pr.f.start')}</dt>
              <dd>{fmtIso(locale, p.start_date)}</dd>
            </dl>
            <form
              className="form-grid"
              onSubmit={(e) => {
                e.preventDefault();
                patch.mutate({ name: dates.name.trim() || p.name, package: dates.pkg, start_date: dates.start || null, due_date: dates.due || null });
              }}
            >
              <div className="field full">
                <label htmlFor="pd-name">{t('pr.f.name')}</label>
                <input id="pd-name" className="input" value={dates.name} onChange={(e) => setDates((v) => ({ ...v, name: e.target.value }))} maxLength={160} required />
              </div>
              <div className="field full">
                <label htmlFor="pd-pkg">{t('pr.f.package')}</label>
                <select id="pd-pkg" className="select" value={dates.pkg} onChange={(e) => setDates((v) => ({ ...v, pkg: e.target.value as ProjectRow['package'] }))}>
                  {PACKAGES.map((k) => <option key={k} value={k}>{t(pkgKey(k))}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="pd-start">{t('pr.f.start')}</label>
                <input id="pd-start" type="date" className="input" value={dates.start} onChange={(e) => setDates((v) => ({ ...v, start: e.target.value }))} />
              </div>
              <div className="field">
                <label htmlFor="pd-due">{t('pr.f.due')}</label>
                <input id="pd-due" type="date" className="input" value={dates.due} onChange={(e) => setDates((v) => ({ ...v, due: e.target.value }))} />
              </div>
              <div className="full actions-row" style={{ justifyContent: 'space-between' }}>
                {dates.start ? (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDates((v) => ({ ...v, due: addDays(v.start, PACKAGE_DAYS[v.pkg]) }))}>
                    {t('pr.f.due')} = {t('pr.f.start')} + {PACKAGE_DAYS[dates.pkg]} {t('c.days')}
                  </button>
                ) : <span />}
                <button className="btn" aria-busy={patch.isPending}>{t('c.save')}</button>
              </div>
            </form>
          </Panel>

          <PaymentsPanel clientId={p.client_id} projectId={id} restDue={p.due_date} />
          <NotesTasks type="project" id={id} />

          <div className="actions-row">
            <Link href={`/clients/${p.client_id}`} className="btn btn-ghost">{p.client_name}</Link>
            <button className="btn btn-ghost btn-danger" onClick={() => setDelOpen(true)}><Trash2 aria-hidden />{t('pr.delete')}</button>
          </div>
        </div>
      </div>

      <Confirm open={delOpen} danger title={t('pr.delete_title')} body={t('pr.delete_body')} confirmLabel={t('c.delete')} busy={del.isPending} onConfirm={() => del.mutate()} onClose={() => setDelOpen(false)} />
    </Page>
  );
}
