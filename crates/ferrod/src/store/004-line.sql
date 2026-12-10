-- Where a thread with a workflow is on its line, as JSON; NULL for a thread without one.
ALTER TABLE threads ADD COLUMN line TEXT;
