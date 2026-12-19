import Workspace from "./components/workspace";
import { getCurrentUser } from "../lib/auth";
import { redirect } from "next/navigation";
import { getDashboardData } from "../lib/dashboard";
import { readNotifications } from "../lib/project-governance";

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/");
  return <Workspace section="home" user={user} dashboard={getDashboardData(user.id)} notifications={readNotifications(user.id)} />;
}
