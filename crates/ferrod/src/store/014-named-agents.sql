-- The named agent, by name, whose instructions a thread's agent follows or a task goes to.
ALTER TABLE threads ADD COLUMN agent TEXT;
ALTER TABLE tasks ADD COLUMN agent TEXT;
