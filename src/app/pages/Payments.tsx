import { useEffect, useMemo, useState } from 'react';
import { Link } from 'wouter';
import { Plus } from 'lucide-react';
import type { PaymentListRow } from '../../shared/types';
import { moneySummary, payState } from '../../shared/payments';
import { istanbulToday } from '../../shared/clients';
import { money } from '../../shared/quotes';
import { Page } from '../components/Shell';
import { Empty, LoadError, Panel, SkeletonRows, Status } from '../components/ui';
import { DataTable, isTyping, type Column } from '../components/DataTable';
import { PayStateWord, PaymentDialog, PaymentRowActions, RemindDialog, sumText, usePayments } from '../components/Payments';
import { useI18n } from '../i18n';

type View = 'open' | 'paid' | 'all';
const ORDER = { late: 0, today: 1, soon: 2, later: 3, nodate: 4, paid: 5 } as const;

export default function Payments() {
  const { t, lang } = useI18n();
  const q = usePayments();
  const [view, setView] = useState<View>('open');
  const [add, setAdd] = useState(false);
  const [edit, setEdit] = useState<PaymentListRow | null>(null);
  const [remind, setRemind] = useState<PaymentListRow | null>(null);
  const today = istanbulToday();
  const all = q.data ?? [];

  // #new opens the add dialog; #<id> (from the morning email) opens that payment.
  useEffect(() => {
    if (!q.data) return;
    const read = () => {
      const h = decodeURIComponent(window.location.hash.slice(1));
      if (!h) return;
      history.replaceState(null, '', window.location.pathname);
      if (h === 'new') return setAdd(true);
      const p = q.data.find((x) => x.id === h);
      if (!p) return;
      const s = payState(p, today);
      if (s === 'late' || s === 'today') setRemind(p);
      else setEdit(p);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, [q.data, today]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'n') { e.preventDefault(); setAdd(true); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const sum = useMemo(() => moneySummary(all, today), [all, today]);
  const rows = useMemo(() => all.filter((r) => view === 'all' || (view === 'paid' ? !!r.paid_date : !r.paid_date)), [all, view]);

  const cols: Column<PaymentListRow>[] = [
    {
      key: 'client',
      header: t('pay.col.client'),
      card: 'title',
      cell: (r) => (
        <span className="cell-2">
          <Link href={`/clients/${r.client_id}`} className="primary" onClick={(e) => e.stopPropagation()}>{r.client_name}</Link>
          <span className="sub">{r.label}{r.project_name ? ` · ${r.project_name}` : ''}</span>
        </span>
      ),
      sort: (r) => r.client_name.toLocaleLowerCase(),
    },
    { key: 'amount', header: t('pay.f.amount'), label: t('pay.f.amount'), align: 'r', cell: (r) => <span className="num">{money(r.amount, r.currency, lang)}</span>, sort: (r) => r.amount },
    {
      key: 'due',
      header: t('pay.col.when'),
      label: t('pay.col.when'),
      cell: (r) => <PayStateWord p={r} />,
      // open: late first, then by due date; paid: newest first
      sort: (r) => `${ORDER[payState(r, today)]}${r.paid_date ? 99_999_999 - Number(r.paid_date.replace(/-/g, '')) : r.due_date ?? ''}`,
    },
    { key: 'actions', header: <span className="sr-only">{t('pay.col.actions')}</span>, align: 'r', card: 'corner', cell: (r) => <PaymentRowActions p={r} onRemind={setRemind} /> },
  ];

  const actions = (
    <button className="btn btn-primary" onClick={() => setAdd(true)} title={`${t('pay.new')} (N)`}><Plus aria-hidden /><span className="desktop-only">{t('pay.new')}</span></button>
  );

  return (
    <Page title={t('pay.title')} actions={actions}>
      {q.isError && <LoadError error={q.error} onRetry={() => q.refetch()} />}
      {q.data && all.length === 0 ? (
        <Panel>
          <Empty title={t('pay.empty_title')} body={t('pay.empty_body')} actions={<button className="btn btn-primary" onClick={() => setAdd(true)}><Plus aria-hidden />{t('pay.new')}</button>} />
        </Panel>
      ) : (
        <>
          {q.data && (
            <Panel flush>
              <dl className="stats" style={{ ['--cols' as string]: 3 }}>
                <div className="stat"><dt>{t('pay.in_month')}</dt><dd className="num">{sumText(sum.in_month, lang)}</dd><div className="note">{t('pay.n_payments', { n: sum.in_n })}</div></div>
                <div className="stat"><dt>{t('pay.owed')}</dt><dd className="num">{sumText(sum.owed, lang)}</dd><div className="note">{t('pay.n_payments', { n: sum.owed_n })}</div></div>
                <div className="stat">
                  <dt>{t('pay.late')}</dt>
                  <dd className="num">{sum.late_n ? sumText(sum.late, lang) : '—'}</dd>
                  <div className="note">{sum.late_n ? <Status tone="bad">{t('pay.n_late', { n: sum.late_n })}</Status> : <Status tone="ok">{t('pay.none_late')}</Status>}</div>
                </div>
              </dl>
            </Panel>
          )}
          <Panel
            flush
            title={t('pay.list')}
            actions={
              <div className="segw" role="group" aria-label={t('pay.show')}>
                {(['open', 'paid', 'all'] as const).map((v) => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{t(`pay.view.${v}`)}</button>)}
              </div>
            }
          >
            {q.data ? (
              rows.length ? (
                <DataTable label={t('pay.title')} rows={rows} columns={cols} rowKey={(r) => r.id} onOpen={(r) => setEdit(r)} keyboard defaultSort={{ key: 'due', dir: 'asc' }} />
              ) : (
                <p className="empty-inline">{t(view === 'open' ? 'pay.none_open' : 'pay.none_match')}</p>
              )
            ) : (
              <SkeletonRows rows={5} cols={4} />
            )}
          </Panel>
        </>
      )}
      <PaymentDialog key={add ? 'add' : edit?.id ?? 'none'} open={add || !!edit} edit={edit} onClose={() => { setAdd(false); setEdit(null); }} />
      <RemindDialog p={remind} onClose={() => setRemind(null)} />
    </Page>
  );
}
