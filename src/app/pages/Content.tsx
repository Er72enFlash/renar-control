import { useEffect, useMemo, useState } from 'react';
import { Link } from 'wouter';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Plus, RefreshCw } from 'lucide-react';
import { POST_FORMATS, POST_STAGES, QA_CHECKS, type ContentResponse, type IgMedia, type PostRow, type PostStage } from '../../shared/types';
import { addDays, istanbulToday } from '../../shared/clients';
import { Page } from '../components/Shell';
import { Confirm, Empty, LoadError, Modal, Panel, SkeletonRows, Status, useToast } from '../components/ui';
import { isTyping } from '../components/DataTable';
import { api } from '../lib/api';
import { ago, dateTime, num, shortDate } from '../lib/format';
import { daysUntil, isoToMs } from '../lib/clients';
import { usePhone } from '../lib/useMedia';
import { useI18n, type Key } from '../i18n';

const LANES: PostStage[] = ['idea', 'script', 'designed', 'qa_passed', 'scheduled'];
const stageKey = (s: PostStage) => `co.stage.${s}` as Key;
const formatKey = (f: PostRow['format']) => `co.format.${f}` as Key;
const RHYTHM = 2; // one post every 2 days

export default function Content() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const phone = usePhone();
  const q = useQuery({ queryKey: ['content'], queryFn: () => api.get<ContentResponse>('/content') });
  const [editing, setEditing] = useState<PostRow | null>(null);
  const [creating, setCreating] = useState<{ date: string | null } | null>(null);
  const onErr = (e: unknown) => toast('bad', (e as Error).message);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'n') {
        e.preventDefault();
        setCreating({ date: null });
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const refresh = useMutation({
    mutationFn: () => api.post('/content/instagram/refresh'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['content'] }),
    onError: onErr,
  });
  const move = useMutation({
    mutationFn: (v: { id: string; stage: PostStage }) => api.patch(`/content/posts/${v.id}`, { stage: v.stage }),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ['content'] });
      const prev = qc.getQueryData<ContentResponse>(['content']);
      qc.setQueryData<ContentResponse>(['content'], (d) => d && { ...d, posts: d.posts.map((p) => (p.id === v.id ? { ...p, stage: v.stage } : p)) });
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(['content'], ctx.prev);
      onErr(e);
    },
    onSuccess: (_r, v) => toast('ok', t('co.moved', { stage: t(stageKey(v.stage)) })),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['content'] });
      qc.invalidateQueries({ queryKey: ['today'] });
    },
  });

  const d = q.data;
  const posts = d?.posts ?? [];
  const ig = d?.instagram;
  const media = ig?.data?.media ?? [];
  const today = istanbulToday();

  // Posting rhythm: last post (ours or on Instagram) + 2 days.
  const lastAt = Math.max(0, ...posts.filter((p) => p.stage === 'posted' && p.posted_at).map((p) => p.posted_at!), ...media.map((m) => m.at)) || null;
  const nextDate = lastAt ? addDays(istanbulToday(lastAt), RHYTHM) : today;
  const ready = posts.filter((p) => p.stage === 'qa_passed' || p.stage === 'scheduled');
  const reach = media.slice(0, 10).map((m) => m.reach).filter((x): x is number => x != null);
  const avgReach = reach.length ? reach.reduce((a, b) => a + b, 0) / reach.length : null;
  const hist = ig?.data?.followers_history ?? [];
  const weekAgo = hist.find((h) => h.date >= addDays(today, -7));
  const followDelta = ig?.data?.followers != null && weekAgo && weekAgo.date < today ? ig.data.followers - weekAgo.n : null;

  const actions = (
    <>
      {ig?.state !== 'not_connected' && (
        <button className="btn btn-ghost" onClick={() => refresh.mutate()} aria-busy={refresh.isPending} title={t('co.refresh_ig')}>
          <RefreshCw aria-hidden /><span className="desktop-only">{t('co.refresh_ig')}</span>
        </button>
      )}
      <button className="btn btn-primary" onClick={() => setCreating({ date: null })} title={`${t('co.new')} (N)`}><Plus aria-hidden /><span className="desktop-only">{t('co.new')}</span></button>
    </>
  );

  if (q.isError) return <Page title={t('nav.content')} actions={actions}><LoadError error={q.error} onRetry={() => q.refetch()} /></Page>;
  if (!d) return <Page title={t('nav.content')} actions={actions}><Panel flush><SkeletonRows rows={6} cols={4} /></Panel></Page>;

  const late = daysUntil(nextDate);
  return (
    <Page title={t('nav.content')} actions={actions}>
      <Panel flush>
        <dl className="stats" style={{ ['--cols' as string]: 4 }}>
          <div className="stat">
            <dt>{t('co.last_post')}</dt>
            <dd>{lastAt ? ago(locale, lastAt) : <span className="faint">—</span>}</dd>
            <div className="note">
              {late < 0 ? <Status tone="bad">{t('co.late', { n: -late })}</Status> : late === 0 ? <Status tone="warn">{t('co.due_today')}</Status> : t('co.next_on', { date: shortDate(locale, isoToMs(nextDate)) })}
            </div>
          </div>
          <div className="stat">
            <dt>{t('co.ready')}</dt>
            <dd className="num">{ready.length}</dd>
            <div className="note">{ready.length ? t('co.ready_note', { days: ready.length * RHYTHM }) : <Status tone="warn">{t('co.ready_none')}</Status>}</div>
          </div>
          <div className="stat">
            <dt>{t('co.followers')}</dt>
            <dd className="num">{ig?.data?.followers != null ? num(locale, ig.data.followers) : <Status tone="idle">{t('t.not_connected')}</Status>}</dd>
            {followDelta != null && <div className="note">{t('co.followers_note', { n: `${followDelta >= 0 ? '+' : ''}${num(locale, followDelta)}` })}</div>}
          </div>
          <div className="stat">
            <dt>{t('co.avg_reach')}</dt>
            <dd className="num">{avgReach != null ? num(locale, Math.round(avgReach)) : <span className="faint">—</span>}</dd>
            <div className="note">{avgReach != null ? t('co.avg_reach_note', { n: reach.length }) : ig?.state === 'ok' ? t('co.no_insights') : null}</div>
          </div>
        </dl>
      </Panel>

      <Calendar posts={posts} media={media} nextDate={nextDate} days={phone ? 8 : 14} onNew={(date) => setCreating({ date })} onOpen={setEditing} />

      <div className="board" aria-label={t('co.pipeline')}>
        {LANES.map((s) => (
          <Lane key={s} stage={s} posts={posts.filter((p) => p.stage === s)} onMove={(id, to) => move.mutate({ id, stage: to })} onOpen={setEditing} onNew={s === 'idea' ? () => setCreating({ date: null }) : undefined} />
        ))}
      </div>

      <div className="grid-main-side wide-side">
        <InstagramPanel feed={d.instagram} best={media} />
        <PostedPanel posts={posts.filter((p) => p.stage === 'posted')} media={media} onOpen={setEditing} />
      </div>

      {creating && <NewPostDialog date={creating.date} onClose={() => setCreating(null)} />}
      {editing && <PostDialog post={posts.find((p) => p.id === editing.id) ?? editing} media={media} onClose={() => setEditing(null)} />}
    </Page>
  );
}

