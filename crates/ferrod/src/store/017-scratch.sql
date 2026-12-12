-- "No project": where threads started without a project get a folder each.
ALTER TABLE projects ADD COLUMN scratch INTEGER NOT NULL DEFAULT 0;
