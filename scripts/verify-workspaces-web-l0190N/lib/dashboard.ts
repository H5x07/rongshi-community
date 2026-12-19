import { and, asc, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "./db";
import { listPersonalTodos } from "./personal-todos";
import { withCurrentWorkflow } from "./project-list";
import { communityEntries, forumPosts, profiles, projectMembers, projectModules, projectStages, projectTasks, projects, users } from "./db/schema";

export function getDashboardData(userId: number, now = new Date()) {
  const memberships = db.select({ projectId: projectMembers.projectId }).from(projectMembers).where(and(eq(projectMembers.userId, userId), eq(projectMembers.status, "active"))).all();
  const projectIds = memberships.map((item) => item.projectId);
  const owned = db.select({ id: projects.id }).from(projects).where(and(eq(projects.ownerId, userId), isNull(projects.deletedAt))).all().map((item) => item.id);
  const accessibleIds = [...new Set([...projectIds, ...owned])];
  const myProjects = withCurrentWorkflow(accessibleIds.length ? db.select({ id: projects.id, name: projects.name, detail: projects.detail, status: projects.status, source: projects.source }).from(projects).where(and(inArray(projects.id, accessibleIds), isNull(projects.deletedAt), eq(projects.status, "active"))).orderBy(desc(projects.updatedAt), desc(projects.id)).all() : []);
  const tasks = db.select({ id: projectTasks.id, title: projectTasks.title, status: projectTasks.status, dueAt: projectTasks.dueAt, projectId: projectTasks.projectId, projectName: projects.name })
     .from(projectTasks).innerJoin(projects, eq(projects.id, projectTasks.projectId)).innerJoin(projectModules, eq(projectModules.id, projectTasks.moduleId)).innerJoin(projectStages, eq(projectStages.id, projectModules.stageId)).where(and(inArray(projects.id, accessibleIds), isNull(projects.deletedAt), eq(projectTasks.assigneeId, userId), ne(projectTasks.status, "done"), ne(projects.status, "archived"), ne(projects.status, "completed"), ne(projectStages.status, "archived"), ne(projectStages.status, "completed"), eq(projectModules.status, "active"), eq(projectModules.runtimeStatus, "active"))).orderBy(sql`${projectTasks.dueAt} is null`, asc(projectTasks.dueAt), asc(projectTasks.id)).limit(8).all();
  const schedules = accessibleIds.length ? db.select({ id: projectModules.id, displayName: projectModules.displayName, plannedStartAt: projectModules.plannedStartAt, plannedEndAt: projectModules.plannedEndAt, projectId: projects.id, projectName: projects.name }).from(projectModules).innerJoin(projects, eq(projects.id, projectModules.projectId)).innerJoin(projectStages, eq(projectStages.id, projectModules.stageId)).where(and(
    inArray(projectModules.projectId, accessibleIds),
    isNull(projects.deletedAt),
    eq(projects.status, "active"),
    ne(projectStages.status, "archived"),
    ne(projectStages.status, "completed"),
    eq(projectModules.status, "active"),
    eq(projectModules.runtimeStatus, "pending"),
    gt(projectModules.plannedStartAt, now),
  )).orderBy(asc(projectModules.plannedStartAt), asc(projectModules.id)).limit(8).all() : [];
  const activity = db.select({ id: forumPosts.id, title: forumPosts.title, createdAt: forumPosts.createdAt, author: sql<string>`coalesce(${profiles.displayName}, ${users.username})`, type: sql<string>`'forum'` }).from(forumPosts).innerJoin(users, eq(users.id, forumPosts.authorId)).leftJoin(profiles, eq(profiles.userId, users.id)).where(eq(forumPosts.status, "published")).orderBy(desc(forumPosts.createdAt)).limit(4).all();
  const suggestions = db.select({ id: communityEntries.id, title: communityEntries.title, createdAt: communityEntries.createdAt, author: sql<string>`coalesce(${profiles.displayName}, ${users.username})`, type: sql<string>`'community'` }).from(communityEntries).innerJoin(users, eq(users.id, communityEntries.authorId)).leftJoin(profiles, eq(profiles.userId, users.id)).orderBy(desc(communityEntries.createdAt)).limit(4).all();
  const recentActivity = [...activity, ...suggestions].sort((a,b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0,5);
  return { projects: myProjects, tasks, schedules, activity: recentActivity, personalTodos: listPersonalTodos(userId) };
}
