-- Payments (ödemeler): what each client owes, when, and whether it came in. Applied by hand to the remote D1 (see README).
CREATE TABLE payments (
  id           TEXT PRIMARY KEY,
  client_id    TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  project_id   TEXT REFERENCES projects(id) ON DELETE SET NULL,
  quote_id     TEXT REFERENCES quotes(id) ON DELETE SET NULL,
  label        TEXT NOT NULL,               -- Kapora, Kalan ödeme, Bakım (Ocak) …
  amount       REAL NOT NULL,
  currency     TEXT NOT NULL DEFAULT 'TRY',
  due_date     TEXT,                        -- YYYY-MM-DD (İstanbul day)
  paid_date    TEXT,                        -- YYYY-MM-DD; NULL = not paid yet
  reminded_at  INTEGER,                     -- last reminder sent
  note         TEXT,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX payments_client ON payments (client_id, due_date);
CREATE INDEX payments_open ON payments (paid_date, due_date);
CREATE INDEX payments_quote ON payments (quote_id);

-- Quotes made for a lead that later became a client now point at that client too.
UPDATE quotes SET client_id = (SELECT l.client_id FROM leads l WHERE l.id = quotes.lead_id)
WHERE client_id IS NULL AND lead_id IS NOT NULL;
