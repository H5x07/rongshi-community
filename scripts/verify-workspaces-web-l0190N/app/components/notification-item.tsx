"use client";

import { startTransition } from "react";
import Link from "next/link";
import { notificationHref, type NotificationTarget } from "../../lib/notification-target";
import { markNotificationReadAction } from "../projects/actions";

export type NotificationItemData = NotificationTarget & {
  id: number;
  title: string;
  body: string;
  readAt: Date | null;
  createdAt: Date;
};

export function NotificationItem({ item }: { item: NotificationItemData }) {
  const readOne = () => {
    const data = new FormData();
    data.set("notificationId", String(item.id));
    startTransition(() => { void markNotificationReadAction(data); });
  };
  return <div className={`notification-item ${item.readAt ? "notification-read" : ""}`}><Link href={notificationHref(item)} className="notification-item-link" onClick={readOne}><strong>{item.title}</strong><span>{item.body}</span><small>{item.createdAt.toLocaleString("zh-CN")}</small></Link></div>;
}
