import { AnySQLiteColumn, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

const timestamps = {
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
};

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["member", "admin"] }).notNull().default("member"),
  disabledAt: integer("disabled_at", { mode: "timestamp_ms" }),
  ...timestamps,
});

export const profiles = sqliteTable("profiles", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  bio: text("bio"),
  ...timestamps,
});

export const personalTodos = sqliteTable("personal_todos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  completed: integer("completed", { mode: "boolean" }).notNull().default(false),
  ...timestamps,
}, (table) => ({ byOwnerAndCreated: index("personal_todos_owner_created").on(table.userId, table.createdAt) }));

export const inviteCodes = sqliteTable("invite_codes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  codeHash: text("code_hash").notNull().unique(),
  label: text("label"),
  role: text("role", { enum: ["member", "admin"] }).notNull().default("member"),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  usedBy: integer("used_by").references(() => users.id, { onDelete: "set null" }),
  usedAt: integer("used_at", { mode: "timestamp_ms" }),
  ...timestamps,
});

export const sessions = sqliteTable("sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tokenHash: text("token_hash").notNull().unique(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  ...timestamps,
});

export const agentGrants = sqliteTable("agent_grants", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  scopes: text("scopes").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const agentAudit = sqliteTable("agent_audit", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  grantId: integer("grant_id").references(() => agentGrants.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const agentDrafts = sqliteTable("agent_drafts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  grantId: integer("grant_id").notNull().references(() => agentGrants.id, { onDelete: "cascade" }),
  tool: text("tool").notNull(),
  args: text("args").notNull(),
  status: text("status", { enum: ["pending", "processing", "confirmed", "rejected", "failed"] }).notNull().default("pending"),
  ...timestamps,
});

export const agentRequests = sqliteTable("agent_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  grantId: integer("grant_id").notNull().references(() => agentGrants.id, { onDelete: "cascade" }),
  keyHash: text("key_hash").notNull(),
  fingerprint: text("fingerprint").notNull(),
  result: text("result"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, t => [uniqueIndex("agent_request_key").on(t.grantId, t.keyHash)]);

export const projects = sqliteTable("projects", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  detail: text("detail").notNull(),
  source: text("source", { enum: ["official", "member"] }).notNull(),
  status: text("status", { enum: ["draft", "recruiting", "active", "paused", "completed", "archived"] }).notNull().default("draft"),
  ownerId: integer("owner_id").references(() => users.id, { onDelete: "set null" }),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  ...timestamps,
});

export const projectStages = sqliteTable("project_stages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  orderIndex: integer("order_index").notNull(),
  status: text("status", { enum: ["upcoming", "current", "completed", "archived"] }).notNull().default("upcoming"),
  ...timestamps,
});

export const projectModules = sqliteTable("project_modules", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  stageId: integer("stage_id").notNull().references(() => projectStages.id, { onDelete: "cascade" }),
  moduleType: text("module_type", { enum: ["recruitment", "vote", "proposal", "assignment", "task"] }).notNull(),
  displayName: text("display_name").notNull(),
  orderIndex: integer("order_index").notNull(),
  status: text("status", { enum: ["draft", "active", "archived"] }).notNull().default("active"),
  runtimeStatus: text("runtime_status", { enum: ["pending", "active", "completed", "skipped"] }).notNull().default("pending"),
  plannedStartAt: integer("planned_start_at", { mode: "timestamp_ms" }),
  plannedEndAt: integer("planned_end_at", { mode: "timestamp_ms" }),
  config: text("config").notNull().default("{}"),
  ...timestamps,
}, (table) => ({
  oneActivePerProject: uniqueIndex("project_modules_one_active").on(table.projectId).where(sql`${table.runtimeStatus} = 'active'`),
}));

export const projectHistory = sqliteTable("project_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  actorId: integer("actor_id").references(() => users.id, { onDelete: "set null" }),
  kind: text("kind").notNull(),
  fromStatus: text("from_status"),
  toStatus: text("to_status"),
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => ({ byProjectDate: index("project_history_project_created").on(table.projectId, table.createdAt) }));

