import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "../../lib/auth";
import { readNotifications } from "../../lib/project-governance";
import { markAllNotificationsReadAction } from "../projects/actions";
import { NotificationItem } from "../components/notification-item";

export default async function NotificationsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/notifications");
  const items = readNotifications(user.id, null);
  return <main className="notifications-page"><header className="notifications-header"><Link href="/" className="back-link">返回工作台</Link><h1>所有通知</h1><form action={markAllNotificationsReadAction}><button className="secondary-button">全部已读</button></form></header><section className="panel notifications-list">{items.length ? items.map((item) => <NotificationItem item={item} key={item.id}/>) : <p className="muted-copy">暂无通知</p>}</section></main>;
}
