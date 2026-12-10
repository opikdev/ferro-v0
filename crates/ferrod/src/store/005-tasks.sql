-- What a thread is for: a task that ends in a change, or a goal split into tasks.
ALTER TABLE threads ADD COLUMN kind TEXT NOT NULL DEFAULT 'task';
-- The goal whose task the thread works on.
ALTER TABLE threads ADD COLUMN goal TEXT REFERENCES threads (id);

-- The Planner's proposed pieces of a goal; one becomes a thread when it starts.
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  goal TEXT NOT NULL REFERENCES threads (id),
  project TEXT NOT NULL REFERENCES projects (id),
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  -- JSON lists: acceptance criteria, and the ids of tasks that must merge first.
  criteria TEXT NOT NULL,
  blocked_by TEXT NOT NULL,
  state TEXT NOT NULL,
  thread TEXT REFERENCES threads (id),
  created_at INTEGER NOT NULL
) STRICT;
