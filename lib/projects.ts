import { and, asc, eq, isNull, lte, ne } from "drizzle-orm";
import { db } from "./db";
import { settleModuleVote } from "./vote-settlement";
import { assignmentSlots, projectHistory, projectMembers, projectModules, projectStages, projectTasks, projects, proposals, profiles, recruitmentApplications, users, voteResponses, votes, taskUpdates, taskComments, proposalComments } from "./db/schema";

export const moduleLabels = {
  recruitment: "招募",
  vote: "投票",
  proposal: "提案",
  assignment: "分工",
  task: "任务",
} as const;

export type ModuleType = keyof typeof moduleLabels;

export type RuntimeStatus = "pending" | "active" | "completed" | "skipped";
export type InteractionTask = { id: number; title: string; description: string; status: string; assigneeId: number | null; assigneeName: string | null; dueAt: string | null; updates: { id: number; authorId: number; status: string; authorName: string; body: string; kind: string; createdAt: string }[]; comments: { id: number; authorId: number; status: string; authorName: string; body: string; parentId: number | null; createdAt: string }[] };

/**
 * Evaluate one project's ordered schedule at `now`.
 * Dates are stored as UTC epoch milliseconds by SQLite/Drizzle. A missing
 * start means "eligible as soon as the preceding module is terminal"; a
 * missing end means the active module never auto-completes.
 *
 * The transaction and runtime-status predicates make repeated requests and
 * SQLite's serialized writers safe: each completion can be applied once.
 */
