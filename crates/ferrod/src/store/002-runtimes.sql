ALTER TABLE threads ADD COLUMN runtime TEXT NOT NULL DEFAULT 'claude';
-- NULL runs the agent's own default.
ALTER TABLE threads ADD COLUMN model TEXT;
ALTER TABLE threads ADD COLUMN effort TEXT;
