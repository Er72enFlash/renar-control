// Inbox: hello@ emails and website form messages in one list, with reply, done and spam
// one key away. The list sits left, the open message right; on a phone the message opens full screen.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Ban, CheckCheck, ChevronLeft, ExternalLink, Info, Paperclip, Reply, RotateCcw, Search, Trash2, UserPlus } from 'lucide-react';
import type { InboxItem, InboxListRow, InboxResponse } from '../../shared/types';
import { gmailLink, guessLang, replySubject, splitQuoted, type InboxView } from '../../shared/inbox';
import { suggestReply } from '../../shared/replies';
import { Page } from '../components/Shell';
import { Confirm, Empty, LoadError, Modal, Panel, SkeletonRows, Status, useToast } from '../components/ui';
import { isTyping } from '../components/DataTable';
import { Composer, type How, type Recipient } from '../components/ReplyBox';
import { api } from '../lib/api';
import { ago, dateTime, when } from '../lib/format';
import { stageKey } from '../lib/leads';
import { usePhone } from '../lib/useMedia';
import { useI18n } from '../i18n';

const VIEWS: InboxView[] = ['open', 'auto', 'done', 'spam'];

function useRefreshInbox() {
  const qc = useQueryClient();
  return (leadId?: string | null) => {
    for (const k of [['inbox'], ['inbox-item'], ['today'], ['activity'], ['leads']]) qc.invalidateQueries({ queryKey: k });
    if (leadId) qc.invalidateQueries({ queryKey: ['lead', leadId] });
  };
}

const sender = (r: Pick<InboxListRow, 'from_name' | 'from_email'>) => r.from_name || r.from_email || '—';
const fmtSize = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Plain text with web links made clickable. Nothing is rendered as HTML. */
function Linkified({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>"')\]]+)/g);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <a key={i} href={p} target="_blank" rel="noreferrer noopener">
            {p}
          </a>
        ) : (
          p
        ),
      )}
    </>
  );
}

