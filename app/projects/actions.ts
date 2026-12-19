"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "../../lib/auth";
import { db } from "../../lib/db";
import { projectHistory, projectMembers, projectModules, projectStages, projects } from "../../lib/db/schema";
import { normalizeModuleConfig } from "../../lib/project-config";
import { moduleLabels, type ModuleType } from "../../lib/projects";
import { parseScheduleDate, validateSchedulePair } from "../../lib/schedule-validation";
import {
  applyForRecruitment,
  assignProjectRole,
  claimProjectRole,
  castProjectVote,
  closeProjectVote,
  createAssignmentRole,
  createProjectProposal,
  createProjectTask,
  reviewRecruitmentApplication,
  saveProjectVote,
  updateProjectProposal,
  updateProjectTask,
  createTaskUpdate,
  createTaskComment,
  createProposalComment,
  editOwnProposal,
  manageTaskInteraction,
} from "../../lib/project-runtime";
import { deleteProject, inviteProjectMember, manageProjectMember, markAllNotificationsRead, markNotificationRead, transitionModule, transitionProject, transferProjectOwner } from "../../lib/project-governance";
import { createProjectContent, editProjectContent } from "../../lib/community-content";
import { editProjectInfo, mutateProjectWorkflow, syncModuleResources } from "../../lib/project-workflow";

const moduleTypes = new Set(Object.keys(moduleLabels));
const sourceTypes = new Set(["official", "member"]);

type PayloadStage = { name: unknown; description: unknown; modules: unknown };
type PayloadModule = { type: unknown; displayName: unknown; config: unknown; plannedStartAt: unknown; plannedEndAt: unknown };
type RuntimeResult = { ok?: string; error?: string };

function actionForm(previous: RuntimeResult | FormData, formData?: FormData) {
  if (formData) return formData;
  return typeof FormData !== "undefined" && previous instanceof FormData ? previous : null;
}

function text(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  const normalized = value.trim();
  if (normalized.length > max) throw new Error(`输入不能超过 ${max} 个字符`);
  return normalized;
}

async function safely(run: () => RuntimeResult): Promise<RuntimeResult> {
  try {
    return run();
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/.test(error.message)) return { error: "该操作已提交或正在由其他请求处理，请刷新查看最新状态" };
    return { error: error instanceof Error ? error.message : "操作失败，请稍后重试" };
  }
}

async function authenticatedRuntime(run: (userId: number) => RuntimeResult): Promise<RuntimeResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { error: "登录状态已失效，请重新登录" };
    return safely(() => run(user.id));
  } catch {
    return { error: "登录状态已失效，请重新登录" };
  }
}

