-- Follow-ups: when a quote without a lead was last chased, and until when it is snoozed.
-- Plus the "lead waiting" alert (threshold = hours). Applied by hand to the remote D1 (see README).
ALTER TABLE quotes ADD COLUMN followed_up_at INTEGER;
ALTER TABLE quotes ADD COLUMN snooze_until INTEGER;
INSERT OR IGNORE INTO alert_rules (id, enabled, threshold) VALUES ('lead_waiting', 1, 4);
