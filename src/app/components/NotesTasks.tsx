import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import type { NoteRow, TaskRow } from '../../shared/types';
import { api } from '../lib/api';
import { useI18n } from '../i18n';
import { dateTime, shortDate } from '../lib/format';
import { Panel, useToast } from './ui';

/** Notes + tasks for any record. */
export function NotesTasks({ type, id }: { type: string; id: string }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const qs = `entity_type=${type}&entity_id=${encodeURIComponent(id)}`;
  const notes = useQuery({ queryKey: ['notes', type, id], queryFn: () => api.get<NoteRow[]>(`/notes?${qs}`) });
  const tasks = useQuery({ queryKey: ['tasks', type, id], queryFn: () => api.get<TaskRow[]>(`/tasks?${qs}`) });
  const [note, setNote] = useState('');
  const [task, setTask] = useState('');
  const [due, setDue] = useState('');

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['notes', type, id] });
    qc.invalidateQueries({ queryKey: ['tasks'] });
  };
  const onErr = (e: unknown) => toast('bad', (e as Error).message);

  const addNote = useMutation({ mutationFn: () => api.post('/notes', { entity_type: type, entity_id: id, body: note }), onSuccess: () => { setNote(''); refresh(); }, onError: onErr });
  const delNote = useMutation({ mutationFn: (nid: string) => api.del(`/notes/${nid}`), onSuccess: refresh, onError: onErr });
  const addTask = useMutation({
    mutationFn: () => api.post('/tasks', { entity_type: type, entity_id: id, title: task, due_at: due ? new Date(`${due}T09:00:00+03:00`).getTime() : null }),
    onSuccess: () => { setTask(''); setDue(''); refresh(); },
    onError: onErr,
  });
  const doneTask = useMutation({ mutationFn: (v: { id: string; done: boolean }) => api.patch(`/tasks/${v.id}`, { done: v.done }), onSuccess: refresh, onError: onErr });

  const now = Date.now();
  return (
    <>
      <Panel title={t('nt.tasks')} flush>
        <form
          className="check-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (task.trim()) addTask.mutate();
          }}
        >
          <input className="input" value={task} onChange={(e) => setTask(e.target.value)} placeholder={t('nt.add_task')} aria-label={t('nt.add_task')} />
          <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} style={{ width: 150 }} aria-label="Due date" />
        </form>
        {tasks.data?.length ? (
          tasks.data.map((x) => (
            <label key={x.id} className={`check-row${x.done_at ? ' done' : ''}`}>
              <input type="checkbox" checked={!!x.done_at} onChange={(e) => doneTask.mutate({ id: x.id, done: e.target.checked })} />
              <span className="grow title">{x.title}</span>
              {x.due_at && !x.done_at && (
                <span className={x.due_at < now ? 'pill bad' : 'pill'}>{x.due_at < now ? `${t('nt.overdue')} · ${shortDate(locale, x.due_at)}` : t('nt.due', { date: shortDate(locale, x.due_at) })}</span>
              )}
            </label>
          ))
        ) : (
          <p className="empty-inline">{t('nt.no_tasks')}</p>
        )}
      </Panel>

      <Panel title={t('nt.notes')} flush>
        <form
          style={{ padding: 14, display: 'grid', gap: 8, borderBottom: '1px solid var(--line)' }}
          onSubmit={(e) => {
            e.preventDefault();
            if (note.trim()) addNote.mutate();
          }}
        >
          <textarea
            className="textarea"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('nt.add_note')}
            aria-label={t('nt.add_note')}
            style={{ minHeight: 72 }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && note.trim()) addNote.mutate();
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button className="btn btn-sm" disabled={!note.trim()} aria-busy={addNote.isPending}>
              {t('c.add')} <kbd>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'}</kbd><kbd>↵</kbd>
            </button>
          </div>
        </form>
        {notes.data?.length ? (
          notes.data.map((n) => (
            <div key={n.id} className="list-item" style={{ alignItems: 'flex-start' }}>
              <div className="grow" style={{ whiteSpace: 'pre-wrap' }}>{n.body}</div>
              <span className="meta">{dateTime(locale, n.created_at)}</span>
              <button className="btn btn-ghost btn-sm btn-icon" onClick={() => delNote.mutate(n.id)} aria-label={t('c.delete')}>
                <Trash2 aria-hidden />
              </button>
            </div>
          ))
        ) : (
          <p className="empty-inline">{t('nt.no_notes')}</p>
        )}
      </Panel>
    </>
  );
}
