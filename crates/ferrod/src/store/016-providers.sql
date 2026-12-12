-- What a thread or task runs on is its provider, the agent CLI such as Claude Code or Codex.
ALTER TABLE threads RENAME COLUMN runtime TO provider;
ALTER TABLE tasks RENAME COLUMN runtime TO provider;
