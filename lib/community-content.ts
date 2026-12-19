import { agentAuthor } from "./agents/core-author";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "./db";
import { communityEntries, communitySupports, forumComments, forumPosts, notifications, profiles, projectContent, projectHistory, projectMembers, projects, users } from "./db/schema";

function text(value: unknown, max: number, label: string) {
  if (typeof value !== "string") throw new Error(`${label}格式无效`);
  const result = value.trim();
  if (!result || result.length > max) throw new Error(`${label}必填且不能超过 ${max} 个字符`);
  return result;
}

function id(value: unknown, label: string) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new Error(`${label}无效`);
  return parsed;
}

export function createForumPost(userId: number, titleInput: unknown, bodyInput: unknown, categoryInput: unknown, tagsInput: unknown) {
  const title = text(titleInput, 160, "标题");
  const body = text(bodyInput, 20000, "正文");
  const category = typeof categoryInput === "string" ? categoryInput.trim().slice(0, 50) : "";
  const tags = typeof tagsInput === "string" ? [...new Set(tagsInput.split(",").map((tag) => tag.trim()).filter(Boolean))].slice(0, 8).map((tag) => tag.slice(0, 30)) : [];
  const now = new Date();
  return db.transaction((tx) => { const created = tx.insert(forumPosts).values({ viaAgent: agentAuthor.getStore() === userId, authorId: userId, title, body, category: category || null, tags: JSON.stringify(tags), status: "published", createdAt: now, updatedAt: now }).returning({ id: forumPosts.id }).get(); tx.select({ id: users.id }).from(users).where(eq(users.role, "admin")).all().filter((admin) => admin.id !== userId).forEach((admin) => tx.insert(notifications).values({ recipientId: admin.id, actorId: userId, type: "forum_post", entityType: "forum", entityId: created.id, title: "论坛有新主题", body: title, readAt: null, createdAt: now }).run()); return created; });
}

export function createForumComment(userId: number, postIdInput: unknown, bodyInput: unknown, parentInput?: unknown) {
  const postId = id(postIdInput, "主题");
  const body = text(bodyInput, 5000, "评论");
  const post = db.select().from(forumPosts).where(and(eq(forumPosts.id, postId), eq(forumPosts.status, "published"))).get();
  if (!post) throw new Error("主题不存在或已归档");
  const parentId = parentInput === undefined || parentInput === null || parentInput === "" ? null : id(parentInput, "回复");
  if (parentId !== null) {
    const parent = db.select().from(forumComments).where(and(eq(forumComments.id, parentId), eq(forumComments.postId, postId), eq(forumComments.status, "visible"))).get();
    if (!parent) throw new Error("回复目标无效");
  }
  const now = new Date();
  return db.transaction((tx) => { const created = tx.insert(forumComments).values({ viaAgent: agentAuthor.getStore() === userId, postId, authorId: userId, parentId, body, status: "visible", createdAt: now, updatedAt: now }).returning({ id: forumComments.id }).get(); if (post.authorId !== userId) tx.insert(notifications).values({ recipientId: post.authorId, actorId: userId, type: "forum_comment", entityType: "forum", entityId: postId, title: "你的论坛主题有新评论", body, readAt: null, createdAt: now }).run(); return created; });
}

export function editForumPost(userId: number, role: "member" | "admin", postIdInput: unknown, titleInput: unknown, bodyInput: unknown) {
  const postId = id(postIdInput, "主题");
  const title = text(titleInput, 160, "标题");
  const body = text(bodyInput, 20000, "正文");
  const post = db.select().from(forumPosts).where(eq(forumPosts.id, postId)).get();
  if (!post) throw new Error("主题不存在");
  if (post.authorId !== userId && role !== "admin") throw new Error("无权编辑此主题");
  db.update(forumPosts).set({ title, body, updatedAt: new Date() }).where(eq(forumPosts.id, postId)).run();
}

export function editForumComment(userId: number, role: "member" | "admin", commentIdInput: unknown, bodyInput: unknown) {
  const commentId = id(commentIdInput, "评论");
  const body = text(bodyInput, 5000, "评论");
  const comment = db.select().from(forumComments).where(eq(forumComments.id, commentId)).get();
  if (!comment) throw new Error("评论不存在");
  if (comment.authorId !== userId && role !== "admin") throw new Error("无权编辑此评论");
  db.update(forumComments).set({ body, updatedAt: new Date() }).where(eq(forumComments.id, commentId)).run();
}

export function moderateForumContent(role: "member" | "admin", kind: unknown, contentId: unknown, status: unknown) {
  if (role !== "admin") throw new Error("仅管理员可进行内容管理");
  const safeId = id(contentId, "内容");
  if (kind === "post" && ["published", "archived", "hidden"].includes(String(status))) {
    db.update(forumPosts).set({ status: status as "published" | "archived" | "hidden", updatedAt: new Date() }).where(eq(forumPosts.id, safeId)).run(); return;
  }
  if (kind === "comment" && ["visible", "hidden"].includes(String(status))) {
    db.update(forumComments).set({ status: status as "visible" | "hidden", updatedAt: new Date() }).where(eq(forumComments.id, safeId)).run(); return;
  }
  throw new Error("内容状态无效");
}

