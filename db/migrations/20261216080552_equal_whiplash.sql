-- void:allow-destructive
-- Replace the global unique index only after installing the name guards. No data is migrated.
CREATE INDEX `course_group_name_idx` ON `course_group` (`name`);
--> statement-breakpoint
-- Derive occupied names from the roster, including groups that were empty before this migration.
CREATE VIEW active_course_group AS
SELECT g.id, g.name FROM course_group AS g
WHERE EXISTS (
  SELECT 1 FROM group_member AS m JOIN user AS u ON u.id = m.user_id
  WHERE m.group_id = g.id AND u.deleted = 0 AND COALESCE(u.role, 'user') != 'admin'
);
--> statement-breakpoint
-- Creation and first membership share a transaction. A conflict rolls back both writes.
CREATE TRIGGER group_member_claim_name
BEFORE INSERT ON group_member
WHEN EXISTS (
  SELECT 1 FROM active_course_group
  WHERE name = (SELECT name FROM course_group WHERE id = NEW.group_id)
    AND id <> NEW.group_id
)
BEGIN
  SELECT RAISE(ABORT, 'group_name_conflict');
END;
--> statement-breakpoint
CREATE TRIGGER course_group_rename
BEFORE UPDATE OF name ON course_group
WHEN NEW.name <> OLD.name AND EXISTS (SELECT 1 FROM active_course_group WHERE name = NEW.name)
BEGIN
  SELECT RAISE(ABORT, 'group_name_conflict');
END;
--> statement-breakpoint
-- A returning student's old membership must not reactivate a second group with a claimed name.
CREATE TRIGGER group_member_reclaimed_name
BEFORE UPDATE OF role, deleted ON user
WHEN (OLD.deleted <> 0 OR OLD.role = 'admin')
  AND NEW.deleted = 0 AND COALESCE(NEW.role, 'user') != 'admin'
BEGIN
  DELETE FROM group_member
  WHERE user_id = OLD.id AND EXISTS (
    SELECT 1 FROM course_group AS old_group
    JOIN active_course_group AS current_group ON current_group.name = old_group.name
    WHERE old_group.id = group_member.group_id AND current_group.id <> old_group.id
  );
END;
--> statement-breakpoint
DROP INDEX `course_group_name_unique`;
