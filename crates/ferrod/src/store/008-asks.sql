-- What the agent waits on the user to answer, as JSON; NULL while it asks nothing.
ALTER TABLE threads ADD COLUMN asks TEXT;
