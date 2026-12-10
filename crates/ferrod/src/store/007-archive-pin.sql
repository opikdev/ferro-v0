-- When the user archived or pinned the thread; NULL while it isn't.
ALTER TABLE threads ADD COLUMN archived_at INTEGER;
ALTER TABLE threads ADD COLUMN pinned_at INTEGER;