export function createCommunityEntry(userId: number, typeInput: unknown, titleInput: unknown, bodyInput: unknown) {
  const type = String(typeInput);
  if (!["feature", "optimization", "bug", "source"].includes(type)) throw new Error("建议类型无效");
  const title = text(titleInput, 160, "标题"); const body = text(bodyInput, 5000, "说明"); const now = new Date();
  return db.transaction((tx) => { const created = tx.insert(communityEntries).values({ authorId: userId, type: type as "feature" | "optimization" | "bug" | "source", title, body, status: "discussion", createdAt: now, updatedAt: now }).returning({ id: communityEntries.id }).get(); tx.select({ id: users.id }).from(users).where(eq(users.role, "admin")).all().filter((admin) => admin.id !== userId).forEach((admin) => tx.insert(notifications).values({ recipientId: admin.id, actorId: userId, type: "community_entry", entityType: "community", entityId: created.id, title: "社区有新建议", body: title, readAt: null, createdAt: now }).run()); return created; });
}

export function toggleCommunitySupport(userId: number, entryIdInput: unknown) {
  const entryId = id(entryIdInput, "建议");
  if (!db.select({ id: communityEntries.id }).from(communityEntries).where(eq(communityEntries.id, entryId)).get()) throw new Error("建议不存在");
  const existing = db.select({ id: communitySupports.id }).from(communitySupports).where(and(eq(communitySupports.entryId, entryId), eq(communitySupports.userId, userId))).get();
  if (existing) db.delete(communitySupports).where(eq(communitySupports.id, existing.id)).run();
  else db.insert(communitySupports).values({ entryId, userId, createdAt: new Date() }).run();
  return !existing;
}

export function moderateCommunityEntry(role: "member" | "admin", entryIdInput: unknown, statusInput: unknown, noteInput: unknown) {
  if (role !== "admin") throw new Error("仅管理员可管理社区建议");
  const entryId = id(entryIdInput, "建议");
  const status = String(statusInput);
  if (!["discussion", "planned", "in_progress", "completed", "declined"].includes(status)) throw new Error("建议状态无效");
  if (typeof noteInput !== "string" || noteInput.trim().length > 2000) throw new Error("管理员回复不能超过 2000 个字符");
  db.update(communityEntries).set({ status: status as "discussion" | "planned" | "in_progress" | "completed" | "declined", adminNote: noteInput.trim() || null, updatedAt: new Date() }).where(eq(communityEntries.id, entryId)).run();
}

export function listForumPosts() {
  return db.select({ id: forumPosts.id, title: forumPosts.title, body: forumPosts.body, category: forumPosts.category, tags: forumPosts.tags, createdAt: forumPosts.createdAt, viaAgent: forumPosts.viaAgent, authorId: forumPosts.authorId, author: sql<string>`coalesce(${profiles.displayName}, ${users.username})`, comments: sql<number>`(select count(*) from forum_comments where forum_comments.post_id = ${forumPosts.id} and forum_comments.status = 'visible')` })
    .from(forumPosts).innerJoin(users, eq(users.id, forumPosts.authorId)).leftJoin(profiles, eq(profiles.userId, users.id)).where(eq(forumPosts.status, "published")).orderBy(desc(forumPosts.createdAt)).all();
}

export function listCommunityEntries(userId: number) {
  return db.select({ id: communityEntries.id, title: communityEntries.title, body: communityEntries.body, type: communityEntries.type, status: communityEntries.status, adminNote: communityEntries.adminNote, createdAt: communityEntries.createdAt, authorId: communityEntries.authorId, author: sql<string>`coalesce(${profiles.displayName}, ${users.username})`, supports: sql<number>`(select count(*) from community_supports where community_supports.entry_id = ${communityEntries.id})`, supported: sql<boolean>`exists(select 1 from community_supports where community_supports.entry_id = ${communityEntries.id} and community_supports.user_id = ${userId})` })
    .from(communityEntries).innerJoin(users, eq(users.id, communityEntries.authorId)).leftJoin(profiles, eq(profiles.userId, users.id)).orderBy(desc(communityEntries.createdAt)).all();
}

