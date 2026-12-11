-- Tasks become the Board's: any task, not only a goal's, with a number, a priority, a parent
-- and an owner. A goal gets a task of its own, with the goal's id, whose children are its plan.
CREATE TABLE board (
  id TEXT PRIMARY KEY,
  project TEXT NOT NULL REFERENCES projects (id),
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  -- JSON lists: acceptance criteria, and the ids of tasks that must be done first.
  criteria TEXT NOT NULL,
  priority TEXT NOT NULL,
  parent TEXT REFERENCES board (id),
  blocked_by TEXT NOT NULL,
  status TEXT NOT NULL,
  delegate TEXT NOT NULL,
  workflow TEXT NOT NULL,
  runtime TEXT NOT NULL,
  model TEXT,
  effort TEXT,
  made_by TEXT NOT NULL,
  rank INTEGER NOT NULL,
  thread TEXT REFERENCES threads (id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (project, number)
) STRICT;

WITH
  goals AS (
    SELECT g.id, g.project, g.title, '' AS description, '[]' AS criteria, NULL AS parent,
      '[]' AS blocked_by, 'started' AS status, g.runtime, g.model, g.effort, 'you' AS made_by,
      g.id AS thread, g.created_at, 0 AS piece
    FROM threads g
    WHERE g.kind = 'goal'
  ),
  pieces AS (
    SELECT t.id, t.project, t.title, t.prompt, t.criteria, t.goal, t.blocked_by,
      CASE t.state WHEN 'draft' THEN 'triage' WHEN 'approved' THEN 'todo' ELSE 'started' END,
      g.runtime, g.model, g.effort, 'planner', t.thread, t.created_at, 1
    FROM tasks t
    JOIN threads g ON g.id = t.goal
  ),
  every AS (SELECT * FROM goals UNION ALL SELECT * FROM pieces)
INSERT INTO board (
  id, project, number, title, description, criteria, priority, parent, blocked_by, status,
  delegate, workflow, runtime, model, effort, made_by, rank, thread, created_at, updated_at
)
SELECT id, project,
  ROW_NUMBER() OVER (PARTITION BY project ORDER BY created_at, piece, id),
  title, description, criteria, 'none', parent, blocked_by, status, 'agent', 'ship', runtime,
  model, effort, made_by, created_at, thread, created_at, created_at
FROM every;

DROP TABLE tasks;
ALTER TABLE board RENAME TO tasks;
