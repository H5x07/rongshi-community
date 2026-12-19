ALTER TABLE `project_modules` ADD `runtime_status` text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE `project_modules` ADD `planned_start_at` integer;--> statement-breakpoint
ALTER TABLE `project_modules` ADD `planned_end_at` integer;--> statement-breakpoint
UPDATE `project_modules` SET `runtime_status` = 'pending';--> statement-breakpoint
UPDATE `project_modules`
SET `runtime_status` = 'active'
WHERE `id` IN (
  SELECT first_module.id
  FROM `project_modules` AS first_module
  JOIN `project_stages` AS first_stage ON first_stage.id = first_module.stage_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM `project_modules` AS earlier_module
    JOIN `project_stages` AS earlier_stage ON earlier_stage.id = earlier_module.stage_id
    WHERE earlier_module.project_id = first_module.project_id
      AND (earlier_stage.order_index < first_stage.order_index
        OR (earlier_stage.order_index = first_stage.order_index AND earlier_module.order_index < first_module.order_index))
  )
);
