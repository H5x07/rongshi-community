"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { KeyRound, Palette, Archive, BookOpen, ChevronRight, Code2, FolderKanban, Home, Menu, Music2, Plus } from "lucide-react";
import type { listPersistedProjects } from "../../lib/projects";
import type { getDashboardData } from "../../lib/dashboard";
import { ThemeSwitch } from "./theme-preference";
import { PersonalTodoList } from "./personal-todo-list";
import { NotificationPanel } from "./notification-panel";

type CurrentUser = { username: string; displayName: string | null; role: "member" | "admin" };
type Section = "home" | "projects" | "forum" | "community" | "ideas" | "workspaces";
type PersistedProject = ReturnType<typeof listPersistedProjects>[number];
const navItems: { href: string; key: Section; label: string; icon: typeof Home }[] = [{ href: "/", key: "home", label: "个人首页", icon: Home }, { href: "/projects", key: "projects", label: "共创平台", icon: FolderKanban }, { href: "/forum", key: "forum", label: "技术论坛", icon: BookOpen }, { href: "/community", key: "community", label: "社区共建", icon: Code2 }, { href: "/ideas", key: "ideas", label: "想法", icon: BookOpen }, { href: "/workspaces", key: "workspaces", label: "社区工作区", icon: Music2 }];

export function BrandSeal({ size = "md" }: { size?: "md" | "lg" }) { return <span className={`brand-seal brand-seal-${size}`} aria-hidden="true">溶</span>; }

export default function Workspace({ section, user, persistedProjects = [], children, dashboard, notifications = [] }: { section: Section; user: CurrentUser; persistedProjects?: PersistedProject[]; children?: ReactNode; dashboard?: ReturnType<typeof getDashboardData>; notifications?: { id: number; title: string; body: string; type: string; entityType: string | null; entityId: number | null; readAt: Date | null; createdAt: Date }[] }) {
  const [mobileNav, setMobileNav] = useState(false); const current = navItems.find((item) => item.key === section) ?? navItems[0];
  const name = user.displayName || user.username;
  useEffect(() => {
    if (!mobileNav) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setMobileNav(false); };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", close);
    return () => { document.body.style.overflow = overflow; window.removeEventListener("keydown", close); };
  }, [mobileNav]);
  return <div className="app-shell" data-section={section}>
    {mobileNav && <button className="mobile-nav-backdrop" aria-label="关闭导航" onClick={() => setMobileNav(false)} />}
    <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
      <Link href="/" className="brand" onClick={() => setMobileNav(false)}><BrandSeal/><strong>我爱溶蚀战队</strong></Link>
      <div className="nav-label">工作台</div>
      <nav className="nav-list">{navItems.map(({ href, key, label, icon: Icon }) => <Link key={key} href={href} aria-current={section === key ? "page" : undefined} className={`nav-item ${section === key ? "nav-item-active" : ""}`} onClick={() => setMobileNav(false)}><Icon size={17}/><span>{label}</span></Link>)}<Link className="nav-item" href="/settings/agents" onClick={() => setMobileNav(false)}><KeyRound size={17}/><span>智能体授权</span></Link></nav>
      <div className="appearance-entry"><ThemeSwitch compact/><Link href="/settings/appearance"><Palette size={16}/>外观设置</Link></div>
      <div className="sidebar-footer"><div className="sidebar-identity"><span className="avatar avatar-small">{name.slice(0,1).toUpperCase()}</span><span className="sidebar-user"><strong>{name}</strong><small>{user.role === "admin" ? "社区管理员" : "成员"}</small></span></div><button className="sidebar-logout" onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.href = "/login"; }}>退出登录</button></div>
    </aside>
    <main className="main-area">
      <header className="topbar">
        <button className="icon-button mobile-menu" aria-label="打开导航" onClick={() => setMobileNav(!mobileNav)}><Menu size={20}/></button>
        <div className="crumb"><strong>{current.label}</strong></div>
        <div className="top-actions">
          <NotificationPanel items={notifications}/>
          {section !== "forum" && <Link className="primary-button" href="/projects/new"><Plus size={16}/>发起项目</Link>}
        </div>
      </header>
      <div className="content-wrap"><PageHeading section={section} user={user}/>{section === "home" ? <Dashboard data={dashboard}/> : section === "projects" ? children ?? <Projects projects={persistedProjects}/> : children}</div>
    </main>
  </div>;
}

