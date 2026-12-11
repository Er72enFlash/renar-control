import { useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReportsResponse } from '../../shared/types';
import { istanbulToday } from '../../shared/clients';
import { Page } from '../components/Shell';
import { Empty, LoadError, Panel, SkeletonRows, Status } from '../components/ui';
import { MonthBars } from '../components/MonthBars';
import { sumText } from '../components/Payments';
import { money as fmtMoney } from '../../shared/quotes';
import { api } from '../lib/api';
import { num, pct } from '../lib/format';
import { sourceKey } from '../lib/leads';
import { useI18n } from '../i18n';
import type { LeadRow } from '../../shared/types';

const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
const monthMs = (m: string) => Date.parse(`${m}-15T12:00:00Z`);

export default function Reports() {
  const { t, locale, lang } = useI18n();
  const current = istanbulToday().slice(0, 7);
  const [month, setMonth] = useState(current);
  const q = useQuery({ queryKey: ['reports', month], queryFn: () => api.get<ReportsResponse>(`/reports?month=${month}`), placeholderData: keepPreviousData });

  const long = (m: string) => new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(monthMs(m));
  const short = (m: string) => new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(monthMs(m)).replace('.', '');
  const first = q.data?.first_month ?? current;
  const canBack = month > first;
  const canFwd = month < current;
  const tl = (n: number) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(n);

  const nav = (
    <div className="month-nav" role="group" aria-label={t('rep.month')}>
      <button className="btn btn-ghost btn-sm" onClick={() => setMonth(addMonths(month, -1))} disabled={!canBack} aria-label={t('rep.prev_month')} title={t('rep.prev_month')}><ChevronLeft aria-hidden /></button>
      <span className="label" aria-live="polite">{long(month)}</span>
      <button className="btn btn-ghost btn-sm" onClick={() => setMonth(addMonths(month, 1))} disabled={!canFwd} aria-label={t('rep.next_month')} title={t('rep.next_month')}><ChevronRight aria-hidden /></button>
    </div>
  );

  if (q.isError) return <Page title={t('rep.title')} actions={nav}><LoadError error={q.error} onRetry={() => q.refetch()} /></Page>;
  if (!q.data) return <Page title={t('rep.title')} actions={nav}><Panel flush><SkeletonRows rows={6} cols={3} /></Panel></Page>;

  const { month: m, prev: p, trend } = q.data;
  if (!q.data.first_month) {
    return (
      <Page title={t('rep.title')}>
        <Panel><Empty title={t('rep.empty_title')} body={t('rep.empty_body')} /></Panel>
      </Page>
    );
  }
  const partial = month === current;
  // A month with no payments is a real zero, not missing data.
  const money = (xs: Array<[string, number]>) => (xs.length ? sumText(xs, lang) : fmtMoney(0, 'TRY', lang));
  const hours = (h: number | null) => (h == null ? '—' : h < 1 ? t('t.minutes', { n: Math.max(1, Math.round(h * 60)) }) : t('t.hours', { n: num(locale, h, 1) }));
  const prevLabel = t('rep.prev_short', { m: new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(monthMs(p.month)) });

  return (
    <Page title={t('rep.title')} actions={<span className="desktop-only">{nav}</span>}>
      <div className="mobile-block" style={{ textAlign: "center" }}>{nav}</div>
      {partial && <p className="hint">{t('rep.partial', { day: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(Date.now()) })}</p>}

      <Panel flush>
        <dl className="stats" style={{ ['--cols' as string]: 4 }}>
          <Stat label={t('rep.leads')} value={num(locale, m.leads)} prev={`${prevLabel}: ${num(locale, p.leads)}`} />
          <Stat label={t('rep.won_quotes')} value={m.accepted_value.length ? money(m.accepted_value) : num(locale, m.quotes_accepted)} prev={`${t('rep.n_quotes', { n: m.quotes_accepted })} · ${prevLabel}: ${p.accepted_value.length ? money(p.accepted_value) : num(locale, p.quotes_accepted)}`} />
          <Stat label={t('rep.money_in')} value={money(m.money_in)} prev={`${prevLabel}: ${money(p.money_in)}`} />
          <Stat label={t('rep.delivered')} value={num(locale, m.projects_done)} prev={`${prevLabel}: ${num(locale, p.projects_done)}`} />
        </dl>
      </Panel>

      <div className="r-grid">
        <Panel title={t('rep.trend_money')} sub="TRY" flush>
          {trend.some((x) => x.money_in > 0) ? (
            <MonthBars data={trend.map((x) => ({ month: x.month, value: x.money_in }))} selected={month} onSelect={setMonth} format={tl} monthLabel={short} monthLong={long} label={t('rep.trend_money')} />
          ) : (
            <p className="empty-inline">{t('rep.no_money_yet')} <Link href="/payments">{t('nav.payments')}</Link></p>
          )}
        </Panel>
        <Panel title={t('rep.trend_leads')} flush>
          {trend.some((x) => x.leads > 0) ? (
            <MonthBars data={trend.map((x) => ({ month: x.month, value: x.leads }))} selected={month} onSelect={setMonth} format={(n) => num(locale, n)} monthLabel={short} monthLong={long} label={t('rep.trend_leads')} />
          ) : (
            <p className="empty-inline">{t('rep.no_leads_yet')}</p>
          )}
        </Panel>

        <Panel title={t('rep.sales')} flush>
          <Rows prevLabel={prevLabel}>
            <Row label={t('rep.leads')} sub={m.demo ? t('rep.demo_too', { n: m.demo }) : undefined} v={num(locale, m.leads)} pv={num(locale, p.leads)} />
            <Row label={t('rep.first_reply')} sub={m.replied_n ? t('rep.replied_n', { n: m.replied_n }) : undefined} v={hours(m.first_reply_hours)} pv={hours(p.first_reply_hours)} />
            <Row label={t('rep.calls')} v={num(locale, m.calls)} pv={num(locale, p.calls)} />
            <Row label={t('rep.quotes_sent')} v={num(locale, m.quotes_sent)} pv={num(locale, p.quotes_sent)} />
            <Row label={t('rep.quotes_accepted')} sub={m.accepted_value.length ? money(m.accepted_value) : undefined} v={num(locale, m.quotes_accepted)} pv={num(locale, p.quotes_accepted)} />
            <Row label={t('rep.quotes_declined')} v={num(locale, m.quotes_declined)} pv={num(locale, p.quotes_declined)} />
            <Row label={t('rep.clients_new')} v={num(locale, m.clients_new)} pv={num(locale, p.clients_new)} />
          </Rows>
        </Panel>

        <Panel title={t('rep.work_money')} flush>
          <Rows prevLabel={prevLabel}>
            <Row label={t('rep.money_in')} sub={m.money_in_n ? t('pay.n_payments', { n: m.money_in_n }) : undefined} v={money(m.money_in)} pv={money(p.money_in)} />
            <Row label={t('rep.owed_now')} v={money(q.data.owed)} />
            <Row label={t('rep.late_now')} v={q.data.late.length ? <Status tone="bad">{money(q.data.late)}</Status> : <Status tone="ok">{t('pay.none_late')}</Status>} />
            <Row label={t('rep.started')} v={num(locale, m.projects_started)} pv={num(locale, p.projects_started)} />
            <Row label={t('rep.delivered')} sub={m.projects_done ? t('rep.on_time', { n: m.projects_on_time, of: m.projects_done }) : undefined} v={num(locale, m.projects_done)} pv={num(locale, p.projects_done)} />
          </Rows>
        </Panel>

        <Panel title={t('rep.sources')} flush>
          {m.sources.length ? (
            <Rows>
              {m.sources.map((s) => <Row key={s.source} label={t(sourceKey(s.source as LeadRow['source']))} v={num(locale, s.n)} />)}
            </Rows>
          ) : (
            <p className="empty-inline">{t('rep.no_leads_month')}</p>
          )}
        </Panel>

        <Panel title={t('rep.visibility')} flush>
          <Rows prevLabel={prevLabel}>
            <Row label={t('rep.posts')} v={num(locale, m.posts)} pv={num(locale, p.posts)} />
            <Row label={t('rep.uptime')} v={m.uptime == null ? <Status tone="idle">{t('rep.no_data')}</Status> : pct(locale, Math.floor(m.uptime * 1000) / 1000)} pv={p.uptime == null ? '—' : pct(locale, Math.floor(p.uptime * 1000) / 1000)} />
            <Row label={t('rep.make_credits')} v={m.make_credits == null ? <Status tone="idle">{t('rep.no_data')}</Status> : num(locale, m.make_credits)} pv={p.make_credits == null ? '—' : num(locale, p.make_credits)} />
            <Row label={t('rep.failed_runs')} v={m.failed_runs ? <Status tone="bad">{num(locale, m.failed_runs)}</Status> : num(locale, 0)} pv={num(locale, p.failed_runs)} />
          </Rows>
        </Panel>
      </div>
    </Page>
  );
}

function Stat({ label, value, prev }: { label: string; value: ReactNode; prev: string }) {
  return (
    <div className="stat">
      <dt>{label}</dt>
      <dd className="num">{value}</dd>
      <div className="note">{prev}</div>
    </div>
  );
}

function Rows({ children, prevLabel }: { children: ReactNode; prevLabel?: string }) {
  const { t } = useI18n();
  return (
    <table className="r-table">
      <thead>
        <tr><th scope="col"><span className="sr-only">{t('rep.what')}</span></th><th scope="col">{t('rep.this_month')}</th><th scope="col">{prevLabel ?? <span className="sr-only">—</span>}</th></tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function Row({ label, sub, v, pv }: { label: string; sub?: string; v: ReactNode; pv?: ReactNode }) {
  return (
    <tr>
      <th scope="row">{label}{sub && <span className="r-sub">{sub}</span>}</th>
      <td className="v">{v}</td>
      <td className="prev">{pv ?? ''}</td>
    </tr>
  );
}