export default function Inbox({ id }: { id?: string }) {
  const { t, locale } = useI18n();
  const phone = usePhone();
  const [, navigate] = useLocation();
  const [view, setView] = useState<InboxView>('open');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const labels = { today: t('c.today'), yesterday: t('c.yesterday') };

  useEffect(() => {
    const h = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(h);
  }, [q]);

  const list = useQuery({
    queryKey: ['inbox', view, query],
    queryFn: () => api.get<InboxResponse>(`/inbox?view=${view}${query ? `&q=${encodeURIComponent(query)}` : ''}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  const items = list.data?.items ?? [];
  const d = list.data;

  // Old links used #id; the morning email links to /inbox/<id>.
  useEffect(() => {
    const h = decodeURIComponent(window.location.hash.slice(1));
    if (h) navigate(`/inbox/${h}`, { replace: true });
  }, [navigate]);

  // On a laptop the first message opens by itself, so reading starts with zero clicks.
  useEffect(() => {
    if (!phone && !id && items.length && !list.isPlaceholderData) navigate(`/inbox/${items[0].id}`, { replace: true });
  }, [phone, id, items, list.isPlaceholderData, navigate]);

  const idx = id ? items.findIndex((x) => x.id === id) : -1;
  const open = (x: string) => navigate(`/inbox/${x}`, { replace: !phone });
  /** After done / spam: the next message in the list, else the list. */
  const next = () => {
    const rest = items.filter((x) => x.id !== id);
    const n = rest[Math.min(Math.max(idx, 0), rest.length - 1)];
    if (n && !phone) open(n.id);
    else navigate('/inbox', { replace: true });
  };

  // j / k (or arrows) move, / searches.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (!items.length) return;
      const down = e.key === 'j' || e.key === 'ArrowDown';
      const up = e.key === 'k' || e.key === 'ArrowUp';
      if (!down && !up) return;
      e.preventDefault();
      const i = idx < 0 ? (down ? 0 : items.length - 1) : Math.min(items.length - 1, Math.max(0, idx + (down ? 1 : -1)));
      open(items[i].id);
      document.querySelector(`[data-ib="${items[i].id}"]`)?.scrollIntoView({ block: 'nearest' });
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const showList = !phone || !id;
  const showReader = !!id;

  const listPanel = (
    <div className="ib-list-panel">
      <Panel
        flush
        title={t('ib.list')}
        actions={
          <div className="segw ib-views" role="group" aria-label={t('ib.show')}>
            {VIEWS.map((v) => (
              <button
                key={v}
                aria-pressed={view === v}
                onClick={() => {
                  setView(v);
                  if (!phone) navigate('/inbox', { replace: true });
                }}
              >
                {t(`ib.view.${v}`)}
                {d && (v === 'open' || v === 'auto') && d.counts[v] > 0 && <span className="n num">{d.counts[v]}</span>}
              </button>
            ))}
          </div>
        }
      >
        <div className="ib-search">
          <Search aria-hidden />
          <input
            ref={searchRef}
            className="input"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('ib.search')}
            aria-label={t('ib.search')}
          />
        </div>
        {view === 'auto' && items.length > 0 && <BulkDone ids={items.map((x) => x.id)} />}
        {list.isError && <LoadError error={list.error} onRetry={() => list.refetch()} />}
        {!d ? (
          <SkeletonRows rows={6} cols={1} />
        ) : items.length === 0 ? (
          <p className="empty-inline">{query ? t('ib.no_match') : t(`ib.empty.${view}`)}</p>
        ) : (
          <ul className="ib-list" aria-label={t('ib.list')}>
            {items.map((x) => (
              <li key={x.id}>
                <Link
                  href={`/inbox/${x.id}`}
                  data-ib={x.id}
                  className="ib-row"
                  aria-current={x.id === id ? 'true' : undefined}
                  data-unread={!x.read_at && x.status === 'open'}
                  onClick={(e) => {
                    if (!phone) {
                      e.preventDefault();
                      open(x.id);
                    }
                  }}
                >
                  <span className="ib-top">
                    <span className="ib-from ellipsis">{sender(x)}</span>
                    {!x.read_at && x.status === 'open' && <span className="pill ib-new">{t('ib.new')}</span>}
                    <span className="ib-when" title={dateTime(locale, x.received_at)}>
                      {when(locale, x.received_at, labels)}
                    </span>
                  </span>
                  <span className="ib-subj ellipsis">
                    {x.kind === 'form' && <span className="pill">{t('ib.form')}</span>}
                    {x.has_files ? <Paperclip aria-label={t('ib.has_files')} /> : null}
                    {x.subject ?? (x.kind === 'form' ? t('ib.form_title') : t('ib.no_subject'))}
                  </span>
                  <span className="ib-snip ellipsis">{x.snippet}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {d && <Sources d={d} />}
      </Panel>
    </div>
  );

  return (
    <Page title={t('nav.inbox')} crumbs={phone && id ? [{ href: '/inbox', label: t('nav.inbox') }] : undefined}>
      {d && !d.email_connected && view === 'open' && (!phone || !id) && <SetupHello />}
      <div className="ib-grid" data-reading={showReader}>
        {showList && listPanel}
        {showReader ? (
          <Reader key={id} id={id!} onGone={next} />
        ) : (
          !phone && (
            <Panel>
              <Empty title={t('ib.pick_title')} body={t('ib.pick_body')} />
            </Panel>
          )
        )}
      </div>
    </Page>
  );
}

function Sources({ d }: { d: InboxResponse }) {
  const { t, locale } = useI18n();
  return (
    <div className="ib-sources">
      <span>{t('ib.src.hello')}</span>
      {d.email_connected ? (
        <Status tone="ok">
          {t('s.connected')}
          {d.last_email_at ? ` · ${ago(locale, d.last_email_at)}` : ''}
        </Status>
      ) : (
        <Status tone="idle">{t('s.not_connected')}</Status>
      )}
      <span>{t('ib.src.form')}</span>
      <Status tone="ok">{t('s.connected')}</Status>
      <span>{t('ib.src.instagram')}</span>
      <Status tone="idle">{t('ib.src.instagram_later')}</Status>
    </div>
  );
}

/** The one-time Cloudflare step, shown until the first hello@ email arrives. */
function SetupHello() {
  const { t } = useI18n();
  return (
    <div className="banner ib-setup" role="note">
      <Info aria-hidden />
      <div className="grow">
        <b>{t('ib.setup_title')}</b> <span className="muted">{t('ib.setup_body')}</span>
        <details>
          <summary>{t('ib.setup_how')}</summary>
          <ol>
            <li>{t('ib.setup_1')}</li>
            <li>{t('ib.setup_2')}</li>
            <li>{t('ib.setup_3')}</li>
            <li>{t('ib.setup_4')}</li>
          </ol>
          <p className="hint">{t('ib.setup_note')}</p>
        </details>
      </div>
    </div>
  );
}

function BulkDone({ ids }: { ids: string[] }) {
  const { t } = useI18n();
  const toast = useToast();
  const refresh = useRefreshInbox();
  const m = useMutation({
    mutationFn: () => api.post('/inbox/done', { ids }),
    onSuccess: () => {
      toast('ok', t('ib.bulk_done', { n: ids.length }));
      refresh();
    },
    onError: (e) => toast('bad', (e as Error).message),
  });
  return (
    <div className="ib-bulk">
      <span className="hint">{t('ib.auto_hint')}</span>
      <button className="btn btn-sm" onClick={() => m.mutate()} aria-busy={m.isPending}>
        <CheckCheck aria-hidden />
        {t('ib.all_done')}
      </button>
    </div>
  );
}

// ---------- one message ----------

function Reader({ id, onGone }: { id: string; onGone: () => void }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const refresh = useRefreshInbox();
  const phone = usePhone();
  const q = useQuery({
    queryKey: ['inbox-item', id],
    queryFn: () => api.get<InboxItem>(`/inbox/${id}`),
  });
  const m = q.data;
  const [replyOpen, setReplyOpen] = useState(false);
  const [makeLead, setMakeLead] = useState(false);
  const [del, setDel] = useState(false);
  const replyRef = useRef<HTMLDivElement>(null);
  const qc = useQueryClient();

  // Opening marks it read: refresh the list and the rail count once.
  useEffect(() => {
    if (m) {
      qc.invalidateQueries({ queryKey: ['inbox'] });
      qc.invalidateQueries({ queryKey: ['today'] });
    }
  }, [m?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const status = useMutation({
    mutationFn: (s: 'open' | 'done' | 'spam') => api.post(`/inbox/${id}/status`, { status: s }),
    onSuccess: (_r, s) => {
      toast('ok', t(s === 'done' ? 'ib.done_ok' : s === 'spam' ? 'ib.spam_ok' : 'ib.open_ok'));
      refresh(m?.lead_id);
      if (s !== 'open') onGone();
    },
    onError: (e) => toast('bad', (e as Error).message),
  });
  const replied = useMutation({
    mutationFn: (how: How) => api.post(`/inbox/${id}/replied`, { how }),
    onSuccess: () => {
      toast('ok', t('ib.replied_ok'));
      refresh(m?.lead_id);
      onGone();
    },
    onError: (e) => toast('bad', (e as Error).message),
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/inbox/${id}`),
    onSuccess: () => {
      setDel(false);
      refresh();
      onGone();
    },
    onError: (e) => toast('bad', (e as Error).message),
  });

  // Notifications wait for nobody: their reply box opens only on request.
  const showReply = !!m && ((m.status === 'open' && !m.auto) || replyOpen);
  const focusReply = () => {
    setReplyOpen(true);
    setTimeout(() => {
      replyRef.current?.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth',
      });
      replyRef.current?.querySelector('textarea')?.focus();
    }, 30);
  };

  // r reply, e done, ! spam.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!m || isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'r') {
        e.preventDefault();
        focusReply();
      } else if (e.key === 'e' && m.status !== 'done') {
        e.preventDefault();
        status.mutate('done');
      } else if (e.key === '!' && m.status !== 'spam') {
        e.preventDefault();
        status.mutate('spam');
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const to: Recipient | null = useMemo(() => {
    if (!m) return null;
    const name = m.lead?.name || m.from_name || (m.from_email ?? '').split('@')[0] || '—';
    return {
      name,
      company: m.lead?.company ?? null,
      sector: m.lead?.sector ?? null,
      language: m.lead?.language ?? guessLang(`${m.subject ?? ''}\n${m.body ?? ''}`, m.from_email),
      phone: m.lead?.phone ?? null,
      email: m.from_email ?? m.lead?.email ?? null,
    };
  }, [m]);

  if (q.isError)
    return (
      <Panel>
        <LoadError error={q.error} onRetry={() => q.refetch()} />
      </Panel>
    );
  if (!m || !to)
    return (
      <Panel>
        <SkeletonRows rows={6} cols={1} />
      </Panel>
    );

  const { main, quoted } = splitQuoted(m.body ?? '');
  const gmail = m.kind === 'email' ? gmailLink(m.message_id) : null;
  const title = m.subject ?? (m.kind === 'form' ? t('ib.form_title') : t('ib.no_subject'));
  const suggest = m.kind === 'form' && m.lead ? suggestReply(m.lead) : 'mail';
  const subject = m.kind === 'email' ? replySubject(m.subject, to.language) : undefined;

  const tools = (
    <div className="ib-tools">
      {!showReply && m.status !== 'spam' && (
        <button className="btn btn-sm" onClick={focusReply} title={`${t('ib.reply')} (R)`}>
          <Reply aria-hidden />
          {t('ib.reply')}
        </button>
      )}
      {m.status === 'done' ? (
        <button className="btn btn-sm" onClick={() => status.mutate('open')}>
          <RotateCcw aria-hidden />
          {t('ib.reopen')}
        </button>
      ) : m.status === 'open' ? (
        <button className="btn btn-sm" onClick={() => status.mutate('done')} title={`${t('ib.done')} (E)`} aria-busy={status.isPending}>
          <Archive aria-hidden />
          {t('ib.done')}
        </button>
      ) : null}
      {m.kind === 'email' &&
        (m.status === 'spam' ? (
          <>
            <button className="btn btn-sm" onClick={() => status.mutate('open')}>
              <RotateCcw aria-hidden />
              {t('ib.not_spam')}
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => setDel(true)}>
              <Trash2 aria-hidden />
              {t('c.delete')}
            </button>
          </>
        ) : (
          <button className="btn btn-sm btn-ghost" onClick={() => status.mutate('spam')} title={`${t('ib.spam')} (!)`}>
            <Ban aria-hidden />
            {t('ib.spam')}
          </button>
        ))}
      {gmail && (
        <a className="btn btn-sm btn-ghost" href={gmail} target="_blank" rel="noreferrer noopener">
          <ExternalLink aria-hidden />
          {t('ib.gmail')}
        </a>
      )}
    </div>
  );

  return (
    <div className="ib-reader">
      {phone && (
        <Link href="/inbox" className="ib-back">
          <ChevronLeft aria-hidden />
          {t('ib.back')}
        </Link>
      )}
      <Panel title={<span className="ib-title">{title}</span>} actions={phone ? undefined : tools}>
        <div className="ib-meta">
          <div className="ib-who">
            <b>{sender(m)}</b>
            {m.from_email && m.from_name && <span className="muted"> &lt;{m.from_email}&gt;</span>}
          </div>
          <div className="muted small">
            {dateTime(locale, m.received_at)}
            {m.to_email ? ` · ${t('ib.to', { to: m.to_email })}` : m.kind === 'form' ? ` · ${t('ib.src.form')}` : ''}
          </div>
          <div className="ib-status">
            {m.status === 'done' && <Status tone="ok">{t('ib.state.done')}</Status>}
            {m.status === 'spam' && <Status tone="bad">{t('ib.state.spam')}</Status>}
            {m.status === 'open' && m.auto ? <Status tone="idle">{t('ib.state.auto')}</Status> : null}
          </div>
        </div>
        {phone && tools}
        <Contact m={m} onMakeLead={() => setMakeLead(true)} />
        <div className="ib-body">
          {main ? <Linkified text={main} /> : <span className="faint">{m.body == null || m.body === '' ? t('ib.no_text') : ''}</span>}
        </div>
        {quoted && (
          <details className="ib-quoted">
            <summary>{t('ib.show_quoted')}</summary>
            <div className="ib-body">
              <Linkified text={quoted} />
            </div>
          </details>
        )}
        {m.attachments.length > 0 && (
          <div className="ib-files">
            <span className="hint">{t('ib.files', { n: m.attachments.length })}</span>
            <ul>
              {m.attachments.map((a, i) => (
                <li key={i}>
                  <Paperclip aria-hidden />
                  <span className="ellipsis">{a.name}</span>
                  <span className="faint num">{fmtSize(a.size)}</span>
                </li>
              ))}
            </ul>
            {gmail && (
              <a href={gmail} target="_blank" rel="noreferrer noopener" className="small">
                {t('ib.files_in_gmail')}
              </a>
            )}
          </div>
        )}
      </Panel>

      {showReply && m.status !== 'spam' && (
        <div ref={replyRef}>
          <Panel
            title={t('ib.reply')}
            actions={
              <Link href="/settings#replies" className="btn btn-ghost btn-sm">
                {t('rp.edit_templates')}
              </Link>
            }
          >
            <Composer to={to} suggest={suggest} subject={subject} rows={8} onSent={(how) => replied.mutate(how)} />
            <div className="ib-other">
              <span className="hint">{t('ib.reply_hint')}</span>
              <button className="btn btn-sm btn-ghost" onClick={() => replied.mutate('other')}>
                {t('ib.replied_other')}
              </button>
            </div>
          </Panel>
        </div>
      )}

      {m.thread.length > 0 && (
        <Panel title={t('ib.thread')} sub={String(m.thread.length)} flush>
          <div className="list">
            {m.thread.map((x) => (
              <Link key={x.id} href={`/inbox/${x.id}`} className="list-item">
                <span className="grow ellipsis">
                  <span className="title">{x.subject ?? (x.kind === 'form' ? t('ib.form_title') : t('ib.no_subject'))}</span>{' '}
                  <span className="sub">{x.snippet}</span>
                </span>
                <span className="meta">{ago(locale, x.received_at)}</span>
              </Link>
            ))}
          </div>
        </Panel>
      )}

      <MakeLead open={makeLead} onClose={() => setMakeLead(false)} m={m} lang={to.language} />
      <Confirm
        open={del}
        title={t('ib.delete_title')}
        body={t('ib.delete_body')}
        confirmLabel={t('c.delete')}
        danger
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => setDel(false)}
      />
    </div>
  );
}

