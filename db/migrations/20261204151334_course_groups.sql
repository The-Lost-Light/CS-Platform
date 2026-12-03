-- void:allow-destructive
-- Rebuild the two owner foreign keys after backing up their dependent chunks below.
CREATE TABLE `course_group` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `course_group_name_unique` ON `course_group` (`name`);--> statement-breakpoint
CREATE TABLE `group_member` (
	`user_id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`group_id`) REFERENCES `course_group`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `group_member_group_idx` ON `group_member` (`group_id`);--> statement-breakpoint
CREATE TABLE `workspace_subject` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text,
	`group_id` text,
	FOREIGN KEY (`account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`group_id`) REFERENCES `course_group`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_subject_account_id_unique` ON `workspace_subject` (`account_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_subject_group_id_unique` ON `workspace_subject` (`group_id`);--> statement-breakpoint
INSERT INTO workspace_subject(id, account_id) SELECT id, id FROM user;
--> statement-breakpoint
CREATE TRIGGER workspace_subject_for_account AFTER INSERT ON user BEGIN
  INSERT INTO workspace_subject(id, account_id) VALUES (NEW.id, NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER workspace_subject_for_group AFTER INSERT ON course_group BEGIN
  INSERT INTO workspace_subject(id, group_id) VALUES (NEW.id, NEW.id);
END;
--> statement-breakpoint
-- Keep every chunk across parent replacement with foreign keys enabled on D1.
CREATE TABLE __saved_design_parts AS SELECT * FROM design_version_part;
--> statement-breakpoint
CREATE TABLE __saved_workspace_parts AS SELECT * FROM personal_workspace_part;
--> statement-breakpoint
DELETE FROM design_version_part;
--> statement-breakpoint
DELETE FROM personal_workspace_part;
--> statement-breakpoint
DROP TRIGGER personal_workspace_require_history;
--> statement-breakpoint
CREATE TABLE `__new_design_version` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`user_id` text NOT NULL,
	`version` integer NOT NULL,
	`edited_at` integer NOT NULL,
	`checkpoint` integer NOT NULL,
	`changed_fields` integer,
	`editing_session` text,
	FOREIGN KEY (`project_id`) REFERENCES `course_project`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `workspace_subject`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_design_version`("id", "project_id", "user_id", "version", "edited_at", "checkpoint", "changed_fields", "editing_session") SELECT "id", "project_id", "user_id", "version", "edited_at", "checkpoint", "changed_fields", "editing_session" FROM `design_version`;--> statement-breakpoint
DROP TABLE `design_version`;--> statement-breakpoint
ALTER TABLE `__new_design_version` RENAME TO `design_version`;--> statement-breakpoint
CREATE INDEX `design_version_user_id_idx` ON `design_version` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `design_version_project_id_user_id_version_unique` ON `design_version` (`project_id`,`user_id`,`version`);--> statement-breakpoint
CREATE TABLE `__new_personal_workspace` (
	`revision` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`user_id` text NOT NULL,
	`updated_at` integer NOT NULL,
	`history_version` integer,
	FOREIGN KEY (`user_id`) REFERENCES `workspace_subject`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_personal_workspace`("revision", "project_id", "user_id", "updated_at", "history_version") SELECT "revision", "project_id", "user_id", "updated_at", "history_version" FROM `personal_workspace`;--> statement-breakpoint
DROP TABLE `personal_workspace`;--> statement-breakpoint
ALTER TABLE `__new_personal_workspace` RENAME TO `personal_workspace`;--> statement-breakpoint
CREATE INDEX `personal_workspace_user_id_idx` ON `personal_workspace` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `personal_workspace_project_id_user_id_unique` ON `personal_workspace` (`project_id`,`user_id`);
--> statement-breakpoint
INSERT INTO design_version_part SELECT * FROM __saved_design_parts;
--> statement-breakpoint
INSERT INTO personal_workspace_part SELECT * FROM __saved_workspace_parts;
--> statement-breakpoint
DROP TABLE __saved_design_parts;
--> statement-breakpoint
DROP TABLE __saved_workspace_parts;
--> statement-breakpoint
CREATE TRIGGER personal_workspace_require_history AFTER INSERT ON personal_workspace
WHEN NEW.history_version IS NOT (
  SELECT COALESCE(MAX(version), 0) FROM design_version
  WHERE user_id = NEW.user_id AND project_id = NEW.project_id
)
BEGIN
  SELECT RAISE(ABORT, 'workspace history version required');
END;
