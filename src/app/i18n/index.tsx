import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { tr } from './tr';
import { en } from './en';

export type Lang = 'tr' | 'en';
export type Dict = typeof en;
export type Key = keyof Dict;

const dicts: Record<Lang, Dict> = { tr, en };

interface I18n {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: Key, vars?: Record<string, string | number>) => string;
  locale: string;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem('rc-lang') === 'en' ? 'en' : 'tr'));
  const setLang = useCallback((l: Lang) => {
    localStorage.setItem('rc-lang', l);
    document.documentElement.lang = l;
    setLangState(l);
  }, []);
  const t = useCallback(
    (key: Key, vars?: Record<string, string | number>) => {
      let s: string = dicts[lang][key] ?? en[key] ?? key;
      if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
      return s;
    },
    [lang],
  );
  const value = useMemo(() => ({ lang, setLang, t, locale: lang === 'tr' ? 'tr-TR' : 'en-GB' }), [lang, setLang, t]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const c = useContext(Ctx);
  if (!c) throw new Error('I18nProvider missing');
  return c;
}
