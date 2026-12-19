import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "./db";
import { notifications, projectHistory, projectMembers, projectModules, projectStages, projects, users } from "./db/schema";
import { requireProjectManager as manager } from "./project-permissions";
import { settleModuleVote } from "./vote-settlement";

type Result = { ok?: string; error?: string };
const transitions: Record<string, string[]> = {
  draft: ["recruiting", "active", "archived"], recruiting: ["active", "paused", "completed", "archived"],
  active: ["paused", "completed", "archived"], paused: ["active", "completed", "archived"],
  completed: ["active", "archived"], archived: ["active"],
};
function id(value: unknown) { const n = Number(value); if (!Number.isSafeInteger(n) || n < 1) throw new Error("项目或成员无效"); return n; }
function notify(tx: any, recipientId: number, actorId: number, type: string, entityId: number, title: string, body = "") {
  const now = new Date();
  tx.insert(notifications).values({ recipientId, actorId, type, entityType: "project", entityId, title, body, readAt: null, createdAt: now }).run();
}
export function transitionProject(userId: number, projectInput: unknown, target: string): Result {
  try {
     const projectId = id(projectInput);
    if (!Object.hasOwn(transitions, target)) throw new Error("项目状态无效");
    const now = new Date();
    return db.transaction((tx) => {
       const { project } = manager(projectId, userId, tx);
       if (project.ownerId !== userId) throw new Error("仅项目所有者可修改项目生命周期状态");
      if (project.status === target) return { ok: "项目状态未变化" };
      if (!transitions[project.status]?.includes(target)) throw new Error("不允许此项目状态转换");
      tx.update(projects).set({ status: target as typeof project.status, updatedAt: now }).where(and(eq(projects.id, projectId), eq(projects.status, project.status))).run();
      tx.insert(projectHistory).values({ projectId, actorId: userId, kind: "lifecycle", fromStatus: project.status, toStatus: target, detail: "", createdAt: now }).run();
      tx.select({ userId: projectMembers.userId }).from(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.status, "active"))).all().filter((m) => m.userId !== userId).forEach((m) => notify(tx, m.userId, userId, "lifecycle", projectId, "项目状态已更新", target));
      return { ok: "项目状态已更新" };
    });
  } catch (e) { return { error: e instanceof Error ? e.message : "操作失败" }; }
}
export function deleteProject(userId: number, projectInput: unknown): Result {
  try {
    const projectId = id(projectInput);
    return db.transaction((tx) => {
      const { project } = manager(projectId, userId, tx);
      if (project.ownerId !== userId) throw new Error("仅项目发起者可以删除项目");
      const now = new Date();
      tx.update(projects).set({ deletedAt: now, updatedAt: now }).where(and(eq(projects.id, projectId), isNull(projects.deletedAt))).run();
      tx.insert(projectHistory).values({ projectId, actorId: userId, kind: "project_deleted", detail: "项目已软删除", createdAt: now }).run();
      return { ok: "项目已删除" };
    });
  } catch (e) { return { error: e instanceof Error ? e.message : "删除项目失败" }; }
}

