-- Messages the user lined up while the thread worked, as JSON.
ALTER TABLE threads ADD COLUMN queue TEXT NOT NULL DEFAULT '{"prompts":[],"paused":false}';
