import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "../../lib/auth";
import { listIdeas } from "../../lib/ideas";

function relative(date: Date) {
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  return minutes < 1 ? "刚刚" : minutes < 60 ? `${minutes} 分钟前` : minutes < 1440 ? `${Math.floor(minutes / 60)} 小时前` : `${Math.floor(minutes / 1440)} 天前`;
}
export default async function IdeasPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/ideas");
  const items = listIdeas(user.id);
  const groups = [{ label: "在写", statuses: ["seed", "growing"] }, { label: "发酵罐", statuses: ["fermenting"] }, { label: "已立项", statuses: ["promoted"] }, { label: "已归档", statuses: ["archived"] }];
  const labels = { seed: "新念头", growing: "在写", fermenting: "发酵中", promoted: "已立项", dropped: "已放弃", archived: "已归档" };
  const dropped = items.filter((i) => i.status === "dropped");
  return <><div className="section-row ideas-page-actions"><Link className="text-button" href="/ideas/ferment">看看发酵罐</Link><Link className="primary-button" href="/ideas/new">新建想法</Link></div>{groups.map((group) => {
    const rows = items.filter((i) => group.statuses.includes(i.status));
    return <section className="home-section" key={group.label}><div className="section-row"><h2 className="section-title">{group.label} <span className="section-count">{rows.length}</span></h2></div>{rows.length ? <div className="ledger">{rows.map((i) => <Link className="ledger-row" href={`/ideas/${i.id}`} key={i.id}><span className="ledger-main"><strong className="ledger-title">{i.title}</strong><span className="ledger-sub">{i.nodeCount} 个节点 · {relative(i.lastTouchedAt)}{i.ownerId !== user.id ? " · 团队只读" : ""}</span></span><span className={`status-mark status-mark-${i.status}`}>{labels[i.status]}</span></Link>)}</div> : <p className="empty-line">这里还没有想法。</p>}</section>;
  })}{dropped.length > 0 && <details><summary>已放弃 <span className="section-count">{dropped.length}</span></summary>{dropped.map((i) => <Link className="ledger-row" key={i.id} href={`/ideas/${i.id}`}><span className="ledger-main"><span className="ledger-title ledger-title-sm">{i.title}</span><span className="ledger-sub">{i.nodeCount} 个节点 · {relative(i.lastTouchedAt)}</span></span><span className="status-mark status-mark-dropped">{labels.dropped}</span></Link>)}</details>}</>;
}
