import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { SESSION_COOKIE } from "../../lib/auth";
import { readNotifications } from "../../lib/project-governance";
import { runOverview } from "../../lib/workspaces/overview";
import { runWorkspace, WorkspaceError } from "../../lib/workspaces";
import Workspace from "../components/workspace";
import Board from "./board";

export default async function WorkspacesPage({ searchParams }: {
  searchParams: Promise<{ workspace?: string; playlist?: string }>;
}) {
  const { workspace, playlist } = await searchParams;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  let initial;
  try {
    initial = workspace ? runOverview(token, { action: "open", workspaceId: Number(workspace) }) : runWorkspace(token, { action: "list" });
  } catch (e) {
    if (e instanceof WorkspaceError && e.status === 401) redirect("/login?next=/workspaces");
    if (e instanceof WorkspaceError) notFound();
    throw e;
  }
  if (playlist && !initial.current?.playlists.some(p => p.id === Number(playlist))) notFound();
  return <Workspace section="workspaces" user={initial.user} notifications={readNotifications(initial.user.id)}>
    <Board initial={initial} />
  </Workspace>;
}