function PageHeading({ section, user }: { section: Section; user: CurrentUser }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); }, []);
  const headings: Record<Section, [string, string]> = { home: [`你好，${user.displayName || user.username}`, "先处理最接近截止时间的工作。"], projects: ["共创平台", "按角色、状态和更新时间找到正在推进的项目。"], forum: ["技术论坛", "把实践过程留下来。"], community: ["社区共建", "把问题、想法和改进排进同一条工作流。"], ideas: ["想法", "先记下来，再慢慢长。"], workspaces: ["社区工作区", "邀请社区成员一起编排歌单。只有工作区成员能查看和编辑。"] };
  const [title, copy] = headings[section];
  return <div className="page-heading">
    {section === "home" && <span className="dawn-title" aria-hidden="true"><span>溶蚀百景</span><strong>晨山初照</strong><i>壹</i></span>}
    {section === "home" && <p className="page-date">{now ? now.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" }) : "\u00a0"}</p>}
    <h1>{title}</h1><p className="heading-copy">{copy}</p>
  </div>;
}

function Dashboard({ data }: { data?: ReturnType<typeof getDashboardData> }) {
  if (!data) return <div className="empty-state"><h3>暂无首页数据</h3><p>当前没有可展示的数据库看板数据。</p></div>;
  const quiet = !data.projects.length && !data.tasks.length && !data.schedules.length;
  return <div className="home-grid" data-quiet={quiet || undefined}>
    <div className="home-main">
      <section className="home-section" aria-labelledby="home-projects">
        <div className="section-row"><h2 className="section-title" id="home-projects">当前工作区 <span className="section-count">{data.projects.length} 个进行中</span></h2><Link href="/projects/past" className="text-button"><Archive size={15}/>我的项目</Link></div>
        {data.projects.length ? <div className="ledger">{data.projects.map((project) => <Link href={`/projects/${project.id}`} className="ledger-row" key={project.id}>
          <span className="ledger-main"><strong className="ledger-title">{project.name}</strong><span className="ledger-sub">{project.currentStage ? `${project.currentStage} · ` : ""}{project.currentModule ?? "等待工作流开始"}</span></span>
          <span className={`status-mark status-${project.status}`}>进行中</span>
          <ChevronRight size={16} className="ledger-arrow" aria-hidden="true"/>
        </Link>)}</div> : <p className="empty-line">暂无进行中的项目。<Link href="/projects" className="text-button">去共创平台看看</Link></p>}
      </section>
      <section className="home-section" aria-labelledby="home-tasks">
        <div className="section-row"><h2 className="section-title" id="home-tasks">分配给我的任务 <span className="section-count">{data.tasks.length} 项</span></h2><Link href="/projects" className="text-button">查看项目 <ChevronRight size={15}/></Link></div>
        {data.tasks.length ? <div className="ledger">{data.tasks.map((task) => <Link href={`/projects/${task.projectId}?view=tasks`} className="ledger-row" key={task.id}><span className="ledger-main"><strong className="ledger-title-sm">{task.title}</strong><span className="ledger-sub">{task.projectName}</span></span><ChevronRight size={16} className="ledger-arrow" aria-hidden="true"/></Link>)}</div> : <p className="empty-line">目前没有分配给你的项目任务。</p>}
      </section>
    </div>
    <aside className="home-side">
      <PersonalTodoList todos={data.personalTodos}/>
      {quiet && <nav className="dawn-links" aria-label="项目入口">
        <Link href="/projects" className="text-button">去共创平台看看 <ChevronRight size={15}/></Link>
        <Link href="/projects/past" className="text-button"><Archive size={15}/>我的项目</Link>
      </nav>}
      <section className="side-block" aria-labelledby="home-schedule">
        <div className="side-block-head"><h3 id="home-schedule">未来排期</h3><span className="section-count">{data.schedules.length} 项</span></div>
        {data.schedules.length ? <ol className="side-list">{data.schedules.map((item) => <li className="side-list-item" key={item.id}><strong>{item.displayName}</strong><span>{item.projectName}</span><time>计划开始 {item.plannedStartAt?.toLocaleString("zh-CN")}</time></li>)}</ol> : <p className="empty-line">暂无计划在未来开始的模块。</p>}
        <p className="side-note">显示计划开始时间在未来、尚未开始的项目模块。</p>
      </section>
    </aside>
  </div>;
}

function Projects({ projects }: { projects: PersistedProject[] }) { return <section className="member-project-list">{projects.map((project) => <Link href={`/projects/${project.id}`} className="member-project" key={project.id}>{project.name}</Link>)}</section>; }
