CREATE TABLE `workbench_files` (
	`id` text PRIMARY KEY NOT NULL,
	`playlist_id` integer NOT NULL,
	`track_id` text,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`hash` text NOT NULL,
	`bytes` blob NOT NULL,
	FOREIGN KEY (`playlist_id`) REFERENCES `workspace_playlists`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `workbench_playlist` ON `workbench_files` (`playlist_id`);--> statement-breakpoint
CREATE TABLE `workbench_orders` (
	`playlist_id` integer PRIMARY KEY NOT NULL,
	`fields` text NOT NULL,
	`approval` text,
	`packaged` text,
	FOREIGN KEY (`playlist_id`) REFERENCES `workspace_playlists`(`id`) ON UPDATE no action ON DELETE cascade
);