export const projectContent = sqliteTable("project_content", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  authorId: integer("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  parentId: integer("parent_id").references((): AnySQLiteColumn => projectContent.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["announcement", "comment"] }).notNull(),
  body: text("body").notNull(),
  status: text("status", { enum: ["visible", "hidden"] }).notNull().default("visible"),
  ...timestamps,
}, (table) => ({ byProjectDate: index("project_content_project_created").on(table.projectId, table.createdAt), byParent: index("project_content_parent").on(table.parentId) }));

export const notifications = sqliteTable("notifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  recipientId: integer("recipient_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  actorId: integer("actor_id").references(() => users.id, { onDelete: "set null" }),
  type: text("type").notNull(),
  entityType: text("entity_type"),
  entityId: integer("entity_id"),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  readAt: integer("read_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => ({ byRecipientDate: index("notifications_recipient_created").on(table.recipientId, table.createdAt), unread: index("notifications_recipient_read").on(table.recipientId, table.readAt) }));

export const adminAuditLog = sqliteTable("admin_audit_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  actorId: integer("actor_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: integer("target_id"),
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => ({ byDate: index("admin_audit_created").on(table.createdAt) }));

export const projectMembers = sqliteTable("project_members", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role", { enum: ["owner", "project_admin", "member"] }).notNull().default("member"),
  status: text("status", { enum: ["active", "left"] }).notNull().default("active"),
  joinedAt: integer("joined_at", { mode: "timestamp_ms" }).notNull(),
  ...timestamps,
}, (table) => ({ membershipUnique: uniqueIndex("project_members_project_user").on(table.projectId, table.userId) }));

export const recruitmentApplications = sqliteTable("recruitment_applications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  moduleId: integer("module_id").notNull().references(() => projectModules.id, { onDelete: "cascade" }),
  applicantId: integer("applicant_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  message: text("message").notNull().default(""),
  answers: text("answers").notNull().default(""),
  status: text("status", { enum: ["pending", "approved", "rejected", "withdrawn"] }).notNull().default("pending"),
  reviewedBy: integer("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  reviewedAt: integer("reviewed_at", { mode: "timestamp_ms" }),
  ...timestamps,
}, (table) => ({ activeUnique: uniqueIndex("recruitment_active_application").on(table.moduleId, table.applicantId).where(sql`${table.status} IN ('pending','approved')`) }));

export const proposals = sqliteTable("proposals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  moduleId: integer("module_id").notNull().references(() => projectModules.id, { onDelete: "cascade" }),
  authorId: integer("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(), body: text("body").notNull(),
  status: text("status", { enum: ["open", "accepted", "rejected", "archived"] }).notNull().default("open"),
  ...timestamps,
});

export const votes = sqliteTable("votes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  moduleId: integer("module_id").notNull().unique().references(() => projectModules.id, { onDelete: "cascade" }),
  question: text("question").notNull(), options: text("options").notNull(), deadline: integer("deadline", { mode: "timestamp_ms" }),
  anonymous: integer("anonymous", { mode: "boolean" }).notNull().default(false), passThreshold: integer("pass_threshold").notNull().default(50),
  ...timestamps,
});
export const voteResponses = sqliteTable("vote_responses", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  voteId: integer("vote_id").notNull().references(() => votes.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  option: text("option").notNull(), createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => ({ oneVote: uniqueIndex("vote_responses_one_per_user").on(table.voteId, table.userId) }));

export const assignmentSlots = sqliteTable("assignment_slots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  moduleId: integer("module_id").notNull().references(() => projectModules.id, { onDelete: "cascade" }),
  name: text("name").notNull(), description: text("description").notNull().default(""), memberId: integer("member_id").references(() => users.id, { onDelete: "set null" }),
  group: text("group_name").notNull().default(""),
  ...timestamps,
}, (table) => ({ uniqueModuleRole: uniqueIndex("assignment_slots_module_name").on(table.moduleId, table.name) }));
export const projectTasks = sqliteTable("project_tasks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  moduleId: integer("module_id").notNull().references(() => projectModules.id, { onDelete: "cascade" }),
  title: text("title").notNull(), description: text("description").notNull().default(""), status: text("status", { enum: ["todo", "in_progress", "done"] }).notNull().default("todo"),
  assigneeId: integer("assignee_id").references(() => users.id, { onDelete: "set null" }), dueAt: integer("due_at", { mode: "timestamp_ms" }), creatorId: integer("creator_id").notNull().references(() => users.id),
  ...timestamps,
});

