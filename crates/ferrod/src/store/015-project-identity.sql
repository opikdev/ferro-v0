-- A project's tile, kept once chosen; the first commit that tells its repository apart wherever
-- its folder moves; and when the user removed it, which hides it and its work until it's added
-- again.
ALTER TABLE projects ADD COLUMN color TEXT;
ALTER TABLE projects ADD COLUMN letters TEXT;
ALTER TABLE projects ADD COLUMN root_commit TEXT;
ALTER TABLE projects ADD COLUMN removed_at INTEGER;
