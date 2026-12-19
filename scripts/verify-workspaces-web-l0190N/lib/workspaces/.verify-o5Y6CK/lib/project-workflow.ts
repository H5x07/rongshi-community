import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "./db";
import { assignmentSlots, projectHistory, projectModules, projectStages, projects, projectTasks, proposals, recruitmentApplications, taskComments, taskUpdates, proposalComments, voteResponses, votes } from "./db/schema";
import { normalizeModuleConfig, parseDateOnlyEnd, type NormalizedModuleConfig } from "./project-config";
import { requireProjectManager } from "./project-permissions";
import { moduleLabels, type ModuleType } from "./projects";
import { parseScheduleDate, validateSchedulePair } from "./schedule-validation";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
function id(value: unknown) { const n = Number(value); if (!Number.isSafeInteger(n) || n < 1) throw new Error("项目、阶段或模块无效"); return n; }
function text(value: unknown, max: number, required = false) {
  if (typeof value !== "string" || value.trim().length > max || (required && !value.trim())) throw new Error(`名称或说明无效，最多 ${max} 个字符`);
  return value.trim();
}

/** Shared by initial creation and later structure edits. Never deletes runtime records. */
export function syncModuleResources(tx: Transaction, projectId: number, moduleId: number, type: ModuleType, normalized: NormalizedModuleConfig, now: Date, creatorId?: number) {
  if (normalized.vote) {
    const vote = normalized.vote;
    const existing = tx.select().from(votes).where(eq(votes.moduleId, moduleId)).get();
    if (existing && tx.select({ id: voteResponses.id }).from(voteResponses).where(eq(voteResponses.voteId, existing.id)).get()) {
      const oldConfig = JSON.parse(tx.select().from(projectModules).where(eq(projectModules.id, moduleId)).get()!.config);
      if (existing.question !== vote.question || existing.options !== JSON.stringify(vote.options) || existing.anonymous !== vote.anonymous || existing.passThreshold !== vote.passThreshold || existing.deadline?.getTime() !== vote.deadline?.getTime() || (oldConfig.settlementMode ?? "threshold") !== normalized.config.settlementMode || (oldConfig.passRule ?? "majority") !== normalized.config.passRule) throw new Error("已有投票记录，不能修改投票设置");
    }
    tx.insert(votes).values({ projectId, moduleId, ...vote, options: JSON.stringify(vote.options), createdAt: now, updatedAt: now })
      .onConflictDoUpdate({ target: votes.moduleId, set: { ...vote, options: JSON.stringify(vote.options), updatedAt: now } }).run();
  }
  if (type === "task" && creatorId) {
    const definitions = Array.isArray(normalized.config.tasks) ? normalized.config.tasks : [];
    const saved = tx.select().from(projectTasks).where(eq(projectTasks.moduleId, moduleId)).all();
    const existingNames = new Set(saved.map((task) => task.title));
    for (const item of definitions) {
      if (!item || typeof item !== "object") continue;
      const definition = item as { title?: unknown; description?: unknown; dueDate?: unknown };
      const title = text(definition.title, 160, true);
      if (existingNames.has(title)) continue;
      tx.insert(projectTasks).values({ projectId, moduleId, title, description: text(definition.description ?? "", 2000), dueAt: parseDateOnlyEnd(definition.dueDate, "任务截止日期"), creatorId, createdAt: now, updatedAt: now }).run();
      existingNames.add(title);
    }
  }
  if (type === "assignment") {
    const slots = normalized.config.slots as string[];
    const groups = normalized.config.slotGroups as Record<string, string>;
    const existing = tx.select().from(assignmentSlots).where(eq(assignmentSlots.moduleId, moduleId)).all();
    if (existing.some((slot) => !slots.includes(slot.name))) throw new Error("已有分工槽位必须保留，可追加角色；归档模块可停止使用");
    for (const name of slots) if (!existing.some((slot) => slot.name === name)) {
      if (existing.some((slot) => slot.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error("分工角色不能重名");
      tx.insert(assignmentSlots).values({ projectId, moduleId, name, group: groups[name] ?? "", description: "", memberId: null, createdAt: now, updatedAt: now }).run();
    }
    for (const slot of existing) tx.update(assignmentSlots).set({ group: groups[slot.name] ?? slot.group, updatedAt: now }).where(eq(assignmentSlots.id, slot.id)).run();
  }
}

export function editProjectInfo(userId: number, projectInput: unknown, nameInput: unknown, detailInput: unknown, statusInput?: unknown) {
  const projectId = id(projectInput), name = text(nameInput, 120, true), detail = text(detailInput, 500, true);
  return db.transaction((tx) => {
    const { project } = requireProjectManager(projectId, userId, tx);
    if (project.status === "completed" || project.status === "archived") throw new Error("完成或归档项目为只读状态，请所有者先重新开放");
    if (statusInput && statusInput !== project.status) throw new Error("请通过所有者的项目状态操作修改生命周期状态");
    const now = new Date();
    tx.update(projects).set({ name, detail, updatedAt: now }).where(eq(projects.id, projectId)).run();
    tx.insert(projectHistory).values({ projectId, actorId: userId, kind: "project_edit", detail: name, createdAt: now }).run();
    return { ok: "项目已更新" };
  });
}

export type WorkflowInput = { stageId?: unknown; moduleId?: unknown; name?: unknown; description?: unknown; type?: unknown; displayName?: unknown; config?: unknown; plannedStartAt?: unknown; plannedEndAt?: unknown; direction?: unknown };
export function mutateProjectWorkflow(userId: number, projectInput: unknown, action: string, input: WorkflowInput) {
  const projectId = id(projectInput);
  return db.transaction((tx) => {
    const { project } = requireProjectManager(projectId, userId, tx);
    if (project.status === "completed" || project.status === "archived") throw new Error("完成或归档项目不可追加或编辑流程");
    const now = new Date();
    let detail = "";
    let entityId: number;
    if (action === "move_stage" || action === "move_module") {
      const targetId = id(action === "move_stage" ? input.stageId : input.moduleId);
      const rows = action === "move_stage"
        ? tx.select().from(projectStages).where(eq(projectStages.projectId, projectId)).orderBy(asc(projectStages.orderIndex), asc(projectStages.id)).all()
        : tx.select().from(projectModules).where(and(eq(projectModules.projectId, projectId), eq(projectModules.stageId, id(input.stageId)))).orderBy(asc(projectModules.orderIndex), asc(projectModules.id)).all();
      const index = rows.findIndex((row) => row.id === targetId);
      const direction = input.direction === "up" ? -1 : input.direction === "down" ? 1 : 0;
      const swap = index + direction;
      if (index < 0 || direction === 0 || swap < 0 || swap >= rows.length) throw new Error("已经在该方向的边界");
      const current = rows[index], other = rows[swap];
      if (action === "move_module" && ((current as typeof projectModules.$inferSelect).runtimeStatus !== "pending" || (other as typeof projectModules.$inferSelect).runtimeStatus !== "pending")) throw new Error("仅待开始模块可以调整顺序");
      if (action === "move_stage" && (current.status === "completed" || current.status === "archived" || other.status === "completed" || other.status === "archived")) throw new Error("仅未完成阶段可以调整顺序");
      const table = action === "move_stage" ? projectStages : projectModules;
      tx.update(table).set({ orderIndex: other.orderIndex, updatedAt: now }).where(eq(table.id, current.id)).run();
      tx.update(table).set({ orderIndex: current.orderIndex, updatedAt: now }).where(eq(table.id, other.id)).run();
      entityId = current.id; detail = `${current.id}:${input.direction}`;
    } else if (action === "add_stage") {
      const stages = tx.select().from(projectStages).where(eq(projectStages.projectId, projectId)).all();
      if (stages.length >= 30) throw new Error("项目阶段最多 30 个");
      const name = text(input.name, 80, true), description = text(input.description ?? "", 300);
      const created = tx.insert(projectStages).values({ projectId, name, description, orderIndex: Math.max(-1, ...stages.map((s) => s.orderIndex)) + 1, status: "upcoming", createdAt: now, updatedAt: now }).returning().get();
      detail = name; entityId = created.id;
    } else {
      const stage = tx.select().from(projectStages).where(and(eq(projectStages.id, id(input.stageId)), eq(projectStages.projectId, projectId))).get();
      if (!stage) throw new Error("阶段不属于此项目");
      if (stage.status === "archived") throw new Error("归档阶段不可编辑");
      entityId = stage.id;
      if (action === "edit_stage") {
        const name = text(input.name, 80, true), description = text(input.description ?? "", 300);
        tx.update(projectStages).set({ name, description, updatedAt: now }).where(eq(projectStages.id, stage.id)).run();
        detail = name;
      } else if (action === "archive_stage") {
        tx.update(projectStages).set({ status: "archived", updatedAt: now }).where(eq(projectStages.id, stage.id)).run();
        // Archive visibility separately from runtime outcomes: completed work remains completed.
        tx.update(projectModules).set({ status: "archived", updatedAt: now }).where(and(eq(projectModules.stageId, stage.id), eq(projectModules.projectId, projectId))).run();
        tx.update(projectModules).set({ runtimeStatus: "skipped", updatedAt: now }).where(and(eq(projectModules.stageId, stage.id), eq(projectModules.runtimeStatus, "active"))).run();
        detail = stage.name;
      } else if (["add_module", "edit_module", "archive_module", "delete_module"].includes(action)) {
        const module = action === "add_module" ? null : tx.select().from(projectModules).where(and(eq(projectModules.id, id(input.moduleId)), eq(projectModules.projectId, projectId), eq(projectModules.stageId, stage.id))).get();
        if (action !== "add_module" && !module) throw new Error("模块不属于此项目或阶段");
        if (module?.status === "archived") throw new Error("归档模块不可编辑");
        if (action === "delete_module" && module) {
          if (module.runtimeStatus !== "pending") throw new Error("仅待开始且无执行数据的模块可以删除");
          for (const table of [projectTasks, proposals, recruitmentApplications, taskComments, taskUpdates, proposalComments]) {
            if (tx.select({ id: table.id }).from(table).where(eq(table.moduleId, module.id)).get()) throw new Error("模块已有执行数据，请归档以保留历史");
          }
          const vote = tx.select().from(votes).where(eq(votes.moduleId, module.id)).get();
          if (vote && tx.select({ id: voteResponses.id }).from(voteResponses).where(eq(voteResponses.voteId, vote.id)).get()) throw new Error("模块已有投票记录，请归档");
          if (tx.select().from(assignmentSlots).where(eq(assignmentSlots.moduleId, module.id)).all().some((slot) => slot.memberId !== null)) throw new Error("模块已有分工记录，请归档");
          if (tx.select().from(projectHistory).where(eq(projectHistory.projectId, projectId)).all().some((event) => {
            if (event.kind !== "module" && event.kind !== "module_paused") return false;
            try { return JSON.parse(event.detail).moduleId === module.id; } catch { return event.detail === module.displayName || event.detail.startsWith(`${module.id}:`); }
          })) throw new Error("模块已有运行历史，请归档");
          tx.delete(assignmentSlots).where(eq(assignmentSlots.moduleId, module.id)).run();
          if (vote) tx.delete(votes).where(eq(votes.id, vote.id)).run();
          tx.delete(projectModules).where(eq(projectModules.id, module.id)).run();
          entityId = module.id; detail = module.displayName;
        } else if (action === "archive_module" && module) {
          tx.update(projectModules).set({ status: "archived", runtimeStatus: module.runtimeStatus === "active" ? "skipped" : module.runtimeStatus, updatedAt: now }).where(eq(projectModules.id, module.id)).run();
          entityId = module.id; detail = module.displayName;
        } else {
          const type = module?.moduleType ?? String(input.type) as ModuleType;
          if (!Object.hasOwn(moduleLabels, type)) throw new Error("模块类型无效");
          const displayName = text(input.displayName, 100, true);
          const plannedStartAt = parseScheduleDate(input.plannedStartAt), plannedEndAt = parseScheduleDate(input.plannedEndAt);
          validateSchedulePair(plannedStartAt, plannedEndAt);
          const normalized = normalizeModuleConfig(type, input.config);
          const previousConfig = module ? JSON.parse(module.config) : {};
          if ((previousConfig.closedAt || previousConfig.settlement) && JSON.stringify(normalized.config) !== JSON.stringify(normalizeModuleConfig(type, previousConfig).config)) throw new Error("投票已经结束，不能修改设置");
          const values = { displayName, plannedStartAt, plannedEndAt, config: JSON.stringify({ ...previousConfig, ...normalized.config }), updatedAt: now };
          if (module) {
            syncModuleResources(tx, projectId, module.id, type, normalized, now, project.ownerId ?? userId);
            tx.update(projectModules).set(values).where(eq(projectModules.id, module.id)).run();
            entityId = module.id;
          } else {
            const modules = tx.select().from(projectModules).where(eq(projectModules.stageId, stage.id)).all();
            if (modules.length >= 50) throw new Error("每阶段最多 50 个模块");
            const created = tx.insert(projectModules).values({ ...values, projectId, stageId: stage.id, moduleType: type, orderIndex: Math.max(-1, ...modules.map((m) => m.orderIndex)) + 1, status: "active", runtimeStatus: "pending", createdAt: now }).returning().get();
            entityId = created.id;
          }
          if (!module) syncModuleResources(tx, projectId, entityId, type, normalized, now, project.ownerId ?? userId);
          detail = displayName;
        }
      } else throw new Error("流程操作无效");
    }
    tx.update(projects).set({ updatedAt: now }).where(eq(projects.id, projectId)).run();
    tx.insert(projectHistory).values({ projectId, actorId: userId, kind: action, detail: JSON.stringify({ id: entityId, name: detail }), createdAt: now }).run();
    return { ok: "流程已更新", id: entityId };
  });
}
