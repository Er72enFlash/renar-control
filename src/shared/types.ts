// Shapes shared by the Worker API and the app.

import type { Interest, Source, Stage } from './leads';
import type { Package, ProjectStatus } from './clients';
export type RunStatus = 'success' | 'warning' | 'error';
export type ConnectionStatus = 'not_connected' | 'ok' | 'error';

export interface Connection {
  id: string;
  status: ConnectionStatus;
  last_sync_at: number | null;
  last_ok_at: number | null;
  last_error: string | null;
  meta: Record<string, unknown> | null;
}

export interface ScenarioRow {
  id: number;
  name: string;
  is_active: number;
  is_invalid: number;
  scheduling: string | null;
  dlq_count: number;
  last_edit_at: number | null;
  description: string | null;
  runbook: string | null;
  watched: number;
  last_run_at: number | null;
  last_run_status: RunStatus | null;
  runs_24h: number;
  fails_24h: number;
  runs_7d: number;
  fails_7d: number;
  ops_cycle: number; // credits used by this scenario since Make's last reset (from synced runs)
}

export interface RunRow {
  id: string;
  scenario_id: number;
  scenario_name?: string;
  started_at: number;
  duration_ms: number | null;
  status: RunStatus;
  operations: number;
  centicredits: number;
  error_name: string | null;
  error_message: string | null;
}

export interface ScenarioEventRow {
  id: string;
  scenario_id: number;
  at: number;
  type: string;
  author: string | null;
  detail: string | null;
}

export interface UsageDay {
  date: string;
  operations: number;
  centicredits: number;
}

export interface Budget {
  plan: string | null;
  limit: number | null;            // credits per cycle
  used: number | null;             // credits used this cycle
  last_reset_at: number | null;
  next_reset_at: number | null;
  daily_avg_7d: number | null;
  projected_end: number | null;    // credits projected by next reset
  runs_out_at: number | null;      // null = will not run out this cycle
  override_limit: number | null;
}

export interface AutomationsResponse {
  connection: Connection;
  scenarios: ScenarioRow[];
  budget: Budget;
  usage: UsageDay[];
  errors: RunRow[];
  recent: Record<string, Array<Pick<RunRow, 'id' | 'status' | 'started_at'>>>;
}

export interface ScenarioDetailResponse {
  scenario: ScenarioRow;
  runs: RunRow[];
  events: ScenarioEventRow[];
  make_url: string;
}

export interface ActivityRow {
  id: number;
  at: number;
  actor: string;
  kind: string;
  entity_type: string | null;
  entity_id: string | null;
  summary: string;
  data?: Record<string, unknown> | null;
}

export interface NoteRow {
  id: string;
  entity_type: string;
  entity_id: string;
  body: string;
  created_at: number;
  updated_at: number;
}

export interface TaskRow {
  id: string;
  entity_type: string | null;
  entity_id: string | null;
  title: string;
  due_at: number | null;
  done_at: number | null;
  created_at: number;
}

export interface AlertRule {
  id: string;
  enabled: number;
  threshold: number | null;
}

export interface AlertRow {
  id: number;
  rule: string;
  fired_at: number;
  message: string;
  delivered: number;
  deliver_error: string | null;
}

export interface SettingsResponse {
  connections: Connection[];
  rules: AlertRule[];
  alerts: AlertRow[];
  secrets: Record<string, boolean>; // which secrets are set (never the values)
  telegram: { chat_id: string | null; chat_title: string | null };
  email: {
    to: string | null; // where alerts go
    saved: boolean; // false = falling back to the Access login email
    binding: boolean; // the Worker can send email
    digest: DigestSettings;
    digest_sent_on: string | null; // YYYY-MM-DD (İstanbul)
  };
}

export interface DigestSettings {
  enabled: boolean;
  lang: 'tr' | 'en';
}

export interface MeResponse {
  email: string;
  dev: boolean;
}

// ---------- leads ----------


export interface LeadRow {
  id: string;
  source: Source;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  website: string | null;
  instagram: string | null;
  language: 'tr' | 'en';
  interest: Interest;
  message: string | null;
  stage: Stage;
  lost_reason: string | null;
  next_step: string | null;
  next_step_at: number | null;
  call_at: number | null;
  first_reply_at: number | null;
  last_contact_at: number | null;
  sector: string | null;
  budget: string | null;
  problems: string | null;
  wants_call: number | null;
  package: string | null;
  has_business: string | null;
  demo: string | null;
  page: string | null;
  client_id?: string | null;
  created_at: number;
  updated_at: number;
}

// ---------- clients and projects ----------

export interface ClientRow {
  id: string;
  name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  instagram: string | null;
  website: string | null;
  language: 'tr' | 'en';
  lead_id: string | null;
  created_at: number;
  updated_at: number;
}

export interface ClientListRow extends ClientRow {
  projects: number;
  open_projects: number;
  next_due: string | null; // earliest due date of an open project
}

export interface ProjectRow {
  id: string;
  client_id: string;
  name: string;
  package: Package;
  status: ProjectStatus;
  start_date: string | null; // YYYY-MM-DD
  due_date: string | null;
  handed_over_at: number | null;
  handover_notes: string | null;
  created_at: number;
  updated_at: number;
}

