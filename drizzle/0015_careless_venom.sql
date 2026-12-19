-- deleted_at is already installed by 0014_project_soft_delete (a manual migration).
ALTER TABLE `assignment_slots` ADD `group_name` text DEFAULT '' NOT NULL;
