-- Fields the website contact form and demo forms collect (see Make "Renar Demo").
ALTER TABLE leads ADD COLUMN sector TEXT;
ALTER TABLE leads ADD COLUMN budget TEXT;
ALTER TABLE leads ADD COLUMN problems TEXT;
ALTER TABLE leads ADD COLUMN wants_call INTEGER;          -- 1 yes, 0 no, NULL unknown
ALTER TABLE leads ADD COLUMN package TEXT;                -- package clicked on the site
ALTER TABLE leads ADD COLUMN has_business TEXT;
ALTER TABLE leads ADD COLUMN demo TEXT;                   -- realestate | dental (demo tryers)
ALTER TABLE leads ADD COLUMN page TEXT;                   -- page the demo form was on
ALTER TABLE leads ADD COLUMN booking_uid TEXT;            -- Cal.com booking
CREATE INDEX leads_created ON leads (created_at DESC);
CREATE INDEX leads_call ON leads (call_at) WHERE call_at IS NOT NULL;
