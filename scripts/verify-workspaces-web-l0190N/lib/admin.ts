import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "./db";
import { hashInvite } from "./auth";
import { adminAuditLog, inviteCodes, projectContent, projects, sessions, users } from "./db/schema";

function requireAdmin(actorId: number) {
  const user = db.select().from(users).where(eq(users.id, actorId)).get();
  if (!user || user.role !== "admin") throw new Error("仅管理员可执行此操作");
  return user;
}
function audit(actorId: number, action: string, targetType: string, targetId: number | null, detail = "") {
  db.insert(adminAuditLog).values({ actorId, action, targetType, targetId, detail, createdAt: new Date() }).run();
}
export function listAdminUsers(actorId: number) { requireAdmin(actorId); return db.select({ id: users.id, username: users.username, role: users.role, disabledAt: users.disabledAt, createdAt: users.createdAt }).from(users).orderBy(users.username).all(); }
export function setUserDisabled(actorId: number, targetId: number, disabled: boolean) { requireAdmin(actorId); if (actorId === targetId) throw new Error("不能停用当前管理员账号"); const now = disabled ? new Date() : null; db.transaction((tx) => { tx.update(users).set({ disabledAt: now, updatedAt: new Date() }).where(eq(users.id, targetId)).run(); if (disabled) tx.delete(sessions).where(eq(sessions.userId, targetId)).run(); tx.insert(adminAuditLog).values({ actorId, action: disabled ? "disable_user" : "reactivate_user", targetType: "user", targetId, detail: "", createdAt: new Date() }).run(); }); return { ok: disabled ? "用户已停用并撤销会话" : "用户已恢复" }; }
export function setUserRole(actorId: number, targetId: number, role: "member" | "admin") { requireAdmin(actorId); if (actorId === targetId && role !== "admin") throw new Error("不能撤销当前管理员权限"); db.update(users).set({ role, updatedAt: new Date() }).where(eq(users.id, targetId)).run(); audit(actorId, "change_user_role", "user", targetId, role); return { ok: "用户角色已更新" }; }
export function resetUserPassword(actorId: number, targetId: number, passwordInput: unknown) { requireAdmin(actorId); const password = String(passwordInput ?? ""); if (password.length < 10 || password.length > 200) throw new Error("密码长度需为 10 至 200 个字符"); const hash = bcrypt.hashSync(password, 12); db.transaction((tx) => { tx.update(users).set({ passwordHash: hash, updatedAt: new Date() }).where(eq(users.id, targetId)).run(); tx.delete(sessions).where(eq(sessions.userId, targetId)).run(); tx.insert(adminAuditLog).values({ actorId, action: "reset_password", targetType: "user", targetId, detail: "sessions revoked", createdAt: new Date() }).run(); }); return { ok: "密码已重置，会话已撤销" }; }
export function listAdminInvites(actorId: number) { requireAdmin(actorId); return db.select({ id: inviteCodes.id, label: inviteCodes.label, role: inviteCodes.role, usedBy: inviteCodes.usedBy, usedAt: inviteCodes.usedAt, createdAt: inviteCodes.createdAt }).from(inviteCodes).orderBy(desc(inviteCodes.createdAt)).all(); }
export function createAdminInvite(actorId: number, roleInput: unknown, labelInput: unknown) { requireAdmin(actorId); const role = roleInput === "admin" ? "admin" : "member"; const label = String(labelInput ?? "").trim().slice(0, 120) || null; const code = randomBytes(12).toString("hex").toUpperCase(); const now = new Date(); const created = db.insert(inviteCodes).values({ codeHash: hashInvite(code), label, role, createdBy: actorId, usedBy: null, usedAt: null, createdAt: now, updatedAt: now }).returning({ id: inviteCodes.id }).get(); audit(actorId, "create_invite", "invite", created.id, role); return { ok: "邀请码已创建", code }; }
export function revokeInvite(actorId: number, inviteId: number) { requireAdmin(actorId); db.update(inviteCodes).set({ usedBy: -1, usedAt: new Date(), updatedAt: new Date() }).where(and(eq(inviteCodes.id, inviteId), isNull(inviteCodes.usedBy))).run(); audit(actorId, "revoke_invite", "invite", inviteId); return { ok: "邀请码已撤销" }; }
export function listAdminOverview(actorId: number) { requireAdmin(actorId); return { projects: db.select().from(projects).where(isNull(projects.deletedAt)).orderBy(desc(projects.updatedAt)).all(), content: db.select().from(projectContent).orderBy(desc(projectContent.createdAt)).limit(50).all(), audits: db.select().from(adminAuditLog).orderBy(desc(adminAuditLog.createdAt)).limit(50).all() }; }
