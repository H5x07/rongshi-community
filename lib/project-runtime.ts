import { and, eq, isNull, sql } from "drizzle-orm";
import {
  assignmentSlots,
  projectMembers,
  projectModules,
  projectStages,
  projectTasks,
  taskComments,
  taskUpdates,
  proposalComments,
  projectHistory,
  projects,
  proposals,
  recruitmentApplications,
  users,
  voteResponses,
  votes,
} from "./db/schema";
import { db } from "./db";
import { normalizeModuleConfig, normalizeOptions, parseDateOnlyEnd } from "./project-config";
import { notifyProjectMembers, notifyUser } from "./notifications";
import type { ModuleType } from "./projects";
import { canManageProject } from "./project-permissions";
import { settleModuleVote } from "./vote-settlement";

type RuntimeAction = { error?: string; ok?: string };
type RuntimeContext = {
  module: typeof projectModules.$inferSelect;
  project: typeof projects.$inferSelect;
  member: boolean;
  manager: boolean;
};

function clean(value: unknown, max: number) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") throw new Error("输入格式无效");
  const result = value.trim();
  if (result.length > max) throw new Error(`输入不能超过 ${max} 个字符`);
  return result;
}

function positiveInteger(value: unknown, label: string) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new Error(`${label}无效`);
  return parsed;
}

