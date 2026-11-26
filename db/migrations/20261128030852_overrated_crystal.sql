ALTER TABLE `personal_workspace` ADD `history_version` integer;
--> statement-breakpoint
-- Pre-migration drafts retain NULL until the writer reconciles their saved content.
-- An older server cannot replace a draft without participating in history recording.
CREATE TRIGGER personal_workspace_require_history
AFTER INSERT ON personal_workspace
WHEN NEW.history_version IS NOT (
  SELECT COALESCE(MAX(version), 0) FROM design_version
  WHERE user_id = NEW.user_id AND project_id = NEW.project_id
)
BEGIN
  SELECT RAISE(ABORT, 'workspace history version required');
END;
