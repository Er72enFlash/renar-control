import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useQuery } from '@tanstack/react-query';
import { FolderKanban, Plus, Users } from 'lucide-react';
import type { ClientListRow, ProjectListRow } from '../../shared/types';
import { OPEN_STATUSES, PROJECT_STATUSES } from '../../shared/clients';
import { Page } from '../components/Shell';
import { Empty, LoadError, Panel, SkeletonRows } from '../components/ui';
import { DataTable, isTyping, type Column } from '../components/DataTable';
import { NewClientDialog } from '../components/ClientDialogs';
import { api } from '../lib/api';
import { shortDate } from '../lib/format';
import { DueWord, ProjectStatusWord, Progress, isoToMs, pkgKey, statusKey } from '../lib/clients';
import { useI18n } from '../i18n';

type View = 'projects' | 'clients';

export default function Clients() {
  const { t, locale } = useI18n();
  const [, navigate] = useLocation();
  const clients = useQuery({ queryKey: ['clients'], queryFn: () => api.get<ClientListRow[]>('/clients') });
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => api.get<ProjectListRow[]>('/projects') });
  const [view, setViewState] = useState<View>(() => (localStorage.getItem('rc-clients-view') === 'clients' ? 'clients' : 'projects'));
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string>('open');
  const [dialog, setDialog] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const setView = (v: View) => {
    localStorage.setItem('rc-clients-view', v);
    setViewState(v);
  };

  // #new opens the dialog (used by the command bar)
  useEffect(() => {
    const read = () => {
      if (window.location.hash === '#new') {
        setDialog(true);
        history.replaceState(null, '', window.location.pathname);
      }
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'n') {
        e.preventDefault();
        setDialog(true);
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const needle = search.trim().toLocaleLowerCase(locale);
  const has = (...v: Array<string | null | undefined>) => !needle || v.some((x) => x?.toLocaleLowerCase(locale).includes(needle));

  const projectRows = useMemo(
    () =>
      (projects.data ?? []).filter(
        (p) => (status === 'all' || (status === 'open' ? OPEN_STATUSES.includes(p.status) : p.status === status)) && has(p.name, p.client_name),
      ),
    [projects.data, status, needle], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const clientRows = useMemo(
    () => (clients.data ?? []).filter((c) => has(c.name, c.contact_name, c.email, c.phone)),
    [clients.data, needle], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const pcols: Column<ProjectListRow>[] = [
    {
      key: 'name',
      header: t('pr.col.project'),
      card: 'title',
      cell: (p) => (
        <span className="cell-2">
          <Link href={`/projects/${p.id}`} className="primary" onClick={(e) => e.stopPropagation()}>{p.client_name}</Link>
          <span className="sub">{p.name}</span>
        </span>
      ),
      sort: (p) => p.client_name.toLocaleLowerCase(locale),
    },
    { key: 'status', header: t('pr.col.status'), label: t('pr.col.status'), cell: (p) => <ProjectStatusWord s={p.status} />, sort: (p) => PROJECT_STATUSES.indexOf(p.status) },
    { key: 'pkg', header: t('pr.f.package'), label: t('pr.f.package'), cell: (p) => t(pkgKey(p.package)), hideSm: true },
    { key: 'progress', header: t('pr.col.progress'), label: t('pr.col.progress'), cell: (p) => <Progress done={p.done} total={p.total} />, sort: (p) => (p.total ? p.done / p.total : 0) },
    { key: 'due', header: t('pr.col.due'), card: 'corner', cell: (p) => <DueWord p={p} />, sort: (p) => (p.due_date ? isoToMs(p.due_date) : null) },
  ];

  const ccols: Column<ClientListRow>[] = [
    {
      key: 'name',
      header: t('cl.col.client'),
      card: 'title',
      cell: (c) => (
        <span className="cell-2">
          <Link href={`/clients/${c.id}`} className="primary" onClick={(e) => e.stopPropagation()}>{c.name}</Link>
          {c.contact_name && <span className="sub">{c.contact_name}</span>}
        </span>
      ),
      sort: (c) => c.name.toLocaleLowerCase(locale),
    },
    { key: 'contact', header: t('cl.col.contact'), label: t('cl.col.contact'), cell: (c) => <span className="muted">{c.email ?? c.phone ?? '—'}</span>, hideSm: true },
    { key: 'open', header: t('cl.col.open'), label: t('cl.col.open'), align: 'r', cell: (c) => <span className="num">{c.open_projects}<span className="faint"> / {c.projects}</span></span>, sort: (c) => c.open_projects },
    { key: 'due', header: t('cl.col.next_due'), card: 'corner', cell: (c) => (c.next_due ? <DueWord p={{ due_date: c.next_due, status: 'in_progress' }} /> : <span className="faint">—</span>), sort: (c) => (c.next_due ? isoToMs(c.next_due) : null) },
    { key: 'since', header: t('cl.col.since'), label: t('cl.col.since'), cell: (c) => <span className="muted">{shortDate(locale, c.created_at)}</span>, sort: (c) => c.created_at, hideSm: true },
  ];

  const actions = (
    <>
      <div className="segw" role="group" aria-label={t('ld.view')}>
        <button aria-pressed={view === 'projects'} title={t('cl.view.projects')} aria-label={t('cl.view.projects')} onClick={() => setView('projects')}><FolderKanban aria-hidden /><span className="desktop-only">{t('cl.view.projects')}</span></button>
        <button aria-pressed={view === 'clients'} title={t('cl.view.clients')} aria-label={t('cl.view.clients')} onClick={() => setView('clients')}><Users aria-hidden /><span className="desktop-only">{t('cl.view.clients')}</span></button>
      </div>
      <button className="btn btn-primary" onClick={() => setDialog(true)} title={`${t('cl.new')} (N)`}><Plus aria-hidden /><span className="desktop-only">{t('cl.new')}</span></button>
    </>
  );

  const error = clients.error ?? projects.error;
  const loaded = clients.data && projects.data;
  const rows = view === 'projects' ? projectRows : clientRows;

  return (
    <Page title={t('nav.clients')} actions={actions}>
      {error && <LoadError error={error} onRetry={() => { clients.refetch(); projects.refetch(); }} />}

      {loaded && clients.data!.length === 0 ? (
        <Panel>
          <Empty
            title={t('cl.empty_title')}
            body={t('cl.empty_body')}
            actions={
              <>
                <button className="btn btn-primary" onClick={() => setDialog(true)}><Plus aria-hidden />{t('cl.new')}</button>
                <Link href="/leads" className="btn">{t('cl.open_leads')}</Link>
              </>
            }
          />
        </Panel>
      ) : (
        <>
          <div className="filters">
            <input ref={searchRef} className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('cl.search')} aria-label={t('cl.search')} />
            {view === 'projects' && (
              <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t('pr.col.status')}>
                <option value="open">{t('pr.filter.open')}</option>
                {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{t(statusKey(s))}</option>)}
                <option value="all">{t('pr.filter.all')}</option>
              </select>
            )}
            {loaded && <span className="end">{t('cl.count', { n: rows.length })}</span>}
          </div>

          {!loaded ? (
            <Panel flush><SkeletonRows rows={5} cols={5} /></Panel>
          ) : rows.length === 0 ? (
            <Panel><p className="muted">{view === 'projects' && !needle && status === 'open' ? t('pr.none') : t('cl.none_match')}</p></Panel>
          ) : view === 'projects' ? (
            <Panel flush>
              <DataTable label={t('cl.view.projects')} rows={projectRows} columns={pcols} rowKey={(p) => p.id} onOpen={(p) => navigate(`/projects/${p.id}`)} defaultSort={{ key: 'due', dir: 'asc' }} keyboard />
            </Panel>
          ) : (
            <Panel flush>
              <DataTable label={t('cl.view.clients')} rows={clientRows} columns={ccols} rowKey={(c) => c.id} onOpen={(c) => navigate(`/clients/${c.id}`)} defaultSort={{ key: 'since', dir: 'desc' }} keyboard />
            </Panel>
          )}
        </>
      )}

      <NewClientDialog open={dialog} onClose={() => setDialog(false)} />
    </Page>
  );
}
