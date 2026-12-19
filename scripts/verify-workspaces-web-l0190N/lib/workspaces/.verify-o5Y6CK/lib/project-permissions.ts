import { and, eq, isNull } from "drizzle-orm";
import { db } from "./db";
import { projectMembers, projects, users } from "./db/schema";

export function canManageProject(ownerId: number | null, userId: number, role?: string) {
  return ownerId === userId || role === "project_admin";
}

export function requireProjectManager(projectId: number, userId: number, connection: Pick<typeof db, "select"> = db) {
  const user = connection.select().from(users).where(eq(users.id, userId)).get();
  const project = connection.select().from(projects).where(and(eq(projects.id, projectId), isNull(projects.deletedAt))).get();
  if (!project) throw new Error("项目不存在");
  const membership = connection.select().from(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId), eq(projectMembers.status, "active"))).get();
  if (!user || user.disabledAt || !canManageProject(project.ownerId, userId, membership?.role)) throw new Error("仅项目所有者或项目管理员可操作");
  return { user, project, membership };
}