function readConfig(raw: string) {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function context(userId: number, projectId: unknown, moduleId: unknown, allowedTypes: ModuleType[], requireActive: boolean): RuntimeContext {
  const safeProjectId = positiveInteger(projectId, "项目");
  const safeModuleId = positiveInteger(moduleId, "模块");
  const user = db.select().from(users).where(eq(users.id, userId)).get();
   if (!user || user.disabledAt) throw new Error("登录状态已失效，请重新登录");
  const module = db.select().from(projectModules).where(and(eq(projectModules.id, safeModuleId), eq(projectModules.projectId, safeProjectId))).get();
  if (!module || !allowedTypes.includes(module.moduleType)) throw new Error("模块不属于此项目或类型不匹配");
  if (module.status !== "active" || (requireActive ? module.runtimeStatus !== "active" : module.runtimeStatus === "completed" || module.runtimeStatus === "skipped")) throw new Error("模块当前不可用");
  const stage = db.select().from(projectStages).where(and(eq(projectStages.id, module.stageId), eq(projectStages.projectId, safeProjectId))).get();
  if (!stage || stage.status === "archived" || stage.status === "completed" || (module.plannedEndAt && module.plannedEndAt.getTime() <= Date.now() && module.runtimeStatus === "active")) throw new Error("模块当前不可用");
  const project = db.select().from(projects).where(and(eq(projects.id, safeProjectId), isNull(projects.deletedAt))).get();
  if (!project) throw new Error("项目不存在");
  if (project.status !== "active") throw new Error("项目当前未开放运行时操作");
  const member = db.select({ role: projectMembers.role }).from(projectMembers).where(and(eq(projectMembers.projectId, safeProjectId), eq(projectMembers.userId, userId), eq(projectMembers.status, "active"))).get();
   return { module, project, member: Boolean(member) || project.ownerId === userId, manager: canManageProject(project.ownerId, userId, member?.role) };
}

function requireMember(ctx: RuntimeContext) {
  if (!ctx.member) throw new Error("仅项目成员可操作");
}

function requireManager(ctx: RuntimeContext) {
   if (!ctx.manager) throw new Error("仅项目所有者或项目管理员可操作");
}

export function applyForRecruitment(userId: number, projectId: unknown, moduleId: unknown, messageInput: unknown, answersInput: unknown): RuntimeAction {
  const ctx = context(userId, projectId, moduleId, ["recruitment"], true);
  if (ctx.member) throw new Error("你已是项目成员");
  const message = clean(messageInput, 2000);
  const answers = clean(answersInput, 4000);
  const config = normalizeModuleConfig("recruitment", readConfig(ctx.module.config)).config;
  const approval = config.approval;
  const capacity = Number(config.capacity) || 0;
  const now = new Date();
  db.transaction((tx) => {
    const previous = tx.select({ id: recruitmentApplications.id }).from(recruitmentApplications).where(and(
      eq(recruitmentApplications.moduleId, ctx.module.id), eq(recruitmentApplications.applicantId, userId),
      sql`${recruitmentApplications.status} IN ('pending','approved')`,
    )).get();
    if (previous) throw new Error("已有待审核或已通过的申请");
    if (approval === "open") {
      const count = tx.select({ count: sql<number>`count(*)` }).from(projectMembers).where(and(eq(projectMembers.projectId, ctx.project.id), eq(projectMembers.status, "active"))).get()?.count ?? 0;
      if (capacity > 0 && count >= capacity) throw new Error("项目成员名额已满");
    }
    tx.insert(recruitmentApplications).values({
      projectId: ctx.project.id, moduleId: ctx.module.id, applicantId: userId, message, answers,
      status: approval === "open" ? "approved" : "pending", reviewedBy: approval === "open" ? userId : null,
      reviewedAt: approval === "open" ? now : null, createdAt: now, updatedAt: now,
    }).run();
    if (approval === "open") tx.insert(projectMembers).values({ projectId: ctx.project.id, userId, role: "member", status: "active", joinedAt: now, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({ target: [projectMembers.projectId, projectMembers.userId], set: { role: "member", status: "active", joinedAt: now, updatedAt: now } }).run();
    notifyProjectMembers(tx, ctx.project.id, userId, "recruitment", "新成员已加入项目");
  });
  return { ok: approval === "open" ? "申请已通过，你已加入项目" : "申请已提交，等待所有者或管理员审核" };
}

export function reviewRecruitmentApplication(userId: number, projectId: unknown, moduleId: unknown, applicationIdInput: unknown, decisionInput: unknown): RuntimeAction {
  const ctx = context(userId, projectId, moduleId, ["recruitment"], true);
  requireManager(ctx);
  const applicationId = positiveInteger(applicationIdInput, "申请");
  const decision = clean(decisionInput, 20);
  if (decision !== "approved" && decision !== "rejected") throw new Error("审核结果无效");
  const now = new Date();
  db.transaction((tx) => {
    const application = tx.select().from(recruitmentApplications).where(and(
      eq(recruitmentApplications.id, applicationId), eq(recruitmentApplications.projectId, ctx.project.id),
      eq(recruitmentApplications.moduleId, ctx.module.id), eq(recruitmentApplications.status, "pending"),
    )).get();
    if (!application) throw new Error("申请已处理或不存在");
    if (decision === "approved") {
      const config = normalizeModuleConfig("recruitment", readConfig(ctx.module.config)).config;
      const capacity = Number(config.capacity) || 0;
      const existing = tx.select({ id: projectMembers.id, status: projectMembers.status }).from(projectMembers).where(and(
        eq(projectMembers.projectId, ctx.project.id), eq(projectMembers.userId, application.applicantId),
      )).get();
      const count = tx.select({ count: sql<number>`count(*)` }).from(projectMembers).where(and(eq(projectMembers.projectId, ctx.project.id), eq(projectMembers.status, "active"))).get()?.count ?? 0;
      if (!existing || existing.status !== "active") {
        if (capacity > 0 && count >= capacity) throw new Error("项目成员名额已满");
        tx.insert(projectMembers).values({ projectId: ctx.project.id, userId: application.applicantId, role: "member", status: "active", joinedAt: now, createdAt: now, updatedAt: now })
          .onConflictDoUpdate({ target: [projectMembers.projectId, projectMembers.userId], set: { role: "member", status: "active", joinedAt: now, updatedAt: now } }).run();
      }
    }
    tx.update(recruitmentApplications).set({ status: decision, reviewedBy: userId, reviewedAt: now, updatedAt: now }).where(eq(recruitmentApplications.id, applicationId)).run();
    notifyUser(tx, application.applicantId, userId, "recruitment", "project", ctx.project.id, decision === "approved" ? "项目申请已通过" : "项目申请未通过");
  });
  return { ok: decision === "approved" ? "申请已通过，成员资格已建立" : "申请已拒绝" };
}

export function createProjectProposal(userId: number, projectId: unknown, moduleId: unknown, titleInput: unknown, bodyInput: unknown): RuntimeAction & { id: number } {
  const ctx = context(userId, projectId, moduleId, ["proposal"], true);
  requireMember(ctx);
  const title = clean(titleInput, 160);
  const body = clean(bodyInput, 5000);
  if (!title || !body) throw new Error("提案标题和内容必填");
  const now = new Date();
  const result = db.transaction((tx) => { const created = tx.insert(proposals).values({ projectId: ctx.project.id, moduleId: ctx.module.id, authorId: userId, title, body, status: "open", createdAt: now, updatedAt: now }).returning({ id: proposals.id }).get(); tx.insert(projectHistory).values({ projectId: ctx.project.id, actorId: userId, kind: "proposal_created", detail: title, createdAt: now }).run(); notifyProjectMembers(tx, ctx.project.id, userId, "proposal", "项目有新提案", title); return created; });
  return { id: result.id, ok: "提案已提交" };
}

export function updateProjectProposal(userId: number, projectId: unknown, moduleId: unknown, proposalIdInput: unknown, statusInput: unknown, noteInput?: unknown): RuntimeAction {
  const ctx = context(userId, projectId, moduleId, ["proposal"], true);
  requireManager(ctx);
  const proposalId = positiveInteger(proposalIdInput, "提案");
  const status = clean(statusInput, 20);
  const note = noteInput == null ? "" : clean(noteInput, 5000);
  if (!(["open", "accepted", "rejected", "archived"] as const).includes(status as "open" | "accepted" | "rejected" | "archived")) throw new Error("提案状态无效");
  const result = db.update(proposals).set({ status: status as "open" | "accepted" | "rejected" | "archived", updatedAt: new Date() }).where(and(
    eq(proposals.id, proposalId), eq(proposals.projectId, ctx.project.id), eq(proposals.moduleId, ctx.module.id),
  )).run();
  if (result.changes !== 1) throw new Error("提案不存在");
  if (note) createProposalComment(userId, projectId, moduleId, proposalId, note);
  db.insert(projectHistory).values({ projectId: ctx.project.id, actorId: userId, kind: "proposal_status", detail: `${proposalId}: ${status}`, createdAt: new Date() }).run();
  notifyProjectMembers(db, ctx.project.id, userId, "proposal_status", "提案状态已更新", status);
  return { ok: "提案状态已更新" };
}

export function saveProjectVote(userId: number, projectId: unknown, moduleId: unknown, questionInput: unknown, optionsInput: unknown, deadlineInput: unknown, anonymousInput: unknown, passRuleInput: unknown, passThresholdInput: unknown, settlementModeInput?: unknown): RuntimeAction {
  const ctx = context(userId, projectId, moduleId, ["vote"], false);
  requireManager(ctx);
  const question = clean(questionInput, 240);
  if (!question) throw new Error("投票问题必填");
  const options = normalizeOptions(optionsInput);
  const deadline = parseDateOnlyEnd(deadlineInput, "投票截止日期");
  const anonymous = anonymousInput === "true" || anonymousInput === true;
  const passRule = clean(passRuleInput, 20) || "majority";
  if (passRule !== "majority" && passRule !== "twoThirds" && passRule !== "threshold") throw new Error("投票通过规则无效");
  const threshold = passRule === "majority" ? 50 : passRule === "twoThirds" ? 67 : Number(passThresholdInput);
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100) throw new Error("投票通过阈值需为 1 至 100 的整数百分比");
  const now = new Date();
  const rawConfig = readConfig(ctx.module.config);
  if (rawConfig.closedAt || rawConfig.settlement) throw new Error("投票已经结束，不能修改设置");
  const config = normalizeModuleConfig("vote", { ...rawConfig, question, options, deadline: typeof deadlineInput === "string" ? deadlineInput : "", anonymous, passRule, passThreshold: threshold, settlementMode: settlementModeInput ?? rawConfig.settlementMode ?? "threshold" }).config;
  db.transaction((tx) => {
    const existing = tx.select().from(votes).where(and(eq(votes.projectId, ctx.project.id), eq(votes.moduleId, ctx.module.id))).get();
    if (existing) {
      const count = tx.select({ count: sql<number>`count(*)` }).from(voteResponses).where(eq(voteResponses.voteId, existing.id)).get()?.count ?? 0;
      if (count > 0 && (existing.question !== question || existing.options !== JSON.stringify(options) || existing.anonymous !== anonymous || existing.passThreshold !== threshold || existing.deadline?.getTime() !== deadline?.getTime() || (rawConfig.settlementMode ?? "threshold") !== config.settlementMode || (rawConfig.passRule ?? "majority") !== passRule)) throw new Error("已有投票记录，不能再修改投票设置");
    }
    tx.insert(votes).values({ projectId: ctx.project.id, moduleId: ctx.module.id, question, options: JSON.stringify(options), deadline, anonymous, passThreshold: threshold, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({ target: votes.moduleId, set: { question, options: JSON.stringify(options), deadline, anonymous, passThreshold: threshold, updatedAt: now } }).run();
    tx.update(projectModules).set({ config: JSON.stringify(config), updatedAt: now }).where(and(eq(projectModules.id, ctx.module.id), eq(projectModules.projectId, ctx.project.id))).run();
  });
  return { ok: "投票设置已保存" };
}

export function castProjectVote(userId: number, projectId: unknown, moduleId: unknown, optionInput: unknown): RuntimeAction {
  const ctx = context(userId, projectId, moduleId, ["vote"], true);
  requireMember(ctx);
  const option = clean(optionInput, 100);
  const now = new Date();
  db.transaction((tx) => {
    const moduleConfig = readConfig(ctx.module.config);
    if (moduleConfig.settlement) throw new Error("投票已经结算");
    if (typeof moduleConfig.closedAt === "string" && moduleConfig.closedAt) throw new Error("投票已提前结束");
    const vote = tx.select().from(votes).where(and(eq(votes.projectId, ctx.project.id), eq(votes.moduleId, ctx.module.id))).get();
    if (!vote) throw new Error("投票尚未配置");
    if (vote.deadline && vote.deadline.getTime() <= now.getTime()) throw new Error("投票已截止");
    let options: string[];
    try { options = normalizeOptions(JSON.parse(vote.options)); } catch { throw new Error("投票选项配置无效"); }
    if (!options.includes(option)) throw new Error("投票选项无效");
    const previous = tx.select({ id: voteResponses.id }).from(voteResponses).where(and(eq(voteResponses.voteId, vote.id), eq(voteResponses.userId, userId))).get();
    if (previous) throw new Error("每位成员只能投票一次");
    tx.insert(voteResponses).values({ voteId: vote.id, userId, option, createdAt: now }).run();
    tx.insert(projectHistory).values({ projectId: ctx.project.id, actorId: userId, kind: "vote_cast", detail: vote.question, createdAt: now }).run();
    notifyProjectMembers(tx, ctx.project.id, userId, "vote", "项目收到新投票", vote.question);
  });
  return { ok: "投票已记录" };
}

export function closeProjectVote(userId: number, projectId: unknown, moduleId: unknown, noteInput: unknown): RuntimeAction {
  const ctx = context(userId, projectId, moduleId, ["vote"], false);
  requireManager(ctx);
  const note = clean(noteInput, 500) || "管理者提前结束投票";
  const now = new Date();
  const config = readConfig(ctx.module.config);
  if (config.closedAt) throw new Error("投票已经结束");
  db.transaction((tx) => {
    tx.update(projectModules).set({ config: JSON.stringify({ ...config, closedAt: now.toISOString(), closeNote: note }), updatedAt: now }).where(eq(projectModules.id, ctx.module.id)).run();
    settleModuleVote(tx, { ...ctx.module, config: JSON.stringify({ ...config, closedAt: now.toISOString(), closeNote: note }) }, now);
    tx.insert(projectHistory).values({ projectId: ctx.project.id, actorId: userId, kind: "vote_closed", detail: note, createdAt: now }).run();
  });
  return { ok: "投票已提前结束" };
}

export function createAssignmentRole(userId: number, projectId: unknown, moduleId: unknown, nameInput: unknown, descriptionInput: unknown, groupInput?: unknown): RuntimeAction {
  const ctx = context(userId, projectId, moduleId, ["assignment"], false);
  requireManager(ctx);
  const name = clean(nameInput, 80);
  const description = clean(descriptionInput, 300);
  const group = clean(groupInput, 80);
  if (!name) throw new Error("角色名称必填");
  const now = new Date();
  db.transaction((tx) => {
    const duplicates = tx.select({ name: assignmentSlots.name }).from(assignmentSlots).where(and(eq(assignmentSlots.projectId, ctx.project.id), eq(assignmentSlots.moduleId, ctx.module.id))).all();
    if (duplicates.some((slot) => slot.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error("该分工角色已存在");
    if (duplicates.length >= 30) throw new Error("分工角色最多 30 个");
    tx.insert(assignmentSlots).values({ projectId: ctx.project.id, moduleId: ctx.module.id, name, description, group, memberId: null, createdAt: now, updatedAt: now }).run();
    const currentModule = tx.select().from(projectModules).where(and(eq(projectModules.id, ctx.module.id), eq(projectModules.projectId, ctx.project.id))).get();
    if (!currentModule) throw new Error("分工模块不存在");
    const config = readConfig(currentModule.config);
    const savedSlots = Array.isArray(config.slots) ? config.slots.filter((slot): slot is string => typeof slot === "string") : [];
    if (!savedSlots.some((slot) => slot.toLocaleLowerCase() === name.toLocaleLowerCase())) savedSlots.push(name);
    tx.update(projectModules).set({ config: JSON.stringify({ ...config, slots: savedSlots, slotGroups: { ...(config.slotGroups as Record<string, string> ?? {}), [name]: group } }), updatedAt: now }).where(and(eq(projectModules.id, ctx.module.id), eq(projectModules.projectId, ctx.project.id))).run();
  });
  return { ok: "分工角色已创建" };
}

export function assignProjectRole(userId: number, projectId: unknown, moduleId: unknown, slotIdInput: unknown, memberIdInput: unknown): RuntimeAction {
  const ctx = context(userId, projectId, moduleId, ["assignment"], false);
  requireManager(ctx);
  const slotId = positiveInteger(slotIdInput, "角色");
  let memberId: number | null = null;
  if (memberIdInput !== "" && memberIdInput !== null && memberIdInput !== undefined) {
    memberId = positiveInteger(memberIdInput, "成员");
    const membership = db.select({ id: projectMembers.id }).from(projectMembers).where(and(eq(projectMembers.projectId, ctx.project.id), eq(projectMembers.userId, memberId), eq(projectMembers.status, "active"))).get();
    if (!membership && ctx.project.ownerId !== memberId) throw new Error("只能分配给当前项目成员");
  }
  const result = db.update(assignmentSlots).set({ memberId, updatedAt: new Date() }).where(and(
    eq(assignmentSlots.id, slotId), eq(assignmentSlots.projectId, ctx.project.id), eq(assignmentSlots.moduleId, ctx.module.id),
  )).run();
  if (result.changes !== 1) throw new Error("分工角色不存在");
  return { ok: "分工已更新" };
}

export function claimProjectRole(userId: number, projectId: unknown, moduleId: unknown, slotInput: unknown): RuntimeAction {
  return db.transaction((tx) => {
    const ctx = context(userId, projectId, moduleId, ["assignment"], true);
    requireMember(ctx);
    if (readConfig(ctx.module.config).mode !== "selfSelect") throw new Error("此模块未开放成员自选分工");
    const slotId = positiveInteger(slotInput, "角色");
    const now = new Date();
    const result = tx.update(assignmentSlots).set({ memberId: userId, updatedAt: now }).where(and(eq(assignmentSlots.id, slotId), eq(assignmentSlots.projectId, ctx.project.id), eq(assignmentSlots.moduleId, ctx.module.id), isNull(assignmentSlots.memberId))).run();
    if (result.changes !== 1) throw new Error("分工不存在或已被其他成员选择，请刷新后重试");
    tx.insert(projectHistory).values({ projectId: ctx.project.id, actorId: userId, kind: "assignment_claim", detail: String(slotId), createdAt: now }).run();
    return { ok: "分工已选择" };
  });
}

export function createProjectTask(userId: number, projectId: unknown, moduleId: unknown, titleInput: unknown, descriptionInput: unknown, dueDateInput: unknown): RuntimeAction & { id: number } {
  const ctx = context(userId, projectId, moduleId, ["task"], true);
  requireManager(ctx);
  const title = clean(titleInput, 160);
  const description = clean(descriptionInput, 2000);
  if (!title) throw new Error("任务标题必填");
  const dueAt = parseDateOnlyEnd(dueDateInput, "任务截止日期");
  const now = new Date();
  const result = db.transaction((tx) => { const created = tx.insert(projectTasks).values({ projectId: ctx.project.id, moduleId: ctx.module.id, title, description, creatorId: userId, dueAt, createdAt: now, updatedAt: now }).returning({ id: projectTasks.id }).get(); tx.insert(projectHistory).values({ projectId: ctx.project.id, actorId: userId, kind: "task_created", detail: title, createdAt: now }).run(); notifyProjectMembers(tx, ctx.project.id, userId, "task_create", "项目有新任务", title); return created; });
  return { id: result.id, ok: "任务已创建" };
}

export function updateProjectTask(userId: number, projectId: unknown, moduleId: unknown, taskIdInput: unknown, actionInput: unknown, statusInput: unknown, assigneeIdInput: unknown): RuntimeAction {
  const ctx = context(userId, projectId, moduleId, ["task"], false);
  const taskId = positiveInteger(taskIdInput, "任务");
  const action = clean(actionInput, 20);
  const task = db.select().from(projectTasks).where(and(eq(projectTasks.id, taskId), eq(projectTasks.projectId, ctx.project.id), eq(projectTasks.moduleId, ctx.module.id))).get();
  if (!task) throw new Error("任务不属于此项目或模块");
  const now = new Date();
  if (ctx.module.runtimeStatus !== "active") throw new Error("任务模块当前不可用");
  if (action === "claim") {
    requireMember(ctx);
    const config = readConfig(ctx.module.config);
    if (config.claimMode !== "open") throw new Error("此模块关闭自由认领，请项目所有者或管理员分配任务");
    if (task.assigneeId || task.status !== "todo") throw new Error("此任务当前不能认领");
    const result = db.update(projectTasks).set({ assigneeId: userId, updatedAt: now }).where(and(
      eq(projectTasks.id, taskId), eq(projectTasks.projectId, ctx.project.id), eq(projectTasks.moduleId, ctx.module.id),
      sql`${projectTasks.assigneeId} IS NULL`, eq(projectTasks.status, "todo"),
    )).run();
    if (result.changes !== 1) throw new Error("任务已被其他成员认领，请刷新后重试");
    db.insert(projectHistory).values({ projectId: ctx.project.id, actorId: userId, kind: "task_claim", detail: task.title, createdAt: now }).run();
    return { ok: "任务已认领" };
  }
  if (action === "assign") {
    requireManager(ctx);
    let assigneeId: number | null = null;
    if (assigneeIdInput !== "" && assigneeIdInput !== null && assigneeIdInput !== undefined) {
      assigneeId = positiveInteger(assigneeIdInput, "负责人");
      const membership = db.select({ id: projectMembers.id }).from(projectMembers).where(and(eq(projectMembers.projectId, ctx.project.id), eq(projectMembers.userId, assigneeId), eq(projectMembers.status, "active"))).get();
      if (!membership && ctx.project.ownerId !== assigneeId) throw new Error("负责人必须是当前项目成员");
    }
    db.transaction((tx) => { tx.update(projectTasks).set({ assigneeId, updatedAt: now }).where(and(eq(projectTasks.id, taskId), eq(projectTasks.projectId, ctx.project.id), eq(projectTasks.moduleId, ctx.module.id))).run(); if (assigneeId) notifyUser(tx, assigneeId, userId, "task_assign", "project", ctx.project.id, "你被分配了项目任务", task.title); });
    db.insert(projectHistory).values({ projectId: ctx.project.id, actorId: userId, kind: "task_assign", detail: `${task.title}: ${assigneeId ?? "未分配"}`, createdAt: now }).run();
    return { ok: assigneeId ? "任务负责人已更新" : "任务已取消分配" };
  }
  if (action === "status") {
    const status = clean(statusInput, 20);
    if (status !== "todo" && status !== "in_progress" && status !== "done") throw new Error("任务状态无效");
    if (!ctx.manager && (!ctx.member || task.assigneeId !== userId)) throw new Error("只有任务负责人、项目所有者或管理员可更新状态");
    const predicate = and(
      eq(projectTasks.id, taskId), eq(projectTasks.projectId, ctx.project.id), eq(projectTasks.moduleId, ctx.module.id),
      ...(ctx.manager ? [] : [eq(projectTasks.assigneeId, userId)]),
    );
     const result = db.update(projectTasks).set({ status, updatedAt: now }).where(predicate).run();
    if (result.changes !== 1) throw new Error("任务负责人已变更，请刷新后重试");
      db.insert(projectHistory).values({ projectId: ctx.project.id, actorId: userId, kind: "task_status", detail: `${task.title}: ${status}`, createdAt: now }).run();
     notifyProjectMembers(db, ctx.project.id, userId, "task_status", "项目任务状态已更新", task.title);
     return { ok: "任务状态已更新" };
  }
  throw new Error("任务操作无效");
}

export function createTaskUpdate(userId: number, projectId: unknown, moduleId: unknown, taskIdInput: unknown, bodyInput: unknown, kindInput: unknown): RuntimeAction & { id: number } {
  const ctx = context(userId, projectId, moduleId, ["task"], true); requireMember(ctx);
  const taskId = positiveInteger(taskIdInput, "任务"); const body = clean(bodyInput, 10000); const kind = clean(kindInput, 20) || "progress";
  if (!body || (kind !== "progress" && kind !== "feedback")) throw new Error("提交内容无效");
  const task = db.select().from(projectTasks).where(and(eq(projectTasks.id, taskId), eq(projectTasks.projectId, ctx.project.id), eq(projectTasks.moduleId, ctx.module.id))).get();
  if (!task) throw new Error("任务不属于此项目或模块");
  if (!ctx.manager && task.assigneeId !== userId) throw new Error("只有任务负责人或项目管理者可以提交任务反馈");
  const now = new Date(); const result = db.transaction((tx) => { const created = tx.insert(taskUpdates).values({ projectId: ctx.project.id, moduleId: ctx.module.id, taskId, authorId: userId, body, kind: kind as "progress" | "feedback", status: "open", createdAt: now, updatedAt: now }).returning({ id: taskUpdates.id }).get(); tx.insert(projectHistory).values({ projectId: ctx.project.id, actorId: userId, kind: "task_update", detail: task.title, createdAt: now }).run(); return created; });
  return { id: result.id, ok: "任务进展已提交" };
}

export function createTaskComment(userId: number, projectId: unknown, moduleId: unknown, taskIdInput: unknown, bodyInput: unknown, parentInput: unknown): RuntimeAction {
  const ctx = context(userId, projectId, moduleId, ["task"], true); requireMember(ctx);
  const taskId = positiveInteger(taskIdInput, "任务"); const body = clean(bodyInput, 5000); const parentId = parentInput ? positiveInteger(parentInput, "回复") : null;
  const task = db.select().from(projectTasks).where(and(eq(projectTasks.id, taskId), eq(projectTasks.projectId, ctx.project.id), eq(projectTasks.moduleId, ctx.module.id))).get();
  if (!task || !body) throw new Error("任务或评论无效");
  if (parentId && !db.select({ id: taskComments.id }).from(taskComments).where(and(eq(taskComments.id, parentId), eq(taskComments.taskId, taskId), eq(taskComments.projectId, ctx.project.id), eq(taskComments.moduleId, ctx.module.id), eq(taskComments.status, "visible"))).get()) throw new Error("回复目标无效");
  const now = new Date(); db.transaction((tx) => { tx.insert(taskComments).values({ projectId: ctx.project.id, moduleId: ctx.module.id, taskId, authorId: userId, parentId, body, status: "visible", createdAt: now, updatedAt: now }).run(); tx.insert(projectHistory).values({ projectId: ctx.project.id, actorId: userId, kind: "task_comment", detail: task.title, createdAt: now }).run(); });
  return { ok: "评论已发布" };
}

export function createProposalComment(userId: number, projectId: unknown, moduleId: unknown, proposalIdInput: unknown, bodyInput: unknown): RuntimeAction {
  const ctx = context(userId, projectId, moduleId, ["proposal"], true); requireMember(ctx); const proposalId = positiveInteger(proposalIdInput, "提案"); const body = clean(bodyInput, 5000);
  const proposal = db.select().from(proposals).where(and(eq(proposals.id, proposalId), eq(proposals.projectId, ctx.project.id), eq(proposals.moduleId, ctx.module.id))).get(); if (!proposal || !body) throw new Error("提案或评论无效");
  const now = new Date(); db.transaction((tx) => { tx.insert(proposalComments).values({ projectId: ctx.project.id, moduleId: ctx.module.id, proposalId, authorId: userId, body, createdAt: now, updatedAt: now }).run(); if (proposal.authorId !== userId) notifyUser(tx, proposal.authorId, userId, "proposal_comment", "project", ctx.project.id, "你的提案有新讨论", `${proposal.title}：${body.slice(0, 60)}`); tx.insert(projectHistory).values({ projectId: ctx.project.id, actorId: userId, kind: "proposal_comment", detail: proposal.title, createdAt: now }).run(); }); return { ok: "讨论已发布" };
}

export function editOwnProposal(userId: number, projectId: unknown, moduleId: unknown, proposalIdInput: unknown, titleInput: unknown, bodyInput: unknown, withdraw: boolean): RuntimeAction {
  const ctx = context(userId, projectId, moduleId, ["proposal"], true); requireMember(ctx);
  const proposalId = positiveInteger(proposalIdInput, "提案");
  const proposal = db.select().from(proposals).where(and(eq(proposals.id, proposalId), eq(proposals.projectId, ctx.project.id), eq(proposals.moduleId, ctx.module.id))).get();
  if (!proposal || proposal.authorId !== userId || proposal.status !== "open") throw new Error("只能编辑或撤回自己待评审的提案");
  const title = withdraw ? proposal.title : clean(titleInput, 160); const body = withdraw ? proposal.body : clean(bodyInput, 5000);
  if (!title || !body) throw new Error("标题和内容必填");
  const now = new Date(); db.transaction((tx) => { tx.update(proposals).set({ title, body, status: withdraw ? "archived" : "open", updatedAt: now }).where(and(eq(proposals.id, proposalId), eq(proposals.authorId, userId), eq(proposals.status, "open"))).run(); tx.insert(projectHistory).values({ projectId: ctx.project.id, actorId: userId, kind: withdraw ? "proposal_withdrawn" : "proposal_edited", detail: title, createdAt: now }).run(); }); return { ok: withdraw ? "提案已撤回" : "提案已修改" };
}

export function manageTaskInteraction(userId: number, projectId: unknown, moduleId: unknown, taskIdInput: unknown, recordInput: unknown, recordKind: unknown, operation: unknown, bodyInput: unknown): RuntimeAction {
  const ctx = context(userId, projectId, moduleId, ["task"], true); requireMember(ctx);
  const taskId = positiveInteger(taskIdInput, "任务"), recordId = positiveInteger(recordInput, "记录");
  if (!db.select({ id: projectTasks.id }).from(projectTasks).where(and(eq(projectTasks.id, taskId), eq(projectTasks.projectId, ctx.project.id), eq(projectTasks.moduleId, ctx.module.id))).get()) throw new Error("任务不属于此项目或模块");
  const now = new Date();
  db.transaction((tx) => {
    if (recordKind === "update") {
      const record = tx.select().from(taskUpdates).where(and(eq(taskUpdates.id, recordId), eq(taskUpdates.taskId, taskId), eq(taskUpdates.projectId, ctx.project.id), eq(taskUpdates.moduleId, ctx.module.id))).get();
      if (!record) throw new Error("提交不存在");
      if (operation === "resolve" || operation === "reopen") {
        requireManager(ctx); tx.update(taskUpdates).set({ status: operation === "resolve" ? "resolved" : "open", updatedAt: now }).where(eq(taskUpdates.id, recordId)).run();
      } else if (operation === "edit") {
        if (record.authorId !== userId) throw new Error("只能编辑自己的提交");
        const body = clean(bodyInput, 10000); if (!body) throw new Error("内容必填");
        tx.update(taskUpdates).set({ body, status: "open", updatedAt: now }).where(eq(taskUpdates.id, recordId)).run();
      } else throw new Error("操作无效");
    } else if (recordKind === "comment") {
      const record = tx.select().from(taskComments).where(and(eq(taskComments.id, recordId), eq(taskComments.taskId, taskId), eq(taskComments.projectId, ctx.project.id), eq(taskComments.moduleId, ctx.module.id), eq(taskComments.status, "visible"))).get();
      if (!record) throw new Error("评论不存在");
      if (operation === "hide") {
        if (record.authorId !== userId && !ctx.manager) throw new Error("无权隐藏他人评论");
        tx.update(taskComments).set({ status: "hidden", updatedAt: now }).where(eq(taskComments.id, recordId)).run();
      } else if (operation === "edit") {
        if (record.authorId !== userId) throw new Error("只能编辑自己的评论");
        const body = clean(bodyInput, 5000); if (!body) throw new Error("内容必填");
        tx.update(taskComments).set({ body, updatedAt: now }).where(eq(taskComments.id, recordId)).run();
      } else throw new Error("操作无效");
    } else throw new Error("记录类型无效");
    tx.insert(projectHistory).values({ projectId: ctx.project.id, actorId: userId, kind: "task_interaction_" + operation, detail: `${taskId}/${recordKind}/${recordId}`, createdAt: now }).run();
  });
  return { ok: "任务互动记录已更新" };
}
