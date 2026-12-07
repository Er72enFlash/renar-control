import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Columns3, FileUp, Plus, Rows3 } from 'lucide-react';
import type { LeadRow } from '../../shared/types';
import { SOURCES, STAGES, type Stage } from '../../shared/leads';
import { Page } from '../components/Shell';
import { Empty, LoadError, Panel, SkeletonRows, StageGlyph, Status, useToast } from '../components/ui';
import { DataTable, isTyping, type Column } from '../components/DataTable';
import { ImportDialog, LostDialog, NewLeadDialog } from '../components/LeadDialogs';
import { api } from '../lib/api';
import { age, dateTime, shortDate, when } from '../lib/format';
import { leadSummary, sourceKey, stageKey, stageStep } from '../lib/leads';
import { useI18n } from '../i18n';
import { usePhone } from '../lib/useMedia';

type View = 'board' | 'table';
const BOARD: Stage[] = ['new', 'contacted', 'call', 'proposal', 'won'];
const DAY = 86_400_000;

/** The one thing to know about a lead right now, as a status word. */
export function LeadSignal({ l, now = Date.now() }: { l: LeadRow; now?: number }) {
  const { t, locale } = useI18n();
  if (l.stage === 'won' || l.stage === 'lost') return <span className="faint">{shortDate(locale, l.updated_at)}</span>;
  if (l.call_at && l.call_at > now - 2 * 3_600_000) return <Status tone="ok">{t('ld.call_at', { date: dateTime(locale, l.call_at) })}</Status>;
  if (l.next_step_at) return l.next_step_at < now ? <Status tone="bad">{t('ld.overdue')}</Status> : <Status tone="idle">{shortDate(locale, l.next_step_at)}</Status>;
  if (l.stage === 'new' && !l.first_reply_at) return <Status tone={now - l.created_at > DAY ? 'bad' : 'warn'}>{t('ld.waiting', { ago: age(locale, l.created_at, now) })}</Status>;
  return <span className="faint">{age(locale, l.created_at, now)}</span>;
}

