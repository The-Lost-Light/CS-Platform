-- void:allow-destructive
DROP TABLE IF EXISTS `workspace_editor`;
--> statement-breakpoint
CREATE TABLE `__legacy_group_transfer` (
	`user_id` text NOT NULL,
	`project_id` text NOT NULL,
	`group_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `project_id`)
);
--> statement-breakpoint
INSERT INTO `__legacy_group_transfer` (`user_id`, `project_id`, `group_id`)
SELECT `legacy`.`user_id`, `legacy`.`project_id`, `gm`.`group_id`
FROM (
	SELECT `user_id`, `project_id` FROM `personal_workspace`
	UNION
	SELECT `user_id`, `project_id` FROM `design_version`
) AS `legacy`
INNER JOIN `user` AS `u` ON `u`.`id` = `legacy`.`user_id` AND COALESCE(`u`.`role`, 'user') != 'admin'
INNER JOIN `group_member` AS `gm` ON `gm`.`user_id` = `u`.`id`
WHERE NOT EXISTS (
	SELECT 1 FROM `personal_workspace` AS `gp`
	WHERE `gp`.`user_id` = `gm`.`group_id` AND `gp`.`project_id` = `legacy`.`project_id`
)
AND NOT EXISTS (
	SELECT 1 FROM `design_version` AS `gd`
	WHERE `gd`.`user_id` = `gm`.`group_id` AND `gd`.`project_id` = `legacy`.`project_id`
)
AND `legacy`.`user_id` = (
	SELECT MIN(`other`.`user_id`)
	FROM (
		SELECT `user_id`, `project_id` FROM `personal_workspace`
		UNION
		SELECT `user_id`, `project_id` FROM `design_version`
	) AS `other`
	INNER JOIN `user` AS `ou` ON `ou`.`id` = `other`.`user_id` AND COALESCE(`ou`.`role`, 'user') != 'admin'
	INNER JOIN `group_member` AS `ogm` ON `ogm`.`user_id` = `other`.`user_id`
	WHERE `ogm`.`group_id` = `gm`.`group_id` AND `other`.`project_id` = `legacy`.`project_id`
);
--> statement-breakpoint
UPDATE `design_version`
SET `user_id` = (
	SELECT `t`.`group_id` FROM `__legacy_group_transfer` AS `t`
	WHERE `t`.`user_id` = `design_version`.`user_id` AND `t`.`project_id` = `design_version`.`project_id`
)
WHERE EXISTS (
	SELECT 1 FROM `__legacy_group_transfer` AS `t`
	WHERE `t`.`user_id` = `design_version`.`user_id` AND `t`.`project_id` = `design_version`.`project_id`
);
--> statement-breakpoint
UPDATE `personal_workspace`
SET `user_id` = (
	SELECT `t`.`group_id` FROM `__legacy_group_transfer` AS `t`
	WHERE `t`.`user_id` = `personal_workspace`.`user_id` AND `t`.`project_id` = `personal_workspace`.`project_id`
)
WHERE EXISTS (
	SELECT 1 FROM `__legacy_group_transfer` AS `t`
	WHERE `t`.`user_id` = `personal_workspace`.`user_id` AND `t`.`project_id` = `personal_workspace`.`project_id`
);
--> statement-breakpoint
DROP TABLE `__legacy_group_transfer`;
--> statement-breakpoint
INSERT INTO `course_group` (`id`, `name`)
SELECT
	'group-migrated-' || `u`.`id`,
	CASE
		WHEN TRIM(`u`.`name`) != ''
			AND LENGTH(TRIM(`u`.`name`)) <= 60
			AND NOT EXISTS (SELECT 1 FROM `course_group` AS `cg` WHERE `cg`.`name` = TRIM(`u`.`name`))
			AND (SELECT COUNT(*) FROM `user` AS `u2` WHERE TRIM(`u2`.`name`) = TRIM(`u`.`name`)) = 1
		THEN TRIM(`u`.`name`)
		ELSE SUBSTR(COALESCE(NULLIF(TRIM(`u`.`name`), ''), 'Group'), 1, 18) || ' (' || SUBSTR(`u`.`id`, 1, 36) || ')'
	END
FROM `user` AS `u`
WHERE COALESCE(`u`.`role`, 'user') != 'admin'
	AND (
		EXISTS (SELECT 1 FROM `personal_workspace` AS `pw` WHERE `pw`.`user_id` = `u`.`id`)
		OR EXISTS (SELECT 1 FROM `design_version` AS `dv` WHERE `dv`.`user_id` = `u`.`id`)
	);
--> statement-breakpoint
INSERT OR IGNORE INTO `group_member` (`user_id`, `group_id`)
SELECT `u`.`id`, 'group-migrated-' || `u`.`id`
FROM `user` AS `u`
WHERE `u`.`deleted` = 0
	AND COALESCE(`u`.`role`, 'user') != 'admin'
	AND EXISTS (
		SELECT 1 FROM `course_group` AS `cg`
		WHERE `cg`.`id` = 'group-migrated-' || `u`.`id`
	);
--> statement-breakpoint
UPDATE `design_version`
SET `user_id` = 'group-migrated-' || `user_id`
WHERE EXISTS (
	SELECT 1 FROM `course_group` AS `cg`
	WHERE `cg`.`id` = 'group-migrated-' || `design_version`.`user_id`
);
--> statement-breakpoint
UPDATE `personal_workspace`
SET `user_id` = 'group-migrated-' || `user_id`
WHERE EXISTS (
	SELECT 1 FROM `course_group` AS `cg`
	WHERE `cg`.`id` = 'group-migrated-' || `personal_workspace`.`user_id`
);
--> statement-breakpoint
DELETE FROM `workspace_subject`
WHERE `account_id` IN (
	SELECT `id` FROM `user` WHERE COALESCE(`role`, 'user') != 'admin'
);
--> statement-breakpoint
DROP TRIGGER IF EXISTS `workspace_subject_for_account`;
--> statement-breakpoint
CREATE TRIGGER `workspace_subject_for_account` AFTER INSERT ON `user`
WHEN NEW.`role` = 'admin'
BEGIN
	INSERT OR IGNORE INTO `workspace_subject`(`id`, `account_id`) VALUES (NEW.`id`, NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `workspace_subject_for_promoted_admin` AFTER UPDATE OF `role` ON `user`
WHEN NEW.`role` = 'admin'
BEGIN
	INSERT OR IGNORE INTO `workspace_subject`(`id`, `account_id`) VALUES (NEW.`id`, NEW.`id`);
END;
