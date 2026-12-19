import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "../../../lib/auth";
import { advanceDueModules, moduleLabels, readProjectRuntime, readProjectWorkflow } from "../../../lib/projects";
import ProjectRuntime from "./runtime";
import { listProjectContent } from "../../../lib/community-content";
import { EditProjectForm, MemberPanel, ModuleLifecycleControls, ProjectDeleteControl, ProjectDiscussion, ProjectLifecycleControls } from "./project-controls";
import ProposalBoard from "./proposal-board";
import ActivityLog, { type ActivityEntry } from "./activity-log";

function parseConfig(raw: string): Record<string, unknown> {
  try { const value = JSON.parse(raw); return value && typeof value === "object" && !Array.isArray(value) ? value : {}; } catch { return {}; }
}
function runtimeLabel(status: string) { return ({ active: "执行中", completed: "已完成", skipped: "已跳过", pending: "待开始" })[status] || status; }
const lifecycleLabels = { draft: "草稿", recruiting: "招募中", active: "开放协作", paused: "已暂停", completed: "已完成", archived: "已归档" };

type HistoryLookups = {
  moduleName: Map<number, string>;
  proposalTitle: Map<number, string>;
  taskTitle: Map<number, string>;
  slotName: Map<number, string>;
  memberName: Map<number, string>;
};

