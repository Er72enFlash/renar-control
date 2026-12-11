import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import type { ClientListRow, LeadRow, QuoteListRow } from '../../shared/types';
import { PACKAGES, type Package } from '../../shared/clients';
import { QUOTE_STATUSES, money } from '../../shared/quotes';
import { Page } from '../components/Shell';
import { Empty, LoadError, Modal, Panel, SkeletonRows } from '../components/ui';
import { DataTable, isTyping, type Column } from '../components/DataTable';
import { QuoteStatusWord, quoteStatusKey, useNewQuote } from '../components/QuotesPanel';
import { api } from '../lib/api';
import { shortDate } from '../lib/format';
import { fmtIso, pkgKey } from '../lib/clients';
import { useI18n } from '../i18n';

export default function Quotes() {
  const { t, locale } = useI18n();
  const [, navigate] = useLocation();
  const q = useQuery({ queryKey: ['quotes', 'all'], queryFn: () => api.get<QuoteListRow[]>('/quotes') });
  const [status, setStatus] = useState('all');
  const [dialog, setDialog] = useState(false);

  useEffect(() => {
    const read = () => {
      if (window.location.hash === '#new') {
        setDialog(true);
        history.replaceState(null, '', window.location.pathname);
      }
    };
    read();
    window.addEventListener('hashchange', read);
    const key = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'n') { e.preventDefault(); setDialog(true); }
    };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('hashchange', read); window.removeEventListener('keydown', key); };
  }, []);

  const all = q.data ?? [];
  const rows = useMemo(() => all.filter((r) => status === 'all' || r.status === status), [all, status]);
  // Real sums only: what is out with clients and what they said yes to, per currency (TRY first).
  const sum = (s: string) => {
    const by = new Map<string, number>();
    for (const r of all) if (r.status === s) by.set(r.currency, (by.get(r.currency) ?? 0) + r.total);
    return [...by.entries()].map(([c, n]) => money(n, c, locale.startsWith('tr') ? 'tr' : 'en')).join(' + ') || '—';
  };
  const count = (s: string) => all.filter((r) => r.status === s).length;

  const cols: Column<QuoteListRow>[] = [
    {
      key: 'to',
      header: t('qt.col.to'),
      card: 'title',
      cell: (r) => (
        <span className="cell-2">
          <Link href={`/quotes/${r.id}`} className="primary" onClick={(e) => e.stopPropagation()}>{r.to_name}</Link>
          <span className="sub mono">{r.number}{r.to_company ? ` · ${r.to_company}` : ''}</span>
        </span>
      ),
      sort: (r) => r.to_name.toLocaleLowerCase(locale),
    },
    { key: 'status', header: t('qt.col.status'), label: t('qt.col.status'), cell: (r) => <QuoteStatusWord s={r.status} />, sort: (r) => QUOTE_STATUSES.indexOf(r.status) },
    { key: 'total', header: t('qt.total'), label: t('qt.total'), align: 'r', cell: (r) => <span className="num">{money(r.total, r.currency, r.language)}</span>, sort: (r) => r.total },
    { key: 'valid', header: t('qt.valid_until'), label: t('qt.valid_until'), cell: (r) => <span className="muted">{fmtIso(locale, r.valid_until)}</span>, sort: (r) => r.valid_until, hideSm: true },
    { key: 'created', header: t('qt.col.created'), card: 'corner', cell: (r) => <span className="muted">{shortDate(locale, r.created_at)}</span>, sort: (r) => r.created_at },
  ];

  const actions = (
    <button className="btn btn-primary" onClick={() => setDialog(true)} title={`${t('qt.new')} (N)`}><Plus aria-hidden /><span className="desktop-only">{t('qt.new')}</span></button>
  );

  return (
    <Page title={t('qt.title')} actions={actions}>
      {q.isError && <LoadError error={q.error} onRetry={() => q.refetch()} />}
      {q.data && all.length === 0 ? (
        <Panel>
          <Empty title={t('qt.empty_title')} body={t('qt.empty_body')} actions={<button className="btn btn-primary" onClick={() => setDialog(true)}><Plus aria-hidden />{t('qt.new')}</button>} />
        </Panel>
      ) : (
        <>
          {q.data && (
            <Panel flush>
            <dl className="stats" style={{ ['--cols' as string]: 3 }}>
              <div className="stat"><dt>{t('qt.out')}</dt><dd>{sum('sent')}</dd><div className="note">{t('qt.n_quotes', { n: count('sent') })}</div></div>
              <div className="stat"><dt>{t('qt.won_sum')}</dt><dd>{sum('accepted')}</dd><div className="note">{t('qt.n_quotes', { n: count('accepted') })}</div></div>
              <div className="stat"><dt>{t('qt.drafts')}</dt><dd>{count('draft')}</dd><div className="note">{t('qt.drafts_note')}</div></div>
            </dl>
            </Panel>
          )}
          <Panel
            flush
            title={t('qt.all')}
            actions={
              <select className="select" style={{ width: 'auto', height: 28 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t('qt.col.status')}>
                <option value="all">{t('qt.all_statuses')}</option>
                {QUOTE_STATUSES.map((s) => <option key={s} value={s}>{t(quoteStatusKey(s))}</option>)}
              </select>
            }
          >
            {q.data ? (
              rows.length ? (
                <DataTable label={t('qt.title')} rows={rows} columns={cols} rowKey={(r) => r.id} onOpen={(r) => navigate(`/quotes/${r.id}`)} keyboard defaultSort={{ key: 'created', dir: 'desc' }} />
              ) : (
                <p className="empty-inline">{t('qt.none_match')}</p>
              )
            ) : (
              <SkeletonRows rows={5} cols={4} />
            )}
          </Panel>
        </>
      )}
      <NewQuoteDialog open={dialog} onClose={() => setDialog(false)} />
    </Page>
  );
}

