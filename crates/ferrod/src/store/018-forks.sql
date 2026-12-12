-- A fork's agent_session is the one it was forked from, copied rather than carried on at its
-- first start.
ALTER TABLE threads ADD COLUMN fork_session INTEGER NOT NULL DEFAULT 0;
