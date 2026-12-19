import Link from "next/link";
import { Archive, ArrowRight, ChevronDown, ChevronRight, FolderKanban } from "lucide-react";
import Workspace from "../components/workspace";
import { getCurrentUser } from "../../lib/auth";
import { redirect } from "next/navigation";
import { readNotifications } from "../../lib/project-governance";
import { listActiveOfficialProjects, listActivePersonalProjects, listOtherPersonalProjects, projectInbox } from "../../lib/project-list";

const statusLabels: Record<string, string> = {
  draft: "草稿",
  recruiting: "招募中",
  active: "开放协作",
  paused: "已暂停",
  completed: "已完成",
  archived: "已归档",
};

function ProjectCard({ project, featured = false }: { project: ReturnType<typeof listActiveOfficialProjects>[number]; featured?: boolean }) {
  return <Link href={`/projects/${project.id}`} className={`active-project-card ${featured ? "active-project-card-featured" : ""}`}>
    <div className="active-project-card-head">
      <span className="active-project-type">{project.source === "official" ? "社区项目" : "个人项目"}</span>
      <span className="active-project-state"><i/>开放协作</span>
    </div>
      <h3>{project.name}</h3>
    <p className="active-project-card-copy">{project.detail}</p>
    <p className="active-project-current">{project.currentStage ? `${project.currentStage} · ` : "当前板块 · "}{project.currentModule ?? "等待工作流开始"}</p>
    <div className="active-project-card-footer"><span>最近更新 {project.updatedAt.toLocaleDateString("zh-CN")}</span><span className="active-project-open">查看项目 <ArrowRight size={15}/></span></div>
  </Link>;
}

function EmptyPanel({ children }: { children: React.ReactNode }) {
  return <div className="project-board-empty"><FolderKanban size={22}/><p>{children}</p></div>;
}

export default async function ProjectsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/projects");
  const official = listActiveOfficialProjects();
  const personal = listActivePersonalProjects(user.id);
  const otherPersonal = listOtherPersonalProjects(user.id);
  const inbox = projectInbox(user.id);

  return <Workspace section="projects" user={user} notifications={readNotifications(user.id)}>
    <section className="projects-board-section projects-official-section" aria-labelledby="official-projects-title">
      <div className="projects-board-heading">
        <div><h2 id="official-projects-title">社区项目 <span className="section-count">{official.length} 个活跃项目</span></h2><p>由社区发起，正在开放协作的项目。</p></div>
      </div>
      {official.length ? <div className="official-project-board">{official.map((project) => <ProjectCard key={project.id} project={project} featured/> )}</div> : <EmptyPanel>目前还没有活跃的社区项目</EmptyPanel>}
    </section>

    <section className="projects-board-section projects-personal-section" aria-labelledby="personal-projects-title">
      <details className="project-board-disclosure" open>
        <summary>
          <span className="project-disclosure-title"><strong id="personal-projects-title">个人项目</strong><small>{personal.length} 个活跃项目</small></span>
          <ChevronDown size={18} aria-hidden="true"/>
        </summary>
        <div className="personal-project-board-content">
          {personal.length ? <div className="personal-project-board">{personal.map((project) => <ProjectCard key={project.id} project={project}/>)}</div> : <EmptyPanel>目前还没有活跃的个人项目</EmptyPanel>}
          {otherPersonal.length > 0 && <details className="other-projects-disclosure"><summary><ChevronRight size={15}/>其他状态 · {otherPersonal.length} 个</summary><div className="other-project-list">{otherPersonal.map((project) => <Link href={`/projects/${project.id}`} key={project.id}><span>{project.name}</span><span className={`project-state-label state-${project.status}`}>{statusLabels[project.status] || project.status}</span></Link>)}</div></details>}
        </div>
      </details>
    </section>

    <div className="past-projects-link-row"><p>项目告一段落后，可以在这里回看记录。</p><Link href="/projects/past" className="past-projects-link"><Archive size={16}/>过往项目<ArrowRight size={15}/></Link></div>

    <details className="project-inbox-disclosure"><summary><span>待处理摘要</span><span>招募 {inbox.applications} · 提案 {inbox.proposals} · 未分配任务 {inbox.unassigned} · 我的任务 {inbox.mine}</span><ChevronDown size={16}/></summary><div className="project-inbox-content"><p>我管理的项目：{inbox.applications} 条待审核招募申请、{inbox.proposals} 条待处理提案、{inbox.unassigned} 项未分配任务。</p><p>我参与的项目：{inbox.mine} 项分配给我的未完成任务。</p><p className="muted-copy">进入对应项目的概览、提案 / 投票或任务分区处理。</p></div></details>
  </Workspace>;
}
