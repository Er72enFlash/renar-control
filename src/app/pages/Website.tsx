import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, ExternalLink, Pencil, RefreshCw } from 'lucide-react';
import type { Analytics, Deploy, Feed, SiteIncident, SiteUrlStatus, WebsiteResponse } from '../../shared/types';
import { Page } from '../components/Shell';
import { Empty, LoadError, Modal, Panel, SkeletonRows, Status, useToast } from '../components/ui';
import { isTyping } from '../components/DataTable';
import { api } from '../lib/api';
import { ago, dateTime, num, pct, shortDate, time } from '../lib/format';
import { useI18n, type Key } from '../i18n';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SITE = 'https://renarstudio.com';

const shortUrl = (u: string) => u.replace(/^https:\/\//, '').replace(/\/$/, '') || u;

function durationText(ms: number, lang: string) {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return lang === 'tr' ? `${m} dk` : `${m} min`;
  const h = Math.floor(m / 60);
  return lang === 'tr' ? `${h} sa ${m % 60} dk` : `${h} h ${m % 60} min`;
}

function uptimeTone(r: number | null) {
  return r == null ? 'idle' : r >= 0.995 ? 'ok' : r >= 0.98 ? 'warn' : 'bad';
}

/** Up / Down word for one page. */
function PageState({ s }: { s: SiteUrlStatus }) {
  const { t } = useI18n();
  if (s.ok == null) return <Status tone="idle">{t('w.no_checks')}</Status>;
  return s.ok ? <Status tone="ok">{t('w.up')}</Status> : <Status tone="bad">{t('w.down')}</Status>;
}

/**
 * 24 h of checks, one bar per check. Bar height = response time on a shared scale;
 * a failed check is a full-height red bar (shape + colour), with the word in the tooltip.
 */
function CheckStrip({ points, scaleMs }: { points: Array<{ at: number; ok: number; ms: number }>; scaleMs: number }) {
  const { t, locale } = useI18n();
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const end = Date.now();
  const start = end - DAY;
  const W = 288;
  const H = 24;
  const fails = points.filter((p) => !p.ok).length;
  const x = (at: number) => ((at - start) / DAY) * W;
  const onMove = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const at = start + ((e.clientX - r.left) / r.width) * DAY;
    let best = -1;
    let bd = Infinity;
    points.forEach((p, i) => {
      const d = Math.abs(p.at - at);
      if (d < bd) { bd = d; best = i; }
    });
    setHover(best >= 0 && bd < 15 * 60_000 ? best : null);
  };
  const h = hover != null ? points[hover] : null;
  return (
    <div className="checkstrip">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={t('w.strip_label', { n: points.length, fails })} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} className="base" />
        {points.map((p, i) => {
          const bh = p.ok ? Math.max(2, Math.min(1, p.ms / scaleMs) * (H - 4)) : H;
          return <rect key={p.at} x={x(p.at) - 0.4} width={0.8} y={H - bh} height={bh} className={p.ok ? (i === hover ? 'ok on' : 'ok') : 'bad'} />;
        })}
      </svg>
      {h && (
        <div className="checkstrip-tip" style={{ left: `${(x(h.at) / W) * 100}%` }}>
          <b>{time(locale, h.at)}</b> · {h.ok ? `${num(locale, h.ms)} ms · ${t('w.up')}` : t('w.down')}
        </div>
      )}
    </div>
  );
}