/** Who wrote: the lead or client it belongs to, or one click to make a lead. */
function Contact({ m, onMakeLead }: { m: InboxItem; onMakeLead: () => void }) {
  const { t } = useI18n();
  let content: ReactNode;
  if (m.lead) {
    content = (
      <>
        <span className="muted">{t('ib.lead')}</span>
        <Link href={`/leads/${m.lead.id}`}>{m.lead.name}</Link>
        <span className="pill">{t(stageKey(m.lead.stage))}</span>
        {m.client_id && m.client_name && (
          <>
            <span className="muted">· {t('ib.client')}</span>
            <Link href={`/clients/${m.client_id}`}>{m.client_name}</Link>
          </>
        )}
      </>
    );
  } else if (m.client_id && m.client_name) {
    content = (
      <>
        <span className="muted">{t('ib.client')}</span>
        <Link href={`/clients/${m.client_id}`}>{m.client_name}</Link>
      </>
    );
  } else if (m.kind === 'email' && !m.auto && m.status !== 'spam') {
    content = (
      <>
        <span className="muted">{t('ib.unknown')}</span>
        <button className="btn btn-sm" onClick={onMakeLead}>
          <UserPlus aria-hidden />
          {t('ib.make_lead')}
        </button>
      </>
    );
  } else return null;
  return <div className="ib-contact">{content}</div>;
}

