UPDATE `project_modules` SET `runtime_status` = 'skipped' WHERE `status` = 'archived';--> statement-breakpoint
UPDATE `project_modules` SET `runtime_status` = 'completed'
WHERE `status` <> 'archived' AND `project_id` IN (SELECT `id` FROM `projects` WHERE `status` = 'completed');--> statement-breakpoint
UPDATE `project_modules` SET `runtime_status` = 'pending'
WHERE `status` <> 'archived' AND `project_id` IN (SELECT `id` FROM `projects` WHERE `status` = 'draft');--> statement-breakpoint
UPDATE `project_modules` SET `runtime_status` = 'pending'
WHERE `status` <> 'archived' AND `project_id` IN (SELECT `id` FROM `projects` WHERE `status` = 'active') AND `runtime_status` = 'active';--> statement-breakpoint
UPDATE `project_modules`
SET `runtime_status` = 'active'
WHERE `id` IN (
  SELECT first_module.id
  FROM `project_modules` AS first_module
  JOIN `projects` AS active_project ON active_project.id = first_module.project_id AND active_project.status = 'active'
  JOIN `project_stages` AS first_stage ON first_stage.id = first_module.stage_id
  WHERE first_module.status <> 'archived'
    AND NOT EXISTS (
      SELECT 1
      FROM `project_modules` AS earlier_module
      JOIN `project_stages` AS earlier_stage ON earlier_stage.id = earlier_module.stage_id
      WHERE earlier_module.project_id = first_module.project_id
        AND earlier_module.status <> 'archived'
        AND (earlier_stage.order_index < first_stage.order_index
          OR (earlier_stage.order_index = first_stage.order_index AND (earlier_module.order_index < first_module.order_index
            OR (earlier_module.order_index = first_module.order_index AND earlier_module.id < first_module.id))))
    )
);--> statement-breakpoint
UPDATE `projects` SET `status` = 'completed'
WHERE `status` = 'active' AND NOT EXISTS (
  SELECT 1 FROM `project_modules` WHERE `project_modules`.`project_id` = `projects`.`id` AND `runtime_status` IN ('pending', 'active')
);--> statement-breakpoint
UPDATE `project_stages`
SET `status` = CASE
  WHEN `project_id` IN (SELECT `id` FROM `projects` WHERE `status` = 'completed') THEN 'completed'
  WHEN EXISTS (SELECT 1 FROM `project_modules` WHERE `project_modules`.`stage_id` = `project_stages`.`id` AND `runtime_status` = 'active') THEN 'current'
  WHEN NOT EXISTS (SELECT 1 FROM `project_modules` WHERE `project_modules`.`stage_id` = `project_stages`.`id` AND `runtime_status` IN ('pending', 'active')) THEN 'completed'
  ELSE 'upcoming'
END;--> statement-breakpoint
CREATE UNIQUE INDEX `project_modules_one_active` ON `project_modules` (`project_id`) WHERE "project_modules"."runtime_status" = 'active';