function projectMember(userId: number, projectId: number, manager = false) {
  const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) throw new Error("项目不存在");
  const user = db.select().from(users).where(eq(users.id, userId)).get();
  if (!user || user.disabledAt) throw new Error("登录状态已失效");
  const member = db.select().from(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId), eq(projectMembers.status, "active"))).get();
   const canManage = Boolean(user && !user.disabledAt && (project.ownerId === userId || member?.role === "project_admin"));
  if (manager && !canManage) throw new Error("仅项目所有者或管理员可操作");
  if (!manager && !member && !canManage) throw new Error("仅项目成员可参与项目讨论");
   if (project.status === "archived" || project.status === "completed") throw new Error("完成或归档项目为只读状态");
  return { project, canManage };
}

export function createProjectContent(userId: number, projectInput: unknown, kindInput: unknown, bodyInput: unknown, parentInput?: unknown) {
  const projectId = id(projectInput, "项目");
  const kind = String(kindInput);
  if (kind !== "announcement" && kind !== "comment") throw new Error("项目内容类型无效");
  const body = text(bodyInput, 10000, "内容");
  const parentId = parentInput === undefined || parentInput === null || parentInput === "" ? null : id(parentInput, "回复");
  projectMember(userId, projectId, kind === "announcement");
  if (parentId !== null) {
    const parent = db.select().from(projectContent).where(and(eq(projectContent.id, parentId), eq(projectContent.projectId, projectId), eq(projectContent.status, "visible"))).get();
    if (!parent) throw new Error("回复目标无效");
  }
  const now = new Date();
  return db.transaction((tx) => { const created = tx.insert(projectContent).values({ projectId, authorId: userId, parentId, kind: kind as "announcement" | "comment", body, status: "visible", createdAt: now, updatedAt: now }).returning({ id: projectContent.id }).get(); tx.select({ userId: projectMembers.userId }).from(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.status, "active"))).all().filter((member) => member.userId !== userId).forEach((member) => tx.insert(notifications).values({ recipientId: member.userId, actorId: userId, type: "project_content", entityType: "project", entityId: projectId, title: kind === "announcement" ? "项目有新公告" : "项目有新讨论", body, readAt: null, createdAt: now }).run()); return created; });
}

export function moderateProjectContent(userId: number, contentInput: unknown, statusInput: unknown) {
  throw new Error("项目讨论不再支持隐藏内容");
}

export function editProjectContent(userId: number, projectInput: unknown, contentInput: unknown, bodyInput: unknown) {
  const projectId = id(projectInput, "项目"), contentId = id(contentInput, "内容"), body = text(bodyInput, 10000, "内容");
  projectMember(userId, projectId);
  const content = db.select().from(projectContent).where(and(eq(projectContent.id, contentId), eq(projectContent.projectId, projectId), eq(projectContent.status, "visible"))).get();
  if (!content || content.authorId !== userId) throw new Error("只能编辑自己的可见内容");
  const now = new Date(); db.transaction((tx) => { tx.update(projectContent).set({ body, updatedAt: now }).where(eq(projectContent.id, contentId)).run(); tx.insert(projectHistory).values({ projectId, actorId: userId, kind: "discussion_edit", detail: String(contentId), createdAt: now }).run(); });
  return { ok: "内容已修改" };
}

export function listProjectContent(projectId: number) {
  return db.select({ id: projectContent.id, parentId: projectContent.parentId, kind: projectContent.kind, body: projectContent.body, createdAt: projectContent.createdAt, authorId: projectContent.authorId, author: sql<string>`coalesce(${profiles.displayName}, ${users.username})` })
    .from(projectContent).innerJoin(users, eq(users.id, projectContent.authorId)).leftJoin(profiles, eq(profiles.userId, users.id))
    .where(and(eq(projectContent.projectId, projectId), eq(projectContent.status, "visible"))).orderBy(projectContent.createdAt).all();
}

export function getForumPost(postIdInput: unknown) {
  const postId = id(postIdInput, "主题");
  const post = db.select({ id: forumPosts.id, title: forumPosts.title, body: forumPosts.body, category: forumPosts.category, tags: forumPosts.tags, viaAgent: forumPosts.viaAgent, authorId: forumPosts.authorId, createdAt: forumPosts.createdAt, author: sql<string>`coalesce(${profiles.displayName}, ${users.username})` }).from(forumPosts).innerJoin(users, eq(users.id, forumPosts.authorId)).leftJoin(profiles, eq(profiles.userId, users.id)).where(and(eq(forumPosts.id, postId), eq(forumPosts.status, "published"))).get();
  if (!post) return null;
  const comments = db.select({ id: forumComments.id, parentId: forumComments.parentId, body: forumComments.body, viaAgent: forumComments.viaAgent, authorId: forumComments.authorId, createdAt: forumComments.createdAt, author: sql<string>`coalesce(${profiles.displayName}, ${users.username})` }).from(forumComments).innerJoin(users, eq(users.id, forumComments.authorId)).leftJoin(profiles, eq(profiles.userId, users.id)).where(and(eq(forumComments.postId, postId), eq(forumComments.status, "visible"))).orderBy(forumComments.createdAt).all();
  return { ...post, comments };
}
