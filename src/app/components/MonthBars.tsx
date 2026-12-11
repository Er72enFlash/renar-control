// Twelve monthly bars, one series. The chosen month is the accent bar with its value written above it;
// the others are quiet grey. Hover or focus shows the value; click picks that month.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface MonthBar { month: string; value: number }

const H = 168;
const TOP = 18;   // room for the value label
const BOTTOM = 22; // month labels
const LEFT = 0;

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const inner = () => { const cs = getComputedStyle(el); return el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); };
    setW(inner());
    const ro = new ResizeObserver(() => setW(inner()));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Bar with 4 px rounded top, square on the baseline. */
function barPath(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export function MonthBars({ data, selected, onSelect, format, monthLabel, monthLong, label }: {
  data: MonthBar[];
  selected: string;
  onSelect: (month: string) => void;
  format: (n: number) => string;
  monthLabel: (month: string) => string;
  monthLong: (month: string) => string;
  label: string;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => setHover(null), [data]);
  const max = Math.max(...data.map((d) => d.value), 0);
  const plotH = H - TOP - BOTTOM;
  const slot = data.length ? (width - LEFT) / data.length : 0;
  const bw = Math.max(4, Math.min(22, slot - 8));
  const y = (v: number) => TOP + plotH - (max ? (v / max) * plotH : 0);
  const tipI = hover;

  return (
    <div className="bars" ref={ref}>
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label={label}>
          <line className="grid" x1={0} x2={width} y1={TOP} y2={TOP} />
          <line className="grid" x1={0} x2={width} y1={TOP + plotH / 2} y2={TOP + plotH / 2} />
          {data.map((d, i) => {
            const cx = LEFT + slot * i + slot / 2;
            const top = y(d.value);
            const h = TOP + plotH - top;
            const sel = d.month === selected;
            return (
              <g key={d.month}>
                <rect
                  className="hit"
                  x={LEFT + slot * i}
                  y={0}
                  width={slot}
                  height={H}
                  tabIndex={0}
                  role="button"
                  aria-label={`${monthLong(d.month)}: ${format(d.value)}`}
                  aria-pressed={sel}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  onClick={() => onSelect(d.month)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(d.month); } }}
                />
                {d.value > 0 && <path className={`bar${sel ? ' sel' : ''}`} d={barPath(cx - bw / 2, top, bw, Math.max(h, 1))} />}
                {sel && d.value > 0 && <text className="val" x={i === data.length - 1 ? cx + bw / 2 : i === 0 ? cx - bw / 2 : cx} y={top - 5} textAnchor={i === data.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'}>{format(d.value)}</text>}
                <text className="tick" x={cx} y={H - 6} textAnchor="middle" style={sel ? { fill: 'var(--text)', fontWeight: 600 } : undefined}>{monthLabel(d.month)}</text>
              </g>
            );
          })}
          <line className="base" x1={0} x2={width} y1={TOP + plotH + 0.5} y2={TOP + plotH + 0.5} />
        </svg>
      )}
      {tipI != null && data[tipI] && (
        <div className="bars-tip" style={{ left: 14 + Math.min(Math.max(slot * tipI + slot / 2, 56), width - 56), top: 14 + Math.max(y(data[tipI].value) - 8, 40) }}>
          <b>{monthLong(data[tipI].month)}</b>
          {format(data[tipI].value)}
        </div>
      )}
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <tbody>{data.map((d) => <tr key={d.month}><th scope="row">{monthLong(d.month)}</th><td>{format(d.value)}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}