/** 30 days of visits as bars (one series, sky family), hover for the day's numbers. */
function VisitsChart({ days }: { days: Analytics['days'] }) {
  const { t, locale } = useI18n();
  const [hover, setHover] = useState<number | null>(null);
  const series = useMemo(() => {
    const byDate = new Map(days.map((d) => [d.date, d]));
    const out: Array<{ date: string; visits: number; views: number }> = [];
    for (let i = 29; i >= 0; i--) {
      const date = new Date(Date.now() - i * DAY).toISOString().slice(0, 10);
      out.push(byDate.get(date) ?? { date, visits: 0, views: 0 });
    }
    return out;
  }, [days]);
  const max = Math.max(1, ...series.map((d) => d.visits));
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / step) * step;
  const W = 600;
  const H = 120;
  const bw = W / series.length;
  const h = hover != null ? series[hover] : null;
  return (
    <figure className="vchart" aria-label={t('w.chart_label')}>
      <div className="vchart-plot" onPointerLeave={() => setHover(null)}>
        <span className="vchart-y top num">{num(locale, top)}</span>
        <span className="vchart-y mid num">{num(locale, top / 2)}</span>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={t('w.chart_label')}>
          <line x1="0" x2={W} y1={0.5} y2={0.5} className="grid" />
          <line x1="0" x2={W} y1={H / 2} y2={H / 2} className="grid" />
          <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} className="axis" />
          {series.map((d, i) => {
            const bh = (d.visits / top) * (H - 2);
            return (
              <g key={d.date} onPointerEnter={() => setHover(i)}>
                <rect x={i * bw} y={0} width={bw} height={H} fill="transparent" />
                {d.visits > 0 && <rect x={i * bw + 1} y={H - bh} width={bw - 2} height={bh} rx={2} className={i === hover ? 'bar on' : 'bar'} />}
              </g>
            );
          })}
        </svg>
        {h && (
          <div className="vchart-tip" style={{ left: `${((hover! + 0.5) / series.length) * 100}%` }}>
            <b>{shortDate(locale, Date.parse(h.date))}</b>
            <span className="num">{num(locale, h.visits)} {t('w.visits')} · {num(locale, h.views)} {t('w.views')}</span>
          </div>
        )}
      </div>
      <figcaption className="vchart-x">
        <span>{shortDate(locale, Date.parse(series[0].date))}</span>
        <span>{shortDate(locale, Date.parse(series[15].date))}</span>
        <span>{t('c.today')}</span>
      </figcaption>
    </figure>
  );
}

/** Ranked list: label, value, thin bar. Text in text colour; the bar carries magnitude. */
function Ranked({ title, rows }: { title: string; rows: Array<{ label: string; value: number }> }) {
  const { locale } = useI18n();
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="ranked">
      <h3>{title}</h3>
      {rows.length ? (
        <ol>
          {rows.map((r) => (
            <li key={r.label}>
              <span className="ellipsis" title={r.label}>{r.label}</span>
              <span className="num">{num(locale, r.value)}</span>
              <i style={{ width: `${(r.value / max) * 100}%` }} />
            </li>
          ))}
        </ol>
      ) : (
        <p className="faint">—</p>
      )}
    </div>
  );
}

function FeedState<T>({ feed, offTitle, offBody, errorKey }: { feed: Feed<T>; offTitle: string; offBody: string; errorKey: 'w.an_error' | 'w.gh_error' }) {
  const { t } = useI18n();
  if (feed.state === 'not_connected' || (!feed.data && feed.state !== 'error'))
    return <Empty title={offTitle} body={offBody} actions={<Link className="btn" href="/settings">{t('c.go_settings')}</Link>} />;
  return (
    <div className="banner bad" role="alert" style={{ margin: 14 }}>
      <CircleAlert aria-hidden />
      <div className="grow">{t(errorKey, { msg: feed.error ?? '' })}</div>
    </div>
  );
}