export function advanceDueModules(projectId: number, now = new Date()) {
  if (!Number.isInteger(projectId) || projectId < 1) return { changed: false, completed: false };
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return { changed: false, completed: false };
  const sqlite = db.$client;
  sqlite.exec("BEGIN IMMEDIATE");
  try {
    const project = db.select({ status: projects.status, deletedAt: projects.deletedAt }).from(projects).where(and(eq(projects.id, projectId), isNull(projects.deletedAt))).get();
    if (!project || project.status !== "active") {
      sqlite.exec("COMMIT");
      return { changed: false, completed: project?.status === "completed" };
    }
    const stages = db.select().from(projectStages).where(eq(projectStages.projectId, projectId)).orderBy(asc(projectStages.orderIndex), asc(projectStages.id)).all();
    const modules = db.select().from(projectModules).where(eq(projectModules.projectId, projectId)).orderBy(asc(projectModules.orderIndex), asc(projectModules.id)).all();
    for (const module of modules.filter((item) => item.moduleType === "vote" && item.runtimeStatus !== "pending")) {
      const vote = db.select().from(votes).where(eq(votes.moduleId, module.id)).get();
      if (vote?.deadline && vote.deadline <= now) settleModuleVote(db, module, now);
    }
    const ordered = stages.filter((stage) => stage.status !== "archived").flatMap((stage) => modules.filter((module) => module.stageId === stage.id).sort((a, b) => a.orderIndex - b.orderIndex || a.id - b.id));
    let changed = false;
    const archived = db.update(projectModules).set({ runtimeStatus: "skipped", updatedAt: now }).where(and(eq(projectModules.projectId, projectId), eq(projectModules.status, "archived"), ne(projectModules.runtimeStatus, "skipped"), ne(projectModules.runtimeStatus, "completed"))).run();
    if (archived.changes > 0) changed = true;
    const runtime = new Map(ordered.map((module) => [module.id, module.status === "archived" && module.runtimeStatus !== "completed" ? "skipped" : module.runtimeStatus]));
    const maxTransitions = ordered.length * 2 + 1;
    for (let transition = 0; transition < maxTransitions; transition += 1) {
      const next = ordered.find((module) => runtime.get(module.id) === "active") ?? ordered.find((module) => {
        const status = runtime.get(module.id);
        return status === "pending" || status === "active";
      });
      if (!next) break;
      const status = runtime.get(next.id);
      if (status === "active") {
        if (!next.plannedEndAt || next.plannedEndAt.getTime() > now.getTime()) break;
        const result = db.update(projectModules).set({ runtimeStatus: "completed", updatedAt: now }).where(and(eq(projectModules.id, next.id), eq(projectModules.projectId, projectId), eq(projectModules.runtimeStatus, "active"), lte(projectModules.plannedEndAt, now))).run();
        if (result.changes !== 1) break;
        settleModuleVote(db, db.select().from(projectModules).where(eq(projectModules.id, next.id)).get()!, now);
        runtime.set(next.id, "completed");
        changed = true;
        continue;
      }
      if (next.plannedStartAt && next.plannedStartAt.getTime() > now.getTime()) break;
      const result = db.update(projectModules).set({ runtimeStatus: "active", updatedAt: now }).where(and(eq(projectModules.id, next.id), eq(projectModules.projectId, projectId), eq(projectModules.runtimeStatus, "pending"))).run();
      if (result.changes !== 1) break;
      runtime.set(next.id, "active");
      changed = true;
    }

    const remaining = ordered.some((module) => runtime.get(module.id) === "pending" || runtime.get(module.id) === "active");
    if (!remaining && project.status === "active") {
      const result = db.update(projects).set({ status: "completed", updatedAt: now }).where(and(eq(projects.id, projectId), eq(projects.status, "active"))).run();
      if (result.changes === 1) changed = true;
    }
    for (const stage of stages) {
      if (stage.status === "archived") continue;
      const stageModules = ordered.filter((module) => module.stageId === stage.id);
      const stageStatus = stageModules.length === 0 && stage.status === "upcoming" ? "upcoming" : stageModules.length === 0 || stageModules.every((module) => runtime.get(module.id) === "completed" || runtime.get(module.id) === "skipped") ? "completed" : stageModules.some((module) => runtime.get(module.id) === "active") ? "current" : "upcoming";
      if (stage.status !== stageStatus) {
        const result = db.update(projectStages).set({ status: stageStatus, updatedAt: now }).where(and(eq(projectStages.id, stage.id), eq(projectStages.projectId, projectId))).run();
        if (result.changes === 1) changed = true;
      }
    }
    if (changed) db.insert(projectHistory).values({ projectId, kind: "schedule_advanced", detail: !remaining ? "流程已完成" : "按排期推进模块或阶段", createdAt: now }).run();
    sqlite.exec("COMMIT");
    return { changed, completed: !remaining };
  } catch (error) {
    try { sqlite.exec("ROLLBACK"); } catch { /* preserve original error */ }
    throw error;
  }
}

export function readProjectWorkflow(projectId: number) {
  const project = db.select({ id: projects.id, name: projects.name, detail: projects.detail, source: projects.source, status: projects.status, ownerId: projects.ownerId, ownerName: users.username, createdAt: projects.createdAt })
    .from(projects).leftJoin(users, eq(projects.ownerId, users.id)).where(and(eq(projects.id, projectId), isNull(projects.deletedAt))).get();
  if (!project) return null;
  const stages = db.select().from(projectStages).where(eq(projectStages.projectId, projectId)).orderBy(asc(projectStages.orderIndex)).all();
  const modules = db.select().from(projectModules).where(eq(projectModules.projectId, projectId)).orderBy(asc(projectModules.orderIndex)).all();
  const history = db.select({ id: projectHistory.id, actorId: projectHistory.actorId, kind: projectHistory.kind, fromStatus: projectHistory.fromStatus, toStatus: projectHistory.toStatus, detail: projectHistory.detail, createdAt: projectHistory.createdAt, actorName: users.username }).from(projectHistory).leftJoin(users, eq(projectHistory.actorId, users.id)).where(eq(projectHistory.projectId, projectId)).orderBy(asc(projectHistory.createdAt)).all();
  const orderedStages = stages.map((stage) => ({ ...stage, modules: modules.filter((module) => module.stageId === stage.id).sort((a, b) => a.orderIndex - b.orderIndex || a.id - b.id) }));
  const orderedModules = orderedStages.filter((stage) => stage.status !== "archived").flatMap((stage) => stage.modules.filter((module) => module.status !== "archived"));
  const currentModule = orderedModules.find((module) => module.runtimeStatus === "active") ?? null;
  const nextModule = orderedModules.find((module) => module.runtimeStatus === "pending") ?? null;
  const currentStage = orderedStages.find((stage) => stage.id === currentModule?.stageId) ?? null;
  const nextStage = orderedStages.find((stage) => stage.status !== "archived" && stage.orderIndex > (currentStage?.orderIndex ?? -1) && stage.modules.some((module) => module.status !== "archived" && module.runtimeStatus === "pending")) ?? null;
  return { project, history, stages: orderedStages, currentStage, currentModule, nextModule, nextStage, completedStages: orderedStages.filter((stage) => stage.status === "completed") };
}