function MakeLead({ open, onClose, m, lang }: { open: boolean; onClose: () => void; m: InboxItem; lang: 'tr' | 'en' }) {
  const { t } = useI18n();
  const toast = useToast();
  const refresh = useRefreshInbox();
  const [, navigate] = useLocation();
  const [name, setName] = useState(m.from_name ?? '');
  const [company, setCompany] = useState('');
  const [language, setLanguage] = useState<'tr' | 'en'>(lang);
  const save = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>(`/inbox/${m.id}/lead`, {
        name: name.trim(),
        company: company.trim() || null,
        language,
      }),
    onSuccess: () => {
      onClose();
      refresh();
      toast('ok', t('ib.lead_ok'));
    },
    onError: (e) => toast('bad', (e as Error).message),
  });
  const saveAndOpen = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>(`/inbox/${m.id}/lead`, {
        name: name.trim(),
        company: company.trim() || null,
        language,
      }),
    onSuccess: (r) => {
      onClose();
      refresh();
      navigate(`/leads/${r.id}`);
    },
    onError: (e) => toast('bad', (e as Error).message),
  });
  return (
    <Modal open={open} onClose={onClose} labelId="ib-lead-title">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) save.mutate();
        }}
      >
        <div className="dlg-body">
          <h2 id="ib-lead-title">{t('ib.make_lead')}</h2>
          <p className="muted">{t('ib.make_lead_body', { email: m.from_email ?? '' })}</p>
          <div className="field">
            <label htmlFor="ib-l-name">{t('ld.f.name')}</label>
            <input id="ib-l-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoFocus />
          </div>
          <div className="field">
            <label htmlFor="ib-l-co">{t('ld.f.company')}</label>
            <input id="ib-l-co" className="input" value={company} onChange={(e) => setCompany(e.target.value)} maxLength={120} />
          </div>
          <div className="field">
            <label htmlFor="ib-l-lang">{t('ld.f.language')}</label>
            <select id="ib-l-lang" className="select" value={language} onChange={(e) => setLanguage(e.target.value as 'tr' | 'en')}>
              <option value="tr">{t('ld.lang.tr')}</option>
              <option value="en">{t('ld.lang.en')}</option>
            </select>
          </div>
        </div>
        <div className="dlg-foot">
          <button type="button" className="btn" onClick={onClose}>
            {t('c.cancel')}
          </button>
          <button type="button" className="btn" disabled={!name.trim()} onClick={() => saveAndOpen.mutate()} aria-busy={saveAndOpen.isPending}>
            {t('ib.lead_open')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={!name.trim()} aria-busy={save.isPending}>
            <UserPlus aria-hidden />
            {t('ib.make_lead')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
