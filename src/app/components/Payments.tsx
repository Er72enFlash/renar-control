// Payments: status word, add/edit, a deposit + rest plan, a one-click reminder, and the panel for clients and projects.
import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, Plus } from 'lucide-react';
import type { ClientListRow, PaymentListRow, ProjectListRow } from '../../shared/types';
import { PLAN_LABELS, daysLate, payState, splitPlan } from '../../shared/payments';
import { addDays, istanbulToday } from '../../shared/clients';
import { docDate, money } from '../../shared/quotes';
import { api } from '../lib/api';
import { fmtIso } from '../lib/clients';
import { useI18n } from '../i18n';
import { Composer, type How, type Recipient } from './ReplyBox';
import { Confirm, Modal, Panel, Status, useToast } from './ui';

const CURRENCIES = ['TRY', 'EUR', 'USD', 'GBP'] as const;

export function usePayments(filter: { client_id?: string; project_id?: string; quote_id?: string } = {}) {
  const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as Array<[string, string]>).toString();
  return useQuery({ queryKey: ['payments', qs], queryFn: () => api.get<PaymentListRow[]>(`/payments${qs ? `?${qs}` : ''}`) });
}

function useRefresh() {
  const qc = useQueryClient();
  return () => {
    for (const k of ['payments', 'today', 'activity', 'reports']) qc.invalidateQueries({ queryKey: [k] });
  };
}

/** Paid green, late red, due today/soon amber, later a plain date. Always a word. */
export function PayStateWord({ p }: { p: Pick<PaymentListRow, 'due_date' | 'paid_date'> }) {
  const { t, locale } = useI18n();
  const today = istanbulToday();
  const s = payState(p, today);
  if (s === 'paid') return <Status tone="ok">{t('pay.paid_on', { date: fmtIso(locale, p.paid_date) })}</Status>;
  if (s === 'late') return <Status tone="bad">{t('pay.late_n', { n: daysLate(p.due_date, today) })}</Status>;
  if (s === 'today') return <Status tone="warn">{t('pay.due_today')}</Status>;
  if (s === 'nodate') return <span className="faint">{t('pay.no_date')}</span>;
  if (s === 'soon') return <Status tone="warn">{fmtIso(locale, p.due_date)}</Status>;
  return <span>{fmtIso(locale, p.due_date)}</span>;
}

export function useMarkPaid() {
  const { t } = useI18n();
  const toast = useToast();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, paid }: { id: string; paid: boolean }) => api.patch(`/payments/${id}`, { paid_date: paid ? istanbulToday() : null }),
    onSuccess: (_r, v) => { toast('ok', t(v.paid ? 'pay.marked_paid' : 'pay.marked_unpaid')); refresh(); },
    onError: (e) => toast('bad', (e as Error).message),
  });
}

export function sumText(rows: Array<[string, number]>, lang: 'tr' | 'en') {
  return rows.map(([c, n]) => money(n, c, lang)).join(' + ') || '—';
}

// ---------- add / edit one payment ----------

