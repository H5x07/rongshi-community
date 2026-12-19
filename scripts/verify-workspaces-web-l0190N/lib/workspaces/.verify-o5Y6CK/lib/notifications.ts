import { and, eq } from "drizzle-orm";
import { notifications, projectMembers } from "./db/schema";

export function notifyUser(tx: any, recipientId: number, actorId: number, type: string, entityType: string, entityId: number | null, title: string, body = "") {
  tx.insert(notifications).values({ recipientId, actorId, type, entityType, entityId, title, body, readAt: null, createdAt: new Date() }).run();
}
export function notifyProjectMembers(tx: any, projectId: number, actorId: number, type: string, title: string, body = "") {
  tx.select({ userId: projectMembers.userId }).from(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.status, "active"))).all().filter((member: { userId: number }) => member.userId !== actorId).forEach((member: { userId: number }) => notifyUser(tx, member.userId, actorId, type, "project", projectId, title, body));
}
