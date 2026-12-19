ALTER TABLE `idea_nodes` ADD `fill_color` text;--> statement-breakpoint
ALTER TABLE `idea_nodes` ADD `text_color` text;--> statement-breakpoint
ALTER TABLE `idea_nodes` ADD `font_size` integer DEFAULT 14 NOT NULL;--> statement-breakpoint
ALTER TABLE `idea_nodes` ADD `node_width` integer DEFAULT 220 NOT NULL;--> statement-breakpoint
ALTER TABLE `idea_nodes` ADD `shape` text DEFAULT 'rounded' NOT NULL;