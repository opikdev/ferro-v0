CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path BLOB NOT NULL UNIQUE,
  default_branch TEXT NOT NULL,
  added_at INTEGER NOT NULL
) STRICT;

CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  project TEXT NOT NULL REFERENCES projects (id),
  title TEXT NOT NULL,
  state TEXT NOT NULL,
  worktree_path BLOB NOT NULL,
  branch TEXT NOT NULL,
  base TEXT NOT NULL,
  -- The agent's own session id, to resume its conversation.
  agent_session TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE events (
  thread TEXT NOT NULL REFERENCES threads (id),
  seq INTEGER NOT NULL,
  at INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (thread, seq)
) STRICT, WITHOUT ROWID;