export const taskUpdates = sqliteTable("task_updates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  moduleId: integer("module_id").notNull().references(() => projectModules.id, { onDelete: "cascade" }),
  taskId: integer("task_id").notNull().references(() => projectTasks.id, { onDelete: "cascade" }),
  authorId: integer("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  kind: text("kind", { enum: ["progress", "feedback"] }).notNull().default("progress"),
  status: text("status", { enum: ["open", "resolved"] }).notNull().default("open"),
  ...timestamps,
}, (table) => ({ byTaskDate: index("task_updates_task_created").on(table.taskId, table.createdAt) }));

export const taskComments = sqliteTable("task_comments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  moduleId: integer("module_id").notNull().references(() => projectModules.id, { onDelete: "cascade" }),
  taskId: integer("task_id").notNull().references(() => projectTasks.id, { onDelete: "cascade" }),
  authorId: integer("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  parentId: integer("parent_id").references((): AnySQLiteColumn => taskComments.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  status: text("status", { enum: ["visible", "hidden"] }).notNull().default("visible"),
  ...timestamps,
}, (table) => ({ byTaskDate: index("task_comments_task_created").on(table.taskId, table.createdAt), byParent: index("task_comments_parent").on(table.parentId) }));

export const proposalComments = sqliteTable("proposal_comments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  moduleId: integer("module_id").notNull().references(() => projectModules.id, { onDelete: "cascade" }),
  proposalId: integer("proposal_id").notNull().references(() => proposals.id, { onDelete: "cascade" }),
  authorId: integer("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  ...timestamps,
}, (table) => ({ byProposalDate: index("proposal_comments_proposal_created").on(table.proposalId, table.createdAt) }));

export const forumPosts = sqliteTable("forum_posts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  viaAgent: integer("via_agent", { mode: "boolean" }).notNull().default(false),
  authorId: integer("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(), body: text("body").notNull(), category: text("category"), tags: text("tags").notNull().default("[]"),
  status: text("status", { enum: ["published", "archived", "hidden"] }).notNull().default("published"),
  ...timestamps,
}, (table) => ({ byStatusAndDate: index("forum_posts_status_created").on(table.status, table.createdAt) }));

export const forumComments = sqliteTable("forum_comments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  postId: integer("post_id").notNull().references(() => forumPosts.id, { onDelete: "cascade" }),
  viaAgent: integer("via_agent", { mode: "boolean" }).notNull().default(false),
  authorId: integer("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  parentId: integer("parent_id").references((): AnySQLiteColumn => forumComments.id, { onDelete: "cascade" }),
  body: text("body").notNull(), status: text("status", { enum: ["visible", "hidden"] }).notNull().default("visible"),
  ...timestamps,
}, (table) => ({ byPostAndDate: index("forum_comments_post_created").on(table.postId, table.createdAt), byParent: index("forum_comments_parent").on(table.parentId) }));

export const communityEntries = sqliteTable("community_entries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  authorId: integer("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type", { enum: ["feature", "optimization", "bug", "source"] }).notNull(),
  title: text("title").notNull(), body: text("body").notNull(),
  status: text("status", { enum: ["discussion", "planned", "in_progress", "completed", "declined"] }).notNull().default("discussion"),
  adminNote: text("admin_note"), ...timestamps,
}, (table) => ({ byDate: index("community_entries_created").on(table.createdAt) }));

