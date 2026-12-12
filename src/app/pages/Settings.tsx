import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ActivityRow, AlertRule, AutomationsResponse, Connection, MeResponse, SettingsResponse } from '../../shared/types';
import { Page } from '../components/Shell';
import { LoadError, Panel, SkeletonRows, Status, Switch, useToast } from '../components/ui';
import { DataTable, type Column } from '../components/DataTable';
import { api } from '../lib/api';
import { ago, num, pct, when } from '../lib/format';
import { useI18n, type Key } from '../i18n';
import { activityText } from '../lib/activity';
import { TemplatesPanel } from '../components/TemplatesPanel';

const SECRET_FOR: Record<string, string> = {
  make: 'MAKE_API_TOKEN',
  telegram: 'TELEGRAM_BOT_TOKEN',
  make_webhook: 'WEBHOOK_SECRET',
  calcom: 'CALCOM_WEBHOOK_SECRET',
  cf_analytics: 'CF_API_TOKEN',
  github: 'GITHUB_TOKEN',
  instagram: 'INSTAGRAM_TOKEN',
};
const ORDER = ['make', 'email', 'inbox', 'make_webhook', 'calcom', 'cf_analytics', 'github', 'instagram'];

export default function Settings() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api.get<SettingsResponse>('/settings') });
  const me = useQuery({ queryKey: ['me'], queryFn: () => api.get<MeResponse>('/me'), staleTime: Infinity });
  const auto = useQuery({ queryKey: ['automations'], queryFn: () => api.get<AutomationsResponse>('/automations') });
  const activity = useQuery({ queryKey: ['activity', 'all'], queryFn: () => api.get<ActivityRow[]>('/activity?limit=40') });
  const [limit, setLimit] = useState('');
  const labels = { today: t('c.today'), yesterday: t('c.yesterday') };
  const refresh = () => qc.invalidateQueries();
  const onErr = (e: unknown) => toast('bad', (e as Error).message);

  const rule = useMutation({ mutationFn: (v: { id: string; enabled?: boolean; threshold?: number }) => api.patch(`/settings/rules/${v.id}`, v), onSuccess: refresh, onError: onErr });
  const saveLimit = useMutation({
    mutationFn: (v: number | null) => api.put('/settings/make-limit', { limit: v }),
    onSuccess: () => { setLimit(''); toast('ok', t('c.saved')); refresh(); },
    onError: onErr,
  });
  const find = useMutation({
    mutationFn: () => api.post<{ found: boolean; chat_title?: string }>('/settings/telegram/find'),
    onSuccess: (r) => { if (r.found) toast('ok', t('st.telegram_chat', { name: r.chat_title ?? '' })); else toast('bad', t('st.telegram_none')); refresh(); },
    onError: onErr,
  });
  const test = useMutation({ mutationFn: () => api.post('/settings/telegram/test'), onSuccess: () => toast('ok', t('st.telegram_sent')), onError: onErr });

  const [emailTo, setEmailTo] = useState<string | null>(null);
  const saveEmail = useMutation({
    mutationFn: (to: string) => api.put<{ to: string }>('/settings/email', { to }),
    onSuccess: (r) => { setEmailTo(null); toast('ok', t('st.email_saved', { to: r.to })); refresh(); },
    onError: onErr,
  });
  const testEmail = useMutation({
    mutationFn: () => api.post<{ to: string }>('/settings/email/test'),
    onSuccess: (r) => { toast('ok', t('st.email_sent', { to: r.to })); refresh(); },
    onError: (e) => { onErr(e); refresh(); },
  });
  const digest = useMutation({ mutationFn: (v: { enabled?: boolean; lang?: 'tr' | 'en' }) => api.put('/settings/digest', v), onSuccess: refresh, onError: onErr });
  const sendDigest = useMutation({
    mutationFn: () => api.post<{ to: string }>('/settings/digest/send'),
    onSuccess: (r) => { toast('ok', t('st.digest_sent', { to: r.to })); refresh(); },
    onError: (e) => { onErr(e); refresh(); },
  });

  const d = q.data;
  const order = d?.secrets.TELEGRAM_BOT_TOKEN ? [...ORDER.slice(0, 2), 'telegram', ...ORDER.slice(2)] : ORDER;
  const conns = d ? order.map((id) => d.connections.find((c) => c.id === id) ?? ({ id, status: 'not_connected', last_sync_at: null, last_ok_at: null, last_error: null, meta: null } as Connection)) : [];

  const connCols: Column<Connection>[] = [
    { key: 'svc', header: t('st.col.service'), cell: (c) => <span className="primary">{t(`st.conn.${c.id}` as Key)}</span> },
    {
      key: 'status',
      header: t('st.col.status'),
      label: t('st.col.status'),
      cell: (c) =>
        c.status === 'ok' ? <Status tone="ok">{t('s.connected')}</Status> : c.status === 'error' ? <span title={c.last_error ?? ''}><Status tone="bad">{t('s.conn_error')}</Status></span> : <Status tone="idle">{t('s.not_connected')}</Status>,
    },
    { key: 'sync', header: t('st.col.last_sync'), label: t('st.col.last_sync'), cell: (c) => (c.last_sync_at ? <span title={when(locale, c.last_sync_at, labels)}>{ago(locale, c.last_sync_at)}</span> : <span className="faint">—</span>) },
    {
      key: 'needs',
      header: t('st.col.needs'),
      label: t('st.col.needs'),
      cell: (c) => {
        if (c.id === 'email') return <span className="muted">{t('st.need.email')}</span>;
        if (c.id === 'inbox') return <span className="muted">{t('st.need.inbox')}</span>;
        const set = d?.secrets[SECRET_FOR[c.id]];
        return (
          <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="mono">{SECRET_FOR[c.id]}</span>
            {set ? <span className="pill ok">{t('st.secret_set')}</span> : <span className="pill">{t('st.secret_missing')}</span>}
          </span>
        );
      },
    },
  ];

  const ruleLabel = (r: AlertRule) =>
    r.id === 'ops_80' ? t('st.rule.ops_80', { pct: Math.round((r.threshold ?? 0.8) * 100) }) : r.id === 'lead_waiting' ? t('st.rule.lead_waiting', { h: r.threshold ?? 4 }) : t(`st.rule.${r.id}` as Key);
  const budget = auto.data?.budget;
  const tgToken = d?.secrets.TELEGRAM_BOT_TOKEN;
  const em = d?.email;
  const emailConn = d?.connections.find((c) => c.id === 'email');
  const emailValue = emailTo ?? em?.to ?? '';
  const emailDirty = emailTo != null && emailTo.trim().toLowerCase() !== (em?.to ?? '');

  return (
    <Page title={t('st.title')}>
      {q.isError && <LoadError error={q.error} onRetry={() => q.refetch()} />}

      <Panel title={t('st.connections')} flush>
        {d ? <DataTable label={t('st.connections')} rows={conns} columns={connCols} rowKey={(c) => c.id} /> : <SkeletonRows rows={6} cols={4} />}
      </Panel>

      <div className="grid-2">
        <Panel title={t('st.email')} flush>
          <div style={{ display: 'grid', gap: 14, padding: 14 }}>
            {!em ? (
              <p className="muted">…</p>
            ) : !em.binding ? (
              <Status tone="warn">{t('st.email_no_binding')}</Status>
            ) : !em.to ? (
              <p className="muted">{t('st.email_none')}</p>
            ) : emailConn?.status === 'error' ? (
              <Status tone="bad">{t('st.email_error', { error: emailConn.last_error ?? '—' })}</Status>
            ) : emailConn?.status === 'ok' ? (
              <Status tone="ok">{t('st.email_ok', { to: em.to })}</Status>
            ) : (
              <Status tone="idle">{t('st.email_untested', { to: em.to })}</Status>
            )}
            <form
              className="field"
              onSubmit={(e) => {
                e.preventDefault();
                if (emailDirty) saveEmail.mutate(emailValue.trim());
              }}
            >
              <label htmlFor="st-email">{t('st.email_to')}</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input id="st-email" className="input" type="email" required autoComplete="email" value={emailValue} onChange={(e) => setEmailTo(e.target.value)} style={{ flex: '1 1 220px', minWidth: 0 }} />
                <button className="btn" disabled={!emailDirty} aria-busy={saveEmail.isPending}>{t('c.save')}</button>
              </div>
              <span className="hint">{t('st.email_hint')}</span>
            </form>
            <div>
              <button className={`btn ${emailConn?.status === 'ok' ? '' : 'btn-primary'}`} disabled={!em?.to || !em.binding || emailDirty} onClick={() => testEmail.mutate()} aria-busy={testEmail.isPending}>
                {t('st.email_test')}
              </button>
            </div>
          </div>
          <div className="check-row" style={{ borderTop: '1px solid var(--line)' }}>
            <span className="grow">
              <span style={{ display: 'block' }}>{t('st.digest')}</span>
              <span className="hint">{em?.digest_sent_on ? t('st.digest_last', { date: em.digest_sent_on.split('-').reverse().join('.') }) : t('st.digest_never')}</span>
            </span>
            <select className="select" style={{ width: 72, height: 28 }} value={em?.digest.lang ?? 'tr'} onChange={(e) => digest.mutate({ lang: e.target.value as 'tr' | 'en' })} aria-label={t('st.digest_lang')}>
              <option value="tr">TR</option>
              <option value="en">EN</option>
            </select>
            <Switch checked={!!em?.digest.enabled} label={t('st.digest')} onChange={(v) => digest.mutate({ enabled: v })} />
          </div>
          <div className="panel-sect" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <button className="btn" disabled={!em?.to || !em.binding} onClick={() => sendDigest.mutate()} aria-busy={sendDigest.isPending}>{t('st.digest_send')}</button>
            <span className="hint">{t('st.digest_hint')}</span>
          </div>
        </Panel>

        <div style={{ display: 'grid', gap: 20, alignContent: 'start' }}>
        <Panel title={t('st.limit')}>
          <form
            style={{ display: 'grid', gap: 10 }}
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(limit);
              if (n > 0) saveLimit.mutate(Math.round(n));
            }}
          >
            <p className="hint">{t('st.limit_hint', { plan: budget?.plan ?? 'Make', limit: num(locale, budget?.override_limit ? null : budget?.limit) })}</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="input num"
                inputMode="numeric"
                pattern="[0-9]*"
                value={limit}
                onChange={(e) => setLimit(e.target.value.replace(/[^0-9]/g, ''))}
                placeholder={budget?.limit ? String(budget.limit) : '10000'}
                aria-label={t('st.limit')}
                style={{ maxWidth: 160 }}
              />
              <button className="btn" disabled={!limit} aria-busy={saveLimit.isPending}>{t('c.save')}</button>
              {budget?.override_limit != null && (
                <button type="button" className="btn btn-ghost" onClick={() => saveLimit.mutate(null)}>{t('st.limit_reset')}</button>
              )}
            </div>
          </form>
        </Panel>
        {tgToken && (
          <Panel title={t('st.telegram')}>
            <div style={{ display: 'grid', gap: 12 }}>
              {d?.telegram.chat_id ? (
                <Status tone="ok">{t('st.telegram_chat', { name: d.telegram.chat_title ?? '' })}</Status>
              ) : (
                <p className="muted">{tgToken ? t('st.telegram_steps') : t('st.telegram_no_token')}</p>
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className={`btn ${d?.telegram.chat_id ? '' : 'btn-primary'}`} disabled={!tgToken} onClick={() => find.mutate()} aria-busy={find.isPending}>
                  {t('st.telegram_find')}
                </button>
                <button className="btn" disabled={!d?.telegram.chat_id} onClick={() => test.mutate()} aria-busy={test.isPending}>
                  {t('st.telegram_test')}
                </button>
              </div>
            </div>
          </Panel>
        )}
        </div>
      </div>

      <TemplatesPanel />

      <div className="grid-2">
        <Panel title={t('st.rules')} flush>
          {d?.rules.map((r) => (
            <div key={r.id} className="check-row">
              <span className="grow">{ruleLabel(r)}</span>
              {r.id === 'ops_80' && (
                <select className="select" style={{ width: 84, height: 28 }} value={String(r.threshold ?? 0.8)} onChange={(e) => rule.mutate({ id: r.id, threshold: Number(e.target.value) })} aria-label={ruleLabel(r)}>
                  {[0.7, 0.8, 0.9].map((v) => <option key={v} value={v}>{pct(locale, v)}</option>)}
                </select>
              )}
              {r.id === 'lead_waiting' && (
                <select className="select" style={{ width: 84, height: 28 }} value={String(r.threshold ?? 4)} onChange={(e) => rule.mutate({ id: r.id, threshold: Number(e.target.value) })} aria-label={ruleLabel(r)}>
                  {[2, 4, 8].map((v) => <option key={v} value={v}>{t('st.hours_n', { n: v })}</option>)}
                </select>
              )}
              <Switch checked={!!r.enabled} label={ruleLabel(r)} onChange={(v) => rule.mutate({ id: r.id, enabled: v })} />
            </div>
          ))}
        </Panel>

        <Panel title={t('st.alert_log')} flush>
          {d?.alerts.length ? (
            <div className="feed">
              {d.alerts.map((a) => (
                <div key={a.id} className="feed-item">
                  <time>{when(locale, a.fired_at, labels)}</time>
                  <span>
                    {a.message.replace(/<[^>]+>/g, '').split('\n')[0]}{' '}
                    {a.delivered ? <span className="pill ok">{t('st.delivered')}</span> : <span className="pill warn" title={a.deliver_error ?? ''}>{t('st.not_delivered')}</span>}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="empty-inline">{t('st.alert_log_none')}</p>
          )}
        </Panel>
      </div>

      <div className="grid-2">
        <Panel title={t('st.activity')} flush>
          {activity.data?.length ? (
            <div className="feed">
              {activity.data.map((a) => (
                <div key={a.id} className="feed-item">
                  <time>{when(locale, a.at, labels)}</time>
                  <span>{activityText(a, t, locale)}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="empty-inline">{t('t.no_activity')}</p>
          )}
        </Panel>
        <Panel title={t('st.access')}>
          <p className="muted">{me.data ? (me.data.dev ? t('st.dev_mode') : t('st.signed_in', { email: me.data.email })) : '…'}</p>
        </Panel>
      </div>
    </Page>
  );
}
