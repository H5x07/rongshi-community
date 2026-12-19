-- Project roles are scoped to project_members. Existing owner/member rows are preserved.
-- SQLite cannot alter a CHECK constraint in place, so rebuild only this join table.
PRAGMA foreign_keys=OFF;
--> statement-breakpoint
CREATE TABLE `project_members_new` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `project_id` integer NOT NULL REFERENCES `projects`(`id`) ON DELETE CASCADE,
  `user_id` integer NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `role` text DEFAULT 'member' NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `joined_at` integer NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  CONSTRAINT `project_members_role_check` CHECK (`role` IN ('owner', 'project_admin', 'member')),
  CONSTRAINT `project_members_status_check` CHECK (`status` IN ('active', 'left'))
);
--> statement-breakpoint
INSERT INTO `project_members_new` SELECT `id`, `project_id`, `user_id`, `role`, `status`, `joined_at`, `created_at`, `updated_at` FROM `project_members`;
--> statement-breakpoint
DROP TABLE `project_members`;
--> statement-breakpoint
ALTER TABLE `project_members_new` RENAME TO `project_members`;
--> statement-breakpoint
CREATE UNIQUE INDEX `project_members_project_user` ON `project_members` (`project_id`, `user_id`);
--> statement-breakpoint
PRAGMA foreign_keys=ON;