function VisitorsPanel({ feed }: { feed: Feed<Analytics> }) {
  const { t, locale } = useI18n();
  const a = feed.data;
  const ok = feed.state === 'ok' && a;
  const sums = useMemo(() => {
    if (!a) return null;
    const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    const now = Date.now();
    const sum = (from: number, to: number, k: 'visits' | 'views') => a.days.filter((d) => d.date >= iso(now - from * DAY) && d.date <= iso(now - to * DAY)).reduce((n, d) => n + d[k], 0);
    return { v7: sum(6, 0, 'visits'), p7: sum(13, 7, 'visits'), views7: sum(6, 0, 'views'), v30: a.days.reduce((n, d) => n + d.visits, 0) };
  }, [a]);
  return (
    <Panel title={t('w.visitors')} sub={t('w.visitors_sub')} flush actions={feed.fetched_at ? <span className="faint small">{t('w.updated', { ago: ago(locale, feed.fetched_at) })}</span> : undefined}>
      {!ok || !sums ? (
        <FeedState feed={feed} offTitle={t('w.an_off_title')} offBody={t('w.an_off_body')} errorKey="w.an_error" />
      ) : (
        <>
          <dl className="stats" style={{ ['--cols' as string]: 3 }}>
            <div className="stat">
              <dt>{t('w.visits_7d')}</dt>
              <dd className="num">{num(locale, sums.v7)}</dd>
              <div className="note">{t('w.vs_prev', { n: num(locale, sums.p7) })}</div>
            </div>
            <div className="stat">
              <dt>{t('w.views_7d')}</dt>
              <dd className="num">{num(locale, sums.views7)}</dd>
            </div>
            <div className="stat">
              <dt>{t('w.visits_30d')}</dt>
              <dd className="num">{num(locale, sums.v30)}</dd>
            </div>
          </dl>
          <div className="panel-sect">
            {sums.v30 ? <VisitsChart days={a.days} /> : <p className="faint">{t('w.no_visits')}</p>}
          </div>
          {sums.v30 > 0 && (
            <div className="panel-sect ranked-grid">
              <Ranked title={t('w.top_pages')} rows={a.pages.map((p) => ({ label: p.path, value: p.views }))} />
              <Ranked title={t('w.referrers')} rows={a.referrers.map((r) => ({ label: r.host || t('w.direct'), value: r.visits }))} />
              <Ranked title={t('w.countries')} rows={a.countries.map((r) => ({ label: r.name || '—', value: r.visits }))} />
              <Ranked title={t('w.devices')} rows={a.devices.map((r) => ({ label: r.name || '—', value: r.visits }))} />
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

function BuildWord({ d }: { d: Deploy }) {
  const { t } = useI18n();
  const word = <Status tone={d.build === 'success' ? 'ok' : d.build === 'failure' ? 'bad' : d.build === 'running' ? 'warn' : 'idle'}>{t(`w.build.${d.build}` as Key)}</Status>;
  return d.build_url ? <a href={d.build_url} target="_blank" rel="noreferrer" className="plain">{word}</a> : word;
}

function DeploysPanel({ feed }: { feed: Feed<Deploy[]> }) {
  const { t, locale } = useI18n();
  const rows = feed.data ?? [];
  return (
    <Panel title={t('w.deploys')} sub={t('w.deploys_sub')} flush>
      {feed.state !== 'ok' || !rows.length ? (
        <FeedState feed={feed} offTitle={t('w.gh_off_title')} offBody={t('w.gh_off_body')} errorKey="w.gh_error" />
      ) : (
        <div className="list">
          {rows.map((d) => (
            <div key={d.repo + d.sha} className="list-item">
              <BuildWord d={d} />
              <span className="grow ellipsis">
                <span className="faint hide-sm">{d.repo.endsWith('renar-studio') ? t('w.repo.site') : t('w.repo.app')} · </span>
                <a href={d.url} target="_blank" rel="noreferrer" className="plain" title={d.message}>{d.message}</a>
              </span>
              <span className="meta" title={dateTime(locale, d.at)}>{ago(locale, d.at)}</span>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

function Incidents({ rows }: { rows: SiteIncident[] }) {
  const { t, locale, lang } = useI18n();
  return (
    <Panel title={t('w.incidents')} sub={t('w.incidents_sub')} flush>
      {!rows.length ? (
        <p className="empty-inline">{t('w.incidents_none')}</p>
      ) : (
        <div className="table-wrap">
          <table className="dt">
            <thead>
              <tr><th>{t('w.col.start')}</th><th>{t('w.col.page')}</th><th>{t('w.col.length')}</th><th>{t('w.col.cause')}</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.url + r.start}>
                  <td className="num">{dateTime(locale, r.start)}</td>
                  <td>{shortUrl(r.url)}</td>
                  <td>{r.end ? durationText(r.end - r.start, lang) : <Status tone="bad">{t('w.ongoing')}</Status>}</td>
                  <td className="wrap">{r.error ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function PagesDialog({ open, onClose, urls }: { open: boolean; onClose: () => void; urls: string[] }) {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [text, setText] = useState(urls.join('\n'));
  useEffect(() => { if (open) setText(urls.join('\n')); }, [open, urls]);
  const save = useMutation({
    mutationFn: () => api.put<{ urls: string[] }>('/website/urls', { urls: text.split('\n').map((s) => s.trim()).filter(Boolean) }),
    onSuccess: (r) => {
      toast('ok', t('w.pages_saved', { n: r.urls.length }));
      qc.invalidateQueries({ queryKey: ['website'] });
      onClose();
    },
    onError: (e) => toast('bad', (e as Error).message),
  });
  return (
    <Modal open={open} onClose={onClose} labelId="pages-h">
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="dlg-body">
          <h2 id="pages-h">{t('w.pages_title')}</h2>
          <div className="field">
            <label htmlFor="pages-urls" className="sr-only">{t('w.pages_title')}</label>
            <textarea id="pages-urls" className="textarea mono" rows={6} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
            <p className="hint">{t('w.pages_hint')}</p>
          </div>
        </div>
        <div className="dlg-foot">
          <button type="button" className="btn" onClick={onClose}>{t('c.cancel')}</button>
          <button type="submit" className="btn btn-primary" aria-busy={save.isPending}>{t('c.save')}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Website() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['website'], queryFn: () => api.get<WebsiteResponse>('/website'), refetchInterval: 5 * 60_000 });
  const [editing, setEditing] = useState(false);
  const check = useMutation({
    mutationFn: () => api.post('/website/check'),
    onSuccess: () => toast('ok', t('w.checked')),
    onError: (e) => toast('bad', (e as Error).message),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['website'] });
      qc.invalidateQueries({ queryKey: ['today'] });
    },
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'r' && !isTyping(e) && !e.metaKey && !e.ctrlKey && !e.altKey) check.mutate();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [check]);

  const d = q.data;
  const main = d?.status[0];
  const last = d ? Math.max(0, ...d.status.map((s) => s.checked_at ?? 0)) : 0;
  const down = d?.status.filter((s) => s.ok === false) ?? [];
  const scaleMs = useMemo(() => {
    const ms = (d?.series ?? []).filter((p) => p.ok).map((p) => p.ms).sort((a, b) => a - b);
    return Math.max(400, ms[Math.floor(ms.length * 0.95)] ?? 0);
  }, [d]);

  return (
    <Page
      title={t('w.title')}
      actions={
        <>
          <a className="btn btn-sm btn-ghost desktop-only" href={SITE} target="_blank" rel="noreferrer">
            <ExternalLink aria-hidden /> {t('w.open_site')}
          </a>
          <button className="btn btn-sm" onClick={() => check.mutate()} aria-busy={check.isPending} title="R">
            <RefreshCw aria-hidden className={check.isPending ? 'spin' : undefined} />
            <span className="desktop-only">{check.isPending ? t('w.checking') : t('w.check_now')}</span>
          </button>
        </>
      }
    >
      {q.error && <LoadError error={q.error} onRetry={() => q.refetch()} />}
      {down.map((s) => (
        <div key={s.url} className="banner bad" role="alert">
          <CircleAlert aria-hidden />
          <div className="grow">{t('w.down_banner', { url: shortUrl(s.url), error: s.error ?? '—' })}</div>
        </div>
      ))}

      <Panel
        title={t('w.uptime')}
        sub={t('w.every_5')}
        flush
        actions={
          <button className="btn btn-sm btn-ghost" onClick={() => setEditing(true)} disabled={!d}>
            <Pencil aria-hidden /> <span className="desktop-only">{t('w.edit_pages')}</span>
          </button>
        }
      >
        {!d ? (
          <SkeletonRows rows={3} cols={4} />
        ) : !last ? (
          <Empty title={t('w.no_checks')} body={t('w.no_checks_body')} actions={<button className="btn btn-primary" onClick={() => check.mutate()} aria-busy={check.isPending}>{t('w.check_now')}</button>} />
        ) : (
          <>
            <dl className="stats" style={{ ['--cols' as string]: 4 }}>
              <div className="stat">
                <dt>{t('w.state')}</dt>
                <dd>{down.length ? <Status tone="bad">{t('w.down')}</Status> : <Status tone="ok">{t('w.up')}</Status>}</dd>
                <div className="note">{main?.since ? t('w.since', { when: dateTime(locale, main.since) }) : ' '}</div>
              </div>
              <div className="stat">
                <dt>{t('w.response')}</dt>
                <dd className="num">{main?.median_ms_24h != null ? <>{num(locale, main.median_ms_24h)}<small>ms</small></> : '—'}</dd>
                <div className="note">{t('w.response_note')}</div>
              </div>
              <div className="stat">
                <dt>{t('w.uptime_7d')}</dt>
                <dd className="num">{main?.uptime_7d != null ? <Status tone={uptimeTone(main.uptime_7d)}>{pct(locale, Math.floor(main.uptime_7d * 1000) / 1000)}</Status> : '—'}</dd>
                <div className="note">
                  {t('w.uptime_note', { d1: main?.uptime_24h != null ? pct(locale, main.uptime_24h) : '—', d30: main?.uptime_30d != null ? pct(locale, main.uptime_30d) : '—' })}
                </div>
              </div>
              <div className="stat">
                <dt>{t('w.last_check')}</dt>
                <dd className="num">{ago(locale, last)}</dd>
                <div className="note">{t('w.every_5')}</div>
              </div>
            </dl>
            <div className="table-wrap" style={{ borderTop: '1px solid var(--line)' }}>
              <table className="dt">
                <thead>
                  <tr>
                    <th>{t('w.col.page')}</th>
                    <th>{t('w.state')}</th>
                    <th className="r">{t('w.col.response')}</th>
                    <th className="r">{t('w.col.24h')}</th>
                    <th className="r hide-sm">{t('w.col.7d')}</th>
                    <th className="hide-sm" style={{ width: '40%' }}>{t('w.col.strip')}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.status.map((s) => (
                    <tr key={s.url}>
                      <td><a href={s.url} target="_blank" rel="noreferrer" className="primary plain">{shortUrl(s.url)}</a></td>
                      <td><PageState s={s} /></td>
                      <td className="r num">{s.ms != null ? `${num(locale, s.ms)} ms` : '—'}</td>
                      <td className="r num">{s.uptime_24h != null ? pct(locale, s.uptime_24h) : '—'}</td>
                      <td className="r num hide-sm">{s.uptime_7d != null ? pct(locale, s.uptime_7d) : '—'}</td>
                      <td className="hide-sm"><CheckStrip points={d.series.filter((p) => p.url === s.url)} scaleMs={scaleMs} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Panel>

      {d && (
        <div className="grid-main-side wide-side">
          <VisitorsPanel feed={d.analytics} />
          <div style={{ display: 'grid', gap: 20, minWidth: 0 }}>
            <DeploysPanel feed={d.deploys} />
            <Incidents rows={d.incidents} />
          </div>
        </div>
      )}
      {d && <PagesDialog open={editing} onClose={() => setEditing(false)} urls={d.status.map((s) => s.url)} />}
    </Page>
  );
}
