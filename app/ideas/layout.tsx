import { redirect } from "next/navigation";
import "./ideas-ai.css";
import "./moon.css";
import Workspace from "../components/workspace";
import { getCurrentUser } from "../../lib/auth";
import { readNotifications } from "../../lib/project-governance";

export default async function IdeasLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/ideas");
  return <Workspace section="ideas" user={user} notifications={readNotifications(user.id)}><span hidden className="moon-route"/>{children}</Workspace>;
}
