import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'wouter';
import { FileUp } from 'lucide-react';
import type { ImportResult } from '../../shared/types';
import { INTERESTS, csvToObjects } from '../../shared/leads';
import { api } from '../lib/api';
import { interestKey } from '../lib/leads';
import { useI18n } from '../i18n';
import { Modal, useToast } from './ui';

const MAX_FILE = 4 * 1024 * 1024;

export function NewLeadDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [, navigate] = useLocation();
  const create = useMutation({
    mutationFn: (body: Record<string, string>) => api.post<{ id: string }>('/leads', body),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({ queryKey: ['today'] });
      toast('ok', t('ld.created'));
      onClose();
      navigate(`/leads/${r.id}`);
    },
    onError: (e) => toast('bad', (e as Error).message),
  });
  return (
    <Modal open={open} onClose={onClose} labelId="new-lead-title" wide>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          create.mutate(Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)])));
        }}
      >
        <div className="dlg-body">
          <h2 id="new-lead-title">{t('ld.new_title')}</h2>
          <div className="form-grid" style={{ marginTop: 6 }}>
            <div className="field full">
              <label htmlFor="nl-name">{t('ld.f.name')}</label>
              <input id="nl-name" name="name" className="input" required maxLength={120} autoFocus autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="nl-email">{t('ld.f.email')}</label>
              <input id="nl-email" name="email" type="email" className="input" maxLength={200} autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="nl-phone">{t('ld.f.phone')}</label>
              <input id="nl-phone" name="phone" type="tel" className="input" maxLength={40} autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="nl-company">{t('ld.f.company')}</label>
              <input id="nl-company" name="company" className="input" maxLength={200} />
            </div>
            <div className="field">
              <label htmlFor="nl-sector">{t('ld.f.sector')}</label>
              <input id="nl-sector" name="sector" className="input" maxLength={120} />
            </div>
            <div className="field">
              <label htmlFor="nl-interest">{t('ld.f.interest')}</label>
              <select id="nl-interest" name="interest" className="select" defaultValue="unknown">
                {INTERESTS.map((i) => <option key={i} value={i}>{t(interestKey(i))}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="nl-language">{t('ld.f.language')}</label>
              <select id="nl-language" name="language" className="select" defaultValue="tr">
                <option value="tr">{t('ld.lang.tr')}</option>
                <option value="en">{t('ld.lang.en')}</option>
              </select>
            </div>
            <div className="field full">
              <label htmlFor="nl-message">{t('ld.f.message')}</label>
              <textarea id="nl-message" name="message" className="textarea" maxLength={5000} style={{ minHeight: 72 }} />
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

export function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<{ headers: string[]; rows: Record<string, string>[] } | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const reset = () => { setData(null); setPreview(null); setErr(null); if (fileRef.current) fileRef.current.value = ''; };
  const close = () => { reset(); onClose(); };

  const check = useMutation({
    mutationFn: (d: { headers: string[]; rows: Record<string, string>[] }) => api.post<ImportResult>('/leads/import', { ...d, dry_run: true }),
    onSuccess: setPreview,
    onError: (e) => setErr((e as Error).message === 'unknown_sheet' ? t('im.unknown') : (e as Error).message),
  });
  const run = useMutation({
    mutationFn: () => api.post<ImportResult>('/leads/import', { ...data!, dry_run: false }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({ queryKey: ['today'] });
      qc.invalidateQueries({ queryKey: ['activity'] });
      toast('ok', t('im.done', { n: r.created }));
      close();
    },
    onError: (e) => setErr((e as Error).message),
  });

  async function onFile(f: File | undefined) {
    setPreview(null);
    setErr(null);
    if (!f) return;
    if (f.size > MAX_FILE) return setErr(t('im.too_big'));
    const d = csvToObjects(await f.text());
    setData(d);
    check.mutate(d);
  }

  return (
    <Modal open={open} onClose={close} labelId="import-title" wide>
      <div className="dlg-body">
        <h2 id="import-title">{t('im.title')}</h2>
        <p>{t('im.steps')}</p>
        <div style={{ marginTop: 6 }}>
          <input ref={fileRef} id="im-file" type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => onFile(e.target.files?.[0])} />
          <button type="button" className="btn" onClick={() => fileRef.current?.click()} autoFocus>
            <FileUp aria-hidden />
            {t('im.choose')}
          </button>
        </div>
        {check.isPending && <p className="hint">{t('im.reading')}</p>}
        {err && <div className="banner bad" role="alert"><span className="grow">{err}</span></div>}
        {preview && preview.kind && (
          <div className="banner" role="status">
            <span className="grow">
              <b>{t(preview.kind === 'enquiries' ? 'im.kind.enquiries' : 'im.kind.demo_leads')}</b>
              <br />
              {preview.created ? t('im.preview', { total: preview.total, created: preview.created, dup: preview.duplicates, invalid: preview.invalid }) : t('im.nothing')}
            </span>
          </div>
        )}
      </div>
      <div className="dlg-foot">
        <button className="btn" onClick={close}>{t('c.cancel')}</button>
        <button className="btn btn-primary" disabled={!preview?.created} aria-busy={run.isPending} onClick={() => run.mutate()}>
          {t('im.go', { n: preview?.created ?? 0 })}
        </button>
      </div>
    </Modal>
  );
}

export function LostDialog({ open, onClose, onConfirm, busy }: { open: boolean; onClose: () => void; onConfirm: (reason: string) => void; busy?: boolean }) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  return (
    <Modal open={open} onClose={() => { setReason(''); onClose(); }} labelId="lost-title">
      <form onSubmit={(e) => { e.preventDefault(); onConfirm(reason.trim()); setReason(''); }}>
        <div className="dlg-body">
          <h2 id="lost-title">{t('ld.lost_title')}</h2>
          <div className="field">
            <label htmlFor="lost-reason">{t('ld.lost_reason')}</label>
            <input id="lost-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('ld.lost_placeholder')} maxLength={500} autoFocus />
          </div>
        </div>
        <div className="dlg-foot">
          <button type="button" className="btn" onClick={onClose}>{t('c.cancel')}</button>
          <button className="btn btn-danger" aria-busy={busy}>{t('ld.mark_lost')}</button>
        </div>
      </form>
    </Modal>
  );
}
