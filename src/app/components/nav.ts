import { Workflow, CalendarDays, FileBarChart2, FileText, Globe, Inbox, LayoutList, Settings, Sun, Users, Wallet } from 'lucide-react';
import type { Key } from '../i18n';

export interface NavItem {
  path: string;
  label: Key;
  icon: typeof Sun;
  key: string;     // g + key
  group: 'run' | 'watch' | 'later' | 'end';
  later?: boolean;
  phone?: Key;     // short label in the phone tab bar
}

export const NAV: NavItem[] = [
  { path: '/', label: 'nav.today', icon: Sun, key: 't', group: 'run', phone: 'nav.today' },
  { path: '/leads', label: 'nav.leads', icon: LayoutList, key: 'l', group: 'run', phone: 'nav.leads.short' },
  { path: '/quotes', label: 'nav.quotes', icon: FileText, key: 'q', group: 'run' },
  { path: '/clients', label: 'nav.clients', icon: Users, key: 'c', group: 'run' },
  { path: '/payments', label: 'nav.payments', icon: Wallet, key: 'p', group: 'run' },
  { path: '/content', label: 'nav.content', icon: CalendarDays, key: 'o', group: 'run' },
  { path: '/automations', label: 'nav.automations', icon: Workflow, key: 'a', group: 'watch' },
  { path: '/website', label: 'nav.website', icon: Globe, key: 'w', group: 'watch' },
  { path: '/inbox', label: 'nav.inbox', icon: Inbox, key: 'i', group: 'later', later: true, phone: 'nav.inbox.short' },
  { path: '/reports', label: 'nav.reports', icon: FileBarChart2, key: 'r', group: 'watch' },
  { path: '/settings', label: 'nav.settings', icon: Settings, key: 's', group: 'end' },
];
