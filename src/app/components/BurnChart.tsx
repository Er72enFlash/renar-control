import { useEffect, useMemo, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import type { Budget, UsageDay } from '../../shared/types';
import { useI18n } from '../i18n';
import { usePrefs } from '../lib/prefs';
import { num, shortDate } from '../lib/format';

const DAY = 86_400_000;
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Cumulative Make ops this cycle, the monthly limit, and the projection to the reset date. One axis. */
export function BurnChart({ budget, usage }: { budget: Budget; usage: UsageDay[] }) {
  const { t, locale } = useI18n();
  const { resolved } = usePrefs();
  const wrap = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);

  const model = useMemo(() => {
    if (!budget.last_reset_at || !budget.next_reset_at) return null;
    const startDay = new Date(new Date(budget.last_reset_at).toISOString().slice(0, 10)).getTime();
    const endDay = new Date(new Date(budget.next_reset_at).toISOString().slice(0, 10)).getTime();
    const todayDay = new Date(new Date().toISOString().slice(0, 10)).getTime();
    const byDate = new Map(usage.map((u) => [u.date, u.centicredits / 100]));
    const xs: number[] = [], used: (number | null)[] = [], daily: (number | null)[] = [], proj: (number | null)[] = [], lim: (number | null)[] = [];
    let cum = 0;
    for (let d = startDay; d <= endDay; d += DAY) {
      const key = new Date(d).toISOString().slice(0, 10);
      xs.push(d / 1000);
      lim.push(budget.limit);
      if (d <= todayDay) {
        const v = byDate.get(key) ?? 0;
        cum += v;
        used.push(cum);
        daily.push(v);
      } else {
        used.push(null);
        daily.push(null);
      }
      proj.push(null);
    }
    // Make's own counter is the truth for "used"; daily rows only shape the curve.
    const ti = xs.findIndex((x) => x * 1000 === todayDay);
    if (ti >= 0 && budget.used != null && cum > 0) {
      const k = budget.used / cum;
      for (let i = 0; i <= ti; i++) if (used[i] != null) used[i] = Math.round((used[i] as number) * k);
    }
    if (ti >= 0 && budget.projected_end != null) {
      proj[ti] = used[ti];
      proj[proj.length - 1] = Math.round(budget.projected_end);
    }
    return { xs, used, daily, proj, lim, hasData: usage.length > 0 };
  }, [budget, usage]);

  useEffect(() => {
    const el = wrap.current;
    if (!el || !model?.hasData) return;
    const series = css('--series');
    const bad = css('--bad-mark');
    const grid = css('--grid');
    const axis = css('--axis');
    const text3 = css('--text-3');
    const font = `12px ${css('--font')}`;
    const yMax = Math.max(budget.limit ?? 0, budget.projected_end ?? 0, ...model.used.map((v) => v ?? 0)) * 1.08 || 10;

    const opts: uPlot.Options = {
      width: el.clientWidth,
      height: 220,
      padding: [12, 8, 0, 0],
      cursor: { y: false, points: { size: 8, width: 2 }, drag: { x: false, y: false } },
      legend: { show: false },
      scales: { x: { time: true }, y: { range: [0, yMax] } },
      axes: [
        {
          stroke: text3, font, grid: { show: false }, ticks: { stroke: axis, width: 1, size: 4 },
          values: (_u, vals) => vals.map((v) => shortDate(locale, v * 1000)),
          space: 60,
        },
        {
          stroke: text3, font, grid: { stroke: grid, width: 1 }, ticks: { show: false }, size: 52,
          values: (_u, vals) => vals.map((v) => num(locale, v)),
        },
      ],
      series: [
        {},
        { label: t('a.chart_used'), stroke: series, width: 2, fill: css('--series-soft'), points: { show: false } },
        { label: t('a.chart_proj'), stroke: series, width: 2, dash: [5, 4], spanGaps: true, points: { show: false } },
        { label: t('a.chart_limit'), stroke: bad, width: 1, points: { show: false } },
      ],
      hooks: {
        setCursor: [
          (u) => {
            const tp = tip.current;
            if (!tp) return;
            const i = u.cursor.idx;
            if (i == null || model.used[i] == null) {
              tp.hidden = true;
              return;
            }
            tp.hidden = false;
            tp.innerHTML = '';
            const b = document.createElement('b');
            b.textContent = shortDate(locale, model.xs[i] * 1000);
            tp.append(b);
            const row = (k: string, v: string) => {
              const r = document.createElement('div');
              r.className = 'row';
              const a = document.createElement('span');
              a.textContent = k;
              const c = document.createElement('span');
              c.textContent = v;
              r.append(a, c);
              tp.append(r);
            };
            row(t('a.chart_day'), num(locale, model.daily[i] ?? 0, 1));
            row(t('a.chart_total'), num(locale, model.used[i]));
            if (budget.limit) row(t('a.chart_limit'), num(locale, budget.limit));
            const left = u.valToPos(model.xs[i], 'x');
            const w = tp.offsetWidth;
            const x = left + u.over.offsetLeft;
            tp.style.left = `${x + 12 + w > el.clientWidth ? x - w - 12 : x + 12}px`;
            tp.style.top = '8px';
          },
        ],
      },
    };
    const u = new uPlot(opts, [model.xs, model.used, model.proj, model.lim] as uPlot.AlignedData, el);
    const ro = new ResizeObserver(() => u.setSize({ width: el.clientWidth, height: 220 }));
    ro.observe(el);
    const hide = () => tip.current && (tip.current.hidden = true);
    el.addEventListener('mouseleave', hide);
    return () => {
      ro.disconnect();
      el.removeEventListener('mouseleave', hide);
      u.destroy();
    };
  }, [model, resolved, locale, budget.limit, budget.projected_end, t]);

  if (!model?.hasData) return <p className="empty-inline">{t('a.chart_empty')}</p>;

  return (
    <div>
      <div className="legend" style={{ marginBottom: 6 }}>
        <span><i className="line" />{t('a.chart_used')}</span>
        {budget.projected_end != null && <span><i className="proj" />{t('a.chart_proj')}</span>}
        {budget.limit != null && <span><i className="limit" />{t('a.chart_limit')} · {num(locale, budget.limit)}</span>}
      </div>
      <div className="chart" ref={wrap}>
        <div className="chart-tip" ref={tip} hidden />
      </div>
    </div>
  );
}
