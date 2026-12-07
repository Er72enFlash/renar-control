import { useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, RefreshCw, Settings as SettingsIcon } from 'lucide-react';
import type { AutomationsResponse, Connection, RunRow, ScenarioRow } from '../../shared/types';
import { Page } from '../components/Shell';
import { Confirm, Empty, LoadError, Panel, SkeletonRows, Status, Switch, useToast } from '../components/ui';
import { DataTable, isTyping, type Column } from '../components/DataTable';
import { RunLegend, RunStrip } from '../components/RunStrip';
import { BurnChart } from '../components/BurnChart';
import { api } from '../lib/api';
import { ago, num, pct, shortDate, when } from '../lib/format';
import { useI18n, type Key } from '../i18n';
import { useSyncMake } from './useSyncMake';

export const MAKE_TEAM = 'https://eu1.make.com/2269625';
export const runUrl = (scenarioId: number, runId: string) => `${MAKE_TEAM}/scenarios/${scenarioId}/logs/${runId}`;

export function triggerKey(s: string | null): Key {
  return s === 'immediately' ? 'a.trigger.immediately' : s === 'on-demand' ? 'a.trigger.on-demand' : 'a.trigger.other';
}

export function ScenarioStatus({ s }: { s: Pick<ScenarioRow, 'is_active' | 'is_invalid'> }) {
  const { t } = useI18n();
  if (s.is_invalid) return <Status tone="bad">{t('s.invalid')}</Status>;
  return s.is_active ? <Status tone="ok">{t('s.active')}</Status> : <Status tone="idle">{t('s.off')}</Status>;
}

export function RunStatusWord({ status }: { status: RunRow['status'] | null }) {
  const { t } = useI18n();
  if (!status) return <span className="faint">{t('s.no_runs')}</span>;
  if (status === 'error') return <Status tone="bad">{t('s.error')}</Status>;
  if (status === 'warning') return <Status tone="warn">{t('s.warning')}</Status>;
  return <Status tone="ok">{t('s.success')}</Status>;
}

/** "Synced 2 min ago" + Sync now. R also syncs while this page is open. */
export function SyncControl({ conn }: { conn?: Connection }) {
  const { t, locale } = useI18n();
  const sync = useSyncMake();
  const [, tick] = useState(0);
  useEffect(() => {
    const i = setInterval(() => tick((n) => n + 1), 30_000);
    const on = (e: KeyboardEvent) => {
      if (e.key === 'r' && !isTyping(e) && !e.metaKey && !e.ctrlKey && !e.altKey) sync.mutate();
    };
    window.addEventListener('keydown', on);
    return () => {
      clearInterval(i);
      window.removeEventListener('keydown', on);
    };
  }, [sync]);
  const last = conn?.last_sync_at;
  return (
    <>
      <span className="faint desktop-only" style={{ fontSize: 'var(--fs-sm)' }}>
        {last ? t('c.synced', { ago: ago(locale, last) }) : t('c.never_synced')}
      </span>
      <button className="btn btn-sm" onClick={() => sync.mutate()} aria-busy={sync.isPending}>
        <RefreshCw aria-hidden className={sync.isPending ? 'spin' : undefined} />
        <span className="desktop-only">{sync.isPending ? t('c.syncing') : t('c.sync_now')}</span>
      </button>
    </>
  );
}

export function useToggleScenario() {
  const qc = useQueryClient();
  const toast = useToast();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (v: { id: number; name: string; on: boolean }) => api.post<{ is_active: boolean }>(`/automations/${v.id}/toggle`, { on: v.on }),
    onSuccess: (r, v) => toast('ok', t(r.is_active ? 'a.toggled_on' : 'a.toggled_off', { name: v.name })),
    onError: (e) => toast('bad', t('a.toggle_failed', { msg: (e as Error).message })),
    onSettled: () => qc.invalidateQueries(),
  });
}

/** "22 runs · 2 failed": failures in red with the word, zero stays quiet. */
function RunsFails({ runs, fails }: { runs: number; fails: number }) {
  const { t, locale } = useI18n();
  if (!runs) return <span className="faint">0</span>;
  return (
    <span className="nowrap">
      {num(locale, runs)}
      {fails > 0 && <span style={{ color: 'var(--bad)', fontWeight: 600 }}> · {t('a.fails_n', { n: fails })}</span>}
    </span>
  );
}

