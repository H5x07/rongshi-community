"use client";

import { useState } from "react";

export type ActivityEntry = { id: number; at: string; actor: string; system: boolean; text: string };

export default function ActivityLog({ items }: { items: ActivityEntry[] }) {
  const [filter, setFilter] = useState<"all" | "member" | "system">("all");
  const systemCount = items.filter((item) => item.system).length;
  const filters = [
    { value: "all", label: "全部", count: items.length },
    { value: "member", label: "成员操作", count: items.length - systemCount },
    { value: "system", label: "系统自动", count: systemCount },
  ] as const;
  const visibleItems = items.filter((item) => filter === "all" || (filter === "system" ? item.system : !item.system));
  return <>
    <div className="activity-filter" role="group" aria-label="筛选项目动态">
      {filters.map(({ value, label, count }) => <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label} {count}</button>)}
    </div>
    {visibleItems.length ? <ol className="detail-activity-list">{visibleItems.map(({ id, at, actor, system, text }) => <li key={id}>
      <div className="detail-activity-meta"><time>{at}</time><span className={system ? "activity-source activity-source-system" : "activity-source"}>{actor}</span></div>
      <p>{text}</p>
    </li>)}</ol> : <p className="runtime-empty">暂无变更记录</p>}
  </>;
}
