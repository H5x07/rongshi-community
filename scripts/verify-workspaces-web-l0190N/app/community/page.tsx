import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { getCurrentUser } from "../../lib/auth";
import { listCommunityEntries } from "../../lib/community-content";
import { redirect } from "next/navigation";
import Workspace from "../components/workspace";
import { ModerationForm, SuggestionForm, SupportButton } from "../components/content-forms";

const statusNames: Record<string, string> = { discussion: "讨论中", planned: "计划中", in_progress: "进行中", completed: "已完成", declined: "暂不采纳" };
const statusBadges: Record<string, string> = { discussion: "discussion", planned: "planned", in_progress: "in_progress", completed: "completed", declined: "declined" };
const typeNames: Record<string, string> = { feature: "功能建议", optimization: "流程优化", bug: "问题反馈", source: "资料贡献" };
const statusOrder = ["discussion", "planned", "in_progress", "completed", "declined"];

export default async function CommunityPage({ searchParams }: { searchParams: Promise<{ status?: string | string[] }> }) {
  const user = await getCurrentUser(); if (!user) redirect("/login?next=/community");
  const entries = listCommunityEntries(user.id);
  const { status: requested } = await searchParams;
  const active = typeof requested === "string" && statusOrder.includes(requested) ? requested : "all";
  const counts = { all: entries.length, ...Object.fromEntries(statusOrder.map((key) => [key, entries.filter((entry) => entry.status === key).length])) } as Record<string, number>;
  const visible = active === "all" ? entries : entries.filter((entry) => entry.status === active);
  return <Workspace section="community" user={user}><div className="community-layout"><div className="community-main"><section className="community-compose"><div className="compose-heading"><h2 className="section-title">提交一条社区建议</h2><p>把背景、问题和希望的改进写清楚，方便大家一起讨论。</p></div><SuggestionForm/></section>
    <div className="community-list-head"><div className="section-row"><h2 className="section-title">社区建议 <span className="section-count">{counts.all} 条</span></h2></div>
      <nav className="community-status-tabs" aria-label="按状态查看建议">
        <Link href="/community" className={active === "all" ? "is-active" : ""} aria-current={active === "all" ? "page" : undefined}>全部 <span>{counts.all}</span></Link>
        {statusOrder.map((key) => <Link key={key} href={`/community?status=${key}`} className={active === key ? "is-active" : ""} aria-current={active === key ? "page" : undefined}>{statusNames[key]} <span>{counts[key] ?? 0}</span></Link>)}
      </nav>
    </div>
    {visible.length === 0 ? <div className="empty-state"><h3>{active === "all" ? "还没有建议" : `暂时没有「${statusNames[active]}」的建议`}</h3><p>{active === "all" ? "留下第一条改进想法，和社区一起推进。" : "切换到其他状态，或提交一条新的建议。"}</p></div> : <section className="improvement-list">{visible.map((entry) => <details className="improvement-item" key={entry.id}>
      <summary>
        <ChevronRight className="improvement-caret" size={14} aria-hidden="true"/>
        <span className={`badge badge-state badge-state-${statusBadges[entry.status] || "archived"}`}>{statusNames[entry.status] || entry.status}</span>
        <span className="badge badge-blue">{typeNames[entry.type]}</span>
        <span className="improvement-title">{entry.title}</span>
        <span className="improvement-meta">{entry.author} · {entry.createdAt.toLocaleDateString("zh-CN")} · 支持 {entry.supports}</span>
      </summary>
      <div className="improvement-panel">
        <p className="improvement-copy">{entry.body}</p>
        <div className="improvement-support"><SupportButton entryId={entry.id} supported={entry.supported} count={entry.supports}/></div>
        {entry.adminNote && <div className="admin-note"><strong>管理员回复</strong><p>{entry.adminNote}</p></div>}
        {user.role === "admin" && <details className="improvement-moderation"><summary>管理员处理</summary><ModerationForm entryId={entry.id} status={entry.status} note={entry.adminNote}/></details>}
      </div>
    </details>)}</section>}
  </div></div></Workspace>;
}
