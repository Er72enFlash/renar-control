-- Renar Control · initial schema
-- Times: *_at columns are INTEGER unix milliseconds (UTC). *_date columns are TEXT 'YYYY-MM-DD' (İstanbul day).
-- Polymorphic links (notes, tasks, activity) use entity_type + entity_id.

PRAGMA foreign_keys = ON;

-- ---------- core ----------

CREATE TABLE settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,             -- JSON
  updated_at  INTEGER NOT NULL
);

-- One row per outside service. status: not_connected | ok | error
CREATE TABLE connections (
  id            TEXT PRIMARY KEY,        -- make | telegram | cf_analytics | github | calcom | make_webhook
  status        TEXT NOT NULL DEFAULT 'not_connected',
  last_sync_at  INTEGER,
  last_ok_at    INTEGER,
  last_error    TEXT,
  meta          TEXT                     -- JSON (plan, limits, chat title…)
);

-- Timeline + feed + audit log in one place.
CREATE TABLE activity (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  at           INTEGER NOT NULL,
  actor        TEXT NOT NULL,            -- eren | system | make | calcom | telegram
  kind         TEXT NOT NULL,            -- lead.created, lead.stage, scenario.failed, scenario.toggled, note.added …
  entity_type  TEXT,                     -- lead | client | project | scenario | post | site
  entity_id    TEXT,
  summary      TEXT NOT NULL,
  data         TEXT                      -- JSON
);
CREATE INDEX activity_at ON activity (at DESC);
CREATE INDEX activity_entity ON activity (entity_type, entity_id, at DESC);

