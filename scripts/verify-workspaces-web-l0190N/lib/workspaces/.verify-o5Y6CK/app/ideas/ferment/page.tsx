import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "../../../lib/auth";
import { listFermentingIdeas } from "../../../lib/ideas";
import { fermentLayout } from "./placement";

export default async function FermentPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/ideas/ferment");
  const items = listFermentingIdeas(user.id), now = Date.now();
  const old = items.filter((i) => now - i.lastTouchedAt.getTime() > 30 * 86400000).length;
  const { width, height, earliest, placed } = fermentLayout(items, now);
  return <section className="home-section"><div className="section-row"><h2 className="section-title">发酵罐</h2><Link className="text-button" href="/ideas">回到想法</Link></div><p className="muted-copy">{old ? `有 ${old} 颗超过 30 天没动，建议放弃或降低优先级。` : "不急着做，等条件成熟再捞起来。"}</p>{!items.length ? <p className="empty-line">发酵罐还是空的。</p> : <div className="idea-ferment-scroll" tabIndex={0} role="region" aria-label="发酵罐图，窄屏可横向滚动"><svg className="idea-ferment" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="发酵罐：横轴为创建时间，纵轴为熟度，圆点大小为节点数"><path d={`M70 25V${height - 70}H${width - 20}`} fill="none" stroke="var(--edge-line)"/><text x="12" y="24">熟度</text><text x={width - 160} y={height - 30}>创建时间 →</text><text x="70" y={height - 45}>{new Date(earliest).toLocaleDateString("zh-CN")}</text><text x="70" y={height - 20}>圆点大小：节点数 · 引导线端点为原始时间/熟度</text>{items.map((i) => {
    const days = (now - i.lastTouchedAt.getTime()) / 86400000;
    const { x, y, r, anchorX, anchorY } = placed.find((p) => p.id === i.id)!;
    return <a href={`/ideas/${i.id}`} key={i.id} aria-label={`${i.title}，${i.nodeCount} 个节点`}><title>{`${i.title} · ${i.nodeCount} 个节点 · ${i.fermentNote || "还想再想想"}`}</title><path d={`M${anchorX},${anchorY}L${x},${y}`} stroke="var(--line-strong)" fill="none"/><circle cx={anchorX} cy={anchorY} r="2" fill="var(--ink)"/><circle data-ferment-bubble cx={x} cy={y} r={r} fill={days > 30 ? "var(--muted)" : days > 7 ? "var(--slate)" : "var(--ochre)"}/><text data-ferment-title x={x} y={y + r + 18} textAnchor="middle">{Array.from(i.title).slice(0, 14).join("")}</text></a>;
  })}</svg></div>}</section>;
}
