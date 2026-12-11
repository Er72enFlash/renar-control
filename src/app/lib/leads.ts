// Labels and small helpers for leads in the app.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { LeadRow } from '../../shared/types';
import type { Stage } from '../../shared/leads';
import type { Key } from '../i18n';
import { api } from './api';

export const stageKey = (s: Stage) => `ld.stage.${s}` as Key;
export const sourceKey = (s: LeadRow['source']) => `ld.source.${s}` as Key;
export const interestKey = (s: LeadRow['interest']) => `ld.interest.${s}` as Key;

/** Square → line → circle: how far along the lead is. */
export function stageStep(s: Stage): 0 | 1 | 2 | 3 {
  return s === 'new' ? 0 : s === 'contacted' ? 1 : s === 'call' ? 2 : s === 'lost' ? 0 : 3;
}

/** Short "what is this lead" line: sector · interest, or which demo they tried. */
export function leadSummary(l: Pick<LeadRow, 'source' | 'demo' | 'sector' | 'interest' | 'company'>, t: (k: Key) => string) {
  if (l.source === 'demo') return l.demo === 'dental' || l.demo === 'realestate' ? t(`ld.demo.${l.demo}` as Key) : t('ld.source.demo');
  return [l.sector ?? l.company, l.interest !== 'unknown' ? t(interestKey(l.interest)) : null].filter(Boolean).join(' · ');
}

// <input type="datetime-local"> works in local wall time; the app always means İstanbul (UTC+3).
const TR = 3 * 3_600_000;
export const toLocalInput = (ms: number | null) => (ms == null ? '' : new Date(ms + TR).toISOString().slice(0, 16));
export const fromLocalInput = (v: string) => (v ? Date.parse(`${v}:00+03:00`) : null);

export function usePatchLead(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<LeadRow>) => api.patch(`/leads/${id}`, patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({ queryKey: ['lead', id] });
      qc.invalidateQueries({ queryKey: ['activity'] });
      qc.invalidateQueries({ queryKey: ['today'] });
    },
  });
}

/** wa.me wants digits only, with the country code. Turkish numbers often start with 0. */
export function whatsappUrl(phone: string | null, text?: string) {
  if (!phone) return null;
  let d = phone.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0') && d.length === 11) d = `90${d.slice(1)}`;
  else if (d.length === 10 && d.startsWith('5')) d = `90${d}`;
  return d.length >= 10 ? `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ''}` : null;
}