CREATE TABLE notes (
  id           TEXT PRIMARY KEY,
  entity_type  TEXT NOT NULL,
  entity_id    TEXT NOT NULL,
  body         TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX notes_entity ON notes (entity_type, entity_id, created_at DESC);

CREATE TABLE tasks (
  id           TEXT PRIMARY KEY,
  entity_type  TEXT,                     -- null = free task
  entity_id    TEXT,
  title        TEXT NOT NULL,
  due_at       INTEGER,
  done_at      INTEGER,
  created_at   INTEGER NOT NULL
);
CREATE INDEX tasks_open ON tasks (done_at, due_at);
CREATE INDEX tasks_entity ON tasks (entity_type, entity_id);

-- ---------- leads ----------

CREATE TABLE leads (
  id              TEXT PRIMARY KEY,
  source          TEXT NOT NULL,         -- contact_form | demo_form_lead | demo_form_booking | instagram_dm | calcom | manual | import
  external_id     TEXT,                  -- id in the source system, for de-duplication
  name            TEXT NOT NULL,
  email           TEXT,
  phone           TEXT,
  company         TEXT,
  instagram       TEXT,
  website         TEXT,
  language        TEXT NOT NULL DEFAULT 'tr',  -- tr | en
  interest        TEXT NOT NULL DEFAULT 'unknown', -- website | automation | both | unknown
  message         TEXT,
  stage           TEXT NOT NULL DEFAULT 'new', -- new | contacted | call_booked | proposal_sent | won | lost
  lost_reason     TEXT,
  next_step       TEXT,
  next_step_at    INTEGER,
  call_at         INTEGER,               -- booked call time (Cal.com)
  first_reply_at  INTEGER,
  last_contact_at INTEGER,
  client_id       TEXT REFERENCES clients(id) ON DELETE SET NULL,
  raw             TEXT,                  -- JSON payload as received
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);
CREATE UNIQUE INDEX leads_source_ext ON leads (source, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX leads_stage ON leads (stage, created_at DESC);
CREATE INDEX leads_next ON leads (next_step_at) WHERE next_step_at IS NOT NULL;
CREATE INDEX leads_email ON leads (email);

-- ---------- clients & projects ----------

CREATE TABLE clients (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  contact_name  TEXT,
  email         TEXT,
  phone         TEXT,
  instagram     TEXT,
  website       TEXT,
  language      TEXT NOT NULL DEFAULT 'tr',
  lead_id       TEXT,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE projects (
  id              TEXT PRIMARY KEY,
  client_id       TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  package         TEXT NOT NULL,         -- website (1–1.5 wk) | automation (1 wk) | both (2 wk)
  status          TEXT NOT NULL DEFAULT 'onboarding', -- onboarding | in_progress | review | handed_over | paused
  start_date      TEXT,
  due_date        TEXT,
  handed_over_at  INTEGER,
  handover_notes  TEXT,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);
CREATE INDEX projects_client ON projects (client_id);
CREATE INDEX projects_status ON projects (status, due_date);

CREATE TABLE project_checklist (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  label       TEXT NOT NULL,
  position    INTEGER NOT NULL,
  done_at     INTEGER
);
CREATE INDEX checklist_project ON project_checklist (project_id, position);

CREATE TABLE milestones (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  due_date    TEXT,
  position    INTEGER NOT NULL,
  done_at     INTEGER
);
CREATE INDEX milestones_due ON milestones (done_at, due_date);

-- ---------- automations (Make) ----------

CREATE TABLE scenarios (
  id               INTEGER PRIMARY KEY,  -- Make scenario id
  name             TEXT NOT NULL,
  is_active        INTEGER NOT NULL,
  is_invalid       INTEGER NOT NULL DEFAULT 0,
  scheduling       TEXT,                 -- immediately | on-demand | indefinitely | …
  hook_id          INTEGER,
  dlq_count        INTEGER NOT NULL DEFAULT 0,
  last_edit_at     INTEGER,
  created_at       INTEGER,
  description      TEXT,
  runbook          TEXT,                 -- Eren's own notes: what it does, what to do when it fails
  watched          INTEGER NOT NULL DEFAULT 1,  -- 0 = hide from alerts
  deleted          INTEGER NOT NULL DEFAULT 0,  -- gone from Make
  synced_at        INTEGER NOT NULL
);

-- status: success | warning | error
CREATE TABLE scenario_runs (
  id              TEXT PRIMARY KEY,      -- Make execution id
  scenario_id     INTEGER NOT NULL,
  started_at      INTEGER NOT NULL,
  ended_at        INTEGER,
  duration_ms     INTEGER,
  status          TEXT NOT NULL,
  operations      INTEGER NOT NULL DEFAULT 0,
  centicredits    INTEGER NOT NULL DEFAULT 0,
  transfer        INTEGER NOT NULL DEFAULT 0,
  error_name      TEXT,
  error_message   TEXT
);
CREATE INDEX runs_scenario ON scenario_runs (scenario_id, started_at DESC);
CREATE INDEX runs_at ON scenario_runs (started_at DESC);
CREATE INDEX runs_status ON scenario_runs (status, started_at DESC);

-- Scenario-level events that are not runs (turned on/off, edited, auto-deactivated).
CREATE TABLE scenario_events (
  id           TEXT PRIMARY KEY,         -- Make log imtId
  scenario_id  INTEGER NOT NULL,
  at           INTEGER NOT NULL,
  type         TEXT NOT NULL,            -- start | stop | modify | warning
  author       TEXT,
  detail       TEXT
);
CREATE INDEX scenario_events_s ON scenario_events (scenario_id, at DESC);

-- Organisation usage per day as Make reports it.
CREATE TABLE make_usage_daily (
  date          TEXT PRIMARY KEY,
  operations    INTEGER NOT NULL,
  centicredits  INTEGER NOT NULL DEFAULT 0,
  transfer      INTEGER NOT NULL DEFAULT 0
);

-- ---------- alerts ----------

CREATE TABLE alert_rules (
  id         TEXT PRIMARY KEY,           -- new_lead | run_failed | scenario_off | site_down | ops_80
  enabled    INTEGER NOT NULL DEFAULT 1,
  threshold  REAL
);

-- One row per fired alert. dedupe_key stops repeats (e.g. run id, or 'ops_80:2026-12').
CREATE TABLE alerts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  rule         TEXT NOT NULL,
  dedupe_key   TEXT NOT NULL UNIQUE,
  fired_at     INTEGER NOT NULL,
  message      TEXT NOT NULL,
  delivered    INTEGER NOT NULL DEFAULT 0,
  deliver_error TEXT
);
CREATE INDEX alerts_fired ON alerts (fired_at DESC);

-- ---------- templates ----------

CREATE TABLE templates (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,             -- lead_reply
  name        TEXT NOT NULL,
  language    TEXT NOT NULL,             -- tr | en
  subject     TEXT,
  body        TEXT NOT NULL,
  position    INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL
);

-- ---------- content ----------

CREATE TABLE posts (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  format        TEXT NOT NULL DEFAULT 'carousel', -- carousel | reel | single | story
  stage         TEXT NOT NULL DEFAULT 'idea',     -- idea | script | designed | qa_passed | scheduled | posted
  is_idea_bank  INTEGER NOT NULL DEFAULT 0,
  planned_date  TEXT,
  posted_at     INTEGER,
  caption_tr    TEXT,
  caption_en    TEXT,
  files         TEXT,                    -- JSON [{name,url}]
  qa            TEXT,                    -- JSON {checkKey: doneAt}
  results       TEXT,                    -- JSON {reach,likes,comments,saves,shares,follows, typed_at}
  instagram_url TEXT,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE INDEX posts_stage ON posts (stage, planned_date);

-- ---------- website ----------

CREATE TABLE site_checks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  at          INTEGER NOT NULL,
  url         TEXT NOT NULL,
  ok          INTEGER NOT NULL,
  status      INTEGER,
  ms          INTEGER,
  error       TEXT
);
CREATE INDEX site_checks_at ON site_checks (url, at DESC);

-- Small JSON cache for pulled data (analytics, GitHub deploys).
CREATE TABLE cache (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  fetched_at  INTEGER NOT NULL
);

-- ---------- defaults ----------

INSERT INTO alert_rules (id, enabled, threshold) VALUES
  ('new_lead', 1, NULL),
  ('run_failed', 1, NULL),
  ('scenario_off', 1, NULL),
  ('site_down', 1, NULL),
  ('ops_80', 1, 0.8);

INSERT INTO connections (id, status) VALUES
  ('make', 'not_connected'),
  ('telegram', 'not_connected'),
  ('make_webhook', 'not_connected'),
  ('calcom', 'not_connected'),
  ('cf_analytics', 'not_connected'),
  ('github', 'not_connected');