export default function Leads() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [, navigate] = useLocation();
  const q = useQuery({ queryKey: ['leads'], queryFn: () => api.get<LeadRow[]>('/leads') });
  const [view, setViewState] = useState<View>(() => (localStorage.getItem('rc-leads-view') === 'table' ? 'table' : 'board'));
  const [search, setSearch] = useState('');
  const [source, setSource] = useState('');
  const [stage, setStage] = useState('');
  const [showLost, setShowLost] = useState(false);
  const [dialog, setDialog] = useState<'new' | 'import' | null>(null);
  const [lostId, setLostId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const phone = usePhone();
  const labels = { today: t('c.today'), yesterday: t('c.yesterday') };

  const setView = (v: View) => {
    localStorage.setItem('rc-leads-view', v);
    setViewState(v);
  };

  // #new / #import open the dialogs (used by the command bar)
  useEffect(() => {
    const read = () => {
      const h = window.location.hash.slice(1);
      if (h === 'new' || h === 'import') {
        setDialog(h);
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
        setDialog('new');
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const move = useMutation({
    mutationFn: (v: { id: string; stage: Stage; lost_reason?: string }) => api.patch(`/leads/${v.id}`, v),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ['leads'] });
      const prev = qc.getQueryData<LeadRow[]>(['leads']);
      qc.setQueryData<LeadRow[]>(['leads'], (rows) => rows?.map((r) => (r.id === v.id ? { ...r, stage: v.stage } : r)));
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(['leads'], ctx.prev);
      toast('bad', (e as Error).message);
    },
    onSuccess: (_r, v) => toast('ok', t('ld.moved', { stage: t(stageKey(v.stage)) })),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({ queryKey: ['today'] });
      qc.invalidateQueries({ queryKey: ['activity'] });
    },
  });

  const onMove = useCallback(
    (id: string, to: Stage) => {
      if (to === 'lost') setLostId(id);
      else move.mutate({ id, stage: to });
    },
    [move],
  );

  const all = q.data ?? [];
  const rows = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase(locale);
    return all.filter(
      (l) =>
        (!source || l.source === source) &&
        (!stage || l.stage === stage) &&
        (!needle || [l.name, l.email, l.company, l.sector, l.phone, l.message].some((v) => v?.toLocaleLowerCase(locale).includes(needle))),
    );
  }, [all, search, source, stage, locale]);
  const lostN = rows.filter((l) => l.stage === 'lost').length;

  const cols: Column<LeadRow>[] = [
    {
      key: 'stage',
      header: t('ld.col.stage'),
      label: t('ld.col.stage'),
      cell: (l) => (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <StageGlyph step={stageStep(l.stage)} />
          {t(stageKey(l.stage))}
        </span>
      ),
      sort: (l) => STAGES.indexOf(l.stage),
    },
    {
      key: 'name',
      header: t('ld.col.name'),
      card: 'title',
      cell: (l) => (
        <Link href={`/leads/${l.id}`} className="primary" style={{ color: 'var(--text)' }} onClick={(e) => e.stopPropagation()}>
          {l.name}
        </Link>
      ),
      sort: (l) => l.name.toLocaleLowerCase(locale),
    },
    { key: 'what', header: t('ld.col.interest'), cell: (l) => <span className="muted">{leadSummary(l, t) || '—'}</span>, hideSm: true },
    { key: 'source', header: t('ld.col.source'), label: t('ld.col.source'), cell: (l) => t(sourceKey(l.source)), sort: (l) => l.source, hideMd: true },
    { key: 'received', header: t('ld.col.received'), label: t('ld.col.received'), cell: (l) => <span title={dateTime(locale, l.created_at)}>{when(locale, l.created_at, labels)}</span>, sort: (l) => l.created_at },
    {
      key: 'next',
      header: t('ld.col.next'),
      card: 'corner',
      cell: (l) => (
        <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
          <LeadSignal l={l} />
          {l.next_step && l.stage !== 'won' && l.stage !== 'lost' && <span className="muted ellipsis desktop-only" style={{ maxWidth: 220 }}>{l.next_step}</span>}
        </span>
      ),
      sort: (l) => l.call_at ?? l.next_step_at ?? null,
    },
  ];

  const actions = (
    <>
      <div className="segw desktop-only" role="group" aria-label={t('ld.view')}>
        <button aria-pressed={view === 'board'} onClick={() => setView('board')}><Columns3 aria-hidden />{t('ld.view.board')}</button>
        <button aria-pressed={view === 'table'} onClick={() => setView('table')}><Rows3 aria-hidden />{t('ld.view.table')}</button>
      </div>
      <button className="btn desktop-only" onClick={() => setDialog('import')}><FileUp aria-hidden />{t('ld.import')}</button>
      <button className="btn btn-primary" onClick={() => setDialog('new')} title={`${t('ld.new')} (N)`}><Plus aria-hidden /><span className="desktop-only">{t('ld.new')}</span></button>
    </>
  );

  return (
    <Page title={t('ld.title')} actions={actions}>
      {q.isError && <LoadError error={q.error} onRetry={() => q.refetch()} />}

      {q.data && all.length === 0 ? (
        <Panel>
          <Empty
            title={t('ld.empty_title')}
            body={t('ld.empty_body')}
            actions={
              <>
                <button className="btn btn-primary" onClick={() => setDialog('import')}><FileUp aria-hidden />{t('ld.import')}</button>
                <button className="btn" onClick={() => setDialog('new')}><Plus aria-hidden />{t('ld.new')}</button>
              </>
            }
          />
        </Panel>
      ) : (
        <>
          <div className="filters">
            <input ref={searchRef} className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('ld.search')} aria-label={t('ld.search')} />
            <select className="select" value={source} onChange={(e) => setSource(e.target.value)} aria-label={t('ld.col.source')}>
              <option value="">{t('ld.all_sources')}</option>
              {SOURCES.map((s) => <option key={s} value={s}>{t(sourceKey(s))}</option>)}
            </select>
            {(view === 'table' || phone) && (
              <select className="select" value={stage} onChange={(e) => setStage(e.target.value)} aria-label={t('ld.col.stage')}>
                <option value="">{t('ld.all_stages')}</option>
                {STAGES.map((s) => <option key={s} value={s}>{t(stageKey(s))}</option>)}
              </select>
            )}
            {view === 'board' && lostN > 0 && (
              <button className="btn btn-ghost btn-sm desktop-only" onClick={() => setShowLost((v) => !v)} aria-pressed={showLost}>
                {showLost ? t('ld.hide_lost') : t('ld.show_lost', { n: lostN })}
              </button>
            )}
            <span className="end">{t('ld.count', { n: rows.length })}</span>
          </div>

          {!q.data ? (
            <Panel flush><SkeletonRows rows={6} cols={5} /></Panel>
          ) : rows.length === 0 ? (
            <Panel><p className="muted">{t('ld.none_match')}</p></Panel>
          ) : view === 'board' && !phone ? (
            <Board rows={rows} stages={showLost ? [...BOARD, 'lost'] : BOARD} onMove={onMove} onOpen={(l) => navigate(`/leads/${l.id}`)} />
          ) : (
            <Panel flush>
              <div className="table-wrap">
                <DataTable
                  label={t('ld.title')}
                  rows={rows}
                  columns={cols}
                  rowKey={(l) => l.id}
                  onOpen={(l) => navigate(`/leads/${l.id}`)}
                  defaultSort={{ key: 'received', dir: 'desc' }}
                  keyboard
                />
              </div>
            </Panel>
          )}
        </>
      )}

      <NewLeadDialog open={dialog === 'new'} onClose={() => setDialog(null)} />
      <ImportDialog open={dialog === 'import'} onClose={() => setDialog(null)} />
      <LostDialog
        open={!!lostId}
        busy={move.isPending}
        onClose={() => setLostId(null)}
        onConfirm={(reason) => {
          if (lostId) move.mutate({ id: lostId, stage: 'lost', lost_reason: reason || undefined });
          setLostId(null);
        }}
      />
    </Page>
  );
}

