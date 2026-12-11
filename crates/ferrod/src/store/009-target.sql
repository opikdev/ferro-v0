-- The branch a thread started from, which its change goes back into. Threads from before
-- this went back into their project's default branch.
ALTER TABLE threads ADD COLUMN target TEXT;
UPDATE threads SET target = (SELECT default_branch FROM projects WHERE projects.id = threads.project);
