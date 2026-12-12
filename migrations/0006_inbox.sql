-- Inbox: hello@ emails (the Worker's email handler stores them and still forwards them to Gmail)
-- and website form messages (one row per lead that wrote a message). Instagram DMs come later.

CREATE TABLE inbox (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL,                  -- email | form
  status       TEXT NOT NULL DEFAULT 'open',   -- open | done | spam
  auto         INTEGER NOT NULL DEFAULT 0,     -- newsletters, receipts, no-reply: not waiting for an answer
  from_email   TEXT,
  from_name    TEXT,
  to_email     TEXT,
  subject      TEXT,
  body         TEXT,                           -- plain text, capped
  snippet      TEXT,
  message_id   TEXT,                           -- RFC Message-ID: de-duplication and "open in Gmail"
  attachments  TEXT,                           -- JSON [{ name, type, size }]; files stay in Gmail
  lead_id      TEXT REFERENCES leads(id) ON DELETE SET NULL,
  client_id    TEXT REFERENCES clients(id) ON DELETE SET NULL,
  received_at  INTEGER NOT NULL,
  read_at      INTEGER,
  done_at      INTEGER,
  created_at   INTEGER NOT NULL
);
CREATE UNIQUE INDEX inbox_msgid ON inbox (message_id) WHERE message_id IS NOT NULL;
CREATE INDEX inbox_status ON inbox (status, received_at DESC);
CREATE INDEX inbox_from ON inbox (from_email);
CREATE INDEX inbox_lead ON inbox (lead_id);

-- Form messages already in the database: open while the lead still waits for a first reply.
INSERT INTO inbox (id, kind, status, from_email, from_name, subject, body, snippet, lead_id, received_at, read_at, done_at, created_at)
SELECT 'ib_' || l.id, 'form',
       CASE WHEN l.first_reply_at IS NULL AND l.stage = 'new' THEN 'open' ELSE 'done' END,
       l.email, l.name, NULL, l.message, substr(replace(l.message, char(10), ' '), 1, 160), l.id, l.created_at,
       CASE WHEN l.first_reply_at IS NULL THEN NULL ELSE l.first_reply_at END,
       CASE WHEN l.first_reply_at IS NULL THEN NULL ELSE l.first_reply_at END,
       l.created_at
FROM leads l
WHERE l.message IS NOT NULL AND trim(l.message) <> '' AND l.source != 'demo';