export interface ProjectListRow extends ProjectRow {
  client_name: string;
  done: number;
  total: number;
}

export interface ChecklistItem {
  id: string;
  project_id: string;
  label: string;
  position: number;
  done_at: number | null;
}

export interface ClientDetail {
  client: ClientRow;
  projects: ProjectListRow[];
  lead: Pick<LeadRow, 'id' | 'name' | 'stage' | 'created_at'> | null;
}

export interface ProjectDetail {
  project: ProjectListRow;
  checklist: ChecklistItem[];
}

export interface ImportResult {
  kind: 'enquiries' | 'demo_leads' | null;
  total: number;
  created: number;
  duplicates: number;
  invalid: number;
  dry_run: boolean;
}

export interface TodayResponse {
  leads_7d: number;
  leads_prev_7d: number;
  demo_7d: number;                  // of leads_7d, people who only tried a demo
  first_reply_hours: number | null; // median over leads that got a reply in the last 30 days
  replied_n: number;
  waiting: Array<Pick<LeadRow, 'id' | 'name' | 'source' | 'sector' | 'demo' | 'created_at' | 'company' | 'language' | 'phone' | 'email' | 'stage' | 'call_at' | 'first_reply_at'>>;
  calls: Array<Pick<LeadRow, 'id' | 'name' | 'call_at'>>;
  followups: Array<Pick<LeadRow, 'id' | 'name' | 'next_step' | 'next_step_at' | 'stage'>>;
  nudges: Nudge[];                  // gone quiet, or a quote about to run out
  site: { ok: boolean; down: string[]; checked_at: number; uptime_7d: number | null } | null; // null = never checked
  visitors: { last_7d: number; prev_7d: number | null } | null;                             // null = analytics not connected
  projects_due: Array<Pick<ProjectListRow, 'id' | 'name' | 'client_name' | 'due_date' | 'status'>>; // open projects due within 3 days or late
  projects_open: number;
  content: { last_at: number | null; next: string; planned: boolean } | null; // posting rhythm: one post every 2 days
  payments: PaymentListRow[];       // due today, or late and not reminded in the last 3 days
  inbox_open: number;               // open, non-automatic inbox items (rail count)
  mail: InboxListRow[];             // hello@ emails a person wrote, still open (form messages show as waiting leads)
}

// ---------- website ----------

export interface Feed<T> {
  state: ConnectionStatus;
  error: string | null;
  fetched_at: number | null;
  data: T | null;
}

export interface SiteUrlStatus {
  url: string;
  checked_at: number | null;
  ok: boolean | null;
  status: number | null;
  ms: number | null;
  error: string | null;
  since: number | null;          // when the current up/down state began (null = always)
  uptime_24h: number | null;
  uptime_7d: number | null;
  uptime_30d: number | null;
  median_ms_24h: number | null;
}

export interface SiteIncident {
  url: string;
  start: number;
  end: number | null;            // null = still down
  error: string | null;
  checks: number;
}

export interface Analytics {
  days: Array<{ date: string; visits: number; views: number }>;
  pages: Array<{ path: string; views: number }>;
  referrers: Array<{ host: string; visits: number }>;
  countries: Array<{ name: string; visits: number }>;
  devices: Array<{ name: string; visits: number }>;
}

export interface Deploy {
  repo: string;
  sha: string;
  message: string;
  at: number;
  url: string;
  build: 'success' | 'failure' | 'running' | 'none';
  build_url: string | null;
}

export interface WebsiteResponse {
  status: SiteUrlStatus[];
  series: Array<{ at: number; url: string; ok: number; ms: number }>;
  incidents: SiteIncident[];
  analytics: Feed<Analytics>;
  deploys: Feed<Deploy[]>;
}

// ---------- content ----------

export const POST_STAGES = ['idea', 'script', 'designed', 'qa_passed', 'scheduled', 'posted'] as const;
export type PostStage = (typeof POST_STAGES)[number];
export const POST_FORMATS = ['carousel', 'reel', 'single', 'story'] as const;
export type PostFormat = (typeof POST_FORMATS)[number];
/** Final checks before a post goes out (from the renar-content-qa rules). */
export const QA_CHECKS = ['sizes', 'order', 'spelling', 'brand', 'demo_label', 'personal_data', 'claims', 'caption'] as const;
export type QaCheck = (typeof QA_CHECKS)[number];

export interface PostResults {
  reach?: number | null;
  likes?: number | null;
  comments?: number | null;
  saves?: number | null;
  shares?: number | null;
  follows?: number | null;
}

export interface PostRow {
  id: string;
  title: string;
  format: PostFormat;
  stage: PostStage;
  planned_date: string | null; // YYYY-MM-DD
  posted_at: number | null;
  caption_tr: string | null;
  caption_en: string | null;
  qa: Partial<Record<QaCheck, number>> | null; // check → when ticked
  results: PostResults | null;               // typed in by hand when Instagram is not connected
  instagram_url: string | null;
  created_at: number;
  updated_at: number;
}

