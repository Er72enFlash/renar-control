import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useI18n } from '../i18n';
import { useToast } from '../components/ui';

export function useSyncMake() {
  const qc = useQueryClient();
  const toast = useToast();
  const { t } = useI18n();
  return useMutation({
    mutationFn: () => api.post<{ ok: boolean; error?: string; skipped?: boolean }>('/automations/sync'),
    onSuccess: (r) => {
      if (r.error === 'not_connected') return;
      if (r.ok) toast('ok', t('a.sync_done'));
      else toast('bad', t('a.sync_failed', { msg: r.error ?? '' }));
    },
    onError: (e) => toast('bad', t('a.sync_failed', { msg: (e as Error).message })),
    onSettled: () => qc.invalidateQueries(),
  });
}