export const communitySupports = sqliteTable("community_supports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  entryId: integer("entry_id").notNull().references(() => communityEntries.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => ({ oneSupport: uniqueIndex("community_supports_entry_user").on(table.entryId, table.userId), byEntry: index("community_supports_entry").on(table.entryId) }));

// Ideas: append-only module schema.
import { real } from "drizzle-orm/sqlite-core";

export const ideas = sqliteTable("ideas", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: integer("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(), summary: text("summary").notNull().default(""),
  status: text("status", { enum: ["seed", "growing", "fermenting", "promoted", "dropped", "archived"] }).notNull().default("seed"),
  visibility: text("visibility", { enum: ["private", "team"] }).notNull().default("private"),
  projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
  fermentNote: text("ferment_note").notNull().default(""),
  lastTouchedAt: integer("last_touched_at", { mode: "timestamp_ms" }).notNull(), ...timestamps,
}, (t) => ({ byOwnerStatusTouched: index("ideas_owner_status_touched").on(t.ownerId, t.status, t.lastTouchedAt) }));

export const ideaNodes = sqliteTable("idea_nodes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ideaId: integer("idea_id").notNull().references(() => ideas.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["root", "idea", "question", "risk", "resource", "task", "note"] }).notNull().default("idea"),
  body: text("body").notNull().default(""), x: real("x").notNull().default(0), y: real("y").notNull().default(0),
  collapsed: integer("collapsed", { mode: "boolean" }).notNull().default(false),
  fillColor: text("fill_color"), textColor: text("text_color"),
  fontSize: integer("font_size").notNull().default(14),
  nodeWidth: integer("node_width").notNull().default(220),
  shape: text("shape", { enum: ["rectangle", "rounded", "capsule", "ellipse", "note", "skew"] }).notNull().default("rounded"),
  aiGenerated: integer("ai_generated", { mode: "boolean" }).notNull().default(false), ...timestamps,
}, (t) => ({ byIdea: index("idea_nodes_idea").on(t.ideaId) }));

export const ideaEdges = sqliteTable("idea_edges", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ideaId: integer("idea_id").notNull().references(() => ideas.id, { onDelete: "cascade" }),
  sourceId: integer("source_id").notNull().references(() => ideaNodes.id, { onDelete: "cascade" }),
  targetId: integer("target_id").notNull().references(() => ideaNodes.id, { onDelete: "cascade" }),
  label: text("label").notNull().default(""), kind: text("kind", { enum: ["tree", "link"] }).notNull().default("link"),
  aiGenerated: integer("ai_generated", { mode: "boolean" }).notNull().default(false), ...timestamps,
}, (t) => ({ uniqueEdge: uniqueIndex("idea_edges_unique").on(t.ideaId, t.sourceId, t.targetId, t.kind) }));

export const ideaAiRuns = sqliteTable("idea_ai_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ideaId: integer("idea_id").notNull().references(() => ideas.id, { onDelete: "cascade" }),
  actorId: integer("actor_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action", { enum: ["connect", "layout", "expand", "brainstorm", "feasibility", "document"] }).notNull(),
  status: text("status", { enum: ["pending", "applied", "rejected", "failed"] }).notNull().default("pending"),
  request: text("request").notNull().default("{}"), response: text("response").notNull().default("{}"), appliedPayload: text("applied_payload"), ...timestamps,
});

export const ideaFeasibility = sqliteTable("idea_feasibility", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ideaId: integer("idea_id").notNull().references(() => ideas.id, { onDelete: "cascade" }),
  dimensions: text("dimensions").notNull(), reasons: text("reasons").notNull(),
  verdict: text("verdict", { enum: ["go", "ferment", "split", "drop"] }).notNull(),
  suggestion: text("suggestion").notNull().default(""), model: text("model").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const ideaDocuments = sqliteTable("idea_documents", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ideaId: integer("idea_id").notNull().references(() => ideas.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["charter", "prd", "suggestion", "intro"] }).notNull(),
  title: text("title").notNull(), bodyMd: text("body_md").notNull(), version: integer("version").notNull().default(1),
  model: text("model").notNull().default(""), ...timestamps,
});

