"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, ChevronRight } from "lucide-react";
import { markAllNotificationsReadAction } from "../projects/actions";
import { NotificationItem, type NotificationItemData } from "./notification-item";
export function NotificationPanel({ items }: { items: NotificationItemData[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const router = useRouter();
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false); };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => { document.removeEventListener("pointerdown", closeOutside); document.removeEventListener("keydown", closeOnEscape); };
  }, [open]);
  const readAll = async () => { await markAllNotificationsReadAction(); router.refresh(); };
  const unread = items.filter((item) => !item.readAt).length;
  return <div ref={root} className="notification-panel"><button className="login-button" aria-label={unread > 0 ? `通知，${unread} 条未读` : "通知"} aria-expanded={open} onClick={() => setOpen(!open)}><Bell size={15}/><span className="notification-label">通知{unread > 0 ? ` (${unread})` : ""}</span></button>{open && <div className="notification-popover"><div className="panel-heading"><strong>最新通知</strong><form action={readAll}><button className="text-button">全部已读</button></form></div>{items.length ? items.slice(0, 5).map((item) => <NotificationItem item={item} key={item.id}/>) : <p className="muted-copy">暂无通知</p>}<Link href="/notifications" className="notification-all-link" onClick={() => setOpen(false)}>所有信息 <ChevronRight size={14}/></Link></div>}</div>;
}
