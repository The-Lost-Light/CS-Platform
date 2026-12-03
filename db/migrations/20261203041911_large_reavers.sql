CREATE TABLE `workspace_editor` (
	`project_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`editor_id` text NOT NULL,
	PRIMARY KEY(`project_id`, `owner_id`, `editor_id`),
	FOREIGN KEY (`project_id`) REFERENCES `course_project`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`editor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `workspace_editor_incoming_idx` ON `workspace_editor` (`project_id`,`editor_id`);