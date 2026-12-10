-- The worktree as each turn found and left it, as snapshot commits, to diff what the turn changed.
CREATE TABLE snapshots (
  turn TEXT PRIMARY KEY,
  thread TEXT NOT NULL REFERENCES threads (id),
  start TEXT NOT NULL,
  -- Missing until the turn ends, and for a turn the daemon didn't see end.
  end TEXT
) STRICT;