export const userAiCredentials = sqliteTable("user_ai_credentials", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  label: text("label").notNull().default("默认"), baseUrl: text("base_url").notNull(), model: text("model").notNull(),
  keyCipher: text("key_cipher").notNull(), keyHint: text("key_hint").notNull(),
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  lastCheckedAt: integer("last_checked_at", { mode: "timestamp_ms" }), lastCheckOk: integer("last_check_ok", { mode: "boolean" }), ...timestamps,
}, (t) => ({ uniqueLabel: uniqueIndex("user_ai_credentials_user_label").on(t.userId, t.label), byUser: index("user_ai_credentials_user").on(t.userId) }));

export const workspaces = sqliteTable("workspaces", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  ownerId: integer("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  ...timestamps,
});

// The owner is implicit. Accepting an invitation promotes the same row.
export const workspaceMembers = sqliteTable("workspace_members", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  workspaceId: integer("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  status: text("status", { enum: ["pending", "active"] }).notNull(),
  ...timestamps,
}, (t) => ({ uniqueMember: uniqueIndex("workspace_user_space").on(t.userId, t.workspaceId) }));

export const workspacePlaylists = sqliteTable("workspace_playlists", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  workspaceId: integer("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  version: integer("version").notNull().default(1),
  tracks: text("tracks", { mode: "json" }).$type<{ id: string; title: string; artist: string }[]>().notNull(),
  ...timestamps,
}, (t) => ({ byWorkspace: index("workspace_playlists_space").on(t.workspaceId) }));

import { blob } from "drizzle-orm/sqlite-core";

export type OrderFields = {
  orderNumber: string; customer: string; author: string; year: string;
  layout: "list" | "grid" | "full-gallery";
  status: "draft" | "making" | "proof" | "revision";
  notes: string;
};
export const workbenchOrders = sqliteTable("workbench_orders", {
  playlistId: integer("playlist_id").primaryKey().references(() => workspacePlaylists.id, { onDelete: "cascade" }),
  fields: text("fields", { mode: "json" }).$type<OrderFields>().notNull(),
  approval: text("approval", { mode: "json" }).$type<{
    version: number; hash: string; actor: number; reason: string; at: string;
  }>(),
  packaged: text("packaged", { mode: "json" }).$type<{
    version: number; hash: string; digest: string; at: string;
  }>(),
});
export const workbenchFiles = sqliteTable("workbench_files", {
  id: text("id").primaryKey(),
  playlistId: integer("playlist_id").notNull().references(() => workspacePlaylists.id, { onDelete: "cascade" }),
  trackId: text("track_id"),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  hash: text("hash").notNull(),
  bytes: blob("bytes", { mode: "buffer" }).notNull(),
}, t => [index("workbench_playlist").on(t.playlistId)]);

export const workspaceProfiles = sqliteTable("workspace_profiles", {
  workspaceId: integer("workspace_id").primaryKey().references(() => workspaces.id, { onDelete: "cascade" }),
  description: text("description").notNull().default(""), coverUrl: text("cover_url").notNull().default(""), ...timestamps,
});
export const workspaceAnnouncements = sqliteTable("workspace_announcements", {
  id: integer("id").primaryKey({ autoIncrement: true }), workspaceId: integer("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }), authorId: integer("author_id").notNull().references(() => users.id, { onDelete: "cascade" }), body: text("body").notNull(), ...timestamps,
}, t => ({ byWorkspace: index("workspace_announcements_workspace").on(t.workspaceId, t.createdAt) }));
export const workspaceTasks = sqliteTable("workspace_tasks", {
  id: integer("id").primaryKey({ autoIncrement: true }), workspaceId: integer("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }), title: text("title").notNull(), description: text("description").notNull().default(""), status: text("status", { enum: ["pending", "done"] }).notNull().default("pending"), assigneeId: integer("assignee_id").references(() => users.id, { onDelete: "set null" }), ...timestamps,
}, t => ({ byWorkspace: index("workspace_tasks_workspace").on(t.workspaceId, t.updatedAt) }));