function Board({ rows, stages, onMove, onOpen }: { rows: LeadRow[]; stages: Stage[]; onMove: (id: string, to: Stage) => void; onOpen: (l: LeadRow) => void }) {
  const { t } = useI18n();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const now = Date.now();
  const by = useMemo(() => {
    const m = new Map<Stage, LeadRow[]>(stages.map((s) => [s, []]));
    for (const l of rows) m.get(l.stage)?.push(l);
    // oldest waiting first in New; soonest action first elsewhere
    for (const [s, list] of m) {
      list.sort((a, b) =>
        s === 'new'
          ? a.created_at - b.created_at
          : s === 'won' || s === 'lost'
            ? b.updated_at - a.updated_at
            : (a.call_at ?? a.next_step_at ?? Infinity) - (b.call_at ?? b.next_step_at ?? Infinity) || b.created_at - a.created_at,
      );
    }
    return m;
  }, [rows, stages]);

  return (
    <div className="board" aria-label={t('ld.view.board')}>
      {stages.map((s) => {
        const list = by.get(s) ?? [];
        return (
          <section
            key={s}
            className="lane"
            aria-label={t(stageKey(s))}
            data-over={over === s}
            onDragOver={(e) => {
              if (!drag) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (over !== s) setOver(s);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData('text/plain') || drag;
              const lead = rows.find((r) => r.id === id);
              setOver(null);
              setDrag(null);
              if (lead && lead.stage !== s) onMove(lead.id, s);
            }}
          >
            <header className="lane-head">
              <StageGlyph step={stageStep(s)} />
              {t(stageKey(s))}
              <span className="n num">{list.length}</span>
            </header>
            <div className="lane-body">
              {list.length === 0 ? (
                <div className="lane-empty">{drag ? t('ld.drop_here') : '—'}</div>
              ) : (
                list.map((l) => (
                  <a
                    key={l.id}
                    href={`/leads/${l.id}`}
                    className="lcard"
                    draggable
                    data-dragging={drag === l.id}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                      e.preventDefault();
                      onOpen(l);
                    }}
                    onDragStart={(e) => {
                      setDrag(l.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', l.id);
                    }}
                    onDragEnd={() => {
                      setDrag(null);
                      setOver(null);
                    }}
                  >
                    <span className="name">{l.name}</span>
                    <span className="sub">{leadSummary(l, t) || t(sourceKey(l.source))}</span>
                    <span className="foot">
                      <span>{t(sourceKey(l.source))}</span>
                      <LeadSignal l={l} now={now} />
                    </span>
                  </a>
                ))
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