export function manageProjectMember(userId: number, projectInput: unknown, memberInput: unknown, action: string, role?: string): Result {
  try {
       const projectId = id(projectInput), memberId = id(memberInput);
       const currentUser = db.select().from(users).where(eq(users.id, userId)).get();
       if (!currentUser || currentUser.disabledAt) throw new Error("登录状态已失效");
       const project = action === "leave" && memberId === userId ? db.select().from(projects).where(eq(projects.id, projectId)).get() : manager(projectId, userId).project;
       if (!project) throw new Error("项目不存在");
    if (project.status === "archived") throw new Error("归档项目为只读状态");
    const now = new Date();
    return db.transaction((tx) => {
      const member = tx.select().from(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, memberId))).get();
      if (!member || member.status !== "active") throw new Error("当前项目成员不存在");
      if (action === "leave" && memberId !== userId) throw new Error("只能退出自己的项目");
       if (action === "role" && project.ownerId !== userId) throw new Error("任命项目管理员仅限项目发起者");
      if (action === "remove" || action === "leave") {
         if (member.role === "owner" || project.ownerId === memberId) throw new Error("请先转移项目所有权");
         if (member.role === "project_admin" && project.ownerId !== userId) throw new Error("仅项目所有者可移除项目管理员");
        tx.update(projectMembers).set({ status: "left", updatedAt: now }).where(eq(projectMembers.id, member.id)).run();
        notify(tx, memberId, userId, "membership_removed", projectId, action === "leave" ? "已退出项目" : "你已被移出项目");
      } else if (action === "role") {
        if (role !== "member" && role !== "project_admin") throw new Error("项目成员角色无效");
         if (project.ownerId !== userId) throw new Error("仅项目发起者可任命或撤销项目管理员");
        if (member.role === "owner" || memberId === project.ownerId) throw new Error("项目所有者角色不可修改");
        if (member.role === role) return { ok: "成员角色未变化" };
        tx.update(projectMembers).set({ role: role as "member" | "project_admin", updatedAt: now }).where(eq(projectMembers.id, member.id)).run();
        notify(tx, memberId, userId, "membership_role", projectId, "项目角色已更新");
      } else throw new Error("成员操作无效");
      tx.insert(projectHistory).values({ projectId, actorId: userId, kind: action, detail: String(memberId), createdAt: now }).run();
      return { ok: "成员信息已更新" };
    });
  } catch (e) { return { error: e instanceof Error ? e.message : "操作失败" }; }
}

export function inviteProjectMember(userId: number, projectInput: unknown, usernameInput: unknown): Result {
  try {
    const projectId = id(projectInput), username = String(usernameInput ?? "").trim();
    if (!username || username.length > 80) throw new Error("用户名无效");
    const { project } = manager(projectId, userId);
    if (project.status === "archived") throw new Error("归档项目为只读状态");
    return db.transaction((tx) => {
      const target = tx.select().from(users).where(eq(users.username, username)).get();
      if (!target || target.disabledAt) throw new Error("站内用户不存在");
      const existing = tx.select().from(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, target.id))).get();
      const now = new Date();
      if (existing?.status === "active") return { ok: "该用户已经是项目成员" };
      if (existing) tx.update(projectMembers).set({ status: "active", role: "member", joinedAt: now, updatedAt: now }).where(eq(projectMembers.id, existing.id)).run();
      else tx.insert(projectMembers).values({ projectId, userId: target.id, role: "member", status: "active", joinedAt: now, createdAt: now, updatedAt: now }).run();
      tx.insert(projectHistory).values({ projectId, actorId: userId, kind: "membership_invite", detail: String(target.id), createdAt: now }).run();
      notify(tx, target.id, userId, "membership_invite", projectId, "你已被邀请加入项目", project.name);
      return { ok: "成员邀请已发送并加入项目" };
    });
  } catch (e) { return { error: e instanceof Error ? e.message : "操作失败" }; }
}

