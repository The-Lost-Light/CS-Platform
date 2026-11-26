ALTER TABLE `design_version` ADD `changed_fields` integer;
--> statement-breakpoint
-- Deltas fit in one part. Full checkpoints need their predecessor for comparison.
UPDATE design_version
SET changed_fields = (
  SELECT (json_type(content, '$.designDoc') IS NOT NULL)
       + 2 * (json_type(content, '$.model') IS NOT NULL)
  FROM design_version_part WHERE id = design_version.id AND part = 0
)
WHERE checkpoint = 0;
