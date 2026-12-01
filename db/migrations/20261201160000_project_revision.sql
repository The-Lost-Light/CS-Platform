CREATE TRIGGER course_project_edit_revision
BEFORE UPDATE OF data ON course_project
WHEN OLD.deleted <> 0
  OR json_type(NEW.data, '$.revision') IS NOT 'integer'
  OR json_extract(NEW.data, '$.revision') <> COALESCE(json_extract(OLD.data, '$.revision'), 0) + 1
BEGIN
  SELECT RAISE(ABORT, 'project_revision_conflict');
END;