export interface IgMedia {
  id: string;
  caption: string | null;
  type: string;            // IMAGE | VIDEO | CAROUSEL_ALBUM
  product: string | null;  // FEED | REELS | STORY
  permalink: string;
  at: number;
  likes: number | null;
  comments: number | null;
  reach: number | null;
  saved: number | null;
  shares: number | null;
  views: number | null;
  interactions: number | null;
}

export interface Instagram {
  username: string;
  name: string | null;
  followers: number | null;
  follows: number | null;
  media_count: number | null;
  media: IgMedia[];
  followers_history: Array<{ date: string; n: number }>; // one point per day, recorded by Renar Control
}

export interface ContentResponse {
  posts: PostRow[];
  instagram: Feed<Instagram>;
}

// ---------- replies ----------

export type { ReplyTemplate } from './replies';
export type { Nudge } from './followups';
import type { Nudge } from './followups';

// ---------- quotes ----------

export interface QuoteRow {
  id: string;
  number: string;
  lead_id: string | null;
  client_id: string | null;
  to_name: string;
  to_company: string | null;
  to_email: string | null;
  language: 'tr' | 'en';
  currency: string;
  status: 'draft' | 'sent' | 'accepted' | 'declined';
  intro: string | null;
  terms: string | null;
  valid_until: string | null;
  discount: number;
  vat_rate: number;
  total: number;
  sent_at: number | null;
  decided_at: number | null;
  followed_up_at: number | null;
  snooze_until: number | null;
  created_at: number;
  updated_at: number;
}

export interface QuoteItemRow {
  id: string;
  quote_id: string;
  position: number;
  kind: 'work' | 'tool';
  title: string;
  detail: string | null;
  qty: number;
  unit_price: number;
}

export interface QuoteListRow extends QuoteRow {
  lead_name: string | null;
  client_name: string | null;
}

export interface QuoteDetailResponse {
  quote: QuoteRow;
  items: QuoteItemRow[];
  lead: { id: string; name: string; phone: string | null; stage: string; client_id: string | null } | null;
  client: { id: string; name: string; phone: string | null } | null;
}

// ---------- payments ----------

export interface PaymentRow {
  id: string;
  client_id: string;
  project_id: string | null;
  quote_id: string | null;
  label: string;
  amount: number;
  currency: string;
  due_date: string | null;
  paid_date: string | null;
  reminded_at: number | null;
  note: string | null;
  created_at: number;
  updated_at: number;
}

/** A payment with what is needed to show it and to send a reminder. */
export interface PaymentListRow extends PaymentRow {
  client_name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  language: 'tr' | 'en';
  project_name: string | null;
  quote_number: string | null;
}

// ---------- reports ----------

export interface ReportMonth {
  month: string;                         // YYYY-MM
  leads: number;                         // not demo
  demo: number;                          // demo signups
  sources: Array<{ source: string; n: number }>;
  first_reply_hours: number | null;      // median, leads of this month that got a reply
  replied_n: number;
  calls: number;                         // calls held or booked this month
  quotes_sent: number;
  quotes_accepted: number;
  quotes_declined: number;
  accepted_value: Array<[string, number]>;
  clients_new: number;
  projects_started: number;
  projects_done: number;
  projects_on_time: number;              // of projects_done, handed over on or before the due date
  money_in: Array<[string, number]>;
  money_in_n: number;
  posts: number;
  make_credits: number | null;           // null = no usage data for this month
  failed_runs: number;
  uptime: number | null;                 // 0..1, null = no checks
}

export interface ReportsResponse {
  month: ReportMonth;
  prev: ReportMonth;
  trend: Array<{ month: string; leads: number; money_in: number; clients_new: number }>; // last 12 months, money in TRY
  owed: Array<[string, number]>;         // not paid today
  late: Array<[string, number]>;
  first_month: string | null;            // first month with any data
}

// ---------- inbox ----------

export interface InboxAttachment { name: string; type: string; size: number }

export interface InboxListRow {
  id: string;
  kind: 'email' | 'form';
  status: 'open' | 'done' | 'spam';
  auto: number;
  from_email: string | null;
  from_name: string | null;
  subject: string | null;
  snippet: string | null;
  lead_id: string | null;
  client_id: string | null;
  lead_name: string | null;
  lead_stage: Stage | null;
  client_name: string | null;
  received_at: number;
  read_at: number | null;
  done_at: number | null;
  has_files: number;
}

export interface InboxItem extends InboxListRow {
  to_email: string | null;
  body: string | null;
  message_id: string | null;
  attachments: InboxAttachment[];
  thread: InboxListRow[];   // other mail from the same address, newest first
  lead: Pick<LeadRow, 'id' | 'name' | 'source' | 'stage' | 'language' | 'company' | 'sector' | 'phone' | 'email' | 'call_at' | 'first_reply_at'> | null;
}

export interface InboxResponse {
  items: InboxListRow[];
  counts: Record<'open' | 'auto' | 'done' | 'spam', number>;
  email_connected: boolean;          // an email has reached the Worker at least once
  last_email_at: number | null;
  instagram: boolean;                // Instagram DMs (not built yet; false = say so)
}