/** Start a quote for a lead, a client, or someone not in the system yet. */
function NewQuoteDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const leads = useQuery({ queryKey: ['leads'], queryFn: () => api.get<LeadRow[]>('/leads'), enabled: open });
  const clients = useQuery({ queryKey: ['clients'], queryFn: () => api.get<ClientListRow[]>('/clients'), enabled: open });
  const make = useNewQuote();
  const [who, setWho] = useState('');
  const [name, setName] = useState('');
  const [pkg, setPkg] = useState<Package | ''>('');
  const openLeads = (leads.data ?? []).filter((l) => l.stage !== 'won' && l.stage !== 'lost');
  return (
    <Modal open={open} onClose={onClose} labelId="new-quote-title" wide>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const [kind, id] = who.split(':');
          make.mutate(
            { ...(kind === 'lead' ? { lead_id: id } : kind === 'client' ? { client_id: id } : { to_name: name.trim() }), ...(pkg ? { package: pkg } : {}) },
            { onSuccess: onClose },
          );
        }}
      >
        <div className="dlg-body">
          <h2 id="new-quote-title">{t('qt.new')}</h2>
          <div className="field">
            <label htmlFor="nq-who">{t('qt.for')}</label>
            <select id="nq-who" className="select" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">{t('qt.someone_new')}</option>
              {openLeads.length > 0 && (
                <optgroup label={t('nav.leads')}>
                  {openLeads.map((l) => <option key={l.id} value={`lead:${l.id}`}>{l.name}{l.company ? ` · ${l.company}` : ''}</option>)}
                </optgroup>
              )}
              {(clients.data ?? []).length > 0 && (
                <optgroup label={t('cl.view.clients')}>
                  {clients.data!.map((c) => <option key={c.id} value={`client:${c.id}`}>{c.name}</option>)}
                </optgroup>
              )}
            </select>
          </div>
          {!who && (
            <div className="field">
              <label htmlFor="nq-name">{t('ld.f.name')}</label>
              <input id="nq-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoFocus />
            </div>
          )}
          <div className="field">
            <label htmlFor="nq-pkg">{t('pr.f.package')}</label>
            <select id="nq-pkg" className="select" value={pkg} onChange={(e) => setPkg(e.target.value as Package | '')}>
              <option value="">{t('qt.pkg_auto')}</option>
              {PACKAGES.map((p) => <option key={p} value={p}>{t(pkgKey(p))}</option>)}
            </select>
            <span className="hint">{t('qt.pkg_hint')}</span>
          </div>
        </div>
        <div className="dlg-foot">
          <button type="button" className="btn" onClick={onClose}>{t('c.cancel')}</button>
          <button className="btn btn-primary" aria-busy={make.isPending}>{t('qt.create')}</button>
        </div>
      </form>
    </Modal>
  );
}
