-- Quotes (teklifler) with line items. Applied by hand to the remote D1 (see README).
CREATE TABLE quotes (
  id           TEXT PRIMARY KEY,
  number       TEXT NOT NULL UNIQUE,      -- RS-2026-001
  lead_id      TEXT REFERENCES leads(id) ON DELETE SET NULL,
  client_id    TEXT REFERENCES clients(id) ON DELETE SET NULL,
  to_name      TEXT NOT NULL,
  to_company   TEXT,
  to_email     TEXT,
  language     TEXT NOT NULL DEFAULT 'tr', -- tr | en
  currency     TEXT NOT NULL DEFAULT 'TRY',
  status       TEXT NOT NULL DEFAULT 'draft', -- draft | sent | accepted | declined
  intro        TEXT,
  terms        TEXT,
  valid_until  TEXT,                       -- YYYY-MM-DD
  discount     REAL NOT NULL DEFAULT 0,
  vat_rate     REAL NOT NULL DEFAULT 0,    -- 0.20 = 20 %
  total        REAL NOT NULL DEFAULT 0,    -- cached for lists
  sent_at      INTEGER,
  decided_at   INTEGER,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX quotes_lead ON quotes(lead_id);
CREATE INDEX quotes_client ON quotes(client_id);

CREATE TABLE quote_items (
  id          TEXT PRIMARY KEY,
  quote_id    TEXT NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'work', -- work (in the total) | tool (client pays the provider; estimate)
  title       TEXT NOT NULL,
  detail      TEXT,
  qty         REAL NOT NULL DEFAULT 1,
  unit_price  REAL NOT NULL DEFAULT 0
);
CREATE INDEX quote_items_quote ON quote_items(quote_id, position);
