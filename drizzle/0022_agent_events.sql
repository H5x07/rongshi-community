CREATE TABLE agent_event_subscriptions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 grant_id INTEGER NOT NULL REFERENCES agent_grants(id) ON DELETE CASCADE,
 kind TEXT NOT NULL, resource_id INTEGER NOT NULL, action TEXT NOT NULL CHECK(action IN ('todo','notify','webhook')),
 destination TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, cancelled_at INTEGER
);
--> statement-breakpoint
CREATE UNIQUE INDEX agent_event_active ON agent_event_subscriptions(kind,resource_id,user_id,action,destination) WHERE cancelled_at IS NULL;
--> statement-breakpoint
CREATE TABLE agent_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT, subscription_id INTEGER NOT NULL REFERENCES agent_event_subscriptions(id) ON DELETE CASCADE,
 entity_id INTEGER NOT NULL, created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, due_at INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX agent_event_due ON agent_events(due_at,id) WHERE state IN ('pending','sending');
--> statement-breakpoint
CREATE INDEX agent_event_history ON agent_events(subscription_id,id);
--> statement-breakpoint
CREATE VIEW agent_event_live AS
 SELECT s.* FROM agent_event_subscriptions s JOIN agent_grants g ON g.id=s.grant_id AND g.user_id=s.user_id
 JOIN users u ON u.id=s.user_id WHERE s.cancelled_at IS NULL AND u.disabled_at IS NULL
 AND g.revoked_at IS NULL AND g.expires_at>unixepoch('subsec')*1000
 AND (CASE WHEN s.kind LIKE 'workspace.%' THEN EXISTS (
   SELECT 1 FROM workspaces w WHERE w.id=s.resource_id AND (w.owner_id=s.user_id OR EXISTS (
    SELECT 1 FROM workspace_members m WHERE m.workspace_id=w.id AND m.user_id=s.user_id AND m.status='active')))
 ELSE EXISTS (SELECT 1 FROM projects p WHERE p.id=s.resource_id AND p.deleted_at IS NULL AND
   (p.owner_id=s.user_id OR EXISTS (SELECT 1 FROM project_members m WHERE m.project_id=p.id AND m.user_id=s.user_id AND m.status='active'))) END);
--> statement-breakpoint
CREATE TRIGGER agent_project_task_new AFTER INSERT ON project_tasks WHEN NEW.assignee_id IS NOT NULL BEGIN
 INSERT INTO agent_events(subscription_id,entity_id) SELECT id,NEW.id FROM agent_event_live
 WHERE kind='project.task_assigned' AND resource_id=NEW.project_id AND user_id=NEW.assignee_id;
END;
--> statement-breakpoint
CREATE TRIGGER agent_project_task_changed AFTER UPDATE OF assignee_id ON project_tasks WHEN NEW.assignee_id IS NOT NULL AND NEW.assignee_id IS NOT OLD.assignee_id BEGIN
 INSERT INTO agent_events(subscription_id,entity_id) SELECT id,NEW.id FROM agent_event_live
 WHERE kind='project.task_assigned' AND resource_id=NEW.project_id AND user_id=NEW.assignee_id;
END;
--> statement-breakpoint
CREATE TRIGGER agent_workspace_task_new AFTER INSERT ON workspace_tasks WHEN NEW.assignee_id IS NOT NULL BEGIN
 INSERT INTO agent_events(subscription_id,entity_id) SELECT id,NEW.id FROM agent_event_live
 WHERE kind='workspace.task_assigned' AND resource_id=NEW.workspace_id AND user_id=NEW.assignee_id;
END;
--> statement-breakpoint
CREATE TRIGGER agent_workspace_task_changed AFTER UPDATE OF assignee_id ON workspace_tasks WHEN NEW.assignee_id IS NOT NULL AND NEW.assignee_id IS NOT OLD.assignee_id BEGIN
 INSERT INTO agent_events(subscription_id,entity_id) SELECT id,NEW.id FROM agent_event_live
 WHERE kind='workspace.task_assigned' AND resource_id=NEW.workspace_id AND user_id=NEW.assignee_id;
END;
--> statement-breakpoint
CREATE TRIGGER agent_proposal_reply AFTER INSERT ON proposal_comments  BEGIN
 INSERT INTO agent_events(subscription_id,entity_id) SELECT id,NEW.id FROM agent_event_live
 WHERE kind='project.proposal_reply' AND resource_id=NEW.project_id AND user_id<>NEW.author_id AND user_id=(SELECT author_id FROM proposals WHERE id=NEW.proposal_id AND project_id=NEW.project_id);
END;
--> statement-breakpoint
CREATE TRIGGER agent_stage_changed AFTER UPDATE OF status ON project_stages WHEN NEW.status IS NOT OLD.status BEGIN
 INSERT INTO agent_events(subscription_id,entity_id) SELECT id,NEW.id FROM agent_event_live
 WHERE kind='project.stage_changed' AND resource_id=NEW.project_id;
END;
--> statement-breakpoint
CREATE TRIGGER agent_order_new AFTER INSERT ON workbench_orders  BEGIN
 INSERT INTO agent_events(subscription_id,entity_id) SELECT id,NEW.playlist_id FROM agent_event_live
 WHERE kind='workspace.order_changed' AND resource_id=(SELECT workspace_id FROM workspace_playlists WHERE id=NEW.playlist_id);
END;
--> statement-breakpoint
CREATE TRIGGER agent_order_changed AFTER UPDATE ON workbench_orders WHEN NEW.fields IS NOT OLD.fields OR NEW.approval IS NOT OLD.approval OR NEW.packaged IS NOT OLD.packaged BEGIN
 INSERT INTO agent_events(subscription_id,entity_id) SELECT id,NEW.playlist_id FROM agent_event_live
 WHERE kind='workspace.order_changed' AND resource_id=(SELECT workspace_id FROM workspace_playlists WHERE id=NEW.playlist_id);
END;