export function transitionModule(userId: number, projectInput: unknown, moduleInput: unknown, target: string): Result {
  try {
    const projectId = id(projectInput), moduleId = id(moduleInput);
    if (!["pending", "active", "completed", "skipped"].includes(target)) throw new Error("模块状态无效");
    return db.transaction((tx) => {
       const { project } = manager(projectId, userId, tx);
       if (project.status === "archived" || project.status === "completed") throw new Error("请先由项目所有者重新开放项目");
       if (project.status !== "active") throw new Error("仅进行中项目可修改模块运行状态");
      const module = tx.select().from(projectModules).where(and(eq(projectModules.id, moduleId), eq(projectModules.projectId, projectId))).get();
      if (!module) throw new Error("模块不属于此项目");
      if (module.status === "archived") throw new Error("归档模块为只读状态");
      const allowed: Record<string, string[]> = { pending: ["active", "skipped"], active: ["pending", "completed", "skipped"], completed: ["active"], skipped: ["active"] };
      if (module.runtimeStatus === target) return { ok: "模块状态未变化" };
      if (!allowed[module.runtimeStatus]?.includes(target)) throw new Error("不允许此模块状态转换");
      const now = new Date();
      if (target === "active") {
        const stage = tx.select().from(projectStages).where(and(eq(projectStages.id, module.stageId), eq(projectStages.projectId, projectId))).get();
        if (!stage || stage.status === "archived") throw new Error("归档阶段不可重新开放模块");
        const active = tx.select().from(projectModules).where(and(eq(projectModules.projectId, projectId), eq(projectModules.runtimeStatus, "active"))).all();
        for (const other of active) {
          tx.update(projectModules).set({ runtimeStatus: "pending", updatedAt: now }).where(eq(projectModules.id, other.id)).run();
          tx.insert(projectHistory).values({ projectId, actorId: userId, kind: "module_paused", fromStatus: "active", toStatus: "pending", detail: `${other.id}: ${other.displayName}`, createdAt: now }).run();
          if (other.stageId !== module.stageId) tx.update(projectStages).set({ status: "upcoming", updatedAt: now }).where(eq(projectStages.id, other.stageId)).run();
        }
        tx.update(projectStages).set({ status: "current", updatedAt: now }).where(eq(projectStages.id, module.stageId)).run();
      }
      if (target === "completed") settleModuleVote(tx, module, now);
      tx.update(projectModules).set({ runtimeStatus: target as "pending" | "active" | "completed" | "skipped", ...(target === "active" && ["completed", "skipped"].includes(module.runtimeStatus) && module.plannedEndAt && module.plannedEndAt <= now ? { plannedEndAt: null } : {}), updatedAt: now }).where(and(eq(projectModules.id, moduleId), eq(projectModules.runtimeStatus, module.runtimeStatus))).run();
      tx.insert(projectHistory).values({ projectId, actorId: userId, kind: "module", fromStatus: module.runtimeStatus, toStatus: target, detail: JSON.stringify({ moduleId, name: module.displayName }), createdAt: now }).run();
      return { ok: "模块状态已更新" };
    });
  } catch (e) { return { error: e instanceof Error ? e.message : "操作失败" }; }
}
export function transferProjectOwner(userId: number, projectInput: unknown, nextInput: unknown): Result {
  try {
    const projectId = id(projectInput), nextId = id(nextInput), { project } = manager(projectId, userId), now = new Date();
    if (project.status === "archived") throw new Error("归档项目为只读状态");
    return db.transaction((tx) => {
      const next = tx.select().from(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, nextId), eq(projectMembers.status, "active"))).get();
      if (!next || nextId === userId) throw new Error("新所有者必须是其他现有项目成员");
      if (project.ownerId !== userId) throw new Error("仅当前所有者可转移所有权");
      tx.update(projects).set({ ownerId: nextId, updatedAt: now }).where(eq(projects.id, projectId)).run();
      tx.update(projectMembers).set({ role: "member", updatedAt: now }).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId))).run();
      tx.update(projectMembers).set({ role: "owner", updatedAt: now }).where(eq(projectMembers.id, next.id)).run();
      tx.insert(projectHistory).values({ projectId, actorId: userId, kind: "ownership_transfer", detail: String(nextId), createdAt: now }).run();
      notify(tx, nextId, userId, "ownership", projectId, "你已成为项目所有者");
      notify(tx, userId, userId, "ownership", projectId, "项目所有权已转移");
      return { ok: "项目所有权已转移" };
    });
  } catch (e) { return { error: e instanceof Error ? e.message : "操作失败" }; }
}
export function readNotifications(userId: number, limit: number | null = 5) {
  const query = db.select().from(notifications).where(eq(notifications.recipientId, userId)).orderBy(desc(notifications.createdAt), desc(notifications.id));
  return limit === null ? query.all() : query.limit(limit).all();
}
export function markNotificationRead(userId: number, notificationId: unknown): Result {
  try { const n = id(notificationId); db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.id, n), eq(notifications.recipientId, userId))).run(); return { ok: "通知已读" }; }
  catch (e) { return { error: e instanceof Error ? e.message : "操作失败" }; }
}
export function markAllNotificationsRead(userId: number): Result {
  db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.recipientId, userId))).run(); return { ok: "通知已全部标记为已读" };
}
