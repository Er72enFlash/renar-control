import { useState } from 'react';
import { Link } from 'wouter';
import { useQuery } from '@tanstack/react-query';
import type { ActivityRow, AutomationsResponse, Nudge, PaymentListRow, TaskRow, TodayResponse } from '../../shared/types';
import { quietDays } from '../../shared/followups';
import { istanbulToday } from '../../shared/clients';
import { FollowUpDialog, type FollowUp } from '../components/FollowUpDialog';
import { RemindDialog } from '../components/Payments';
import { daysLate } from '../../shared/payments';
import { money } from '../../shared/quotes';
import { Page } from '../components/Shell';
import { Panel, Status } from '../components/ui';
import { api } from '../lib/api';
import { age, ago, dateTime, num, pct, shortDate, time, when } from '../lib/format';
import { useI18n } from '../i18n';
import { activityText } from '../lib/activity';
import { daysUntil, isoToMs } from '../lib/clients';

const DAY = 86_400_000;
const TR = 3 * 3_600_000;
const endOfDay = (t: number) => Math.floor((t + TR) / DAY) * DAY + DAY - TR;

export default function Today() {
  const { t, locale, lang } = useI18n();
  const auto = useQuery({ queryKey: ['automations'], queryFn: () => api.get<AutomationsResponse>('/automations') });
  const today = useQuery({ queryKey: ['today'], queryFn: () => api.get<TodayResponse>('/today') });
  const tasks = useQuery({ queryKey: ['tasks', 'open'], queryFn: () => api.get<TaskRow[]>('/tasks') });
  const activity = useQuery({ queryKey: ['activity', 'feed'], queryFn: () => api.get<ActivityRow[]>('/activity?limit=25') });
  const labels = { today: t('c.today'), yesterday: t('c.yesterday') };
  const now = Date.now();
  const eod = endOfDay(now);

  const d = today.data;
  const failed = (auto.data?.errors ?? []).filter((r) => r.started_at > now - DAY);
  const due = (tasks.data ?? []).filter((x) => x.due_at != null && x.due_at <= eod);
  const callsToday = (d?.calls ?? []).filter((c) => c.call_at! <= eod);
  const later = (d?.calls ?? []).filter((c) => c.call_at! > eod);
  const b = auto.data?.budget;
  const ratio = b?.limit && b.used != null ? b.used / b.limit : null;
  const loading = auto.isLoading || tasks.isLoading || today.isLoading;
  const siteDown = d?.site && !d.site.ok ? d.site.down : [];
  // Post day: the 2-day rhythm says today (or earlier) and nothing is ready. 0 = today, negative = late.
  const postDueN = d?.content && !d.content.planned ? daysUntil(d.content.next) : null;
  const postDue = postDueN != null && postDueN <= 0 ? postDueN : null;
  const needsN = (postDue != null ? 1 : 0) + siteDown.length + failed.length + due.length + (d ? d.waiting.length + d.payments.length + d.mail.length + d.nudges.length + callsToday.length + d.followups.length + d.projects_due.length : 0);
  const reply = d?.first_reply_hours;
  const [fu, setFu] = useState<FollowUp | null>(null);
  const [pay, setPay] = useState<PaymentListRow | null>(null);

  return (
    <Page title={t('t.title')}>
      <Panel flush>
        <dl className="stats" style={{ ['--cols' as string]: 6 }} aria-label={t('t.health')}>
          <div className="stat">
            <dt>{t('t.leads_week')}</dt>
            <dd className="num">{d ? num(locale, d.leads_7d) : '—'}</dd>
            {d && <div className="note">{t('t.leads_note', { demo: d.demo_7d, prev: d.leads_prev_7d })}</div>}
          </div>
          <div className="stat">
            <dt>{t('t.first_reply')}</dt>
            <dd className="num">{reply == null ? <span className="faint">—</span> : reply < 1 ? t('t.minutes', { n: Math.max(1, Math.round(reply * 60)) }) : t('t.hours', { n: num(locale, reply, 1) })}</dd>
            {d && <div className="note">{d.replied_n ? t('t.reply_note', { n: d.replied_n }) : t('t.reply_none')}</div>}
          </div>
          <div className="stat">
            <dt>{t('t.make_ops')}</dt>
            <dd className="num">
              {ratio == null ? <Status tone="idle">{t('t.not_connected')}</Status> : <>{num(locale, b!.used)}<small>/ {num(locale, b!.limit)}</small></>}
            </dd>
            {ratio != null && (
              <div className="note">
                <Status tone={ratio >= 1 ? 'bad' : ratio >= 0.8 ? 'warn' : 'ok'}>{pct(locale, ratio)}</Status>
              </div>
            )}
          </div>
          <div className="stat">
            <dt><Link href="/clients" className="plain">{t('t.projects')}</Link></dt>
            <dd className="num">{d ? num(locale, d.projects_open) : '—'}</dd>
            {d && <div className="note">{d.projects_due.length ? <Status tone={d.projects_due.some((p) => daysUntil(p.due_date!) < 0) ? 'bad' : 'warn'}>{t('t.projects_note', { n: d.projects_due.length })}</Status> : t('t.projects_none_due')}</div>}
          </div>
          <div className="stat">
            <dt><Link href="/website" className="plain">{t('t.site')}</Link></dt>
            <dd>{!d ? '—' : !d.site ? <Status tone="idle">{t('t.site_never')}</Status> : d.site.ok ? <Status tone="ok">{t('t.site_up')}</Status> : <Status tone="bad">{t('t.site_down')}</Status>}</dd>
            {d?.site?.uptime_7d != null && <div className="note">{t('t.site_note', { p: pct(locale, Math.floor(d.site.uptime_7d * 1000) / 1000) })}</div>}
          </div>
          <div className="stat">
            <dt><Link href="/website" className="plain">{t('t.visitors')}</Link></dt>
            <dd className="num">{!d ? '—' : d.visitors ? num(locale, d.visitors.last_7d) : <Status tone="idle">{t('t.not_connected')}</Status>}</dd>
            {d?.visitors?.prev_7d != null && <div className="note">{t('t.visitors_note', { n: num(locale, d.visitors.prev_7d) })}</div>}
          </div>
        </dl>
      </Panel>

      <div className="grid-main-side">
        <div style={{ display: 'grid', gap: 20, minWidth: 0 }}>
          <Panel title={t('t.needs_you')} sub={needsN ? String(needsN) : undefined} flush>
            {loading ? (
              <p className="empty-inline">{t('c.loading')}</p>
            ) : needsN === 0 ? (
              <p className="empty-inline">{t('t.all_clear')}</p>
            ) : (
              <div className="list">
                {siteDown.map((u) => (
                  <Link key={u} href="/website" className="list-item">
                    <Status tone="bad">{t('t.site_down_row')}</Status>
                    <span className="grow title">{u.replace(/^https:\/\//, '')}</span>
                  </Link>
                ))}
                {callsToday.map((c) => (
                  <Link key={`c${c.id}`} href={`/leads/${c.id}`} className="list-item">
                    <Status tone="ok">{t('t.call_today')}</Status>
                    <span className="grow title">{c.name}</span>
                    <span className="meta">{time(locale, c.call_at!)}</span>
                  </Link>
                ))}
                {d?.nudges.filter((n) => n.kind === 'quote_expiring').map((n) => <NudgeRow key={n.key} n={n} now={now} onOpen={() => setFu({ type: 'nudge', n })} />)}
                {d?.payments.map((p) => {
                  const late = daysLate(p.due_date, istanbulToday(now));
                  return (
                    <div key={`pay${p.id}`} className="list-item">
                      <Status tone={late ? 'bad' : 'warn'}>{late ? t('t.pay_late') : t('t.pay_today')}</Status>
                      <Link href={`/clients/${p.client_id}`} className="grow">
                        <span className="title">{p.client_name}</span> <span className="sub">{p.label} · {money(p.amount, p.currency, lang)}</span>
                      </Link>
                      <span className="meta">{late ? t('pay.late_n', { n: late }) : ''}</span>
                      <button className="btn btn-sm" onClick={() => setPay(p)}>{t('pay.remind')}</button>
                    </div>
                  );
                })}
                {d?.mail.map((m) => (
                  <Link key={`m${m.id}`} href={`/inbox/${m.id}`} className="list-item">
                    <Status tone={now - m.received_at > 86_400_000 ? 'bad' : 'warn'}>{t('t.mail')}</Status>
                    <span className="grow ellipsis">
                      <span className="title">{m.from_name || m.from_email}</span> <span className="sub">{m.subject ?? m.snippet ?? ''}</span>
                    </span>
                    <span className="meta">{age(locale, m.received_at, now)}</span>
                  </Link>
                ))}
                {d?.waiting.map((l) => (
                  <div key={`w${l.id}`} className="list-item">
                    <Status tone={now - l.created_at > 4 * 3_600_000 ? 'bad' : 'warn'}>{t('t.waiting')}</Status>
                    <Link href={`/leads/${l.id}`} className="grow">
                      <span className="title">{l.name}</span>{' '}
                      <span className="sub">{l.source === 'demo' ? t(l.demo === 'dental' ? 'ld.demo.dental' : 'ld.demo.realestate') : l.sector ?? ''}</span>
                    </Link>
                    <span className="meta">{age(locale, l.created_at, now)}</span>
                    <button className="btn btn-sm" onClick={() => setFu({ type: 'waiting', lead: l })}>{t('fu.reply')}</button>
                  </div>
                ))}
                {d?.nudges.filter((n) => n.kind !== 'quote_expiring').map((n) => <NudgeRow key={n.key} n={n} now={now} onOpen={() => setFu({ type: 'nudge', n })} />)}
                {d?.followups.map((l) => (
                  <Link key={`f${l.id}`} href={`/leads/${l.id}`} className="list-item">
                    <Status tone={l.next_step_at! < now ? 'bad' : 'warn'}>{l.next_step_at! < now ? t('ld.overdue') : t('t.followup')}</Status>
                    <span className="grow">
                      <span className="title">{l.name}</span> <span className="sub">{l.next_step}</span>
                    </span>
                    <span className="meta">{shortDate(locale, l.next_step_at!)}</span>
                  </Link>
                ))}
                {postDue != null && (
                  <Link href="/content" className="list-item">
                    <Status tone={postDue < 0 ? 'bad' : 'warn'}>{postDue < 0 ? t('t.post_late') : t('t.post_day')}</Status>
                    <span className="grow title">{t('t.post_text')}</span>
                    <span className="meta">{d?.content?.last_at ? ago(locale, d.content.last_at) : ''}</span>
                  </Link>
                )}
                {d?.projects_due.map((p) => {
                  const late = daysUntil(p.due_date!) < 0;
                  return (
                    <Link key={`p${p.id}`} href={`/projects/${p.id}`} className="list-item">
                      <Status tone={late ? 'bad' : 'warn'}>{late ? t('t.project_late') : t('t.project_due')}</Status>
                      <span className="grow">
                        <span className="title">{p.client_name}</span> <span className="sub">{p.name}</span>
                      </span>
                      <span className="meta">{shortDate(locale, isoToMs(p.due_date!))}</span>
                    </Link>
                  );
                })}
                {failed.map((r) => (
                  <Link key={r.id} href={`/automations/${r.scenario_id}`} className="list-item">
                    <Status tone="bad">{t('t.failed_run')}</Status>
                    <span className="grow">
                      <span className="title">{r.scenario_name}</span> <span className="sub">{r.error_name}</span>
                    </span>
                    <span className="meta">{ago(locale, r.started_at)}</span>
                  </Link>
                ))}
                {due.map((x) => {
                  const href = x.entity_type === 'lead' ? `/leads/${x.entity_id}` : x.entity_type === 'scenario' ? `/automations/${x.entity_id}` : x.entity_type === 'client' ? `/clients/${x.entity_id}` : x.entity_type === 'project' ? `/projects/${x.entity_id}` : null;
                  const inner = (
                    <>
                      <Status tone={x.due_at! < now ? 'bad' : 'warn'}>{x.due_at! < now ? t('nt.overdue') : t('t.task_due')}</Status>
                      <span className="grow title">{x.title}</span>
                      <span className="meta">{shortDate(locale, x.due_at!)}</span>
                    </>
                  );
                  return href ? <Link key={x.id} href={href} className="list-item">{inner}</Link> : <div key={x.id} className="list-item">{inner}</div>;
                })}
              </div>
            )}
          </Panel>

          <Panel title={t('t.calls')} flush>
            {later.length ? (
              <div className="list">
                {later.map((c) => (
                  <Link key={c.id} href={`/leads/${c.id}`} className="list-item">
                    <span className="grow title">{c.name}</span>
                    <span className="meta">{dateTime(locale, c.call_at!)}</span>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="empty-inline">{t('t.no_calls')}</p>
            )}
          </Panel>
        </div>

        <Panel title={t('t.activity')} flush>
          {activity.data?.length ? (
            <div className="feed">
              {activity.data.map((a) => (
                <div key={a.id} className="feed-item">
                  <time>{when(locale, a.at, labels)}</time>
                  {a.entity_id && (a.entity_type === 'lead' || a.entity_type === 'client' || a.entity_type === 'project') ? <Link href={`/${a.entity_type === 'lead' ? 'leads' : a.entity_type === 'client' ? 'clients' : 'projects'}/${a.entity_id}`} style={{ color: 'var(--text)' }}>{activityText(a, t, locale)}</Link> : <span>{activityText(a, t, locale)}</span>}
                </div>
              ))}
            </div>
          ) : (
            <p className="empty-inline">{t('t.no_activity')}</p>
          )}
        </Panel>
      </div>
      <FollowUpDialog item={fu} onClose={() => setFu(null)} />
      <RemindDialog p={pay} onClose={() => setPay(null)} />
    </Page>
  );
}

/** A lead or quote to chase, with its reason and a one-click follow-up. */
function NudgeRow({ n, now, onOpen }: { n: Nudge; now: number; onOpen: () => void }) {
  const { t, locale } = useI18n();
  const expiring = n.kind === 'quote_expiring';
  const tomorrow = expiring && !!n.valid_until && n.valid_until > istanbulToday(now);
  const sub = expiring
    ? t(tomorrow ? 't.expiring_tomorrow' : 't.expiring_today', { number: n.quote_number ?? '' })
    : t(n.quote_number ? 't.quiet_quote' : 't.quiet_sub', { n: quietDays(n, now), number: n.quote_number ?? '' });
  return (
    <div className="list-item">
      <Status tone={expiring ? 'bad' : 'warn'}>{expiring ? t('t.expiring') : t('t.quiet')}</Status>
      <Link href={n.lead_id ? `/leads/${n.lead_id}` : `/quotes/${n.quote_id}`} className="grow">
        <span className="title">{n.name}</span> <span className="sub">{sub}</span>
      </Link>
      <span className="meta">{shortDate(locale, n.last_touch)}</span>
      <button className="btn btn-sm" onClick={onOpen}>{t('fu.follow')}</button>
    </div>
  );
}