function historyText(value: unknown) {
  if (typeof value !== "string") return "";
  const text = value.trim().replace(/\s+/g, " ");
  if (!text || /[#{}\[\]]|^\d+(?:\s*[:：/]|$)/.test(text) || /^(?:draft|recruiting|active|paused|completed|archived|pending|skipped|open|accepted|rejected|todo|in_progress|done|approved|withdrawn|member|project_admin|owner)$/.test(text)) return "";
  return text;
}

function historyModuleName(detail: string, lookups: HistoryLookups) {
  try {
    const value: unknown = JSON.parse(detail);
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      return historyText(lookups.moduleName.get(Number(record.moduleId ?? record.id))) || historyText(record.name);
    }
    if (typeof value === "number") return historyText(lookups.moduleName.get(value));
    if (typeof value === "string") return historyText(value);
    return "";
  } catch {
    const match = detail.match(/^\s*(\d+)\s*[:：]\s*(.+)$/);
    return match ? historyText(lookups.moduleName.get(Number(match[1]))) || historyText(match[2]) : historyText(detail);
  }
}

function describeHistory(item: { kind: string; detail: string; fromStatus: string | null; toStatus: string | null }, lookups: HistoryLookups) {
  const fallback = "项目记录有更新";
  try {
    switch (item.kind) {
      case "project_created": return "创建了项目";
      case "project_edit": return "更新了项目简介";
      case "project_deleted": return "删除了项目";
      case "lifecycle": {
        const from = lifecycleLabels[item.fromStatus as keyof typeof lifecycleLabels];
        const to = lifecycleLabels[item.toStatus as keyof typeof lifecycleLabels];
        return from && to ? `项目状态从「${from}」变为「${to}」` : fallback;
      }
      case "module":
      case "module_paused": {
        const name = historyModuleName(item.detail, lookups);
        if (!name) return fallback;
        if (item.kind === "module_paused") return `暂停了模块「${name}」`;
        const statuses = ["pending", "active", "completed", "skipped"];
        const from = statuses.includes(item.fromStatus || "") ? runtimeLabel(item.fromStatus!) : "";
        const to = statuses.includes(item.toStatus || "") ? runtimeLabel(item.toStatus!) : "";
        return from && to ? `模块「${name}」状态从「${from}」变为「${to}」` : fallback;
      }
      case "schedule_advanced": {
        const name = historyModuleName(item.detail, lookups);
        if (item.detail === "流程已完成" || item.detail === "按排期推进模块或阶段") return "按排期推进了项目流程";
        return name ? `按排期推进到「${name}」` : fallback;
      }
      case "proposal_status": {
        const match = item.detail.match(/^\s*(\d+)\s*:\s*(\w+)\s*$/);
        const title = match && historyText(lookups.proposalTitle.get(Number(match[1])));
        const status = match && ({ open: "待评审", accepted: "已采纳", rejected: "未采纳", archived: "已归档" } as Record<string, string>)[match[2]];
        return title && status ? `提案「${title}」的处理结果改为「${status}」` : "提案处理结果已更新";
      }
      case "vote_cast": {
        const question = historyText(item.detail) || "一次投票";
        return `参与了投票「${question}」`;
      }
      case "vote_closed": {
        const note = historyText(item.detail);
        return note ? `结束了投票，说明：${note}` : "结束了一次投票";
      }
      case "assignment_claim": {
        const slot = historyText(lookups.slotName.get(Number(item.detail)));
        return slot ? `认领了角色「${slot}」` : fallback;
      }
      case "task_claim": {
        const title = historyText(lookups.taskTitle.get(Number(item.detail))) || historyText([...lookups.taskTitle.values()].find((title) => title === item.detail));
        return title ? `认领了任务「${title}」` : fallback;
      }
      default: {
        if (!item.kind.startsWith("member_")) return fallback;
        const member = historyText(lookups.memberName.get(Number(item.detail)));
        if (!member) return fallback;
        const action = ({ member_joined: "加入了项目", member_removed: "已移出项目", member_promoted: "已设为项目管理员", member_demoted: "已设为项目成员" } as Record<string, string>)[item.kind];
        return action ? `成员「${member}」${action}` : fallback;
      }
    }
  } catch {
    return fallback;
  }
}

export default async function ProjectDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string | string[] }> }) {
  const user = await getCurrentUser();
  const { id } = await params;
  const { view: requestedView } = await searchParams;
  const allowedViews = new Set(["overview", "workflow", "tasks", "members", "proposals", "votes", "discussion", "activity", "settings"]);
  const view = typeof requestedView === "string" && allowedViews.has(requestedView) ? requestedView : "overview";
  const projectId = Number(id);
  if (!Number.isSafeInteger(projectId) || projectId < 1) notFound();
  if (requestedView === "workflow-edit") redirect(`/projects/${projectId}/workflow`);
  if (user) advanceDueModules(projectId);
  const workflow = readProjectWorkflow(projectId);
  if (!workflow) notFound();
  const runtime = readProjectRuntime(projectId, user?.id ?? 0, user?.role ?? "guest");
  if (!runtime) notFound();
  const { project, stages, currentStage, currentModule, nextStage, nextModule } = workflow;
  const isOwner = project.ownerId === user?.id;
  const readOnly = project.status === "completed" || project.status === "archived";
  const canParticipate = runtime.isMember || runtime.canManage;
  const roleLabel = isOwner ? "项目发起者" : runtime.canManage ? "项目管理员" : runtime.isMember ? "项目成员" : "项目访客";
  const members = runtime.members.map((member) => ({ userId: member.id, role: member.role, username: member.username, displayName: member.displayName }));
  const renderRuntime = (modules: typeof stages[number]["modules"], emptyMessage = "暂无模块运行记录。") => modules.length ? <ProjectRuntime key={`${projectId}-${view}`} projectId={projectId} modulesByStage={[{ id: 0, modules: modules.map((module) => ({ ...module, status: stages.some((stage) => stage.id === module.stageId && (stage.status === "archived" || stage.status === "completed")) ? "archived" : module.status, config: parseConfig(module.config), plannedEndAt: module.plannedEndAt?.toISOString() ?? null, runtimeData: runtime.runtimeByModule[module.id] })) }]} isMember={runtime.isMember} canManage={runtime.canManage} members={runtime.members} userId={user?.id ?? 0} projectActive={project.status === "active"}/> : <p className="runtime-empty">{emptyMessage}</p>;
  const visibleCurrent = currentModule && (canParticipate || currentModule.moduleType === "recruitment");
  const proposalModules = stages.flatMap((stage) => stage.modules).filter((module) => module.moduleType === "proposal" && module.runtimeStatus !== "pending");
  const voteModules = stages.flatMap((stage) => stage.modules).filter((module) => module.moduleType === "vote" && module.runtimeStatus !== "pending");
  const lookups: HistoryLookups = {
    moduleName: new Map(stages.flatMap((stage) => stage.modules.map((module) => [module.id, module.displayName] as const))),
    proposalTitle: new Map(Object.values(runtime.runtimeByModule).flatMap((data) => data.proposals.map((proposal) => [proposal.id, proposal.title] as const))),
    taskTitle: new Map(Object.values(runtime.runtimeByModule).flatMap((data) => data.tasks.map((task) => [task.id, task.title] as const))),
    slotName: new Map(Object.values(runtime.runtimeByModule).flatMap((data) => data.slots.map((slot) => [slot.id, slot.name] as const))),
    memberName: new Map(members.map((member) => [member.userId, member.displayName || member.username])),
  };
  const activityItems: ActivityEntry[] = [...workflow.history].reverse().map((item) => ({
    id: item.id,
    at: item.createdAt.toLocaleString("zh-CN"),
    actor: item.actorName || "系统自动",
    system: !item.actorName,
    text: describeHistory(item, lookups),
  }));

  return <main className="project-detail-page project-detail-view">
    <header className="detail-topbar"><Link href="/projects" className="back-link"><ArrowLeft size={16}/>返回项目列表</Link><div className="detail-user">{user?.displayName || user?.username || "访客"}{user?.role === "admin" && <span className="badge badge-orange">社区管理员</span>}<span className="badge badge-gray">{roleLabel}</span></div></header>
    <div className="detail-wrap" id="project-overview">
       <div className="detail-heading"><div className="detail-heading-main"><div className="detail-kicker"><span className="project-source">{project.source === "official" ? "社区项目" : "成员项目"}</span><span className="badge">{currentStage?.name || (project.status === "completed" ? "流程已完成" : "等待阶段开始")}</span></div><h1>{project.name}</h1><p>{project.detail}</p></div>{runtime.canManage && <div className="detail-actions">{!readOnly && <Link className="secondary-button" href={`/projects/${projectId}?view=settings`}>编辑项目</Link>}<Link className="secondary-button" href={`/projects/${projectId}/workflow`}>流程管理</Link>{isOwner && readOnly && <ProjectLifecycleControls projectId={projectId} current={project.status} archived={project.status === "archived"}/>}</div>}</div>
       <div className="detail-meta"><span>发起人：{project.ownerName || "已离开成员"}</span><span>{runtime.members.length} 位项目成员</span><span>项目：<strong className={`project-status project-status-${project.status}`}>{lifecycleLabels[project.status]}</strong></span></div>
      <nav className="project-section-nav" aria-label="项目分区">{[["overview","概览"],["workflow","工作流"],["tasks","任务"],["members","成员"],["proposals","提案"],["votes","投票"],["discussion","讨论"],["activity","项目动态"],...(runtime.canManage ? [["settings","设置"]] : [])].map(([key,label]) => <Link key={key} aria-current={view === key ? "page" : undefined} className={view === key ? "section-tab-active" : ""} href={`/projects/${projectId}?view=${key}`}>{label}</Link>)}</nav>
      {(!canParticipate && view !== "overview") && <section className="panel"><h2>暂无访问权限</h2><p className="muted-copy">{view === "settings" ? "仅项目发起者或项目管理员可访问此管理分区。" : "加入项目后可查看此协作分区。"}</p><Link href={`/projects/${projectId}`} className="text-button">返回项目概览</Link></section>}
      {readOnly && <p className="permission-note">项目已完成或归档，执行与流程编辑已关闭；历史记录继续保留。</p>}
      {!canParticipate && view === "overview" && <p className="permission-note">你目前是项目访客，可查看公开概况和开放招募。{user ? "加入项目后参与协作。" : <Link href={`/login?next=/projects/${projectId}`}>登录后申请加入项目</Link>}</p>}

       {view === "overview" && <section className="current-work-panel" aria-labelledby="current-work-title"><div className="current-work-header"><div className="workflow-detail-heading"><div><span className="current-work-label">当前协作</span><h2 id="current-work-title">{currentModule ? currentModule.displayName : "当前暂无执行模块"}</h2><p>{currentStage?.name || "等待下一阶段"}{currentModule && ` · ${moduleLabels[currentModule.moduleType]} · ${runtimeLabel(currentModule.runtimeStatus)}`}</p></div></div>{runtime.canManage && currentModule && <ModuleLifecycleControls projectId={projectId} moduleId={currentModule.id} current={currentModule.runtimeStatus} archived={readOnly || currentModule.status === "archived"}/>}</div><div className="current-work-body">{visibleCurrent ? renderRuntime([currentModule!]) : <p className="runtime-empty">{currentModule ? "加入项目后可查看并参与当前协作。" : nextModule ? `下一模块：${nextModule.displayName} · ${moduleLabels[nextModule.moduleType]} · 待开始` : "查看工作流中的历史记录。"}</p>}</div></section>}

       {canParticipate && view === "workflow" && stages.some((stage) => stage.status !== "archived" && stage.modules.some((module) => module.status !== "archived")) && <section className="panel detail-view-panel progress-overview" id="project-progress">
         <div className="panel-heading detail-view-heading"><div><h2>流程进展</h2><p className="muted-copy">下一阶段：{nextStage?.name || "暂无"} · 下一模块：{nextModule ? `${nextModule.displayName}${nextModule.displayName !== moduleLabels[nextModule.moduleType] ? ` · ${moduleLabels[nextModule.moduleType]}` : ""} · 待开始` : "暂无"}</p></div>{runtime.canManage && !readOnly && <Link href={`/projects/${projectId}/workflow`} className="secondary-button">管理流程</Link>}</div>
         {stages.filter((stage) => stage.status !== "archived").map((stage) => <div className="progress-stage" key={stage.id}>
           <h3>{stage.name} <span className="badge badge-gray">{stage.status === "completed" ? "已完成" : stage.id === currentStage?.id ? "当前阶段" : "待开始"}</span></h3>
           {stage.modules.filter((module) => module.status !== "archived").map((module) => <div className="progress-module" key={module.id}>
             <span className="detail-progress-name">{module.displayName}{module.displayName !== moduleLabels[module.moduleType] && <small>{moduleLabels[module.moduleType]}</small>}</span>
             <span className={`detail-progress-status detail-progress-status-${module.runtimeStatus}`}>{runtimeLabel(module.runtimeStatus)}</span>
           </div>)}
         </div>)}
       </section>}
       {canParticipate && view === "workflow" && !stages.some((stage) => stage.status !== "archived" && stage.modules.some((module) => module.status !== "archived")) && <section className="panel detail-view-panel progress-overview"><div className="detail-view-heading"><span className="view-eyebrow">项目节奏</span><h2>流程尚未配置</h2><p className="muted-copy">项目发起者或管理员可以通过“流程管理”添加阶段和协作模块。</p>{runtime.canManage && !readOnly && <Link href={`/projects/${projectId}/workflow`} className="secondary-button">管理流程</Link>}</div></section>}

       {canParticipate && view === "proposals" && <section className="panel detail-view-panel" id="project-proposals"><div className="detail-view-heading"><span className="view-eyebrow">共同决定</span><h2>提案</h2><p className="muted-copy">提出方案、查看讨论，并跟进提案的处理结果。</p></div>{proposalModules.length ? <ProposalBoard projectId={projectId} modules={proposalModules.map((module) => ({ id: module.id, displayName: module.displayName, runtimeStatus: module.runtimeStatus, status: module.status, enabled: project.status === "active" && module.status === "active" && module.runtimeStatus === "active" && stages.some((stage) => stage.id === module.stageId && stage.status !== "archived" && stage.status !== "completed"), proposals: runtime.runtimeByModule[module.id]?.proposals ?? [] }))} isMember={runtime.isMember} canManage={runtime.canManage} userId={user?.id ?? 0}/> : <p className="runtime-empty">暂无已开始的提案模块。</p>}</section>}
       {canParticipate && view === "votes" && <section className="panel detail-view-panel" id="project-votes"><div className="detail-view-heading"><span className="view-eyebrow">共同决定</span><h2>投票</h2><p className="muted-copy">查看投票议题，并记录项目成员的选择。</p></div>{renderRuntime(voteModules, "暂无已开始的投票模块。")}</section>}

       {canParticipate && view === "tasks" && <section id="project-tasks" className="panel detail-view-panel"><div className="detail-view-heading"><span className="view-eyebrow">一起完成</span><h2>任务与执行记录</h2><p className="muted-copy">跟进任务状态，留下进展与反馈。</p></div>{renderRuntime(stages.flatMap((stage) => stage.modules).filter((module) => module.moduleType === "task" && module.runtimeStatus !== "pending"), "暂无已开始的任务模块。模块开始后，任务及执行记录会显示在这里。")}</section>}
      {canParticipate && view === "members" && <MemberPanel projectId={projectId} members={members} currentUserId={user?.id ?? 0} canManage={runtime.canManage} archived={readOnly}/>}
      {canParticipate && view === "discussion" && <ProjectDiscussion key={projectId} projectId={projectId} userId={user?.id ?? 0} content={listProjectContent(projectId)} canManage={runtime.canManage} canPost={runtime.isMember || runtime.canManage} archived={readOnly}/>}
         {canParticipate && view === "activity" && <section className="panel detail-view-panel" id="project-activity"><div className="detail-view-heading"><h2>项目动态</h2><p className="muted-copy">记录项目状态和协作流程中的变化。</p></div><ActivityLog items={activityItems}/></section>}
       {runtime.canManage && view === "settings" && <section className="panel detail-view-panel project-settings-view"><div className="panel-heading detail-view-heading"><div><h2>项目设置</h2><p className="muted-copy">修改项目介绍或管理项目生命周期。</p></div></div><div className="detail-settings-body">{!readOnly && <EditProjectForm projectId={projectId} name={project.name} detail={project.detail}/ >}{isOwner && <><div className="detail-settings-row"><h3>项目状态</h3><ProjectLifecycleControls projectId={projectId} current={project.status} archived={project.status === "archived"}/></div><div className="detail-settings-row detail-settings-danger"><h3>危险操作</h3><ProjectDeleteControl projectId={projectId}/></div></>}</div></section>}
      {canParticipate && view === "workflow" && <p className="muted-copy runtime-note">访问项目时会按流程顺序检查排期；到达计划开始时间的模块仍需满足前序模块完成等条件。</p>}
    </div>
  </main>;
}
