ALTER TABLE `design_version` ADD `editor_id` text REFERENCES `user`(`id`) ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX `design_version_editor_id_idx` ON `design_version` (`editor_id`);
