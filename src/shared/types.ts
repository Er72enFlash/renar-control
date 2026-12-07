// Shapes shared by the Worker API and the app.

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
}

export interface MeResponse {
  email: string;
  dev: boolean;
}
