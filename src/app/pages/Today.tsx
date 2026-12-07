import { Link } from 'wouter';
import { useQuery } from '@tanstack/react-query';
import type { ActivityRow, AutomationsResponse, TaskRow } from '../../shared/types';
import { Page } from '../components/Shell';
import { Panel, Status } from '../components/ui';
import { api } from '../lib/api';
import { ago, num, pct, shortDate, when } from '../lib/format';
import { useI18n } from '../i18n';

const DAY = 86_400_000;

export default function Today() {
  const { t, locale } = useI18n();
  const auto = useQuery({ queryKey: ['automations'], queryFn: () => api.get<AutomationsResponse>('/automations') });
  const tasks = useQuery({ queryKey: ['tasks', 'open'], queryFn: () => api.get<TaskRow[]>('/tasks') });
  const activity = useQuery({ queryKey: ['activity', 'feed'], queryFn: () => api.get<ActivityRow[]>('/activity?limit=25') });
  const labels = { today: t('c.today'), yesterday: t('c.yesterday') };
  const now = Date.now();

  const failed = (auto.data?.errors ?? []).filter((r) => r.started_at > now - DAY);
  const due = (tasks.data ?? []).filter((x) => x.due_at != null && x.due_at < now + DAY);
  const b = auto.data?.budget;
  const ratio = b?.limit && b.used != null ? b.used / b.limit : null;
  const loading = auto.isLoading || tasks.isLoading;

  return (
    <Page title={t('t.title')}>
      <Panel flush>
        <dl className="stats" style={{ ['--cols' as string]: 5 }} aria-label={t('t.health')}>
          <div className="stat"><dt>{t('t.leads_week')}</dt><dd><Status tone="idle">{t('t.not_connected')}</Status></dd></div>
          <div className="stat"><dt>{t('t.first_reply')}</dt><dd><Status tone="idle">{t('t.not_connected')}</Status></dd></div>
          <div className="stat">
            <dt>{t('t.make_ops')}</dt>
            <dd className="num">
              {ratio == null ? (
                <Status tone="idle">{t('t.not_connected')}</Status>
              ) : (
                <>
                  {num(locale, b!.used)}<small>/ {num(locale, b!.limit)}</small>
                </>
              )}
            </dd>
            {ratio != null && (
              <div className="note">
                <Status tone={ratio >= 1 ? 'bad' : ratio >= 0.8 ? 'warn' : 'ok'}>{pct(locale, ratio)}</Status>
              </div>
            )}
          </div>
          <div className="stat"><dt>{t('t.site')}</dt><dd><Status tone="idle">{t('t.not_connected')}</Status></dd></div>
          <div className="stat"><dt>{t('t.visitors')}</dt><dd><Status tone="idle">{t('t.not_connected')}</Status></dd></div>
        </dl>
      </Panel>

      <div className="grid-main-side">
        <Panel title={t('t.needs_you')} flush>
          {loading ? (
            <p className="empty-inline">{t('c.loading')}</p>
          ) : failed.length + due.length === 0 ? (
            <p className="empty-inline">{t('t.all_clear')}</p>
          ) : (
            <div className="list">
              {failed.map((r) => (
                <Link key={r.id} href={`/automations/${r.scenario_id}`} className="list-item">
                  <Status tone="bad">{t('t.failed_run')}</Status>
                  <span className="grow">
                    <span className="title">{r.scenario_name}</span>{' '}
                    <span className="sub">{r.error_name}</span>
                  </span>
                  <span className="meta">{ago(locale, r.started_at)}</span>
                </Link>
              ))}
              {due.map((x) => (
                <div key={x.id} className="list-item">
                  <Status tone={x.due_at! < now ? 'bad' : 'warn'}>{x.due_at! < now ? t('nt.overdue') : t('t.task_due')}</Status>
                  <span className="grow title">{x.title}</span>
                  <span className="meta">{shortDate(locale, x.due_at!)}</span>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title={t('t.activity')} flush>
          {activity.data?.length ? (
            <div className="feed">
              {activity.data.map((a) => (
                <div key={a.id} className="feed-item">
                  <time>{when(locale, a.at, labels)}</time>
                  <span>{a.summary}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="empty-inline">{t('t.no_activity')}</p>
          )}
        </Panel>
      </div>
    </Page>
  );
}
