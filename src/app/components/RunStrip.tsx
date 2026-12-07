import type { RunRow } from '../../shared/types';
import { useI18n } from '../i18n';
import { dateTime } from '../lib/format';

const tone = { success: 'ok', warning: 'warn', error: 'bad' } as const;

/**
 * Recent runs as marks, oldest left → newest right.
 * circle = OK, square = warning, tall bar = failed. The shape carries the state, not only the colour.
 */
export function RunStrip({ runs, max = 30, large = false }: { runs: Pick<RunRow, 'id' | 'status' | 'started_at'>[]; max?: number; large?: boolean }) {
  const { t, locale } = useI18n();
  const shown = runs.slice(0, max).reverse();
  if (!shown.length) return <span className="faint">{t('s.no_runs')}</span>;
  const fails = shown.filter((r) => r.status === 'error').length;
  const warns = shown.filter((r) => r.status === 'warning').length;
  const summary = `${shown.length} · ${t('s.error')} ${fails} · ${t('s.warning')} ${warns}`;
  return (
    <div className={`runstrip${large ? ' runstrip-lg' : ''}`} role="img" aria-label={summary}>
      {shown.map((r) => (
        <i key={r.id} className={tone[r.status]} title={`${dateTime(locale, r.started_at)} · ${t(r.status === 'success' ? 's.success' : r.status === 'warning' ? 's.warning' : 's.error')}`} />
      ))}
    </div>
  );
}

export function RunLegend() {
  const { t } = useI18n();
  return (
    <div className="legend" aria-hidden>
      <span><i className="ok" />{t('s.success')}</span>
      <span><i className="warn" />{t('s.warning')}</span>
      <span><i className="bad" />{t('s.error')}</span>
    </div>
  );
}