export function PaymentDialog({ open, onClose, edit, clientId, projectId }: { open: boolean; onClose: () => void; edit?: PaymentListRow | null; clientId?: string; projectId?: string | null }) {
  const { t } = useI18n();
  const toast = useToast();
  const refresh = useRefresh();
  const [client, setClient] = useState(edit?.client_id ?? clientId ?? '');
  const clients = useQuery({ queryKey: ['clients'], queryFn: () => api.get<ClientListRow[]>('/clients'), enabled: open && !clientId && !edit });
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => api.get<ProjectListRow[]>('/projects'), enabled: open });
  const own = (projects.data ?? []).filter((p) => p.client_id === client);
  const [del, setDel] = useState(false);
  const save = useMutation({
    mutationFn: (b: Record<string, unknown>) => (edit ? api.patch(`/payments/${edit.id}`, b) : api.post('/payments', b)),
    onSuccess: () => { toast('ok', t(edit ? 'c.saved' : 'pay.added')); refresh(); onClose(); },
    onError: (e) => toast('bad', (e as Error).message),
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/payments/${edit!.id}`),
    onSuccess: () => { toast('ok', t('pay.deleted')); refresh(); setDel(false); onClose(); },
    onError: (e) => toast('bad', (e as Error).message),
  });
  return (
    <Modal open={open} onClose={onClose} labelId="pay-title">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = Object.fromEntries([...new FormData(e.currentTarget).entries()].map(([k, v]) => [k, String(v).trim()]));
          const b: Record<string, unknown> = {
            label: f.label,
            amount: Number(f.amount.replace(',', '.')),
            currency: f.currency,
            due_date: f.due_date || null,
            project_id: f.project_id || null,
            note: f.note || null,
          };
          if (edit) b.paid_date = f.paid_date || null;
          else b.client_id = client;
          save.mutate(b);
        }}
      >
        <div className="dlg-body">
          <h2 id="pay-title">{edit ? t('pay.edit_title') : t('pay.new')}</h2>
          {!edit && !clientId && (
            <div className="field">
              <label htmlFor="pay-client">{t('pay.f.client')}</label>
              <select id="pay-client" className="select" value={client} onChange={(e) => setClient(e.target.value)} required>
                <option value="">{t('pay.pick_client')}</option>
                {(clients.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {clients.data && !clients.data.length && <span className="hint">{t('pay.no_clients')} <Link href="/clients" onClick={onClose}>{t('nav.clients')}</Link></span>}
            </div>
          )}
          {own.length > 0 && (
            <div className="field">
              <label htmlFor="pay-project">{t('pay.f.project')}</label>
              <select id="pay-project" name="project_id" className="select" defaultValue={edit?.project_id ?? projectId ?? own[0]?.id ?? ''}>
                <option value="">{t('pay.no_project')}</option>
                {own.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          )}
          <div className="field">
            <label htmlFor="pay-label">{t('pay.f.label')}</label>
            <input id="pay-label" name="label" className="input" required maxLength={120} defaultValue={edit?.label ?? ''} placeholder={t('pay.label_ph')} autoFocus={!!clientId || !!edit} />
          </div>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="pay-amount">{t('pay.f.amount')}</label>
              <input id="pay-amount" name="amount" className="input num" inputMode="decimal" required pattern="[0-9]+([.,][0-9]{1,2})?" defaultValue={edit?.amount ?? ''} />
            </div>
            <div className="field">
              <label htmlFor="pay-cur">{t('pay.f.currency')}</label>
              <select id="pay-cur" name="currency" className="select" defaultValue={edit?.currency ?? 'TRY'}>
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="pay-due">{t('pay.f.due')}</label>
              <input id="pay-due" name="due_date" type="date" className="input" defaultValue={edit ? edit.due_date ?? '' : istanbulToday()} />
            </div>
            {edit && (
              <div className="field">
                <label htmlFor="pay-paid">{t('pay.f.paid')}</label>
                <input id="pay-paid" name="paid_date" type="date" className="input" defaultValue={edit.paid_date ?? ''} />
              </div>
            )}
          </div>
          <div className="field">
            <label htmlFor="pay-note">{t('pay.f.note')}</label>
            <input id="pay-note" name="note" className="input" maxLength={1000} defaultValue={edit?.note ?? ''} placeholder={t('pay.note_ph')} />
          </div>
        </div>
        <div className="dlg-foot">
          {edit && <button type="button" className="btn btn-ghost btn-danger" style={{ marginRight: 'auto' }} onClick={() => setDel(true)}>{t('c.delete')}</button>}
          <button type="button" className="btn" onClick={onClose}>{t('c.cancel')}</button>
          <button className="btn btn-primary" aria-busy={save.isPending} disabled={!client}>{t(edit ? 'c.save' : 'pay.add')}</button>
        </div>
      </form>
      <Confirm open={del} danger title={t('pay.delete_title')} body={t('pay.delete_body')} confirmLabel={t('c.delete')} busy={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setDel(false)} />
    </Modal>
  );
}

// ---------- plan: deposit + rest ----------

export interface PlanFrom {
  client_id: string;
  project_id?: string | null;
  quote_id?: string | null;
  total?: number;
  currency?: string;
  language: 'tr' | 'en';
  rest_due?: string | null; // e.g. the project's due date
}

const SPLITS = [50, 30, 100, 0] as const;

export function PlanDialog({ from, onClose }: { from: PlanFrom | null; onClose: () => void }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const refresh = useRefresh();
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => api.get<ProjectListRow[]>('/projects'), enabled: !!from });
  const own = (projects.data ?? []).filter((p) => p.client_id === from?.client_id);
  const [total, setTotal] = useState('');
  const [pct, setPct] = useState<number>(50);
  const [project, setProject] = useState<string | null>(null);
  const today = istanbulToday();
  const projectId = project ?? from?.project_id ?? own[0]?.id ?? '';
  const proj = own.find((p) => p.id === projectId);
  const restDue = from?.rest_due ?? proj?.due_date ?? addDays(today, 14);
  const amount = Number((total || String(from?.total ?? '')).replace(',', '.')) || 0;
  const cur = from?.currency ?? 'TRY';
  const L = PLAN_LABELS[from?.language ?? 'tr'];
  const split = splitPlan(amount, pct);
  const make = useMutation({
    mutationFn: (b: Record<string, unknown>) => api.post('/payments/plan', b),
    onSuccess: () => { toast('ok', t('pay.plan_made')); refresh(); onClose(); },
    onError: (e) => toast('bad', (e as Error).message),
  });
  const m = (n: number) => money(n, cur, lang);
  return (
    <Modal open={!!from} onClose={onClose} labelId="plan-title">
      {from && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = Object.fromEntries([...new FormData(e.currentTarget).entries()].map(([k, v]) => [k, String(v)]));
            make.mutate({
              client_id: from.client_id, project_id: projectId || null, quote_id: from.quote_id ?? null,
              total: amount, currency: cur, deposit_pct: pct, deposit_due: f.deposit_due || null, rest_due: f.rest_due || null, lang: from.language,
            });
          }}
        >
          <div className="dlg-body">
            <h2 id="plan-title">{t('pay.plan_title')}</h2>
            <p>{t('pay.plan_body')}</p>
            <div className="form-grid">
              <div className="field full">
                <label htmlFor="plan-total">{t('pay.f.total')} ({cur})</label>
                <input id="plan-total" className="input num" inputMode="decimal" required pattern="[0-9]+([.,][0-9]{1,2})?" value={total || (from.total ? String(from.total) : '')} onChange={(e) => setTotal(e.target.value)} />
              </div>
              <div className="field full">
                <label htmlFor="plan-split">{t('pay.f.split')}</label>
                <select id="plan-split" className="select" value={pct} onChange={(e) => setPct(Number(e.target.value))}>
                  {SPLITS.map((s) => <option key={s} value={s}>{t(s === 100 ? 'pay.split_all_now' : s === 0 ? 'pay.split_all_end' : 'pay.split_n', { n: s, r: 100 - s })}</option>)}
                </select>
              </div>
              {own.length > 0 && (
                <div className="field full">
                  <label htmlFor="plan-project">{t('pay.f.project')}</label>
                  <select id="plan-project" className="select" value={projectId} onChange={(e) => setProject(e.target.value)}>
                    <option value="">{t('pay.no_project')}</option>
                    {own.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
              )}
              {pct > 0 && (
                <div className="field">
                  <label htmlFor="plan-dep">{pct === 100 ? L.full : L.deposit} · {m(split.deposit)}</label>
                  <input id="plan-dep" name="deposit_due" type="date" className="input" defaultValue={today} />
                </div>
              )}
              {pct < 100 && (
                <div className="field">
                  <label htmlFor="plan-rest">{pct === 0 ? L.full : L.rest} · {m(split.rest)}</label>
                  <input id="plan-rest" key={restDue} name="rest_due" type="date" className="input" defaultValue={restDue} />
                </div>
              )}
            </div>
            <p className="hint">{t('pay.plan_hint')}</p>
          </div>
          <div className="dlg-foot">
            <button type="button" className="btn" onClick={onClose}>{t('c.cancel')}</button>
            <button className="btn btn-primary" aria-busy={make.isPending} disabled={!amount}>{t('pay.plan_make')}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

// ---------- reminder ----------

export function paymentRecipient(p: PaymentListRow): Recipient {
  return { name: p.contact_name || p.client_name, company: p.client_name, sector: null, language: p.language, phone: p.phone, email: p.email };
}

export function RemindDialog({ p, onClose }: { p: PaymentListRow | null; onClose: () => void }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const refresh = useRefresh();
  const paid = useMarkPaid();
  const reminded = useMutation({
    mutationFn: (how: How) => api.post(`/payments/${p!.id}/reminded`, { how }),
    onSuccess: () => { toast('ok', t('pay.reminded')); refresh(); onClose(); },
    onError: (e) => toast('bad', (e as Error).message),
  });
  const extra = useMemo<Record<string, string>>(
    () => (p ? { payment_label: p.label, amount: money(p.amount, p.currency, p.language), due_date: p.due_date ? docDate(p.due_date, p.language) : '' } : ({} as Record<string, string>)),
    [p],
  );
  if (!p) return <Modal open={false} onClose={onClose} labelId="remind-title"><span /></Modal>;
  const late = daysLate(p.due_date, istanbulToday());
  return (
    <Modal open onClose={onClose} labelId="remind-title" wide>
      <div className="dlg-body dlg-scroll">
        <h2 id="remind-title">{t('pay.remind_title', { name: p.client_name })}</h2>
        <p>
          {p.label} · {money(p.amount, p.currency, lang)} · {late ? t('pay.late_n', { n: late }) : t('pay.due_today')}
          {' · '}<Link href={`/clients/${p.client_id}`} onClick={onClose}>{t('pay.open_client')}</Link>
        </p>
        <Composer to={paymentRecipient(p)} suggest="payment" extra={extra} onSent={(how) => reminded.mutate(how)} rows={9} />
        <p className="hint">{t('pay.remind_hint')}</p>
      </div>
      <div className="dlg-foot">
        <button type="button" className="btn btn-ghost" style={{ marginRight: 'auto' }} onClick={() => reminded.mutate('other')} aria-busy={reminded.isPending}>{t('pay.reminded_other')}</button>
        <button type="button" className="btn" onClick={() => paid.mutate({ id: p.id, paid: true }, { onSuccess: onClose })} aria-busy={paid.isPending}><Check aria-hidden />{t('pay.mark_paid')}</button>
        <button type="button" className="btn" onClick={onClose}>{t('c.close')}</button>
      </div>
    </Modal>
  );
}

// ---------- one row with its actions ----------

export function PaymentRowActions({ p, onRemind }: { p: PaymentListRow; onRemind: (p: PaymentListRow) => void }) {
  const { t } = useI18n();
  const paid = useMarkPaid();
  if (p.paid_date) return null;
  const s = payState(p, istanbulToday());
  return (
    <span className="actions-row" style={{ gap: 6, flexWrap: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
      {(s === 'late' || s === 'today') && (
        <button className="btn btn-sm" onClick={() => onRemind(p)} title={t('pay.remind')}><Bell aria-hidden /><span className="desktop-only">{t('pay.remind')}</span></button>
      )}
      <button className="btn btn-sm" onClick={() => paid.mutate({ id: p.id, paid: true })} aria-busy={paid.isPending && paid.variables?.id === p.id}><Check aria-hidden />{t('pay.paid_btn')}</button>
    </span>
  );
}

// ---------- panel for a client or project ----------

export function PaymentsPanel({ clientId, projectId, language, restDue }: { clientId: string; projectId?: string; language?: 'tr' | 'en'; restDue?: string | null }) {
  const { t, lang } = useI18n();
  const q = usePayments(projectId ? { project_id: projectId } : { client_id: clientId });
  const [add, setAdd] = useState(false);
  const [edit, setEdit] = useState<PaymentListRow | null>(null);
  const [plan, setPlan] = useState<PlanFrom | null>(null);
  const [remind, setRemind] = useState<PaymentListRow | null>(null);
  const rows = q.data ?? [];
  const open = rows.filter((r) => !r.paid_date);
  const by = new Map<string, number>();
  for (const r of open) by.set(r.currency, (by.get(r.currency) ?? 0) + r.amount);
  return (
    <Panel
      id="payments"
      title={t('pay.title')}
      sub={open.length ? t('pay.owed_sub', { sum: sumText([...by.entries()], lang) }) : undefined}
      flush
      actions={<button className="btn btn-sm" onClick={() => setAdd(true)}><Plus aria-hidden />{t('pay.new_short')}</button>}
    >
      {rows.length ? (
        <div className="list">
          {rows.map((p) => (
            <div key={p.id} className="list-item">
              <button type="button" className="grow plain-btn" onClick={() => setEdit(p)}>
                <span className="title">{p.label}</span>{' '}
                <span className="sub num">{money(p.amount, p.currency, lang)}</span>
                <span className="sub" style={{ display: 'block' }}><PayStateWord p={p} /></span>
              </button>
              <PaymentRowActions p={p} onRemind={setRemind} />
            </div>
          ))}
        </div>
      ) : (
        <div className="empty-inline actions-row" style={{ alignItems: 'center' }}>
          <span className="grow">{q.isLoading ? '…' : t('pay.none_here')}</span>
          {!q.isLoading && <button className="btn btn-sm" onClick={() => setPlan({ client_id: clientId, project_id: projectId ?? null, language: language ?? lang, rest_due: restDue })}>{t('pay.plan_make')}</button>}
        </div>
      )}
      <PaymentDialog key={add ? 'add' : edit?.id ?? 'none'} open={add || !!edit} edit={edit} clientId={clientId} projectId={projectId} onClose={() => { setAdd(false); setEdit(null); }} />
      <PlanDialog from={plan} onClose={() => setPlan(null)} />
      <RemindDialog p={remind} onClose={() => setRemind(null)} />
    </Panel>
  );
}
