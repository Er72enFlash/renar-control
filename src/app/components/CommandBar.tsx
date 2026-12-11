import { useEffect, useState } from 'react';
import { Command } from 'cmdk';
import { useLocation } from 'wouter';
import { useQuery } from '@tanstack/react-query';
import { Building2, FileText, FileUp, FolderKanban, Keyboard, Languages, Plus, RefreshCw, SunMoon, UserRound, Workflow } from 'lucide-react';
import { NAV } from './nav';
import { useI18n } from '../i18n';
import { usePrefs } from '../lib/prefs';
import { api } from '../lib/api';
import type { AutomationsResponse, ClientListRow, LeadRow, ProjectListRow, QuoteListRow } from '../../shared/types';
import { useSyncMake } from '../pages/useSyncMake';

export function CommandBar({ open, onClose, onShortcuts }: { open: boolean; onClose: () => void; onShortcuts: () => void }) {
  const { t, lang, setLang } = useI18n();
  const { cycleTheme } = usePrefs();
  const [, navigate] = useLocation();
  const [q, setQ] = useState('');
  const sync = useSyncMake();
  const auto = useQuery({ queryKey: ['automations'], queryFn: () => api.get<AutomationsResponse>('/automations'), enabled: open });
  const leads = useQuery({ queryKey: ['leads'], queryFn: () => api.get<LeadRow[]>('/leads'), enabled: open });
  const clients = useQuery({ queryKey: ['clients'], queryFn: () => api.get<ClientListRow[]>('/clients'), enabled: open });
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => api.get<ProjectListRow[]>('/projects'), enabled: open });
  const quotes = useQuery({ queryKey: ['quotes', 'all'], queryFn: () => api.get<QuoteListRow[]>('/quotes'), enabled: open });

  useEffect(() => {
    if (!open) setQ('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [open, onClose]);

  if (!open) return null;
  const run = (fn: () => void) => {
    onClose();
    fn();
  };

  return (
    <div className="cmdk-dialog" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <Command className="cmdk" label={t('k.placeholder')} loop>
        <Command.Input autoFocus value={q} onValueChange={setQ} placeholder={t('k.placeholder')} />
        <Command.List>
          <Command.Empty>{t('k.empty')}</Command.Empty>
          <Command.Group heading={t('k.go')}>
            {NAV.map((n) => (
              <Command.Item key={n.path} value={`go ${t(n.label)}`} onSelect={() => run(() => navigate(n.path))}>
                <n.icon aria-hidden />
                {t(n.label)}
                <span className="hint"><kbd>G</kbd><kbd>{n.key.toUpperCase()}</kbd></span>
              </Command.Item>
            ))}
          </Command.Group>
          <Command.Group heading={t('k.actions')}>
            <Command.Item value="new lead yeni aday" onSelect={() => run(() => { navigate('/leads#new'); window.dispatchEvent(new HashChangeEvent('hashchange')); })}>
              <Plus aria-hidden />
              {t('k.new_lead')}
            </Command.Item>
            <Command.Item value="new client yeni müşteri" onSelect={() => run(() => { navigate('/clients#new'); window.dispatchEvent(new HashChangeEvent('hashchange')); })}>
              <Plus aria-hidden />
              {t('k.new_client')}
            </Command.Item>
            <Command.Item value="new quote yeni teklif proposal" onSelect={() => run(() => { navigate('/quotes#new'); window.dispatchEvent(new HashChangeEvent('hashchange')); })}>
              <Plus aria-hidden />
              {t('k.new_quote')}
            </Command.Item>
            <Command.Item value="new payment yeni ödeme kapora tahsilat" onSelect={() => run(() => { navigate('/payments#new'); window.dispatchEvent(new HashChangeEvent('hashchange')); })}>
              <Plus aria-hidden />
              {t('k.new_payment')}
            </Command.Item>
            <Command.Item value="import csv aktar sheets" onSelect={() => run(() => { navigate('/leads#import'); window.dispatchEvent(new HashChangeEvent('hashchange')); })}>
              <FileUp aria-hidden />
              {t('k.import')}
            </Command.Item>
            <Command.Item value="sync make" onSelect={() => run(() => sync.mutate())}>
              <RefreshCw aria-hidden />
              {t('c.sync_now')} · Make
            </Command.Item>
            <Command.Item value="theme dark light" onSelect={() => run(cycleTheme)}>
              <SunMoon aria-hidden />
              {t('k.toggle_theme')}
            </Command.Item>
            <Command.Item value="language dil" onSelect={() => run(() => setLang(lang === 'tr' ? 'en' : 'tr'))}>
              <Languages aria-hidden />
              {t('k.toggle_lang')}
            </Command.Item>
            <Command.Item value="keyboard shortcuts kısayol" onSelect={() => run(onShortcuts)}>
              <Keyboard aria-hidden />
              {t('k.shortcuts')}
              <span className="hint"><kbd>?</kbd></span>
            </Command.Item>
          </Command.Group>
          {!!q.trim() && !!leads.data?.length && (
            <Command.Group heading={t('k.leads')}>
              {leads.data.slice(0, 400).map((l) => (
                <Command.Item key={l.id} value={`lead ${l.name} ${l.email ?? ''} ${l.company ?? ''} ${l.id}`} onSelect={() => run(() => navigate(`/leads/${l.id}`))}>
                  <UserRound aria-hidden />
                  <span className="ellipsis">{l.name}</span>
                  <span className="hint faint">{t(`ld.stage.${l.stage}`)}</span>
                </Command.Item>
              ))}
            </Command.Group>
          )}
          {!!q.trim() && !!clients.data?.length && (
            <Command.Group heading={t('k.clients')}>
              {clients.data.map((c) => (
                <Command.Item key={c.id} value={`client ${c.name} ${c.contact_name ?? ''} ${c.email ?? ''} ${c.id}`} onSelect={() => run(() => navigate(`/clients/${c.id}`))}>
                  <Building2 aria-hidden />
                  <span className="ellipsis">{c.name}</span>
                  {c.contact_name && <span className="hint faint">{c.contact_name}</span>}
                </Command.Item>
              ))}
            </Command.Group>
          )}
          {!!q.trim() && !!projects.data?.length && (
            <Command.Group heading={t('k.projects')}>
              {projects.data.map((p) => (
                <Command.Item key={p.id} value={`project ${p.client_name} ${p.name} ${p.id}`} onSelect={() => run(() => navigate(`/projects/${p.id}`))}>
                  <FolderKanban aria-hidden />
                  <span className="ellipsis">{p.client_name} · {p.name}</span>
                  <span className="hint faint">{t(`pr.status.${p.status}`)}</span>
                </Command.Item>
              ))}
            </Command.Group>
          )}
          {!!q.trim() && !!quotes.data?.length && (
            <Command.Group heading={t('qt.title')}>
              {quotes.data.map((x) => (
                <Command.Item key={x.id} value={`quote teklif ${x.number} ${x.to_name} ${x.to_company ?? ''} ${x.id}`} onSelect={() => run(() => navigate(`/quotes/${x.id}`))}>
                  <FileText aria-hidden />
                  <span className="ellipsis">{x.number} · {x.to_name}</span>
                  <span className="hint faint">{t(`qt.status.${x.status}`)}</span>
                </Command.Item>
              ))}
            </Command.Group>
          )}
          {!!auto.data?.scenarios.length && (
            <Command.Group heading={t('k.scenarios')}>
              {auto.data.scenarios.map((s) => (
                <Command.Item key={s.id} value={`scenario ${s.name} ${s.id}`} onSelect={() => run(() => navigate(`/automations/${s.id}`))}>
                  <Workflow aria-hidden />
                  <span className="ellipsis">{s.name}</span>
                  <span className="hint faint">{s.is_active ? t('s.active') : t('s.off')}</span>
                </Command.Item>
              ))}
            </Command.Group>
          )}
        </Command.List>
        <div className="cmdk-foot" aria-hidden>
          <span><kbd>↑</kbd><kbd>↓</kbd> {t('k.nav')}</span>
          <span><kbd>↵</kbd> {t('k.open')}</span>
          <span><kbd>esc</kbd> {t('k.close')}</span>
        </div>
      </Command>
    </div>
  );
}