function BudgetPanel({ data }: { data: AutomationsResponse }) {
  const { t, locale } = useI18n();
  const b = data.budget;
  const ratio = b.limit && b.used != null ? b.used / b.limit : null;
  const tone = ratio == null ? 'idle' : ratio >= 1 ? 'bad' : ratio >= 0.8 ? 'warn' : 'ok';
  const runsOutSoon = b.runs_out_at != null && b.next_reset_at != null && b.runs_out_at < b.next_reset_at;
  return (
    <Panel
      title={t('a.budget')}
      sub={b.plan ? `${t('a.plan')} ${b.plan}${b.override_limit ? ` · ${t('a.limit_custom')}` : ''}` : undefined}
      flush
    >
      <dl className="stats" style={{ ['--cols' as string]: 4 }}>
        <div className="stat">
          <dt>{t('t.make_ops')}</dt>
          <dd className="num">
            {num(locale, b.used)}
            <small>/ {num(locale, b.limit)}</small>
          </dd>
          <div className={`meter ${tone}`} role="meter" aria-valuemin={0} aria-valuemax={b.limit ?? 0} aria-valuenow={b.used ?? 0} aria-label={t('a.budget')}>
            <i style={{ width: `${Math.min(100, (ratio ?? 0) * 100)}%` }} />
            <b style={{ left: '80%' }} />
          </div>
          <div className="note">{ratio != null ? pct(locale, ratio) : '—'}</div>
        </div>
        <div className="stat">
          <dt>{t('a.pace')}</dt>
          <dd className="num">{b.daily_avg_7d != null ? t('a.pace_val', { n: num(locale, b.daily_avg_7d) }) : '—'}</dd>
          <div className="note">{b.daily_avg_7d != null ? t('a.pace_note') : t('a.no_pace')}</div>
        </div>
        <div className="stat">
          <dt>{t('a.projected')}</dt>
          <dd className="num">{num(locale, b.projected_end)}</dd>
          <div className="note">{t('a.projected_note')}</div>
        </div>
        <div className="stat">
          <dt>{b.next_reset_at ? t('a.resets', { date: shortDate(locale, b.next_reset_at) }) : t('a.resets', { date: '—' })}</dt>
          <dd>
            {b.projected_end == null ? (
              <span className="faint">—</span>
            ) : runsOutSoon ? (
              <Status tone={tone === 'bad' ? 'bad' : 'warn'}>{t('a.runs_out', { date: shortDate(locale, b.runs_out_at!) })}</Status>
            ) : (
              <Status tone="ok">{t('a.wont_run_out')}</Status>
            )}
          </dd>
        </div>
      </dl>
      <div style={{ borderTop: '1px solid var(--line)', padding: '12px 14px 10px' }}>
        <BurnChart budget={b} usage={data.usage} />
      </div>
    </Panel>
  );
}

