import { useEffect, useState } from 'react';
import { Command } from 'cmdk';
import { useLocation } from 'wouter';
import { useQuery } from '@tanstack/react-query';
import { Workflow, Keyboard, Languages, RefreshCw, SunMoon } from 'lucide-react';
import { NAV } from './nav';
import { useI18n } from '../i18n';
import { usePrefs } from '../lib/prefs';
import { api } from '../lib/api';
import type { AutomationsResponse } from '../../shared/types';
import { useSyncMake } from '../pages/useSyncMake';

export function CommandBar({ open, onClose, onShortcuts }: { open: boolean; onClose: () => void; onShortcuts: () => void }) {
  const { t, lang, setLang } = useI18n();
  const { cycleTheme } = usePrefs();
  const [, navigate] = useLocation();
  const [q, setQ] = useState('');
  const sync = useSyncMake();
  const auto = useQuery({ queryKey: ['automations'], queryFn: () => api.get<AutomationsResponse>('/automations'), enabled: open });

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
