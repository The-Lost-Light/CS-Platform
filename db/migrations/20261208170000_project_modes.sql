-- void:allow-destructive
DROP TRIGGER IF EXISTS `course_project_edit_revision`;
--> statement-breakpoint
UPDATE `course_project` SET `data` = json_set(`data`, '$.mode', 'personal');
--> statement-breakpoint
CREATE TRIGGER `course_project_edit_revision`
BEFORE UPDATE OF `data` ON `course_project`
WHEN OLD.`deleted` <> 0
  OR json_type(NEW.`data`, '$.revision') IS NOT 'integer'
  OR json_extract(NEW.`data`, '$.revision') <> COALESCE(json_extract(OLD.`data`, '$.revision'), 0) + 1
  OR json_extract(NEW.`data`, '$.mode') IS NOT json_extract(OLD.`data`, '$.mode')
  OR json_extract(NEW.`data`, '$.mode') IS NULL
  OR json_extract(NEW.`data`, '$.mode') NOT IN ('personal', 'group')
BEGIN
  SELECT RAISE(ABORT, 'project_revision_conflict');
END;
--> statement-breakpoint
INSERT OR IGNORE INTO `workspace_subject` (`id`, `account_id`)
SELECT `id`, `id` FROM `user`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `workspace_subject_for_promoted_admin`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `workspace_subject_for_account`;
--> statement-breakpoint
CREATE TRIGGER `workspace_subject_for_account` AFTER INSERT ON `user`
BEGIN
  INSERT OR IGNORE INTO `workspace_subject`(`id`, `account_id`) VALUES (NEW.`id`, NEW.`id`);
END;
--> statement-breakpoint
UPDATE `design_version`
SET `user_id` = (
	SELECT `u`.`id` FROM `user` AS `u`
	WHERE `design_version`.`user_id` = 'group-migrated-' || `u`.`id`
)
WHERE `user_id` LIKE 'group-migrated-%'
	AND EXISTS (
		SELECT 1 FROM `user` AS `u`
		WHERE `design_version`.`user_id` = 'group-migrated-' || `u`.`id`
			AND NOT EXISTS (
				SELECT 1 FROM `design_version` AS `dv2`
				WHERE `dv2`.`user_id` = `u`.`id` AND `dv2`.`project_id` = `design_version`.`project_id`
			)
	);
--> statement-breakpoint
UPDATE `personal_workspace`
SET `user_id` = (
	SELECT `u`.`id` FROM `user` AS `u`
	WHERE `personal_workspace`.`user_id` = 'group-migrated-' || `u`.`id`
)
WHERE `user_id` LIKE 'group-migrated-%'
	AND EXISTS (
		SELECT 1 FROM `user` AS `u`
		WHERE `personal_workspace`.`user_id` = 'group-migrated-' || `u`.`id`
			AND NOT EXISTS (
				SELECT 1 FROM `personal_workspace` AS `pw2`
				WHERE `pw2`.`user_id` = `u`.`id` AND `pw2`.`project_id` = `personal_workspace`.`project_id`
			)
	);
--> statement-breakpoint
DELETE FROM `course_group`
WHERE `id` LIKE 'group-migrated-%'
	AND NOT EXISTS (SELECT 1 FROM `personal_workspace` AS `pw` WHERE `pw`.`user_id` = `course_group`.`id`)
	AND NOT EXISTS (SELECT 1 FROM `design_version` AS `dv` WHERE `dv`.`user_id` = `course_group`.`id`);
--> statement-breakpoint
CREATE TABLE `__personal_project_transfer` (
	`group_id` text NOT NULL,
	`project_id` text NOT NULL,
	`user_id` text,
	PRIMARY KEY(`group_id`, `project_id`)
);
--> statement-breakpoint
INSERT INTO `__personal_project_transfer` (`group_id`, `project_id`, `user_id`)
SELECT `legacy`.`user_id`, `legacy`.`project_id`, (
	SELECT MIN(`gm`.`user_id`)
	FROM `group_member` AS `gm`
	INNER JOIN `user` AS `u` ON `u`.`id` = `gm`.`user_id`
	WHERE `gm`.`group_id` = `legacy`.`user_id`
		AND `u`.`deleted` = 0
		AND COALESCE(`u`.`role`, 'user') != 'admin'
		AND NOT EXISTS (
			SELECT 1 FROM `personal_workspace` AS `pw`
			WHERE `pw`.`user_id` = `gm`.`user_id` AND `pw`.`project_id` = `legacy`.`project_id`
		)
		AND NOT EXISTS (
			SELECT 1 FROM `design_version` AS `dv`
			WHERE `dv`.`user_id` = `gm`.`user_id` AND `dv`.`project_id` = `legacy`.`project_id`
		)
)
FROM (
	SELECT `user_id`, `project_id` FROM `personal_workspace`
	UNION
	SELECT `user_id`, `project_id` FROM `design_version`
) AS `legacy`
INNER JOIN `course_group` AS `cg` ON `cg`.`id` = `legacy`.`user_id`
WHERE `cg`.`id` NOT LIKE 'group-migrated-%';
--> statement-breakpoint
DELETE FROM `__personal_project_transfer` WHERE `user_id` IS NULL;
--> statement-breakpoint
UPDATE `design_version`
SET `user_id` = (
	SELECT `t`.`user_id` FROM `__personal_project_transfer` AS `t`
	WHERE `t`.`group_id` = `design_version`.`user_id` AND `t`.`project_id` = `design_version`.`project_id`
)
WHERE EXISTS (
	SELECT 1 FROM `__personal_project_transfer` AS `t`
	WHERE `t`.`group_id` = `design_version`.`user_id` AND `t`.`project_id` = `design_version`.`project_id`
);
--> statement-breakpoint
UPDATE `personal_workspace`
SET `user_id` = (
	SELECT `t`.`user_id` FROM `__personal_project_transfer` AS `t`
	WHERE `t`.`group_id` = `personal_workspace`.`user_id` AND `t`.`project_id` = `personal_workspace`.`project_id`
)
WHERE EXISTS (
	SELECT 1 FROM `__personal_project_transfer` AS `t`
	WHERE `t`.`group_id` = `personal_workspace`.`user_id` AND `t`.`project_id` = `personal_workspace`.`project_id`
);
--> statement-breakpoint
DROP TABLE `__personal_project_transfer`;
