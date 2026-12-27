CREATE TRIGGER IF NOT EXISTS crew_links_delete_project
AFTER DELETE ON shared_projects
BEGIN
  DELETE FROM crew_links WHERE project_id=OLD.id AND owner_id=OLD.owner_id;
END;
