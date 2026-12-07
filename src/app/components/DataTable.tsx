import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';

export interface Column<T> {
  key: string;
  header: ReactNode;
  label?: string; // plain label for phone card view
  cell: (row: T) => ReactNode;
  sort?: (row: T) => number | string | null;
  align?: 'r';
  tdClass?: (row: T) => string | undefined;
  hideSm?: boolean;
  hideMd?: boolean; // hidden below 1500px
  card?: 'title' | 'corner'; // phone card layout: full-width title, or pinned top-right
}

type SortState = { key: string; dir: 'asc' | 'desc' } | null;

export function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || !!el.closest('dialog[open], [cmdk-root]'));
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  onOpen,
  defaultSort = null,
  label,
  keyboard = false,
  cards = true,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (r: T) => string;
  onOpen?: (r: T) => void;
  defaultSort?: SortState;
  label: string;
  keyboard?: boolean; // j/k + Enter for the page's main table
  cards?: boolean;    // stack rows on phones
}) {
  const [sort, setSort] = useState<SortState>(defaultSort);
  const [active, setActive] = useState(-1);
  const bodyRef = useRef<HTMLTableSectionElement>(null);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col?.sort) return rows;
    const get = col.sort;
    const m = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = get(a), y = get(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1; // empty values always last
      if (y == null) return -1;
      return (x < y ? -1 : x > y ? 1 : 0) * m;
    });
  }, [rows, columns, sort]);

  useEffect(() => {
    if (!keyboard) return;
    const on = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'j' || e.key === 'k') {
        e.preventDefault();
        setActive((i) => {
          const n = e.key === 'j' ? Math.min(sorted.length - 1, i + 1) : Math.max(0, i - 1);
          bodyRef.current?.children[n]?.scrollIntoView({ block: 'nearest' });
          return n;
        });
      } else if (e.key === 'Enter' && active >= 0 && onOpen && sorted[active]) {
        e.preventDefault();
        onOpen(sorted[active]);
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [keyboard, sorted, active, onOpen]);

  const toggle = (key: string) =>
    setSort((s) => (s?.key === key ? (s.dir === 'desc' ? { key, dir: 'asc' } : null) : { key, dir: 'desc' }));

  return (
    <div className="table-wrap">
      <table className={`dt${cards ? ' dt-cards' : ''}`} aria-label={label}>
        <thead>
          <tr>
            {columns.map((c) => {
              const dir = sort?.key === c.key ? sort.dir : null;
              return (
                <th
                  key={c.key}
                  scope="col"
                  className={[c.align, c.hideMd ? 'hide-md' : undefined].filter(Boolean).join(' ') || undefined}
                  aria-sort={c.sort ? (dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none') : undefined}
                >
                  {c.sort ? (
                    <button onClick={() => toggle(c.key)}>
                      {c.header}
                      {dir === 'asc' ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody ref={bodyRef}>
          {sorted.map((r, i) => (
            <tr
              key={rowKey(r)}
              className={onOpen ? 'clickable' : undefined}
              data-active={i === active || undefined}
              onClick={onOpen ? () => onOpen(r) : undefined}
            >
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={[c.align, c.tdClass?.(r), c.hideSm ? 'hide-sm' : undefined, c.hideMd ? 'hide-md' : undefined, c.card ? `card-${c.card}` : undefined].filter(Boolean).join(' ') || undefined}
                  data-label={c.card ? undefined : c.label}
                >
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
