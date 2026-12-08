// Client and project vocabulary, shared by the Worker and the app.
import type { Interest } from './leads';

export const PACKAGES = ['website', 'automation', 'both'] as const;
export type Package = (typeof PACKAGES)[number];

export const PROJECT_STATUSES = ['onboarding', 'in_progress', 'review', 'handed_over', 'paused'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
/** Statuses that still need work from Renar. */
export const OPEN_STATUSES: ProjectStatus[] = ['onboarding', 'in_progress', 'review'];

/** Upper end of the delivery times promised on renarstudio.com (website and automation 1–2 weeks, bundle 2–3 weeks). */
export const PACKAGE_DAYS: Record<Package, number> = { website: 14, automation: 14, both: 21 };

export function packageFromInterest(i: Interest | null | undefined): Package {
  return i === 'automation' || i === 'both' ? i : 'website';
}

/** Add days to a YYYY-MM-DD date. */
export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Today's date in İstanbul (UTC+3 all year), as YYYY-MM-DD. */
export function istanbulToday(t = Date.now()): string {
  return new Date(t + 3 * 3_600_000).toISOString().slice(0, 10);
}

const SITE = {
  en: ['Get logo, texts and photos', 'Get domain and hosting access', 'Design draft', 'Client feedback on the design', 'Build all pages', 'Phone and tablet check', 'SEO basics: titles, descriptions, sitemap', 'Test the contact form', 'Launch on the domain'],
  tr: ['Logo, metin ve fotoğrafları al', 'Alan adı ve hosting erişimini al', 'Tasarım taslağı', 'Tasarım için müşteri geri bildirimi', 'Tüm sayfaları kur', 'Telefon ve tablet kontrolü', 'SEO temelleri: başlıklar, açıklamalar, site haritası', 'İletişim formunu test et', 'Alan adında yayına al'],
};
const AUTO = {
  en: ['Map the current process', 'Get access to the tools', 'Build the scenario', 'Test with real data', 'Client review', 'Go live', 'Watch the first week of runs'],
  tr: ['Mevcut süreci çıkar', 'Araçlara erişim al', 'Senaryoyu kur', 'Gerçek veriyle test et', 'Müşteri incelemesi', 'Canlıya al', 'İlk haftanın çalışmalarını izle'],
};
const KICKOFF = { en: 'Kickoff call', tr: 'Tanışma görüşmesi' };
const HANDOVER = {
  website: { en: 'Handover: short training and logins', tr: 'Teslim: kısa eğitim ve giriş bilgileri' },
  automation: { en: 'Handover: how it works, what to do if it stops', tr: 'Teslim: nasıl çalışır, durursa ne yapılır' },
  both: { en: 'Handover: site training, how the automation works', tr: 'Teslim: site eğitimi, otomasyon nasıl çalışır' },
};

/** The default checklist for a new project, in the language Eren works in. */
export function defaultChecklist(pkg: Package, lang: 'tr' | 'en'): string[] {
  const middle = pkg === 'website' ? SITE[lang] : pkg === 'automation' ? AUTO[lang] : [...SITE[lang], ...AUTO[lang]];
  return [KICKOFF[lang], ...middle, HANDOVER[pkg][lang]];
}