// ---------- calendar: the next 14 days, with the every-2-days slots ----------

function Calendar({ posts, media, nextDate, days, onNew, onOpen }: { posts: PostRow[]; media: IgMedia[]; nextDate: string; days: number; onNew: (date: string) => void; onOpen: (p: PostRow) => void }) {
  const { t, locale } = useI18n();
  const today = istanbulToday();
  const start = today;
  const list = Array.from({ length: days }, (_, i) => addDays(start, i));
  const first = nextDate < today ? today : nextDate;
  const isSlot = (d: string) => d >= first && daysUntil(d, isoToMs(first)) % RHYTHM === 0;
  const fmt = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
  return (
    <Panel title={t('co.calendar')} sub={t('co.calendar_sub')} flush>
      <div className="cal" style={{ ['--days' as string]: days }}>
        {list.map((day) => {
          const planned = posts.filter((p) => p.planned_date === day && p.stage !== 'posted');
          const done = [...posts.filter((p) => p.stage === 'posted' && p.posted_at && istanbulToday(p.posted_at) === day).map((p) => p.title), ...media.filter((m) => istanbulToday(m.at) === day).map((m) => (m.caption ?? '').split('\n')[0] || t('co.ig_post'))];
          const slot = isSlot(day);
          return (
            <div key={day} className={`cal-day${day === today ? ' today' : ''}`}>
              <div className="cal-date">{fmt.format(isoToMs(day))}</div>
              {done.map((x, i) => <div key={`d${i}`} className="cal-item posted" title={x}><Status tone="ok">{t('co.stage.posted')}</Status><span className="ellipsis">{x}</span></div>)}
              {planned.map((p) => (
                <button key={p.id} className="cal-item" onClick={() => onOpen(p)} title={p.title}>
                  <Status tone={p.stage === 'scheduled' || p.stage === 'qa_passed' ? 'ok' : day <= addDays(today, 1) ? 'bad' : 'warn'}>{t(stageKey(p.stage))}</Status>
                  <span className="ellipsis">{p.title}</span>
                </button>
              ))}
              {slot && !planned.length && !done.length && (
                <button className="cal-slot" onClick={() => onNew(day)} aria-label={t('co.plan_for', { date: fmt.format(isoToMs(day)) })}>
                  <Plus aria-hidden />{t('co.free_slot')}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

// ---------- pipeline lanes (drag a card to move it) ----------

function Lane({ stage, posts, onMove, onOpen, onNew }: { stage: PostStage; posts: PostRow[]; onMove: (id: string, to: PostStage) => void; onOpen: (p: PostRow) => void; onNew?: () => void }) {
  const { t, locale } = useI18n();
  const [over, setOver] = useState(false);
  const sorted = [...posts].sort((a, b) => (a.planned_date ?? '9') .localeCompare(b.planned_date ?? '9') || b.created_at - a.created_at);
  return (
    <section
      className="lane"
      aria-label={t(stageKey(stage))}
      data-over={over}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const id = e.dataTransfer.getData('text/plain');
        if (id && !posts.some((p) => p.id === id)) onMove(id, stage);
      }}
    >
      <header className="lane-head">
        {t(stageKey(stage))}
        <span className="n num">{posts.length}</span>
      </header>
      <div className="lane-body">
        {sorted.map((p) => {
          const qaN = p.qa ? Object.keys(p.qa).length : 0;
          return (
            <a
              key={p.id}
              href="#"
              className="lcard"
              draggable
              onClick={(e) => {
                e.preventDefault();
                onOpen(p);
              }}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', p.id);
              }}
            >
              <span className="name">{p.title}</span>
              <span className="foot">
                <span>{t(formatKey(p.format))}{stage === 'designed' || stage === 'qa_passed' ? ` · QA ${qaN}/${QA_CHECKS.length}` : ''}</span>
                {p.planned_date ? <PlannedWord p={p} /> : <span>{shortDate(locale, p.created_at)}</span>}
              </span>
            </a>
          );
        })}
        {onNew ? (
          <button className="lane-empty lane-add" onClick={onNew}><Plus aria-hidden />{t('co.new_idea')}</button>
        ) : (
          !posts.length && <div className="lane-empty">—</div>
        )}
      </div>
    </section>
  );
}

function PlannedWord({ p }: { p: PostRow }) {
  const { t, locale } = useI18n();
  if (!p.planned_date) return null;
  const n = daysUntil(p.planned_date);
  const ready = p.stage === 'qa_passed' || p.stage === 'scheduled';
  const date = shortDate(locale, isoToMs(p.planned_date));
  if (n < 0) return <Status tone="bad">{t('co.missed', { date })}</Status>;
  if (n <= 1 && !ready) return <Status tone="warn">{date}</Status>;
  return <span>{date}</span>;
}

// ---------- Instagram ----------

function InstagramPanel({ feed, best }: { feed: ContentResponse['instagram']; best: IgMedia[] }) {
  const { t, locale } = useI18n();
  const top = useMemo(() => best.filter((m) => m.reach != null).sort((a, b) => b.reach! - a.reach!)[0]?.id, [best]);
  return (
    <Panel title="Instagram" sub={feed.data ? `@${feed.data.username}` : undefined} actions={feed.fetched_at ? <span className="hint">{t('w.updated', { ago: ago(locale, feed.fetched_at) })}</span> : undefined} flush>
      {feed.state === 'not_connected' ? (
        <Empty title={t('co.ig_off_title')} body={t('co.ig_off_body')} actions={<Link href="/settings" className="btn">{t('c.go_settings')}</Link>} />
      ) : feed.state === 'error' && !feed.data ? (
        <div className="banner bad" style={{ margin: 14 }}><span className="grow">{t('co.ig_error', { msg: feed.error ?? '' })}</span></div>
      ) : !feed.data?.media.length ? (
        <p className="empty-inline">{t('co.ig_no_posts')}</p>
      ) : (
        <>
          {feed.state === 'error' && <div className="banner bad" style={{ margin: 14 }}><span className="grow">{t('co.ig_error', { msg: feed.error ?? '' })}</span></div>}
          <div className="table-wrap">
            <table className="dt">
              <thead>
                <tr>
                  <th>{t('co.col.post')}</th>
                  <th className="r">{t('co.col.reach')}</th>
                  <th className="r hide-sm">{t('co.col.likes')}</th>
                  <th className="r hide-sm">{t('co.col.comments')}</th>
                  <th className="r">{t('co.col.saves')}</th>
                  <th className="r hide-sm">{t('co.col.shares')}</th>
                </tr>
              </thead>
              <tbody>
                {feed.data.media.map((m) => (
                  <tr key={m.id}>
                    <td className="ig-cell">
                      <a href={m.permalink} target="_blank" rel="noreferrer noopener" className="plain cell-2" title={m.caption ?? ''}>
                        <span className="ellipsis">{(m.caption ?? '').split('\n')[0] || t('co.ig_post')}</span>
                        <span className="sub">{shortDate(locale, m.at)} · {m.product === 'REELS' ? 'Reel' : m.type === 'CAROUSEL_ALBUM' ? t('co.format.carousel') : t('co.format.single')}{m.id === top ? ` · ${t('co.best')}` : ''}</span>
                      </a>
                    </td>
                    <td className="r num">{m.reach != null ? num(locale, m.reach) : '—'}</td>
                    <td className="r num hide-sm">{m.likes != null ? num(locale, m.likes) : '—'}</td>
                    <td className="r num hide-sm">{m.comments != null ? num(locale, m.comments) : '—'}</td>
                    <td className="r num">{m.saved != null ? num(locale, m.saved) : '—'}</td>
                    <td className="r num hide-sm">{m.shares != null ? num(locale, m.shares) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  );
}

function PostedPanel({ posts, media, onOpen }: { posts: PostRow[]; media: IgMedia[]; onOpen: (p: PostRow) => void }) {
  const { t, locale } = useI18n();
  const sorted = [...posts].sort((a, b) => (b.posted_at ?? 0) - (a.posted_at ?? 0)).slice(0, 12);
  return (
    <Panel title={t('co.posted')} sub={posts.length ? String(posts.length) : undefined} flush>
      {sorted.length ? (
        <div className="list">
          {sorted.map((p) => {
            const m = p.instagram_url ? media.find((x) => sameUrl(x.permalink, p.instagram_url!)) : undefined;
            const r = m?.reach ?? p.results?.reach ?? null;
            return (
              <button key={p.id} className="list-item" onClick={() => onOpen(p)}>
                <span className="grow">
                  <span className="title">{p.title}</span> <span className="sub">{t(formatKey(p.format))}</span>
                </span>
                {r != null && <span className="meta num">{t('co.reach_n', { n: num(locale, r) })}</span>}
                <span className="meta">{p.posted_at ? shortDate(locale, p.posted_at) : ''}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="empty-inline">{t('co.posted_none')}</p>
      )}
    </Panel>
  );
}

const sameUrl = (a: string, b: string) => a.replace(/\/+$/, '').replace('://www.', '://') === b.replace(/\/+$/, '').replace(/\?.*$/, '').replace('://www.', '://');

// ---------- dialogs ----------

function NewPostDialog({ date, onClose }: { date: string | null; onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const create = useMutation({
    mutationFn: (b: unknown) => api.post('/content/posts', b),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['content'] });
      qc.invalidateQueries({ queryKey: ['today'] });
      toast('ok', t('co.created'));
      onClose();
    },
    onError: (e) => toast('bad', (e as Error).message),
  });
  return (
    <Modal open onClose={onClose} labelId="np-title">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = Object.fromEntries([...new FormData(e.currentTarget).entries()].map(([k, v]) => [k, String(v).trim()]));
          create.mutate({ title: f.title, format: f.format, stage: f.stage, planned_date: f.planned_date || null });
        }}
      >
        <div className="dlg-body">
          <h2 id="np-title">{t('co.new')}</h2>
          <div className="form-grid">
            <div className="field full">
              <label htmlFor="np-t">{t('co.f.title')}</label>
              <input id="np-t" name="title" className="input" required maxLength={200} autoFocus autoComplete="off" placeholder={t('co.f.title_ph')} />
            </div>
            <div className="field">
              <label htmlFor="np-f">{t('co.f.format')}</label>
              <select id="np-f" name="format" className="select" defaultValue="carousel">
                {POST_FORMATS.map((f) => <option key={f} value={f}>{t(formatKey(f))}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="np-s">{t('co.f.stage')}</label>
              <select id="np-s" name="stage" className="select" defaultValue="idea">
                {POST_STAGES.filter((s) => s !== 'posted').map((s) => <option key={s} value={s}>{t(stageKey(s))}</option>)}
              </select>
            </div>
            <div className="field full">
              <label htmlFor="np-d">{t('co.f.planned')}</label>
              <input id="np-d" name="planned_date" type="date" className="input" defaultValue={date ?? ''} />
            </div>
          </div>
        </div>
        <div className="dlg-foot">
          <button type="button" className="btn" onClick={onClose}>{t('c.cancel')}</button>
          <button className="btn btn-primary" aria-busy={create.isPending}>{t('c.add')}</button>
        </div>
      </form>
    </Modal>
  );
}

function PostDialog({ post: p, media, onClose }: { post: PostRow; media: IgMedia[]; onClose: () => void }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({
    title: p.title, format: p.format, stage: p.stage, planned_date: p.planned_date ?? '', caption_tr: p.caption_tr ?? '', caption_en: p.caption_en ?? '', instagram_url: p.instagram_url ?? '',
  });
  const [qa, setQa] = useState<Partial<Record<string, number>>>(p.qa ?? {});
  const [res, setRes] = useState<Record<string, string>>(Object.fromEntries(Object.entries(p.results ?? {}).map(([k, v]) => [k, v == null ? '' : String(v)])));
  const [del, setDel] = useState(false);
  const m = f.instagram_url ? media.find((x) => sameUrl(x.permalink, f.instagram_url)) : undefined;
  const qaDone = QA_CHECKS.filter((k) => qa[k]).length;
  const done = () => {
    qc.invalidateQueries({ queryKey: ['content'] });
    qc.invalidateQueries({ queryKey: ['today'] });
  };
  const save = useMutation({
    mutationFn: (b: unknown) => api.patch(`/content/posts/${p.id}`, b),
    onSuccess: () => {
      done();
      toast('ok', t('c.saved'));
      onClose();
    },
    onError: (e) => toast('bad', (e as Error).message),
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/content/posts/${p.id}`),
    onSuccess: () => {
      done();
      toast('ok', t('co.deleted'));
      onClose();
    },
    onError: (e) => toast('bad', (e as Error).message),
  });
  const n = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : null);
  const hasRes = Object.values(res).some((v) => v);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((v) => ({ ...v, [k]: e.target.value }));

  return (
    <>
      <Modal open onClose={onClose} labelId="pd-title" wide>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({
              ...f,
              planned_date: f.planned_date || null,
              qa: Object.keys(qa).length ? qa : null,
              results: hasRes ? { reach: n(res.reach), likes: n(res.likes), comments: n(res.comments), saves: n(res.saves), shares: n(res.shares), follows: n(res.follows) } : null,
            });
          }}
        >
          <div className="dlg-body dlg-scroll">
            <h2 id="pd-title">{p.title}</h2>
            <div className="form-grid">
              <div className="field full">
                <label htmlFor="pd-t">{t('co.f.title')}</label>
                <input id="pd-t" className="input" value={f.title} onChange={set('title')} required maxLength={200} />
              </div>
              <div className="field">
                <label htmlFor="pd-s">{t('co.f.stage')}</label>
                <select id="pd-s" className="select" value={f.stage} onChange={set('stage')}>
                  {POST_STAGES.map((s) => <option key={s} value={s}>{t(stageKey(s))}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="pd-f">{t('co.f.format')}</label>
                <select id="pd-f" className="select" value={f.format} onChange={set('format')}>
                  {POST_FORMATS.map((x) => <option key={x} value={x}>{t(formatKey(x))}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="pd-d">{t('co.f.planned')}</label>
                <input id="pd-d" type="date" className="input" value={f.planned_date} onChange={set('planned_date')} />
              </div>
              <div className="field">
                <label htmlFor="pd-u">{t('co.f.url')}</label>
                <input id="pd-u" type="url" className="input" value={f.instagram_url} onChange={set('instagram_url')} placeholder="https://www.instagram.com/p/…" maxLength={300} />
              </div>
              <div className="field full">
                <label htmlFor="pd-ctr">{t('co.f.caption_tr')} <span className="faint num">{f.caption_tr.length}/2200</span></label>
                <textarea id="pd-ctr" className="textarea" value={f.caption_tr} onChange={set('caption_tr')} maxLength={2200} style={{ minHeight: 80 }} />
              </div>
              <div className="field full">
                <label htmlFor="pd-cen">{t('co.f.caption_en')} <span className="faint num">{f.caption_en.length}/2200</span></label>
                <textarea id="pd-cen" className="textarea" value={f.caption_en} onChange={set('caption_en')} maxLength={2200} style={{ minHeight: 80 }} />
              </div>
            </div>

            <fieldset className="qa">
              <legend>{t('co.qa')} <span className="faint num">{qaDone}/{QA_CHECKS.length}</span></legend>
              {QA_CHECKS.map((k) => (
                <label key={k} className="check">
                  <input type="checkbox" checked={!!qa[k]} onChange={(e) => setQa((v) => { const x = { ...v }; if (e.target.checked) x[k] = Date.now(); else delete x[k]; return x; })} />
                  {t(`co.qa.${k}` as Key)}
                </label>
              ))}
              {qaDone === QA_CHECKS.length && f.stage !== 'qa_passed' && f.stage !== 'scheduled' && f.stage !== 'posted' && (
                <button type="button" className="btn btn-sm" onClick={() => setF((v) => ({ ...v, stage: 'qa_passed' }))}>{t('co.mark_qa')}</button>
              )}
            </fieldset>

            {(f.stage === 'posted' || p.stage === 'posted') && (
              m ? (
                <div className="banner ok">
                  <span className="grow">{t('co.ig_matched', { reach: num(locale, m.reach ?? 0), saves: num(locale, m.saved ?? 0), shares: num(locale, m.shares ?? 0) })}</span>
                  <a className="btn btn-sm" href={m.permalink} target="_blank" rel="noreferrer noopener"><ExternalLink aria-hidden />Instagram</a>
                </div>
              ) : (
                <fieldset className="qa">
                  <legend>{t('co.results')}</legend>
                  <p className="hint full">{t('co.results_hint')}</p>
                  <div className="form-grid three">
                    {(['reach', 'likes', 'comments', 'saves', 'shares', 'follows'] as const).map((k) => (
                      <div key={k} className="field">
                        <label htmlFor={`pr-${k}`}>{t(`co.r.${k}` as Key)}</label>
                        <input id={`pr-${k}`} className="input num" inputMode="numeric" pattern="\d*" value={res[k] ?? ''} onChange={(e) => setRes((v) => ({ ...v, [k]: e.target.value }))} />
                      </div>
                    ))}
                  </div>
                </fieldset>
              )
            )}
            <p className="hint">{t('co.created_on', { date: dateTime(locale, p.created_at) })}{p.posted_at ? ` · ${t('co.posted_on', { date: dateTime(locale, p.posted_at) })}` : ''}</p>
          </div>
          <div className="dlg-foot">
            <button type="button" className="btn btn-ghost btn-danger" style={{ marginRight: 'auto' }} onClick={() => setDel(true)}>{t('c.delete')}</button>
            <button type="button" className="btn" onClick={onClose}>{t('c.cancel')}</button>
            <button className="btn btn-primary" aria-busy={save.isPending}>{t('c.save')}</button>
          </div>
        </form>
      </Modal>
      <Confirm open={del} danger title={t('co.delete_title', { name: p.title })} body={t('co.delete_body')} confirmLabel={t('c.delete')} busy={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setDel(false)} />
    </>
  );
}
