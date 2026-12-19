"use server";
import { redirect } from "next/navigation";
import { getCurrentUser } from "../../../lib/auth";
import { createIdea, IdeaError } from "../../../lib/ideas";

export async function newIdea(_previous: { error: string }, data: FormData) {
  const user = await getCurrentUser(); if (!user) redirect("/login?next=/ideas/new");
  let id: number;
  try { id = createIdea(user.id, data.get("title")); }
  catch (error) { return { error: error instanceof IdeaError ? error.message : "没能保存，请再试一次" }; }
  redirect(`/ideas/${id}`);
}
