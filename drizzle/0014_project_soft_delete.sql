ALTER TABLE projects ADD COLUMN deleted_at INTEGER;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS projects_deleted_at ON projects(deleted_at);
