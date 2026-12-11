-- The task whose agent filed a follow-up. A plain id, so deleting that task leaves this one be.
ALTER TABLE tasks ADD COLUMN source TEXT;
