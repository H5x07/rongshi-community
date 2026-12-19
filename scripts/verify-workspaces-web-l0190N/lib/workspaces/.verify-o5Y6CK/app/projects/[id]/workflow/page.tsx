import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "../../../../lib/auth";
import { advanceDueModules, readProjectRuntime, readProjectWorkflow } from "../../../../lib/projects";
import WorkflowEditor from "../workflow-editor";
import ProjectRuntime from "../runtime";

function parseConfig(raw: string): Record<string, unknown> {
  try { const value = JSON.parse(raw); return value && typeof value === "object" && !Array.isArray(value) ? value : {}; } catch { return {}; }
}

export default async function ProjectWorkflowPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const { id } = await params;
  const projectId = Number(id);
  if (!Number.isSafeInteger(projectId) || projectId < 1) notFound();
  if (!user) redirect(`/login?next=/projects/${projectId}/workflow`);
  advanceDueModules(projectId);
  const workflow = readProjectWorkflow(projectId);
  if (!workflow) notFound();
  const runtime = readProjectRuntime(projectId, user.id, user.role);
  if (!runtime) notFound();
  if (!runtime.canManage) redirect(`/projects/${projectId}?view=workflow`);

  const { project, stages, currentModule } = workflow;
  const readOnly = project.status === "completed" || project.status === "archived";
  const editorStages = stages.map((stage) => ({ ...stage, modules: stage.modules.map((module) => ({ ...module, config: parseConfig(module.config), plannedStartAt: module.plannedStartAt?.toISOString() ?? null, plannedEndAt: module.plannedEndAt?.toISOString() ?? null })) }));
  const otherModules = stages.flatMap((stage) => stage.modules).filter((module) => module.id !== currentModule?.id && module.status !== "archived");

  return <main className="project-detail-page">
    <header className="detail-topbar"><Link href={`/projects/${projectId}`} className="back-link"><ArrowLeft size={16}/>返回项目</Link><div className="detail-user">{user.displayName || user.username}<span className="badge badge-gray">流程管理</span></div></header>
    <div className="detail-wrap">
      <div className="workflow-page-heading"><div><span className="project-source">{project.name}</span><h1>流程管理</h1><p className="muted-copy">项目发起者与项目管理员可编辑阶段和模块结构；已有执行记录会保留。</p></div><Link href={`/projects/${projectId}?view=workflow`} className="secondary-button">查看工作流</Link></div>
      <nav className="project-section-nav" aria-label="项目分区">
        {[["overview", "概览"], ["workflow", "工作流"], ["tasks", "任务"], ["members", "成员"], ["votes", "提案 / 投票"], ["discussion", "讨论"], ["activity", "项目动态"], ["settings", "设置"]].map(([key, label]) => <Link key={key} href={`/projects/${projectId}?view=${key}`} aria-current={key === "workflow" ? "page" : undefined} className={key === "workflow" ? "section-tab-active" : ""}>{label}</Link>)}
      </nav>
      {readOnly && <p className="permission-note">项目已完成或归档，流程为只读；由所有者重新开放项目后，可单独重新开放已完成模块。</p>}
      <section className="panel full-workflow"><h2>流程结构 · {stages.length} 个阶段</h2><WorkflowEditor projectId={projectId} stages={editorStages} readOnly={readOnly}/></section>
      {!readOnly && otherModules.length > 0 && <section className="panel workflow-runtime-history"><h2>模块运行记录</h2><ProjectRuntime projectId={projectId} modulesByStage={[{ id: 0, modules: otherModules.map((module) => ({ ...module, status: stages.some((stage) => stage.id === module.stageId && (stage.status === "archived" || stage.status === "completed")) ? "archived" : module.status, config: parseConfig(module.config), plannedEndAt: module.plannedEndAt?.toISOString() ?? null, runtimeData: runtime.runtimeByModule[module.id] })) }]} isMember={runtime.isMember} canManage={runtime.canManage} members={runtime.members} userId={user.id} projectActive={project.status === "active"}/></section>}
      <p className="muted-copy runtime-note">访问项目时会按流程顺序检查排期；到达计划开始时间的模块仍需满足前序模块完成等条件。</p>
    </div>
  </main>;
}
