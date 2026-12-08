import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'wouter';
import type { LeadRow } from '../../shared/types';
import { PACKAGES, PACKAGE_DAYS, istanbulToday, packageFromInterest, type Package } from '../../shared/clients';
import { ApiError, api } from '../lib/api';
import { pkgKey } from '../lib/clients';
import { useI18n } from '../i18n';
import { Modal, useToast } from './ui';

function invalidate(qc: ReturnType<typeof useQueryClient>) {
  for (const k of ['clients', 'projects', 'client', 'project', 'leads', 'lead', 'today', 'activity']) qc.invalidateQueries({ queryKey: [k] });
}

/** Project fields shared by both dialogs. */
function ProjectFields({ prefix, pkg, setPkg }: { prefix: string; pkg: Package; setPkg: (p: Package) => void }) {
  const { t } = useI18n();
  return (
    <>
      <div className="field">
        <label htmlFor={`${prefix}-pkg`}>{t('pr.f.package')}</label>
        <select id={`${prefix}-pkg`} name="package" className="select" value={pkg} onChange={(e) => setPkg(e.target.value as Package)}>
          {PACKAGES.map((p) => <option key={p} value={p}>{t(pkgKey(p))}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${prefix}-pname`}>{t('pr.f.name')}</label>
        <input id={`${prefix}-pname`} name="project_name" className="input" maxLength={160} placeholder={t(pkgKey(pkg))} />
      </div>
      <div className="field">
        <label htmlFor={`${prefix}-start`}>{t('pr.f.start')}</label>
        <input id={`${prefix}-start`} name="start_date" type="date" className="input" defaultValue={istanbulToday()} required />
      </div>
      <div className="field">
        <label htmlFor={`${prefix}-due`}>{t('pr.f.due')}</label>
        <input id={`${prefix}-due`} name="due_date" type="date" className="input" aria-describedby={`${prefix}-due-hint`} />
      </div>
      <p className="hint full" id={`${prefix}-due-hint`}>{t('pr.due_hint', { days: PACKAGE_DAYS[pkg] })}</p>
    </>
  );
}

/** New client, optionally from a lead (then the lead moves to Won and gets linked). */
export function NewClientDialog({ open, onClose, lead }: { open: boolean; onClose: () => void; lead?: LeadRow | null }) {
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [, navigate] = useLocation();
  const [withProject, setWithProject] = useState(true);
  const [pkg, setPkg] = useState<Package>(packageFromInterest(lead?.interest));
  const create = useMutation({
    mutationFn: (body: unknown) => api.post<{ id: string; project_id: string | null }>('/clients', body),
    onSuccess: (r) => {
      invalidate(qc);
      toast('ok', t('cl.created'));
      onClose();
      navigate(r.project_id ? `/projects/${r.project_id}` : `/clients/${r.id}`);
    },
    onError: (e) => toast('bad', e instanceof ApiError && e.message === 'already_client' ? t('cl.already_client') : (e as Error).message),
  });
  const title = lead ? t('cl.from_lead_title', { name: lead.name }) : t('cl.new');
  return (
    <Modal open={open} onClose={onClose} labelId="new-client-title" wide>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = Object.fromEntries([...new FormData(e.currentTarget).entries()].map(([k, v]) => [k, String(v).trim()]));
          create.mutate({
            name: f.name,
            contact_name: f.contact_name || null,
            email: f.email || null,
            phone: f.phone || null,
            website: f.website || null,
            instagram: f.instagram || null,
            language: f.language,
            lead_id: lead?.id ?? null,
            project: withProject ? { package: pkg, name: f.project_name || null, start_date: f.start_date || null, due_date: f.due_date || null, lang } : null,
          });
        }}
      >
        <div className="dlg-body">
          <h2 id="new-client-title">{title}</h2>
          {lead && <p className="hint">{t('cl.from_lead_body')}</p>}
          <div className="form-grid" style={{ marginTop: 6 }}>
            <div className="field">
              <label htmlFor="nc-name">{t('cl.f.name')}</label>
              <input id="nc-name" name="name" className="input" required maxLength={160} autoFocus autoComplete="off" defaultValue={lead?.company || lead?.name || ''} />
            </div>
            <div className="field">
              <label htmlFor="nc-contact">{t('cl.f.contact')}</label>
              <input id="nc-contact" name="contact_name" className="input" maxLength={120} autoComplete="off" defaultValue={lead?.company ? lead.name : ''} />
            </div>
            <div className="field">
              <label htmlFor="nc-email">{t('ld.f.email')}</label>
              <input id="nc-email" name="email" type="email" className="input" maxLength={200} autoComplete="off" defaultValue={lead?.email ?? ''} />
            </div>
            <div className="field">
              <label htmlFor="nc-phone">{t('ld.f.phone')}</label>
              <input id="nc-phone" name="phone" type="tel" className="input" maxLength={40} autoComplete="off" defaultValue={lead?.phone ?? ''} />
            </div>
            <div className="field">
              <label htmlFor="nc-website">{t('ld.f.website')}</label>
              <input id="nc-website" name="website" className="input" maxLength={300} defaultValue={lead?.website ?? ''} />
            </div>
            <div className="field">
              <label htmlFor="nc-instagram">{t('ld.f.instagram')}</label>
              <input id="nc-instagram" name="instagram" className="input" maxLength={120} defaultValue={lead?.instagram ?? ''} />
            </div>
            <div className="field">
              <label htmlFor="nc-language">{t('ld.f.language')}</label>
              <select id="nc-language" name="language" className="select" defaultValue={lead?.language ?? 'tr'}>
                <option value="tr">{t('ld.lang.tr')}</option>
                <option value="en">{t('ld.lang.en')}</option>
              </select>
            </div>
            <label className="check full">
              <input type="checkbox" checked={withProject} onChange={(e) => setWithProject(e.target.checked)} />
              {t('cl.start_project')}
            </label>
            {withProject && <ProjectFields prefix="nc" pkg={pkg} setPkg={setPkg} />}
          </div>
        </div>
        <div className="dlg-foot">
          <button type="button" className="btn" onClick={onClose}>{t('c.cancel')}</button>
          <button className="btn btn-primary" aria-busy={create.isPending}>{lead ? t('cl.make_client') : t('cl.new')}</button>
        </div>
      </form>
    </Modal>
  );
}

export function NewProjectDialog({ open, onClose, clientId, clientName }: { open: boolean; onClose: () => void; clientId: string; clientName: string }) {
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [, navigate] = useLocation();
  const [pkg, setPkg] = useState<Package>('website');
  const create = useMutation({
    mutationFn: (body: unknown) => api.post<{ id: string }>('/projects', body),
    onSuccess: (r) => {
      invalidate(qc);
      toast('ok', t('pr.created'));
      onClose();
      navigate(`/projects/${r.id}`);
    },
    onError: (e) => toast('bad', (e as Error).message),
  });
  return (
    <Modal open={open} onClose={onClose} labelId="new-project-title">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = Object.fromEntries([...new FormData(e.currentTarget).entries()].map(([k, v]) => [k, String(v).trim()]));
          create.mutate({ client_id: clientId, package: pkg, name: f.project_name || null, start_date: f.start_date || null, due_date: f.due_date || null, lang });
        }}
      >
        <div className="dlg-body">
          <h2 id="new-project-title">{t('pr.new_for', { name: clientName })}</h2>
          <div className="form-grid" style={{ marginTop: 6 }}>
            <ProjectFields prefix="np" pkg={pkg} setPkg={setPkg} />
          </div>
        </div>
        <div className="dlg-foot">
          <button type="button" className="btn" onClick={onClose}>{t('c.cancel')}</button>
          <button className="btn btn-primary" aria-busy={create.isPending}>{t('pr.new')}</button>
        </div>
      </form>
    </Modal>
  );
}
