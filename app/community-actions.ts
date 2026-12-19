"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "../lib/auth";
import { createCommunityEntry, createForumComment, createForumPost, editForumComment, editForumPost, moderateCommunityEntry, moderateForumContent, toggleCommunitySupport } from "../lib/community-content";

type Result = { error?: string; ok?: string };
async function run(action: (user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>) => void, path: string): Promise<Result> {
  try {
    const user = await getCurrentUser();
    if (!user) return { error: "登录状态已失效，请重新登录" };
    action(user); revalidatePath(path); return { ok: "已保存并同步" };
  } catch (error) { return { error: error instanceof Error ? error.message : "操作失败" }; }
}
const field = (data: FormData, key: string) => data.get(key);
export async function publishPost(_prev: Result, data: FormData): Promise<Result> {
  let postId = 0;
  const result = await run((user) => { postId = createForumPost(user.id, field(data,"title"), field(data,"body"), field(data,"category"), field(data,"tags")).id; }, "/forum");
  if (!result.error && postId) redirect(`/forum/${postId}`);
  return result;
}
export async function publishComment(_prev: Result, data: FormData): Promise<Result> { return run((user) => { createForumComment(user.id, field(data,"postId"), field(data,"body"), field(data,"parentId")); }, `/forum/${String(field(data,"postId") ?? "")}`); }
export async function savePostEdit(_prev: Result, data: FormData): Promise<Result> { return run((user) => editForumPost(user.id, user.role, field(data,"postId"), field(data,"title"), field(data,"body")), `/forum/${String(field(data,"postId") ?? "")}`); }
export async function saveCommentEdit(_prev: Result, data: FormData): Promise<Result> { return run((user) => editForumComment(user.id, user.role, field(data,"commentId"), field(data,"body")), "/forum"); }
export async function moderateForum(_prev: Result, data: FormData): Promise<Result> { return run((user) => moderateForumContent(user.role, field(data,"kind"), field(data,"contentId"), field(data,"status")), "/forum"); }
export async function submitSuggestion(_prev: Result, data: FormData): Promise<Result> { return run((user) => { createCommunityEntry(user.id, field(data,"type"), field(data,"title"), field(data,"body")); }, "/community"); }
export async function supportSuggestion(_prev: Result, data: FormData): Promise<Result> { return run((user) => { toggleCommunitySupport(user.id, field(data,"entryId")); }, "/community"); }
export async function moderateSuggestion(_prev: Result, data: FormData): Promise<Result> { return run((user) => moderateCommunityEntry(user.role, field(data,"entryId"), field(data,"status"), field(data,"note")), "/community"); }
