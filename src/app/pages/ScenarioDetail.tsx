import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import type { RunRow, ScenarioDetailResponse } from '../../shared/types';
import { Page } from '../components/Shell';
import { Confirm, Empty, LoadError, Panel, SkeletonRows, Switch, useToast } from '../components/ui';
import { DataTable, type Column } from '../components/DataTable';
import { RunLegend, RunStrip } from '../components/RunStrip';
import { NotesTasks } from '../components/NotesTasks';
import { api, ApiError } from '../lib/api';
import { dateTime, duration, num, when } from '../lib/format';
import { useI18n, type Key } from '../i18n';
import { RunStatusWord, ScenarioStatus, runUrl, triggerKey, useToggleScenario } from './Automations';

const EVENT_TYPES = ['start', 'stop', 'modify', 'warning'];

export default function ScenarioDetail({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['scenario', id], queryFn: () => api.get<ScenarioDetailResponse>(`/automations/${id}`) });
  const toggle = useToggleScenario();
  const [confirm, setConfirm] = useState(false);
  const [runbook, setRunbook] = useState<string | null>(null);
  const s = q.data?.scenario;
  useEffect(() => setRunbook(null), [id]);

  const save = useMutation({
    mutationFn: (v: { runbook?: string | null; watched?: boolean }) => api.patch(`/automations/${id}`, v),
    onSuccess: () => {
      toast('ok', t('c.saved'));
      setRunbook(null);
      qc.invalidateQueries({ queryKey: ['scenario', id] });
      qc.invalidateQueries({ queryKey: ['automations'] });
    },
    onError: (e) => toast('bad', (e as Error).message),
  });

  const labels = { today: t('c.today'), yesterday: t('c.yesterday') };
  const runs = q.data?.runs ?? [];
  const avg = runs.length ? runs.reduce((n, r) => n + (r.duration_ms ?? 0), 0) / runs.length : null;

  const cols: Column<RunRow>[] = [
    { key: 'when', header: t('a.col.when'), cell: (r) => when(locale, r.started_at, labels), sort: (r) => r.started_at },
    { key: 'status', header: t('a.col.status'), label: t('a.col.status'), cell: (r) => <RunStatusWord status={r.status} />, sort: (r) => r.status },
    { key: 'dur', header: t('sd.col.duration'), label: t('sd.col.duration'), align: 'r', cell: (r) => duration(r.duration_ms), sort: (r) => r.duration_ms },
    { key: 'ops', header: t('sd.col.ops'), label: t('sd.col.ops'), align: 'r', cell: (r) => num(locale, r.centicredits / 100, 1), sort: (r) => r.centicredits },
    { key: 'err', header: t('a.col.error'), label: t('a.col.error'), cell: (r) => (r.error_name ? <><b style={{ fontWeight: 600 }}>{r.error_name}</b> <span className="muted">{r.error_message}</span></> : <span className="faint">—</span>), tdClass: (r) => (r.error_name ? 'wrap' : undefined) },
    {
      key: 'make',
      header: <span className="sr-only">Make</span>,
      align: 'r',
      cell: (r) => (
        <a href={runUrl(r.scenario_id, r.id)} target="_blank" rel="noreferrer noopener" aria-label={`${t('c.open_in_make')} · ${dateTime(locale, r.started_at)}`}>
          <ExternalLink size={14} aria-hidden />
        </a>
      ),
    },
  ];

  if (q.isError && q.error instanceof ApiError && q.error.status === 404) {
    return (
      <Page title={t('a.title')} crumbs={[{ href: '/automations', label: t('a.title') }]}>
        <Panel><Empty title={t('sd.not_found')} /></Panel>
      </Page>
    );
  }

  return (
    <Page
      title={s?.name ?? '…'}
      crumbs={[{ href: '/automations', label: t('a.title') }]}
      actions={
        s && (
          <>
            <ScenarioStatus s={s} />
            <Switch checked={!!s.is_active} label={t('a.col.switch')} onChange={() => setConfirm(true)} disabled={toggle.isPending} />
            <a className="btn btn-sm" href={q.data!.make_url} target="_blank" rel="noreferrer noopener">
              <ExternalLink aria-hidden />
              <span className="desktop-only">{t('c.open_in_make')}</span>
            </a>
          </>
        )
      }
    >
      {q.isError && <LoadError error={q.error} onRetry={() => q.refetch()} />}
      {!s ? (
        <Panel><SkeletonRows rows={4} cols={4} /></Panel>
      ) : (
        <div className="grid-main-side">
          <div style={{ display: 'grid', gap: 20, minWidth: 0 }}>
            <Panel flush>
              <dl className="stats" style={{ ['--cols' as string]: 5 }}>
                <div className="stat"><dt>{t('a.col.trigger')}</dt><dd style={{ fontSize: 'var(--fs-md)' }}>{t(triggerKey(s.scheduling))}</dd></div>
                <div className="stat"><dt>{t('a.col.runs24')}</dt><dd className="num">{num(locale, s.runs_24h)}{s.fails_24h > 0 && <small style={{ color: 'var(--bad)' }}>{s.fails_24h} {t('s.error').toLowerCase()}</small>}</dd></div>
                <div className="stat"><dt>{t('a.col.runs7')}</dt><dd className="num">{num(locale, s.runs_7d)}{s.fails_7d > 0 && <small style={{ color: 'var(--bad)' }}>{s.fails_7d} {t('s.error').toLowerCase()}</small>}</dd></div>
                <div className="stat"><dt>{t('a.col.ops')}</dt><dd className="num">{num(locale, s.ops_cycle)}</dd></div>
                <div className="stat"><dt>{t('sd.avg_duration')}</dt><dd className="num">{duration(avg == null ? null : Math.round(avg))}</dd></div>
              </dl>
              <div style={{ borderTop: '1px solid var(--line)', padding: '12px 14px', display: 'grid', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                  <b style={{ fontWeight: 600 }}>{t('sd.strip')}</b>
                  <span className="faint" style={{ fontSize: 'var(--fs-sm)' }}>{t('sd.strip_sub')}</span>
                  <span style={{ marginLeft: 'auto' }}><RunLegend /></span>
                </div>
                <RunStrip runs={runs} max={60} large />
              </div>
            </Panel>

            <Panel title={t('sd.runs')} sub={t('sd.runs_sub', { n: runs.length })} flush>
              {runs.length ? (
                <DataTable label={t('sd.runs')} rows={runs} columns={cols} rowKey={(r) => r.id} defaultSort={{ key: 'when', dir: 'desc' }} />
              ) : (
                <p className="empty-inline">{t('s.no_runs')}</p>
              )}
            </Panel>
          </div>

          <div style={{ display: 'grid', gap: 20, minWidth: 0 }}>
            <Panel
              title={t('sd.runbook')}
              sub={runbook === null ? undefined : undefined}
              actions={
                runbook === null ? (
                  <button className="btn btn-sm btn-ghost" onClick={() => setRunbook(s.runbook ?? '')}>{t('c.edit')}</button>
                ) : (
                  <>
                    <button className="btn btn-sm btn-ghost" onClick={() => setRunbook(null)}>{t('c.cancel')}</button>
                    <button className="btn btn-sm btn-primary" onClick={() => save.mutate({ runbook })} aria-busy={save.isPending}>{t('c.save')}</button>
                  </>
                )
              }
            >
              {runbook !== null ? (
                <textarea
                  className="textarea"
                  autoFocus
                  value={runbook}
                  onChange={(e) => setRunbook(e.target.value)}
                  placeholder={t('sd.runbook_placeholder')}
                  aria-label={t('sd.runbook')}
                  style={{ minHeight: 180 }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save.mutate({ runbook });
                    if (e.key === 'Escape') setRunbook(null);
                  }}
                />
              ) : s.runbook ? (
                <div style={{ whiteSpace: 'pre-wrap' }}>{s.runbook}</div>
              ) : (
                <p className="muted">{t('sd.runbook_empty')}</p>
              )}
            </Panel>

            <Panel flush>
              <label className="check-row">
                <span className="grow">{t('sd.watch')}</span>
                <Switch checked={!!s.watched} label={t('sd.watch')} onChange={(v) => save.mutate({ watched: v })} />
              </label>
            </Panel>

            <NotesTasks type="scenario" id={String(s.id)} />

            <Panel title={t('sd.events')} flush>
              {q.data!.events.length ? (
                <div className="feed">
                  {q.data!.events.slice(0, 12).map((e) => (
                    <div key={e.id} className="feed-item">
                      <time>{when(locale, e.at, labels)}</time>
                      <span>
                        {t(EVENT_TYPES.includes(e.type) ? (`sd.event.${e.type}` as Key) : 'sd.event.modify')}
                        {e.author ? <span className="faint"> · {e.author}</span> : null}
                        {e.detail ? <span className="muted"> · {e.detail}</span> : null}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="empty-inline">{t('sd.events_none')}</p>
              )}
            </Panel>
          </div>
        </div>
      )}

      {s && (
        <Confirm
          open={confirm}
          title={t(s.is_active ? 'a.confirm_off_title' : 'a.confirm_on_title', { name: s.name })}
          body={t(s.is_active ? 'a.confirm_off_body' : 'a.confirm_on_body')}
          confirmLabel={s.is_active ? t('a.turn_off') : t('a.turn_on')}
          danger={!!s.is_active}
          busy={toggle.isPending}
          onClose={() => setConfirm(false)}
          onConfirm={() => toggle.mutate({ id: s.id, name: s.name, on: !s.is_active }, { onSettled: () => setConfirm(false) })}
        />
      )}
    </Page>
  );
}
