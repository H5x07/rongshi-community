import Link from "next/link";
import { ArrowLeft, Archive, CheckCircle2 } from "lucide-react";
import Workspace from "../../components/workspace";
import { getCurrentUser } from "../../../lib/auth";
import { redirect } from "next/navigation";
import { readNotifications } from "../../../lib/project-governance";
import { listPastProjects } from "../../../lib/project-list";

const statusLabels: Record<string, string> = { completed: "已完成", archived: "已归档" };

export default async function PastProjectsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/projects/past");
  const projects = listPastProjects(user.id);

  return <Workspace section="projects" user={user} notifications={readNotifications(user.id)}>
    <div className="past-projects-page-head"><div><Link href="/projects" className="past-projects-back"><ArrowLeft size={16}/>返回共创平台</Link><h2>我的项目</h2><p>已完成或归档的项目与历史记录。</p></div><span className="past-projects-total">{projects.length} 个项目</span></div>
    {projects.length ? <section className="past-project-list" aria-label="过往项目">{projects.map((project) => <Link href={`/projects/${project.id}`} className="past-project-row" key={project.id}>
      <span className={`past-project-icon ${project.status === "completed" ? "is-completed" : "is-archived"}`}>{project.status === "completed" ? <CheckCircle2 size={18}/> : <Archive size={18}/>}</span>
      <span className="past-project-copy"><strong>{project.name}</strong><small>{project.source === "official" ? "社区项目" : "个人项目"} · 最近更新 {project.updatedAt.toLocaleString("zh-CN")}</small>{project.detail && <span>{project.detail}</span>}</span>
      <span className={`project-state-label state-${project.status}`}>{statusLabels[project.status]}</span>
    </Link>)}</section> : <section className="past-project-empty"><Archive size={24}/><h2>还没有过往项目</h2><p>已完成或归档的项目会保存在这里。</p></section>}
  </Workspace>;
}
