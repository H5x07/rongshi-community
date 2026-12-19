import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { SESSION_COOKIE } from "../../../../lib/auth";
import { runWorkspace, WorkspaceError } from "../../../../lib/workspaces";
import { workbenchDocument } from "../../../../lib/workspaces/workbench";
import Preview from "./preview";

export default async function Workbench({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ playlist?: string }> }) {
  const { id } = await params;
  if (!/^[1-9]\d*$/.test(id)) notFound();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  let room, owner;
  try {
    const state = runWorkspace(token, { action: "open", workspaceId: Number(id) });
    room = state.current!;
    owner = state.user.id === room.ownerId;
  } catch (error) {
    if (!(error instanceof WorkspaceError)) throw error;
    if (error.status === 401) redirect(`/login?next=/workspaces/${id}/workbench`);
    notFound();
  }
  const template = await readFile(join(process.cwd(), "lib/workspaces/workbench.html"), "utf8");
  const selected = Number((await searchParams).playlist);
  const active = room.playlists.find(p => p.id === selected)?.id ?? room.playlists[0]?.id;
  return <Preview active={active} html={workbenchDocument(template, room, active)} initial={room} owner={owner} />;
}
