import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Menu, Monitor, Moon, Search, Sun } from 'lucide-react';
import { NAV } from './nav';
import { CommandBar } from './CommandBar';
import { isTyping } from './DataTable';
import { useI18n } from '../i18n';
import { usePrefs } from '../lib/prefs';
import { api } from '../lib/api';
import type { AutomationsResponse, MeResponse, TodayResponse } from '../../shared/types';

interface ShellCtx { openCommand: () => void; openMenu: () => void }
const Ctx = createContext<ShellCtx>({ openCommand: () => {}, openMenu: () => {} });

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? '⌘' : 'Ctrl';

function isActive(path: string, loc: string) {
  return path === '/' ? loc === '/' : loc === path || loc.startsWith(path + '/');
}

export function Shell({ children }: { children: ReactNode }) {
  const { t, lang, setLang } = useI18n();
  const { theme, setTheme } = usePrefs();
  const [loc, navigate] = useLocation();
  const [cmd, setCmd] = useState(false);
  const [menu, setMenu] = useState(false);
  const [keys, setKeys] = useState(false);
  const keysRef = useRef<HTMLDialogElement>(null);
  const me = useQuery({ queryKey: ['me'], queryFn: () => api.get<MeResponse>('/me'), staleTime: Infinity, refetchInterval: false });
  const auto = useQuery({ queryKey: ['automations'], queryFn: () => api.get<AutomationsResponse>('/automations') });
  const today = useQuery({ queryKey: ['today'], queryFn: () => api.get<TodayResponse>('/today') });
  const fails24 = auto.data?.scenarios.reduce((n, s) => n + s.fails_24h, 0) ?? 0;
  const waiting = today.data?.waiting.length ?? 0;
  const inboxOpen = today.data?.inbox_open ?? 0;

  // close the phone menu on navigation
  useEffect(() => setMenu(false), [loc]);

  useEffect(() => {
    const d = keysRef.current;
    if (!d) return;
    if (keys && !d.open) d.showModal();
    if (!keys && d.open) d.close();
  }, [keys]);

  // global shortcuts: Cmd/Ctrl+K, g + letter, ?
  useEffect(() => {
    let g = 0;
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmd((v) => !v);
        return;
      }
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '?') {
        e.preventDefault();
        setKeys(true);
        return;
      }
      if (e.key === 'g') {
        g = Date.now();
        return;
      }
      if (g && Date.now() - g < 1200) {
        const item = NAV.find((n) => n.key === e.key.toLowerCase());
        g = 0;
        if (item) {
          e.preventDefault();
          e.stopImmediatePropagation(); // the second key belongs to "go to", not to page shortcuts
          navigate(item.path);
        }
      }
    };
    // capture phase: runs before page-level shortcut listeners
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [navigate]);

  const openCommand = useCallback(() => setCmd(true), []);
  const openMenu = useCallback(() => setMenu(true), []);

  const groups: Array<{ id: (typeof NAV)[number]['group']; label?: string }> = [
    { id: 'run' },
    { id: 'watch', label: t('nav.group.watch') },
    { id: 'later', label: t('nav.group.later') },
    { id: 'end' },
  ];

  return (
    <Ctx.Provider value={{ openCommand, openMenu }}>
      <div className="shell">
        <aside className="rail" data-open={menu} aria-label="Renar Control">
          <Link href="/" className="rail-brand">
            <img src="/brand/renar-mark-white.svg" alt="" width="30" height="18" />
            <b>
              Renar <span>Control</span>
            </b>
          </Link>
          <button className="rail-search" onClick={() => setCmd(true)}>
            <Search size={14} aria-hidden />
            {t('nav.search')}
            <kbd>{MOD}</kbd>
            <kbd style={{ marginLeft: 0 }}>K</kbd>
          </button>
          <nav aria-label={t('nav.menu')}>
            {groups.filter((g) => NAV.some((n) => n.group === g.id)).map((g) => (
              <div key={g.id} style={g.id === 'end' ? { marginTop: 14 } : undefined}>
                {g.label && <div className="rail-group">{g.label}</div>}
                {NAV.filter((n) => n.group === g.id).map((n) => (
                  <Link key={n.path} href={n.path} className="nav-item" aria-current={isActive(n.path, loc) ? 'page' : undefined}>
                    <n.icon aria-hidden />
                    {t(n.label)}
                    {n.path === '/automations' && fails24 > 0 && <span className="count bad">{t('nav.failed', { n: fails24 })}</span>}
                    {n.path === '/leads' && waiting > 0 && <span className="count num" title={t('nav.waiting', { n: waiting })}>{waiting}<span className="sr-only"> {t('nav.waiting', { n: waiting })}</span></span>}
                    {n.path === '/inbox' && inboxOpen > 0 && <span className="count num" title={t('nav.inbox_open', { n: inboxOpen })}>{inboxOpen}<span className="sr-only"> {t('nav.inbox_open', { n: inboxOpen })}</span></span>}
                    {n.later && <span className="later">{t('nav.later')}</span>}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          <div className="rail-foot">
            <div className="rail-row">
              <div className="seg" role="group" aria-label={t('c.theme')}>
                {(
                  [
                    ['system', Monitor, 'c.theme.system'],
                    ['light', Sun, 'c.theme.light'],
                    ['dark', Moon, 'c.theme.dark'],
                  ] as const
                ).map(([v, Icon, label]) => (
                  <button key={v} aria-pressed={theme === v} onClick={() => setTheme(v)} title={t(label)} aria-label={t(label)}>
                    <Icon aria-hidden />
                  </button>
                ))}
              </div>
              <div className="seg" role="group" aria-label={t('c.lang')} style={{ marginLeft: 'auto' }}>
                {(['tr', 'en'] as const).map((l) => (
                  <button key={l} aria-pressed={lang === l} onClick={() => setLang(l)}>
                    {l.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
            <div className="rail-row">
              <span className="rail-user ellipsis" title={me.data?.email}>
                {me.data?.email ?? ''}
              </span>
              <button className="btn btn-ghost btn-sm desktop-only" style={{ color: 'var(--rail-text-3)' }} onClick={() => setKeys(true)} aria-label={t('c.shortcuts')}>
                <kbd>?</kbd>
              </button>
            </div>
          </div>
        </aside>
        {menu && <div className="rail-scrim" onClick={() => setMenu(false)} />}

        <div className="main">{children}</div>

        <nav className="tabbar" aria-label={t('nav.menu')}>
          {NAV.filter((n) => n.phone).map((n) => (
            <Link key={n.path} href={n.path} aria-current={isActive(n.path, loc) ? 'page' : undefined}>
              <n.icon aria-hidden />
              {t(n.phone!)}
            </Link>
          ))}
          <button onClick={() => setMenu(true)}>
            <Menu aria-hidden />
            {t('nav.menu')}
          </button>
        </nav>
      </div>

      <CommandBar open={cmd} onClose={() => setCmd(false)} onShortcuts={() => setKeys(true)} />

      <dialog ref={keysRef} onClose={() => setKeys(false)} aria-labelledby="keys-title">
        <div className="dlg">
          <div className="dlg-body">
            <h2 id="keys-title">{t('c.shortcuts')}</h2>
            <div className="keys" style={{ marginTop: 8 }}>
              <span>{t('sc.cmd')}</span><span><kbd>{MOD}</kbd><kbd>K</kbd></span>
              <span>{t('sc.goto')}</span><span><kbd>G</kbd><kbd>…</kbd></span>
              <span>{t('sc.rows')}</span><span><kbd>J</kbd><kbd>K</kbd></span>
              <span>{t('sc.open')}</span><span><kbd>↵</kbd></span>
              <span>{t('sc.sync')}</span><span><kbd>R</kbd></span>
              <span>{t('sc.new')}</span><span><kbd>N</kbd></span>
              <span>{t('sc.add_step')}</span><span><kbd>A</kbd></span>
              <span>{t('sc.search')}</span><span><kbd>/</kbd></span>
              <span>{t('sc.help')}</span><span><kbd>?</kbd></span>
            </div>
          </div>
          <div className="dlg-foot">
            <button className="btn" onClick={() => setKeys(false)} autoFocus>
              {t('c.close')}
            </button>
          </div>
        </div>
      </dialog>
    </Ctx.Provider>
  );
}

export function Page({ title, crumbs, actions, children }: { title: string; crumbs?: Array<{ href: string; label: string }>; actions?: ReactNode; children: ReactNode }) {
  const { openMenu, openCommand } = useContext(Ctx);
  const { t } = useI18n();
  useEffect(() => {
    document.title = `${title} · Renar Control`;
  }, [title]);
  return (
    <>
      <header className="topbar">
        <button className="btn btn-ghost btn-icon mobile-only" onClick={openMenu} aria-label={t('nav.menu')}>
          <Menu aria-hidden />
        </button>
        <div className="crumbs">
          {crumbs?.map((c) => (
            <span key={c.href} style={{ display: 'contents' }}>
              <Link href={c.href} className="desktop-only">{c.label}</Link>
              <ChevronRight aria-hidden className="desktop-only" />
            </span>
          ))}
          <h1 className="page-title ellipsis">{title}</h1>
        </div>
        <div className="topbar-end">
          {actions}
          <button className="btn btn-ghost btn-icon mobile-only" onClick={openCommand} aria-label={t('nav.search')}>
            <Search aria-hidden />
          </button>
        </div>
      </header>
      <main className="content" id="main">
        {children}
      </main>
    </>
  );
}
