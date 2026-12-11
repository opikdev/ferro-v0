-- A project can be a plain folder outside git, with no default branch. SQLite can't drop a
-- NOT NULL, so the table is made again; the store turns foreign keys off while it migrates.
CREATE TABLE projects_new (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path BLOB NOT NULL UNIQUE,
  -- NULL for a plain folder.
  default_branch TEXT,
  added_at INTEGER NOT NULL,
  trusted_setup TEXT
) STRICT;
INSERT INTO projects_new (id, name, path, default_branch, added_at, trusted_setup)
  SELECT id, name, path, default_branch, added_at, trusted_setup FROM projects;
DROP TABLE projects;
ALTER TABLE projects_new RENAME TO projects;
