-- From the dashboard handover (docs/HANDOVER-agent-backend.md, 3.1 and 3.3)
-- Town of the farm, shown to buyers with the region
ALTER TABLE offers ADD COLUMN city TEXT;
-- NULL = not stated (the phone agent only asks if the grower wants to add details)
ALTER TABLE offers ADD COLUMN organic INTEGER;
ALTER TABLE offers ADD COLUMN origin_seal INTEGER;
-- Offers are open for a limited time (default 14 days). Status 'abgelaufen' / 'zurueckgezogen'
ALTER TABLE offers ADD COLUMN valid_until TEXT;
UPDATE offers SET valid_until = strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+14 days') WHERE valid_until IS NULL;
-- The farmer's profile: the web form takes the town from here
ALTER TABLE farmers ADD COLUMN city TEXT;
