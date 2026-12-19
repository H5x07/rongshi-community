CREATE TRIGGER IF NOT EXISTS project_content_created_event AFTER INSERT ON project_content BEGIN
 INSERT INTO project_history(project_id,actor_id,kind,detail,created_at) VALUES(NEW.project_id,NEW.author_id,CASE WHEN NEW.kind='announcement' THEN 'announcement_created' ELSE 'discussion_created' END,CAST(NEW.id AS TEXT),NEW.created_at);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS project_content_hidden_event AFTER UPDATE OF status ON project_content WHEN OLD.status != NEW.status BEGIN
 INSERT INTO project_history(project_id,kind,detail,created_at) VALUES(NEW.project_id,'discussion_visibility',CAST(NEW.id AS TEXT)||': '||NEW.status,NEW.updated_at);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS recruitment_created_event AFTER INSERT ON recruitment_applications BEGIN
 INSERT INTO project_history(project_id,actor_id,kind,detail,created_at) VALUES(NEW.project_id,NEW.applicant_id,'recruitment_application',CAST(NEW.id AS TEXT),NEW.created_at);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS recruitment_review_event AFTER UPDATE OF status ON recruitment_applications WHEN OLD.status != NEW.status BEGIN
 INSERT INTO project_history(project_id,actor_id,kind,detail,created_at) VALUES(NEW.project_id,NEW.reviewed_by,'recruitment_review',CAST(NEW.id AS TEXT)||': '||NEW.status,NEW.updated_at);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS membership_joined_event AFTER INSERT ON project_members BEGIN
 INSERT INTO project_history(project_id,actor_id,kind,detail,created_at) VALUES(NEW.project_id,NEW.user_id,'member_joined',CAST(NEW.user_id AS TEXT),NEW.created_at);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS membership_rejoined_event AFTER UPDATE OF status ON project_members WHEN OLD.status='left' AND NEW.status='active' BEGIN
 INSERT INTO project_history(project_id,actor_id,kind,detail,created_at) VALUES(NEW.project_id,NEW.user_id,'member_joined',CAST(NEW.user_id AS TEXT),NEW.updated_at);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS vote_config_created_event AFTER INSERT ON votes BEGIN
 INSERT INTO project_history(project_id,kind,detail,created_at) VALUES(NEW.project_id,'vote_configured',NEW.question,NEW.created_at);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS vote_config_updated_event AFTER UPDATE ON votes BEGIN
 INSERT INTO project_history(project_id,kind,detail,created_at) VALUES(NEW.project_id,'vote_configured',NEW.question,NEW.updated_at);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS project_history_touches_project AFTER INSERT ON project_history BEGIN
 UPDATE projects SET updated_at=MAX(updated_at,NEW.created_at) WHERE id=NEW.project_id;
END;