export async function saveProject(_previous: { error: string }, formData: FormData) {
  const user = await getCurrentUser();
  if (!user) return { error: "登录状态已失效，请重新登录" };
  let payload: { name: unknown; detail: unknown; source: unknown; stages: unknown };
  try {
    const parsed: unknown = JSON.parse(String(formData.get("payload") ?? ""));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { error: "项目配置格式无效" };
    payload = parsed as typeof payload;
  } catch { return { error: "项目配置格式无效" }; }
  let name: string;
  let detail: string;
  try { name = text(payload.name, 120); detail = text(payload.detail, 500); }
  catch (error) { return { error: error instanceof Error ? error.message : "项目信息无效" }; }
  const source = payload.source;
  if (!name || !detail || !sourceTypes.has(String(source))) return { error: "请填写完整的项目信息" };
  if (source === "official" && user.role !== "admin") return { error: "只有管理员可以创建官方项目" };
  if (!Array.isArray(payload.stages) || payload.stages.length < 1 || payload.stages.length > 30) return { error: "至少需要一个阶段" };
  let normalized: {
    name: string;
    description: string;
    modules: {
      type: ModuleType;
      displayName: string;
      config: string;
      vote?: { question: string; options: string[]; deadline: Date | null; anonymous: boolean; passThreshold: number };
      plannedStartAt: Date | null;
      plannedEndAt: Date | null;
    }[];
  }[];
  try {
    normalized = (payload.stages as PayloadStage[]).map((stage) => {
      const stageName = text(stage.name, 80);
      const description = text(stage.description, 300);
      if (!stageName || !Array.isArray(stage.modules) || stage.modules.length > 50) throw new Error("阶段配置无效");
      const modules = (stage.modules as PayloadModule[]).map((module) => {
        const type = String(module.type);
        const displayName = text(module.displayName, 100);
        if (!moduleTypes.has(type) || !displayName) throw new Error("模块配置无效");
        const plannedStartAt = parseScheduleDate(module.plannedStartAt);
        const plannedEndAt = parseScheduleDate(module.plannedEndAt);
        validateSchedulePair(plannedStartAt, plannedEndAt);
        const normalizedConfig = normalizeModuleConfig(type as ModuleType, module.config);
        return { type: type as ModuleType, displayName, config: JSON.stringify(normalizedConfig.config), vote: normalizedConfig.vote, plannedStartAt, plannedEndAt };
      });
      return { name: stageName, description, modules };
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "阶段或模块配置无效" };
  }

  let projectId: number;
  try {
    projectId = db.transaction((tx) => {
      const now = new Date();
      const createdProject = tx.insert(projects).values({ name, detail, source: source as "official" | "member", ownerId: user.id, status: "active", createdAt: now, updatedAt: now }).returning({ id: projects.id }).get();
      tx.insert(projectMembers).values({ projectId: createdProject.id, userId: user.id, role: "owner", status: "active", joinedAt: now, createdAt: now, updatedAt: now }).run();
      tx.insert(projectHistory).values({ projectId: createdProject.id, actorId: user.id, kind: "project_created", detail: name, createdAt: now }).run();
      normalized.forEach((stage, stageIndex) => {
        const createdStage = tx.insert(projectStages).values({ projectId: createdProject.id, name: stage.name, description: stage.description, orderIndex: stageIndex, status: stageIndex === 0 ? "current" : "upcoming", createdAt: now, updatedAt: now }).returning({ id: projectStages.id }).get();
        stage.modules.forEach((module, moduleIndex) => {
          const createdModule = tx.insert(projectModules).values({ projectId: createdProject.id, stageId: createdStage.id, moduleType: module.type, displayName: module.displayName, orderIndex: moduleIndex, status: "active", runtimeStatus: "pending", plannedStartAt: module.plannedStartAt, plannedEndAt: module.plannedEndAt, config: module.config, createdAt: now, updatedAt: now }).returning({ id: projectModules.id }).get();
           syncModuleResources(tx, createdProject.id, createdModule.id, module.type, { config: JSON.parse(module.config), vote: module.vote }, now, user.id);
        });
      });
      return createdProject.id;
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "保存失败，请稍后重试" };
  }
  redirect(`/projects/${projectId}`);
}

export async function submitApplication(previous: RuntimeResult | FormData, formData?: FormData) {
  const input = actionForm(previous, formData);
  if (!input) return { error: "申请内容缺失，请刷新后重试" };
  return authenticatedRuntime((userId) => applyForRecruitment(userId, input.get("projectId"), input.get("moduleId"), input.get("message"), input.get("answers")));
}

export async function reviewApplication(previous: RuntimeResult | FormData, formData?: FormData) {
  const input = actionForm(previous, formData);
  if (!input) return { error: "审核内容缺失，请刷新后重试" };
  return authenticatedRuntime((userId) => reviewRecruitmentApplication(userId, input.get("projectId"), input.get("moduleId"), input.get("applicationId"), input.get("decision")));
}

export async function createProposal(previous: RuntimeResult | FormData, formData?: FormData) {
  const input = actionForm(previous, formData);
  if (!input) return { error: "提案内容缺失，请刷新后重试" };
  return authenticatedRuntime((userId) => createProjectProposal(userId, input.get("projectId"), input.get("moduleId"), input.get("title"), input.get("body")));
}

export async function setProposalStatus(previous: RuntimeResult | FormData, formData?: FormData) {
  const input = actionForm(previous, formData);
  if (!input) return { error: "提案操作缺失，请刷新后重试" };
  return authenticatedRuntime((userId) => updateProjectProposal(userId, input.get("projectId"), input.get("moduleId"), input.get("proposalId"), input.get("status"), input.get("note")));
}

export async function saveVoteConfiguration(previous: RuntimeResult | FormData, formData?: FormData) {
  const input = actionForm(previous, formData);
  if (!input) return { error: "投票设置缺失，请刷新后重试" };
  return authenticatedRuntime((userId) => saveProjectVote(userId, input.get("projectId"), input.get("moduleId"), input.get("question"), input.getAll("options"), input.get("deadline"), input.get("anonymous"), input.get("passRule"), input.get("passThreshold"), input.get("settlementMode")));
}

export async function castVote(previous: RuntimeResult | FormData, formData?: FormData) {
  const input = actionForm(previous, formData);
  if (!input) return { error: "投票内容缺失，请刷新后重试" };
  return authenticatedRuntime((userId) => castProjectVote(userId, input.get("projectId"), input.get("moduleId"), input.get("option")));
}

export async function closeVote(previous: RuntimeResult | FormData, formData?: FormData) {
  const input = actionForm(previous, formData);
  if (!input) return { error: "投票操作缺失，请刷新后重试" };
  return authenticatedRuntime((userId) => closeProjectVote(userId, input.get("projectId"), input.get("moduleId"), input.get("note")));
}

export async function createRoleSlot(previous: RuntimeResult | FormData, formData?: FormData) {
  const input = actionForm(previous, formData);
  if (!input) return { error: "分工设置缺失，请刷新后重试" };
  return authenticatedRuntime((userId) => createAssignmentRole(userId, input.get("projectId"), input.get("moduleId"), input.get("name"), input.get("description"), input.get("group")));
}

export async function assignRoleSlot(previous: RuntimeResult | FormData, formData?: FormData) {
  const input = actionForm(previous, formData);
  if (!input) return { error: "分工操作缺失，请刷新后重试" };
  return authenticatedRuntime((userId) => assignProjectRole(userId, input.get("projectId"), input.get("moduleId"), input.get("slotId"), input.get("memberId")));
}

export async function claimRoleSlot(previous: RuntimeResult, input: FormData) {
  return authenticatedRuntime((userId) => claimProjectRole(userId, input.get("projectId"), input.get("moduleId"), input.get("slotId")));
}

export async function createTask(previous: RuntimeResult | FormData, formData?: FormData) {
  const input = actionForm(previous, formData);
  if (!input) return { error: "任务内容缺失，请刷新后重试" };
  return authenticatedRuntime((userId) => createProjectTask(userId, input.get("projectId"), input.get("moduleId"), input.get("title"), input.get("description"), input.get("dueAt")));
}

export async function taskAction(previous: RuntimeResult | FormData, formData?: FormData) {
  const input = actionForm(previous, formData);
  if (!input) return { error: "任务操作缺失，请刷新后重试" };
  return authenticatedRuntime((userId) => updateProjectTask(userId, input.get("projectId"), input.get("moduleId"), input.get("taskId"), input.get("action"), input.get("status"), input.get("assigneeId")));
}

export async function taskUpdateAction(previous: RuntimeResult | FormData, formData?: FormData) {
  const input = actionForm(previous, formData); if (!input) return { error: "任务反馈缺失，请刷新后重试" };
  return authenticatedRuntime((userId) => createTaskUpdate(userId, input.get("projectId"), input.get("moduleId"), input.get("taskId"), input.get("body"), input.get("kind")));
}

export async function taskCommentAction(previous: RuntimeResult | FormData, formData?: FormData) {
  const input = actionForm(previous, formData); if (!input) return { error: "任务评论缺失，请刷新后重试" };
  return authenticatedRuntime((userId) => createTaskComment(userId, input.get("projectId"), input.get("moduleId"), input.get("taskId"), input.get("body"), input.get("parentId")));
}

export async function proposalCommentAction(previous: RuntimeResult | FormData, formData?: FormData) {
  const input = actionForm(previous, formData); if (!input) return { error: "提案讨论缺失，请刷新后重试" };
  return authenticatedRuntime((userId) => createProposalComment(userId, input.get("projectId"), input.get("moduleId"), input.get("proposalId"), input.get("body")));
}

export async function editOwnProposalAction(previous: RuntimeResult, input: FormData) {
  return authenticatedRuntime((userId) => editOwnProposal(userId, input.get("projectId"), input.get("moduleId"), input.get("proposalId"), input.get("title"), input.get("body"), input.get("withdraw") === "true"));
}

export async function manageTaskInteractionAction(previous: RuntimeResult, input: FormData) {
  return authenticatedRuntime((userId) => manageTaskInteraction(userId, input.get("projectId"), input.get("moduleId"), input.get("taskId"), input.get("recordId"), input.get("recordKind"), input.get("operation"), input.get("body")));
}

export async function lifecycleAction(formData: FormData): Promise<RuntimeResult> {
  const user = await getCurrentUser();
  if (!user) return { error: "登录状态已失效，请重新登录" };
  return transitionProject(user.id, formData.get("projectId"), String(formData.get("status") ?? ""));
}
export async function deleteProjectAction(formData: FormData): Promise<RuntimeResult> {
  return authenticatedRuntime((userId) => deleteProject(userId, formData.get("projectId")));
}
export async function editProjectAction(formData: FormData): Promise<RuntimeResult> {
  return authenticatedRuntime((userId) => editProjectInfo(userId, formData.get("projectId"), formData.get("name"), formData.get("detail"), formData.get("status")));
}
export async function workflowAction(previous: RuntimeResult | FormData, input?: FormData): Promise<RuntimeResult> {
  const formData = actionForm(previous, input);
  if (!formData) return { error: "流程操作缺失" };
  return authenticatedRuntime((userId) => {
    let config: unknown = {};
    if (formData.has("config")) {
      try { config = JSON.parse(String(formData.get("config"))); } catch { throw new Error("模块配置不是有效 JSON，请检查后重试"); }
    }
    return mutateProjectWorkflow(userId, formData.get("projectId"), String(formData.get("action")), {
      stageId: formData.get("stageId"), moduleId: formData.get("moduleId"), name: formData.get("name"), description: formData.get("description") ?? "",
      type: formData.get("type"), displayName: formData.get("displayName"), config,
      plannedStartAt: formData.get("plannedStartAt"), plannedEndAt: formData.get("plannedEndAt"), direction: formData.get("direction"),
    });
  });
}
export async function moduleLifecycleAction(formData: FormData) {
  const user = await getCurrentUser();
  return user ? transitionModule(user.id, formData.get("projectId"), formData.get("moduleId"), String(formData.get("status") ?? "")) : { error: "登录状态已失效，请重新登录" };
}
export async function inviteMemberAction(formData: FormData) {
  const user = await getCurrentUser();
  return user ? inviteProjectMember(user.id, formData.get("projectId"), formData.get("username")) : { error: "登录状态已失效，请重新登录" };
}
export async function projectMemberAction(formData: FormData) {
  const user = await getCurrentUser();
  return user ? manageProjectMember(user.id, formData.get("projectId"), formData.get("memberId"), String(formData.get("action") ?? ""), String(formData.get("role") ?? "")) : { error: "登录状态已失效，请重新登录" };
}
export async function projectRoleAction(formData: FormData) {
  const user = await getCurrentUser();
  return user ? manageProjectMember(user.id, formData.get("projectId"), formData.get("memberId"), "role", String(formData.get("role") ?? "")) : { error: "登录状态已失效，请重新登录" };
}
export async function transferOwnershipAction(formData: FormData) {
  const user = await getCurrentUser();
  return user ? transferProjectOwner(user.id, formData.get("projectId"), formData.get("memberId")) : { error: "登录状态已失效，请重新登录" };
}
export async function markNotificationReadAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (user) { markNotificationRead(user.id, formData.get("notificationId")); revalidatePath("/", "layout"); }
}
export async function markAllNotificationsReadAction(): Promise<void> {
  const user = await getCurrentUser();
  if (user) { markAllNotificationsRead(user.id); revalidatePath("/", "layout"); }
}
export async function projectContentAction(previous: RuntimeResult | FormData, formData?: FormData) {
  const input = actionForm(previous, formData); if (!input) return { error: "内容缺失" };
  return authenticatedRuntime((userId) => { createProjectContent(userId, input.get("projectId"), input.get("kind"), input.get("body"), input.get("parentId")); return { ok: "项目内容已发布" }; });
}

export async function editProjectContentAction(previous: RuntimeResult, input: FormData) {
  return authenticatedRuntime((userId) => editProjectContent(userId, input.get("projectId"), input.get("contentId"), input.get("body")));
}
