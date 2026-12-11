import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Building2, Copy, Eye, Mail, MessageCircle, Pencil, Plus, Printer, Trash2, Wallet, X } from 'lucide-react';
import type { LeadRow, QuoteDetailResponse, QuoteRow } from '../../shared/types';
import { PACKAGES, type Package } from '../../shared/clients';
import { DEFAULT_INTRO, DEFAULT_TERMS, DOC, QUOTE_STATUSES, docDate, money, packageItem, quoteText, quoteTotals, toolItem, vatPct, type ItemKind, type QuoteStatus } from '../../shared/quotes';
import { Page } from '../components/Shell';
import { Confirm, Empty, LoadError, Panel, SkeletonRows, Status, useToast } from '../components/ui';
import { NewClientDialog } from '../components/ClientDialogs';
import { copyText } from '../components/ReplyBox';
import { quoteStatusKey } from '../components/QuotesPanel';
import { PlanDialog, usePayments, type PlanFrom } from '../components/Payments';
import { ApiError, api } from '../lib/api';
import { whatsappUrl } from '../lib/leads';
import { pkgKey } from '../lib/clients';
import { useI18n } from '../i18n';

type L = 'tr' | 'en';
interface Item { key: number; kind: ItemKind; title: string; detail: string; qty: number; unit_price: number }
interface Draft {
  to_name: string; to_company: string; to_email: string; language: L; currency: string;
  intro: string; terms: string; valid_until: string; discount: number; vat_rate: number; items: Item[];
}

let seq = 0;
const toDraft = (d: QuoteDetailResponse): Draft => ({
  to_name: d.quote.to_name, to_company: d.quote.to_company ?? '', to_email: d.quote.to_email ?? '', language: d.quote.language, currency: d.quote.currency,
  intro: d.quote.intro ?? '', terms: d.quote.terms ?? '', valid_until: d.quote.valid_until ?? '', discount: d.quote.discount, vat_rate: d.quote.vat_rate,
  items: d.items.map((i) => ({ key: ++seq, kind: i.kind, title: i.title, detail: i.detail ?? '', qty: i.qty, unit_price: i.unit_price })),
});
const toBody = (d: Draft) => ({
  ...d,
  items: d.items.filter((i) => i.title.trim()).map(({ key: _k, ...i }) => ({ ...i, detail: i.detail.trim() || null })),
});
const same = (a: Draft, b: Draft) => JSON.stringify(toBody(a)) === JSON.stringify(toBody(b));

const VAT = [0, 0.2, 0.1];
const CURRENCIES = ['TRY', 'EUR', 'USD', 'GBP'];

