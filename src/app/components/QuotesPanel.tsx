// Quotes for one lead or client, plus the "make a quote" action used across pages.
import { Link, useLocation } from 'wouter';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import type { QuoteListRow } from '../../shared/types';
import { money, type QuoteStatus } from '../../shared/quotes';
import type { Package } from '../../shared/clients';
import { api } from '../lib/api';
import { shortDate } from '../lib/format';
import { useI18n, type Key } from '../i18n';
import { Panel, Status, useToast } from './ui';

export const quoteStatusKey = (s: QuoteStatus) => `qt.status.${s}` as Key;

/** Status as a word: accepted green, declined red, sent amber (waiting on them), draft plain. */
export function QuoteStatusWord({ s }: { s: QuoteStatus }) {
  const { t } = useI18n();
  return <Status tone={s === 'accepted' ? 'ok' : s === 'declined' ? 'bad' : s === 'sent' ? 'warn' : 'idle'}>{t(quoteStatusKey(s))}</Status>;
}

export function useNewQuote() {
  const qc = useQueryClient();
  const toast = useToast();
  const { t } = useI18n();
  const [, navigate] = useLocation();
  return useMutation({
    mutationFn: (b: { lead_id?: string; client_id?: string; to_name?: string; package?: Package }) => api.post<{ id: string; number: string }>('/quotes', b),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['quotes'] });
      qc.invalidateQueries({ queryKey: ['activity'] });
      toast('ok', t('qt.created', { number: r.number }));
      navigate(`/quotes/${r.id}`);
    },
    onError: (e) => toast('bad', (e as Error).message),
  });
}

export function QuotesPanel({ leadId, clientId }: { leadId?: string; clientId?: string }) {
  const { t, locale } = useI18n();
  const qs = leadId ? `lead_id=${encodeURIComponent(leadId)}` : `client_id=${encodeURIComponent(clientId ?? '')}`;
  const q = useQuery({ queryKey: ['quotes', qs], queryFn: () => api.get<QuoteListRow[]>(`/quotes?${qs}`) });
  const make = useNewQuote();
  const rows = q.data ?? [];
  return (
    <Panel
      title={t('qt.title')}
      sub={rows.length ? String(rows.length) : undefined}
      flush
      actions={
        <button className="btn btn-sm" onClick={() => make.mutate(leadId ? { lead_id: leadId } : { client_id: clientId })} aria-busy={make.isPending}>
          <Plus aria-hidden />{t('qt.new_short')}
        </button>
      }
    >
      {rows.length ? (
        rows.map((r) => (
          <Link key={r.id} href={`/quotes/${r.id}`} className="list-item">
            <span className="grow">
              <span className="title mono">{r.number}</span>
              <span className="sub" style={{ display: 'block' }}>{money(r.total, r.currency, r.language)} · {shortDate(locale, r.created_at)}</span>
            </span>
            <QuoteStatusWord s={r.status} />
          </Link>
        ))
      ) : (
        <p className="empty-inline">{q.isLoading ? '…' : t('qt.none_here')}</p>
      )}
    </Panel>
  );
}
