// Settings: the ready-made replies used on each lead.
import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import type { ReplyTemplate } from '../../shared/types';
import { api } from '../lib/api';
import { useI18n } from '../i18n';
import { Modal, Panel, SkeletonRows, useToast } from './ui';
import { useTemplates } from './ReplyBox';

type Edit = Omit<ReplyTemplate, 'id' | 'position'> & { id: string | null };

export function TemplatesPanel() {
  const { t } = useI18n();
  const q = useTemplates();
  const [edit, setEdit] = useState<Edit | null>(null);

  // /settings#replies scrolls here (link from the lead page)
  useEffect(() => {
    if (window.location.hash === '#replies' && q.data) document.getElementById('replies')?.scrollIntoView({ block: 'start' });
  }, [q.data]);

  return (
    <Panel
      id="replies"
      title={t('rp.title')}
      sub={q.data ? String(q.data.length) : undefined}
      flush
      actions={<button className="btn btn-sm" onClick={() => setEdit({ id: null, name: '', language: 'tr', subject: '', body: '' })}><Plus aria-hidden />{t('rp.add')}</button>}
    >
      {q.data ? (
        q.data.length ? (
          q.data.map((x) => (
            <button key={x.id} type="button" className="list-item" onClick={() => setEdit({ ...x })}>
              <span className="grow">
                <span className="title">{x.name}</span>
                <span className="sub ellipsis" style={{ display: 'block' }}>{x.body.split('\n').filter(Boolean).slice(1, 2).join(' ') || x.body.split('\n')[0]}</span>
              </span>
              <span className="pill">{x.language.toUpperCase()}</span>
            </button>
          ))
        ) : (
          <p className="empty-inline">{t('rp.none')}</p>
        )
      ) : (
        <SkeletonRows rows={4} cols={2} />
      )}
      <div className="panel-sect"><span className="hint">{t('rp.placeholders')}</span></div>
      {edit && <TemplateDialog value={edit} onClose={() => setEdit(null)} />}
    </Panel>
  );
}

function TemplateDialog({ value, onClose }: { value: Edit; onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [v, setV] = useState(value);
  const [confirmDel, setConfirmDel] = useState(false);
  const done = (msg: string) => {
    qc.invalidateQueries({ queryKey: ['templates'] });
    qc.invalidateQueries({ queryKey: ['activity'] });
    toast('ok', msg);
    onClose();
  };
  const save = useMutation({
    mutationFn: () => {
      const body = { name: v.name, language: v.language, subject: v.subject || null, body: v.body };
      return v.id ? api.put(`/templates/${v.id}`, body) : api.post('/templates', body);
    },
    onSuccess: () => done(t('c.saved')),
    onError: (e) => toast('bad', (e as Error).message),
  });
  const del = useMutation({
    mutationFn: () => api.del(`/templates/${v.id}`),
    onSuccess: () => done(t('rp.deleted')),
    onError: (e) => toast('bad', (e as Error).message),
  });
  return (
    <Modal open onClose={onClose} labelId="tpl-title" wide>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="dlg-body dlg-scroll">
          <h2 id="tpl-title">{v.id ? t('rp.edit') : t('rp.add')}</h2>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="tpl-name">{t('rp.name')}</label>
              <input id="tpl-name" className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required maxLength={80} />
            </div>
            <div className="field">
              <label htmlFor="tpl-lang">{t('ld.f.language')}</label>
              <select id="tpl-lang" className="select" value={v.language} onChange={(e) => setV({ ...v, language: e.target.value as 'tr' | 'en' })}>
                <option value="tr">{t('ld.lang.tr')}</option>
                <option value="en">{t('ld.lang.en')}</option>
              </select>
            </div>
            <div className="field full">
              <label htmlFor="tpl-subj">{t('rp.subject')}</label>
              <input id="tpl-subj" className="input" value={v.subject ?? ''} onChange={(e) => setV({ ...v, subject: e.target.value })} maxLength={200} />
            </div>
            <div className="field full">
              <label htmlFor="tpl-body">{t('rp.text')}</label>
              <textarea id="tpl-body" className="textarea" rows={12} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} required maxLength={5000} />
              <span className="hint">{t('rp.placeholders')}</span>
            </div>
          </div>
        </div>
        <div className="dlg-foot">
          {v.id && (
            confirmDel
              ? <button type="button" className="btn btn-danger" onClick={() => del.mutate()} aria-busy={del.isPending} style={{ marginRight: 'auto' }}>{t('rp.delete_sure')}</button>
              : <button type="button" className="btn btn-ghost btn-danger" onClick={() => setConfirmDel(true)} style={{ marginRight: 'auto' }}>{t('c.delete')}</button>
          )}
          <button type="button" className="btn" onClick={onClose}>{t('c.cancel')}</button>
          <button className="btn btn-primary" aria-busy={save.isPending}>{t('c.save')}</button>
        </div>
      </form>
    </Modal>
  );
}
