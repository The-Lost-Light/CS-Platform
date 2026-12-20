CREATE TABLE `commit_analysis` (
	`project_id` text NOT NULL,
	`user_id` text NOT NULL,
	`branch` text NOT NULL,
	`workspace_revision` text NOT NULL,
	`repo` text NOT NULL,
	`head_sha` text NOT NULL,
	`commit_count` integer NOT NULL,
	`file_count` integer NOT NULL,
	`shortened` integer NOT NULL,
	`model` text NOT NULL,
	`content` text NOT NULL,
	`analyzed_at` integer NOT NULL,
	PRIMARY KEY(`project_id`, `user_id`, `branch`),
	FOREIGN KEY (`project_id`) REFERENCES `course_project`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `workspace_subject`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `commit_analysis_user_id_idx` ON `commit_analysis` (`user_id`);