export default function QuoteDetail({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [, navigate] = useLocation();
  const q = useQuery({ queryKey: ['quote', id], queryFn: () => api.get<QuoteDetailResponse>(`/quotes/${id}`) });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [base, setBase] = useState<Draft | null>(null);
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [delOpen, setDelOpen] = useState(false);
  const [convert, setConvert] = useState(false);

  useEffect(() => {
    if (!q.data) return;
    const d = toDraft(q.data);
    setBase(d);
    setDraft((cur) => (cur && base && !same(cur, base) ? cur : d)); // keep unsaved edits across refetches
  }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !!draft && !!base && !same(draft, base);
  const refresh = (leadStage?: string | null) => {
    qc.invalidateQueries({ queryKey: ['quote', id] });
    qc.invalidateQueries({ queryKey: ['quotes'] });
    qc.invalidateQueries({ queryKey: ['activity'] });
    if (leadStage !== undefined) {
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({ queryKey: ['lead'] });
      qc.invalidateQueries({ queryKey: ['today'] });
    }
  };
  const save = useMutation({
    mutationFn: (v: { status?: QuoteStatus; quiet?: boolean }) => api.patch<{ total: number; lead_stage: string | null }>(`/quotes/${id}`, { ...(draft ? toBody(draft) : {}), ...(v.status ? { status: v.status } : {}) }),
    onSuccess: (r, v) => {
      if (draft) setBase(draft);
      refresh(v.status ? r.lead_stage : undefined);
      if (v.status) {
        toast('ok', r.lead_stage ? t('qt.status_lead', { status: t(quoteStatusKey(v.status)), stage: t(`ld.stage.${r.lead_stage}` as 'ld.stage.won') }) : t('qt.status_set', { status: t(quoteStatusKey(v.status)) }));
        if (v.status === 'accepted' && q.data?.lead && !q.data.lead.client_id) setConvert(true);
      } else if (!v.quiet) toast('ok', t('c.saved'));
    },
    onError: (e) => toast('bad', (e as Error).message),
  });
  const del = useMutation({
    mutationFn: () => api.del(`/quotes/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['quotes'] });
      toast('ok', t('qt.deleted'));
      navigate(q.data?.quote.lead_id ? `/leads/${q.data.quote.lead_id}` : '/quotes');
    },
    onError: (e) => toast('bad', (e as Error).message),
  });
  const leadFull = useQuery({
    queryKey: ['lead', q.data?.quote.lead_id],
    queryFn: () => api.get<LeadRow>(`/leads/${q.data!.quote.lead_id}`),
    enabled: !!q.data?.quote.lead_id && convert,
  });
  const pays = usePayments({ quote_id: id });
  const [plan, setPlan] = useState<PlanFrom | null>(null);

  // Ctrl/Cmd+S saves
  const saveRef = useRef(() => {});
  saveRef.current = () => dirty && !save.isPending && save.mutate({});
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
  // Warn before leaving with unsaved edits
  useEffect(() => {
    if (!dirty) return;
    const on = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', on);
    return () => window.removeEventListener('beforeunload', on);
  }, [dirty]);

  const totals = useMemo(() => (draft ? quoteTotals(draft.items, draft.discount, draft.vat_rate) : null), [draft]);
  const crumbs = [{ href: '/quotes', label: t('qt.title') }];

  if (q.isError) {
    const gone = q.error instanceof ApiError && q.error.status === 404;
    return (
      <Page title={t('qt.title')} crumbs={crumbs}>
        {gone ? <Panel><Empty title={t('qt.not_found')} /></Panel> : <LoadError error={q.error} onRetry={() => q.refetch()} />}
      </Page>
    );
  }
  if (!q.data || !draft || !totals) {
    return (
      <Page title="…" crumbs={crumbs}>
        <Panel flush><SkeletonRows rows={6} cols={3} /></Panel>
      </Page>
    );
  }

  const quote = q.data.quote;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const setItem = (key: number, p: Partial<Item>) => set('items', draft.items.map((i) => (i.key === key ? { ...i, ...p } : i)));
  const addItem = (i: Omit<Item, 'key'>) => set('items', [...draft.items, { ...i, key: ++seq }]);
  const move = (idx: number, dir: -1 | 1) => {
    const items = [...draft.items];
    const j = idx + dir;
    if (j < 0 || j >= items.length) return;
    [items[idx], items[j]] = [items[j], items[idx]];
    set('items', items);
  };
  const setLang = (lang: L) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            language: lang,
            intro: d.intro === DEFAULT_INTRO[d.language] ? DEFAULT_INTRO[lang] : d.intro,
            terms: d.terms === DEFAULT_TERMS[d.language] ? DEFAULT_TERMS[lang] : d.terms,
          }
        : d,
    );

  const text = quoteText({ ...draft, number: quote.number, items: draft.items.filter((i) => i.title.trim()) });
  const w = DOC[draft.language];
  const subject = `${w.proposal} ${quote.number} · Renar Studio`;
  const phone = q.data.lead?.phone ?? q.data.client?.phone ?? null;
  const payClient = quote.client_id ?? q.data.lead?.client_id ?? null;
  const wa = whatsappUrl(phone, text);
  const mailto = draft.to_email ? `mailto:${draft.to_email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}` : null;
  const unpriced = draft.items.filter((i) => i.kind === 'work' && i.title.trim() && !i.unit_price).length;
  const sent = () => save.mutate(quote.status === 'draft' ? { status: 'sent' } : { quiet: true });
  const m = (n: number) => money(n, draft.currency, draft.language);

  const actions = (
    <>
      <div className="segw" role="group" aria-label={t('qt.view')}>
        <button aria-pressed={view === 'edit'} onClick={() => setView('edit')} aria-label={t('c.edit')} title={t('c.edit')}><Pencil aria-hidden /><span className="desktop-only">{t('c.edit')}</span></button>
        <button aria-pressed={view === 'preview'} onClick={() => setView('preview')} aria-label={t('qt.preview')} title={t('qt.preview')}><Eye aria-hidden /><span className="desktop-only">{t('qt.preview')}</span></button>
      </div>
      <button className="btn" onClick={() => window.print()} title={t('qt.print_hint')}><Printer aria-hidden /><span className="desktop-only">{t('qt.print')}</span></button>
      <button className={`btn ${dirty ? 'btn-primary' : ''}`} disabled={!dirty} onClick={() => save.mutate({})} aria-busy={save.isPending && !save.variables?.status} title={`${t('c.save')} (Ctrl+S)`}>
        {dirty ? t('c.save') : t('c.saved')}
      </button>
    </>
  );

  return (
    <Page title={`${quote.number} · ${draft.to_name}`} crumbs={crumbs} actions={actions}>
      <div className="stepper" role="group" aria-label={t('qt.col.status')}>
        {QUOTE_STATUSES.map((s) => (
          <button key={s} className={s === 'accepted' ? 'won' : s === 'declined' ? 'lost' : s} aria-pressed={quote.status === s} disabled={save.isPending} onClick={() => s !== quote.status && save.mutate({ status: s })}>
            {t(quoteStatusKey(s))}
          </button>
        ))}
      </div>

      {quote.status === 'accepted' && q.data.lead && !q.data.lead.client_id && (
        <div className="banner ok">
          <Building2 aria-hidden />
          <span className="grow">{t('qt.accepted_banner')}</span>
          <button className="btn btn-sm btn-primary" onClick={() => setConvert(true)}>{t('cl.make_client')}</button>
        </div>
      )}
      {quote.status === 'accepted' && payClient && pays.data && pays.data.length === 0 && (
        <div className="banner ok">
          <Wallet aria-hidden />
          <span className="grow">{t('pay.quote_banner')}</span>
          <button className="btn btn-sm btn-primary" onClick={() => setPlan({ client_id: payClient, quote_id: quote.id, total: quote.total, currency: quote.currency, language: quote.language })}>{t('pay.plan_make')}</button>
        </div>
      )}
      {quote.status === 'accepted' && payClient && !!pays.data?.length && (
        <p className="hint">{t('pay.quote_has', { n: pays.data.length })} <Link href={`/clients/${payClient}`}>{t('pay.see')}</Link></p>
      )}
      {(q.data.lead || q.data.client) && (
        <p className="hint">
          {q.data.lead && <>{t('qt.for_lead')} <Link href={`/leads/${q.data.lead.id}`}>{q.data.lead.name}</Link></>}
          {q.data.lead && q.data.client && ' · '}
          {q.data.client && <>{t('qt.for_client')} <Link href={`/clients/${q.data.client.id}`}>{q.data.client.name}</Link></>}
        </p>
      )}

      {view === 'preview' ? (
        <QuoteDoc draft={draft} quote={quote} totals={totals} />
      ) : (
        <div className="grid-main-side">
          <div style={{ display: 'grid', gap: 20, minWidth: 0 }}>
            <Panel title={t('qt.items')} flush>
              <div className="q-items">
                {draft.items.map((it, idx) => (
                  <div key={it.key} className={`q-item${it.kind === 'tool' ? ' tool' : ''}`}>
                    <div className="q-item-top">
                      <select className="select" value={it.kind} onChange={(e) => setItem(it.key, { kind: e.target.value as ItemKind })} aria-label={t('qt.kind')} style={{ width: 'auto' }}>
                        <option value="work">{t('qt.kind.work')}</option>
                        <option value="tool">{t('qt.kind.tool')}</option>
                      </select>
                      <input className="input" value={it.title} onChange={(e) => setItem(it.key, { title: e.target.value })} placeholder={t('qt.item_title')} aria-label={t('qt.item_title')} maxLength={200} style={{ flex: 1, minWidth: 160 }} />
                      <span className="q-item-tools">
                        <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => move(idx, -1)} disabled={idx === 0} aria-label={t('qt.up')}><ArrowUp aria-hidden /></button>
                        <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => move(idx, 1)} disabled={idx === draft.items.length - 1} aria-label={t('qt.down')}><ArrowDown aria-hidden /></button>
                        <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => set('items', draft.items.filter((x) => x.key !== it.key))} aria-label={t('qt.remove')}><X aria-hidden /></button>
                      </span>
                    </div>
                    <textarea className="textarea" rows={3} value={it.detail} onChange={(e) => setItem(it.key, { detail: e.target.value })} placeholder={t('qt.item_detail')} aria-label={t('qt.item_detail')} maxLength={2000} style={{ minHeight: 64 }} />
                    <div className="q-item-nums">
                      <label>
                        <span>{t('qt.qty')}</span>
                        <input className="input num" type="number" min={0} step="any" inputMode="decimal" value={it.qty} onChange={(e) => setItem(it.key, { qty: Number(e.target.value) || 0 })} style={{ width: 80 }} />
                      </label>
                      <label>
                        <span>{it.kind === 'tool' ? t('qt.price_month') : t('qt.price')} ({draft.currency})</span>
                        <input className="input num" type="number" min={0} step="any" inputMode="decimal" value={it.unit_price || ''} placeholder="0" onChange={(e) => setItem(it.key, { unit_price: Number(e.target.value) || 0 })} style={{ width: 140 }} />
                      </label>
                      <span className="grow" />
                      {it.kind === 'work' && !it.unit_price && it.title.trim() ? <Status tone="warn">{t('qt.no_price')}</Status> : <span className="num q-line-total">{m(it.qty * it.unit_price)}</span>}
                    </div>
                  </div>
                ))}
                {!draft.items.length && <p className="empty-inline">{t('qt.no_items')}</p>}
              </div>
              <div className="panel-sect actions-row">
                <button type="button" className="btn btn-sm" onClick={() => addItem({ kind: 'work', title: '', detail: '', qty: 1, unit_price: 0 })}><Plus aria-hidden />{t('qt.add_line')}</button>
                <select className="select" style={{ width: 'auto', height: 28 }} value="" onChange={(e) => { if (e.target.value) addItem(packageItem(e.target.value as Package, draft.language) as Omit<Item, 'key'>); }} aria-label={t('qt.add_package')}>
                  <option value="">{t('qt.add_package')}</option>
                  {PACKAGES.map((p) => <option key={p} value={p}>{t(pkgKey(p))}</option>)}
                </select>
                <button type="button" className="btn btn-sm" onClick={() => addItem(toolItem(draft.language) as Omit<Item, 'key'>)}><Plus aria-hidden />{t('qt.add_tools')}</button>
              </div>
            </Panel>

            <Panel title={t('qt.texts')}>
              <div style={{ display: 'grid', gap: 12 }}>
                <div className="field">
                  <label htmlFor="q-intro">{t('qt.intro')}</label>
                  <textarea id="q-intro" className="textarea" rows={3} value={draft.intro} onChange={(e) => set('intro', e.target.value)} maxLength={3000} />
                </div>
                <div className="field">
                  <label htmlFor="q-terms">{t('qt.terms')}</label>
                  <textarea id="q-terms" className="textarea" rows={6} value={draft.terms} onChange={(e) => set('terms', e.target.value)} maxLength={5000} />
                  <span className="hint">{t('qt.terms_hint')}</span>
                </div>
              </div>
            </Panel>
          </div>

          <div style={{ display: 'grid', gap: 20, minWidth: 0 }}>
            <Panel title={t('qt.send')}>
              <div style={{ display: 'grid', gap: 10 }}>
                {unpriced > 0 && <Status tone="warn">{t('qt.unpriced', { n: unpriced })}</Status>}
                <div className="actions-row">
                  {mailto && <a className="btn btn-primary" href={mailto} onClick={sent}><Mail aria-hidden />{t('rp.send_email')}</a>}
                  {wa && <a className={`btn ${mailto ? '' : 'btn-primary'}`} href={wa} target="_blank" rel="noreferrer noopener" onClick={sent}><MessageCircle aria-hidden />{t('rp.send_wa')}</a>}
                  <button type="button" className="btn" onClick={async () => { const ok = await copyText(text); toast(ok ? 'ok' : 'bad', t(ok ? 'rp.copied' : 'rp.copy_failed')); }}><Copy aria-hidden />{t('rp.copy')}</button>
                </div>
                <p className="hint">{quote.status === 'draft' ? t('qt.send_hint') : quote.sent_at ? t('qt.sent_on', { date: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(quote.sent_at) }) : ''}</p>
              </div>
            </Panel>

            <Panel title={t('qt.totals')}>
              <div style={{ display: 'grid', gap: 12 }}>
                <dl className="kv q-totals">
                  <dt>{t('qt.subtotal')}</dt><dd className="num">{m(totals.work)}</dd>
                  {totals.discount > 0 && <><dt>{t('qt.discount')}</dt><dd className="num">−{m(totals.discount)}</dd></>}
                  {totals.vat > 0 && <><dt>{t('qt.vat')} {vatPct(draft.vat_rate, draft.language)}</dt><dd className="num">{m(totals.vat)}</dd></>}
                  <dt><b>{t('qt.total')}</b></dt><dd className="num"><b>{m(totals.total)}</b></dd>
                  {totals.tools > 0 && <><dt>{t('qt.tools_total')}</dt><dd className="num muted">{m(totals.tools)} / {t('qt.month')}</dd></>}
                </dl>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="q-disc">{t('qt.discount')} ({draft.currency})</label>
                    <input id="q-disc" className="input num" type="number" min={0} step="any" inputMode="decimal" value={draft.discount || ''} placeholder="0" onChange={(e) => set('discount', Number(e.target.value) || 0)} />
                  </div>
                  <div className="field">
                    <label htmlFor="q-vat">{t('qt.vat')}</label>
                    <select id="q-vat" className="select" value={String(draft.vat_rate)} onChange={(e) => set('vat_rate', Number(e.target.value))}>
                      {VAT.map((v) => <option key={v} value={v}>{v ? vatPct(v, draft.language) : t('qt.no_vat')}</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="q-cur">{t('qt.currency')}</label>
                    <select id="q-cur" className="select" value={draft.currency} onChange={(e) => set('currency', e.target.value)}>
                      {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="q-valid">{t('qt.valid_until')}</label>
                    <input id="q-valid" className="input" type="date" value={draft.valid_until} onChange={(e) => set('valid_until', e.target.value)} />
                  </div>
                </div>
              </div>
            </Panel>

            <Panel title={t('qt.to')}>
              <div style={{ display: 'grid', gap: 10 }}>
                <div className="field">
                  <label htmlFor="q-name">{t('ld.f.name')}</label>
                  <input id="q-name" className="input" value={draft.to_name} onChange={(e) => set('to_name', e.target.value)} maxLength={120} required />
                </div>
                <div className="field">
                  <label htmlFor="q-company">{t('ld.f.company')}</label>
                  <input id="q-company" className="input" value={draft.to_company} onChange={(e) => set('to_company', e.target.value)} maxLength={200} />
                </div>
                <div className="field">
                  <label htmlFor="q-email">{t('ld.f.email')}</label>
                  <input id="q-email" className="input" type="email" value={draft.to_email} onChange={(e) => set('to_email', e.target.value)} maxLength={200} />
                </div>
                <div className="field">
                  <label htmlFor="q-lang">{t('qt.language')}</label>
                  <select id="q-lang" className="select" value={draft.language} onChange={(e) => setLang(e.target.value as L)}>
                    <option value="tr">{t('ld.lang.tr')}</option>
                    <option value="en">{t('ld.lang.en')}</option>
                  </select>
                </div>
              </div>
            </Panel>

            <div>
              <button className="btn btn-ghost btn-danger" onClick={() => setDelOpen(true)}><Trash2 aria-hidden />{t('qt.delete')}</button>
            </div>
          </div>
        </div>
      )}

      {/* Always in the page so Print works from either view; shown on screen only in Preview. */}
      {view === 'edit' && <div className="print-only"><QuoteDoc draft={draft} quote={quote} totals={totals} /></div>}

      <PlanDialog from={plan} onClose={() => setPlan(null)} />
      {convert && leadFull.data && <NewClientDialog open onClose={() => setConvert(false)} lead={leadFull.data} />}
      <Confirm open={delOpen} danger title={t('qt.delete_title', { number: quote.number })} body={t('qt.delete_body')} confirmLabel={t('c.delete')} busy={del.isPending} onConfirm={() => del.mutate()} onClose={() => setDelOpen(false)} />
    </Page>
  );
}

/** The quote as the client sees it: white paper in the quote's own language, also what prints. */
function QuoteDoc({ draft, quote, totals }: { draft: Draft; quote: QuoteRow; totals: ReturnType<typeof quoteTotals> }) {
  const w = DOC[draft.language];
  const m = (n: number) => money(n, draft.currency, draft.language);
  const created = new Date(quote.created_at).toISOString().slice(0, 10);
  const work = draft.items.filter((i) => i.kind === 'work' && i.title.trim());
  const tools = draft.items.filter((i) => i.kind === 'tool' && i.title.trim());
  const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
  return (
    <article className="quote-doc" lang={draft.language}>
      <header className="qd-head">
        <img src="/brand/renar-lockup-light.svg" alt="Renar Studio" width={160} height={30} />
        <div className="qd-meta">
          <h1>{w.proposal}</h1>
          <dl>
            <dt>{w.number}</dt><dd>{quote.number}</dd>
            <dt>{w.date}</dt><dd>{docDate(created, draft.language)}</dd>
            {draft.valid_until && <><dt>{w.valid}</dt><dd>{docDate(draft.valid_until, draft.language)}</dd></>}
          </dl>
        </div>
      </header>

      <section className="qd-to">
        <span className="qd-label">{w.to}</span>
        <strong>{draft.to_name}</strong>
        {draft.to_company && <span>{draft.to_company}</span>}
        {draft.to_email && <span>{draft.to_email}</span>}
      </section>

      {draft.intro && <p className="qd-intro">{draft.intro}</p>}

      <table className="qd-table qd-items">
        <thead>
          <tr><th>{w.item}</th><th className="r">{w.qty}</th><th className="r">{w.unit}</th><th className="r">{w.amount}</th></tr>
        </thead>
        <tbody>
          {work.map((i) => (
            <tr key={i.key}>
              <td>
                <strong>{i.title}</strong>
                {i.detail && <ul>{lines(i.detail).map((x, n) => <li key={n}>{x}</li>)}</ul>}
              </td>
              <td className="r">{i.qty}</td>
              <td className="r">{m(i.unit_price)}</td>
              <td className="r">{m(i.qty * i.unit_price)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="qd-totals">
        {(totals.discount > 0 || totals.vat > 0) && <><dt>{w.subtotal}</dt><dd>{m(totals.work)}</dd></>}
        {totals.discount > 0 && <><dt>{w.discount}</dt><dd>−{m(totals.discount)}</dd></>}
        {totals.vat > 0 && <><dt>{w.vat} {vatPct(draft.vat_rate, draft.language)}</dt><dd>{m(totals.vat)}</dd></>}
        <dt className="qd-total">{w.total}</dt><dd className="qd-total">{m(totals.total)}</dd>
      </dl>

      {tools.length > 0 && (
        <section className="qd-tools">
          <h2>{w.tools}</h2>
          <p>{w.tools_note}</p>
          <table className="qd-table">
            <tbody>
              {tools.map((i) => (
                <tr key={i.key}>
                  <td><strong>{i.title}</strong>{i.detail && <ul>{lines(i.detail).map((x, n) => <li key={n}>{x}</li>)}</ul>}</td>
                  <td className="r">{i.unit_price ? `${m(i.qty * i.unit_price)} / ${w.monthly}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {draft.terms && (
        <section className="qd-terms">
          <h2>{w.terms}</h2>
          <ul>{lines(draft.terms).map((x, n) => <li key={n}>{x}</li>)}</ul>
        </section>
      )}

      <footer className="qd-foot">
        <span>{w.accept}</span>
        <span>Renar Studio · renarstudio.com · hello@renarstudio.com</span>
      </footer>
    </article>
  );
}