export function listPersistedProjects() {
  return db.select({ id: projects.id, name: projects.name, detail: projects.detail, source: projects.source, status: projects.status, ownerId: projects.ownerId, ownerName: users.username, createdAt: projects.createdAt })
    .from(projects).leftJoin(users, eq(projects.ownerId, users.id)).where(isNull(projects.deletedAt)).orderBy(asc(projects.createdAt)).all();
}

export function readProjectRuntime(projectId: number, userId: number, _userRole?: string) {
  const project = db.select({ ownerId: projects.ownerId }).from(projects).where(and(eq(projects.id, projectId), isNull(projects.deletedAt))).get();
  if (!project) return null;
  const activeMemberships = db.select({
    userId: projectMembers.userId,
    role: projectMembers.role,
    displayName: profiles.displayName,
    username: users.username,
  }).from(projectMembers)
    .innerJoin(users, eq(projectMembers.userId, users.id))
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.status, "active"))).all();
  const isMember = project.ownerId === userId || activeMemberships.some((member) => member.userId === userId);
   const canManage = project.ownerId === userId || activeMemberships.some((member) => member.userId === userId && member.role === "project_admin");
  const members = activeMemberships.map((member) => ({ id: member.userId, name: member.displayName || member.username, username: member.username, displayName: member.displayName, role: member.role }));
  if (project.ownerId && !members.some((member) => member.id === project.ownerId)) {
    const owner = db.select({ id: users.id, username: users.username, displayName: profiles.displayName }).from(users).leftJoin(profiles, eq(profiles.userId, users.id)).where(eq(users.id, project.ownerId)).get();
    if (owner) members.unshift({ ...owner, name: owner.displayName || owner.username, role: "owner" });
  }
  const applications = db.select({
    id: recruitmentApplications.id,
    moduleId: recruitmentApplications.moduleId,
    applicantId: recruitmentApplications.applicantId,
    message: recruitmentApplications.message,
    answers: recruitmentApplications.answers,
    status: recruitmentApplications.status,
    createdAt: recruitmentApplications.createdAt,
    displayName: profiles.displayName,
    username: users.username,
  }).from(recruitmentApplications)
    .innerJoin(users, eq(recruitmentApplications.applicantId, users.id))
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(recruitmentApplications.projectId, projectId)).all();
  const proposalRows = db.select({
    id: proposals.id,
    moduleId: proposals.moduleId,
    authorId: proposals.authorId,
    title: proposals.title,
    body: proposals.body,
    status: proposals.status,
    createdAt: proposals.createdAt,
    updatedAt: proposals.updatedAt,
    displayName: profiles.displayName,
    username: users.username,
  }).from(proposals).innerJoin(users, eq(proposals.authorId, users.id)).leftJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(proposals.projectId, projectId)).all();
  type ProposalComment = { id: number; authorId: number; authorName: string; body: string; createdAt: string };
  type RuntimeProposal = { id: number; authorId: number; authorName: string; title: string; body: string; status: string; createdAt: string; updatedAt: string; comments: ProposalComment[] };
  const proposalCommentRows = db.select({
    id: proposalComments.id,
    proposalId: proposalComments.proposalId,
    authorId: proposalComments.authorId,
    body: proposalComments.body,
    createdAt: proposalComments.createdAt,
    displayName: profiles.displayName,
    username: users.username,
  }).from(proposalComments)
    .innerJoin(users, eq(proposalComments.authorId, users.id))
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(proposalComments.projectId, projectId))
    .orderBy(asc(proposalComments.createdAt), asc(proposalComments.id)).all();
  const commentsByProposal = new Map<number, ProposalComment[]>();
  for (const comment of proposalCommentRows) {
    const comments = commentsByProposal.get(comment.proposalId) ?? [];
    comments.push({ id: comment.id, authorId: comment.authorId, authorName: comment.displayName || comment.username, body: comment.body, createdAt: comment.createdAt.toISOString() });
    commentsByProposal.set(comment.proposalId, comments);
  }

  const moduleIds = db.select({ id: projectModules.id, type: projectModules.moduleType, runtimeStatus: projectModules.runtimeStatus }).from(projectModules).where(eq(projectModules.projectId, projectId)).all();
  const runtimeByModule: Record<number, {
    myApplication: { status: string; message: string } | null;
    applications: { id: number; applicantId: number; applicantName: string; message: string; answers: string; status: string; createdAt: string }[];
    proposals: RuntimeProposal[];
    vote: { question: string; options: string[]; deadline: string | null; anonymous: boolean; total: number; results: { option: string; count: number }[]; myOption: string | null; configured: boolean } | null;
    slots: { id: number; name: string; group: string; description: string; memberId: number | null; memberName: string | null }[];
    tasks: InteractionTask[];
  }> = {};
  const lookupMemberName = (memberId: number | null) => {
    if (memberId === null) return null;
    const member = members.find((member) => member.id === memberId);
    if (member) return member.name;
    const former = db.select({ username: users.username, displayName: profiles.displayName }).from(users).leftJoin(profiles, eq(profiles.userId, users.id)).where(eq(users.id, memberId)).get();
    return former ? `${former.displayName || former.username}（已离开项目）` : "已离开成员";
  };

  for (const module of moduleIds) {
    const data = {
      myApplication: null as { status: string; message: string } | null,
      applications: [] as { id: number; applicantId: number; applicantName: string; message: string; answers: string; status: string; createdAt: string }[],
      proposals: [] as RuntimeProposal[],
      vote: null as { question: string; options: string[]; deadline: string | null; anonymous: boolean; total: number; results: { option: string; count: number }[]; myOption: string | null; configured: boolean } | null,
      slots: [] as { id: number; name: string; group: string; description: string; memberId: number | null; memberName: string | null }[],
      tasks: [] as InteractionTask[],
    };
    // Keep the keyed runtime shape while withholding future arrangements from members.
    if (!canManage && (module.runtimeStatus === "pending" || (!isMember && module.type !== "recruitment"))) {
      runtimeByModule[module.id] = data;
      continue;
    }
    if (module.type === "recruitment") {
      const own = applications.find((application) => application.moduleId === module.id && application.applicantId === userId);
      data.myApplication = own ? { status: own.status, message: own.message } : null;
      data.applications = (canManage ? applications.filter((application) => application.moduleId === module.id) : []).map((application) => ({
        id: application.id, applicantId: application.applicantId, applicantName: application.displayName || application.username,
        message: application.message, answers: application.answers, status: application.status, createdAt: application.createdAt.toISOString(),
      }));
    }
    if (module.type === "proposal" && (isMember || canManage)) {
      data.proposals = proposalRows.filter((proposal) => proposal.moduleId === module.id).map((proposal) => ({
        id: proposal.id, authorId: proposal.authorId, authorName: proposal.displayName || proposal.username,
        title: proposal.title, body: proposal.body, status: proposal.status, createdAt: proposal.createdAt.toISOString(),
        updatedAt: proposal.updatedAt.toISOString(), comments: commentsByProposal.get(proposal.id) ?? [],
      }));
    }
    if (module.type === "vote") {
      const vote = db.select().from(votes).where(eq(votes.moduleId, module.id)).get();
      if (vote) {
        let options: string[] = [];
        try {
          const parsed: unknown = JSON.parse(vote.options);
          if (Array.isArray(parsed)) options = parsed.filter((option): option is string => typeof option === "string");
        } catch { /* malformed legacy config is rendered as not configured below */ }
        const responses = db.select().from(voteResponses).where(eq(voteResponses.voteId, vote.id)).all();
        const myResponse = responses.find((response) => response.userId === userId);
        data.vote = {
          question: vote.question, options, deadline: vote.deadline?.toISOString() ?? null, anonymous: vote.anonymous,
          total: responses.length, results: options.map((option) => ({ option, count: responses.filter((response) => response.option === option).length })),
          myOption: myResponse?.option ?? null, configured: Boolean(vote.question.trim() && options.length >= 2),
        };
      }
    }
    if (module.type === "assignment" && (isMember || canManage)) {
      data.slots = db.select({ id: assignmentSlots.id, name: assignmentSlots.name, group: assignmentSlots.group, description: assignmentSlots.description, memberId: assignmentSlots.memberId })
        .from(assignmentSlots).where(and(eq(assignmentSlots.projectId, projectId), eq(assignmentSlots.moduleId, module.id))).all()
        .map((slot) => ({ ...slot, memberName: lookupMemberName(slot.memberId) }));
    }
    if (module.type === "task" && (isMember || canManage)) {
      data.tasks = db.select({ id: projectTasks.id, title: projectTasks.title, description: projectTasks.description, status: projectTasks.status, assigneeId: projectTasks.assigneeId, dueAt: projectTasks.dueAt })
        .from(projectTasks).where(and(eq(projectTasks.projectId, projectId), eq(projectTasks.moduleId, module.id)))
        .orderBy(asc(projectTasks.createdAt), asc(projectTasks.id)).all()
        .map((task) => ({ ...task, assigneeName: lookupMemberName(task.assigneeId), dueAt: task.dueAt?.toISOString() ?? null,
          updates: db.select({ id: taskUpdates.id, authorId: taskUpdates.authorId, status: taskUpdates.status, body: taskUpdates.body, kind: taskUpdates.kind, createdAt: taskUpdates.createdAt, authorName: profiles.displayName, username: users.username }).from(taskUpdates).innerJoin(users, eq(users.id, taskUpdates.authorId)).leftJoin(profiles, eq(profiles.userId, taskUpdates.authorId)).where(and(eq(taskUpdates.taskId, task.id), eq(taskUpdates.projectId, projectId), eq(taskUpdates.moduleId, module.id))).orderBy(asc(taskUpdates.createdAt), asc(taskUpdates.id)).all().map((item) => ({ ...item, authorName: item.authorName || item.username, createdAt: item.createdAt.toISOString() })),
          comments: db.select({ id: taskComments.id, authorId: taskComments.authorId, status: taskComments.status, parentId: taskComments.parentId, body: taskComments.body, createdAt: taskComments.createdAt, authorName: profiles.displayName, username: users.username }).from(taskComments).innerJoin(users, eq(users.id, taskComments.authorId)).leftJoin(profiles, eq(profiles.userId, taskComments.authorId)).where(and(eq(taskComments.taskId, task.id), eq(taskComments.projectId, projectId), eq(taskComments.moduleId, module.id), eq(taskComments.status, "visible"))).orderBy(asc(taskComments.createdAt), asc(taskComments.id)).all().map((item) => ({ ...item, authorName: item.authorName || item.username, createdAt: item.createdAt.toISOString() })),
        }));
    }
    runtimeByModule[module.id] = data;
  }
  return { isMember, canManage, members, runtimeByModule };
}