export default function Automations() {
  const { t, locale } = useI18n();
  const [, navigate] = useLocation();
  const q = useQuery({ queryKey: ['automations'], queryFn: () => api.get<AutomationsResponse>('/automations') });
  const toggle = useToggleScenario();
  const [pending, setPending] = useState<ScenarioRow | null>(null);
  const labels = { today: t('c.today'), yesterday: t('c.yesterday') };

  const data = q.data;
  const conn = data?.connection;

  const columns: Column<ScenarioRow>[] = [
    { key: 'status', header: t('a.col.status'), cell: (s) => <ScenarioStatus s={s} />, sort: (s) => (s.is_invalid ? 0 : s.is_active ? 2 : 1) },
    {
      key: 'name',
      header: t('a.col.name'),
      card: 'title',
      cell: (s) => (
        <Link href={`/automations/${s.id}`} className="primary" style={{ color: 'var(--text)' }} onClick={(e) => e.stopPropagation()}>
          {s.name}
        </Link>
      ),
      sort: (s) => s.name.toLowerCase(),
    },
    { key: 'trigger', header: t('a.col.trigger'), label: t('a.col.trigger'), cell: (s) => <span className="muted">{t(triggerKey(s.scheduling))}</span>, hideSm: true, hideMd: true },
    {
      key: 'last',
      header: t('a.col.last_run'),
      label: t('a.col.last_run'),
      cell: (s) =>
        s.last_run_at ? (
          <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
            <RunStatusWord status={s.last_run_status} />
            <span className="faint" title={when(locale, s.last_run_at, labels)}>{ago(locale, s.last_run_at)}</span>
          </span>
        ) : (
          <span className="faint">{t('s.no_runs')}</span>
        ),
      sort: (s) => s.last_run_at,
    },
    { key: 'strip', header: t('a.col.recent'), cell: (s) => <RunStrip runs={data?.recent[s.id] ?? []} />, hideSm: true },
    { key: 'w24', header: t('a.col.24h'), label: t('a.col.24h'), align: 'r', cell: (s) => <RunsFails runs={s.runs_24h} fails={s.fails_24h} />, sort: (s) => s.fails_24h * 1e6 + s.runs_24h },
    { key: 'w7', header: t('a.col.7d'), label: t('a.col.7d'), align: 'r', cell: (s) => <RunsFails runs={s.runs_7d} fails={s.fails_7d} />, sort: (s) => s.fails_7d * 1e6 + s.runs_7d },
    { key: 'ops', header: t('a.col.ops'), label: t('a.col.ops'), align: 'r', cell: (s) => num(locale, s.ops_cycle), sort: (s) => s.ops_cycle, tdClass: (s) => (s.ops_cycle ? undefined : 'zero'), hideSm: true },
    {
      key: 'switch',
      card: 'corner',
      header: <span className="sr-only">{t('a.col.switch')}</span>,
      label: t('a.col.switch'),
      align: 'r',
      cell: (s) => (
        <Switch
          checked={!!s.is_active}
          label={`${t('a.col.switch')}: ${s.name}`}
          disabled={toggle.isPending && toggle.variables?.id === s.id}
          onChange={() => setPending(s)}
        />
      ),
    },
  ];

  const errorCols: Column<RunRow>[] = [
    { key: 'when', header: t('a.col.when'), cell: (r) => <span className="nowrap">{when(locale, r.started_at, labels)}</span>, sort: (r) => r.started_at },
    { key: 'scen', header: t('a.col.name'), label: t('a.col.name'), cell: (r) => <Link href={`/automations/${r.scenario_id}`}>{r.scenario_name}</Link>, sort: (r) => r.scenario_name ?? '' },
    { key: 'err', header: t('a.col.error'), label: t('a.col.error'), cell: (r) => <><b style={{ fontWeight: 600 }}>{r.error_name}</b> <span className="muted">{r.error_message}</span></>, tdClass: () => 'wrap' },
    {
      key: 'link',
      header: <span className="sr-only">Make</span>,
      align: 'r',
      cell: (r) => (
        <a href={runUrl(r.scenario_id, r.id)} target="_blank" rel="noreferrer noopener" className="nowrap" onClick={(e) => e.stopPropagation()}>
          {t('c.open_in_make')} <ExternalLink size={12} aria-hidden style={{ display: 'inline', verticalAlign: '-1px' }} />
        </a>
      ),
    },
  ];

  const active = data?.scenarios.filter((s) => s.is_active).length ?? 0;
  const notConnected = conn?.status === 'not_connected' && !data?.scenarios.length;

  return (
    <Page title={t('a.title')} actions={<SyncControl conn={conn} />}>
      {q.isError && <LoadError error={q.error} onRetry={() => q.refetch()} />}
      {conn?.status === 'error' && <div className="banner bad" role="alert">{t('a.sync_error', { msg: conn.last_error ?? '' })}</div>}

      {notConnected ? (
        <Panel>
          <Empty
            title={t('a.not_connected_title')}
            body={t('a.not_connected_body')}
            actions={
              <Link href="/settings" className="btn btn-primary">
                <SettingsIcon aria-hidden /> {t('c.go_settings')}
              </Link>
            }
          />
        </Panel>
      ) : (
        <>
          {data ? <BudgetPanel data={data} /> : <Panel title={t('a.budget')}><SkeletonRows rows={2} cols={4} /></Panel>}

          <Panel
            title={t('a.scenarios')}
            sub={data ? t('a.scenarios_sub', { n: data.scenarios.length, active }) : undefined}
            actions={<span className="desktop-only"><RunLegend /></span>}
            flush
          >
            {data ? (
              <DataTable
                label={t('a.scenarios')}
                rows={data.scenarios}
                columns={columns}
                rowKey={(s) => String(s.id)}
                onOpen={(s) => navigate(`/automations/${s.id}`)}
                keyboard
              />
            ) : (
              <SkeletonRows rows={6} cols={7} />
            )}
          </Panel>

          <Panel title={t('a.errors')} sub={t('a.errors_sub')} flush>
            {data && (data.errors.length ? (
              <DataTable label={t('a.errors')} rows={data.errors} columns={errorCols} rowKey={(r) => r.id} defaultSort={{ key: 'when', dir: 'desc' }} />
            ) : (
              <p className="empty-inline">{t('a.errors_none')}</p>
            ))}
          </Panel>
        </>
      )}

      <Confirm
        open={!!pending}
        title={pending ? t(pending.is_active ? 'a.confirm_off_title' : 'a.confirm_on_title', { name: pending.name }) : ''}
        body={pending ? t(pending.is_active ? 'a.confirm_off_body' : 'a.confirm_on_body') : ''}
        confirmLabel={pending?.is_active ? t('a.turn_off') : t('a.turn_on')}
        danger={!!pending?.is_active}
        busy={toggle.isPending}
        onClose={() => setPending(null)}
        onConfirm={() => {
          if (!pending) return;
          toggle.mutate({ id: pending.id, name: pending.name, on: !pending.is_active }, { onSettled: () => setPending(null) });
        }}
      />
    </Page>
  );
}
