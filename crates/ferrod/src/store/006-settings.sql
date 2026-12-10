-- The project setup (hooks, MCP servers, plugins) the user trusted, as JSON; trust lapses when
-- the setup no longer matches it.
ALTER TABLE projects ADD COLUMN trusted_setup TEXT;

-- One row: the settings that apply to every project, as JSON.
CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  body TEXT NOT NULL
) STRICT;

-- What each agent turn and station cost, in millionths of a US dollar.
CREATE TABLE spend (
  id INTEGER PRIMARY KEY,
  thread TEXT NOT NULL REFERENCES threads (id),
  at INTEGER NOT NULL,
  micros INTEGER NOT NULL
) STRICT;
CREATE INDEX spend_by_time ON spend (at);
