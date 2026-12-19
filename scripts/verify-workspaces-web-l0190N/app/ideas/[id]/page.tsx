import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "../../../lib/auth";
import { readIdea, listAiCredentials } from "../../../lib/ideas";
import IdeaCanvas from "./canvas";
import { canEditIdea } from "../graph-shared";

export default async function IdeaPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/ideas");
  const result = readIdea(Number((await params).id), user.id);
  if (!result) notFound();
  return <IdeaCanvas idea={{ id: result.idea.id, title: result.idea.title, status: result.idea.status, visibility: result.idea.visibility, projectId: result.idea.projectId, fermentNote: result.idea.fermentNote, version: result.idea.lastTouchedAt.getTime() }} initial={result.graph} readOnly={!canEditIdea(result.idea, user)} hasCredential={listAiCredentials(user.id).length > 0}/>;
}
