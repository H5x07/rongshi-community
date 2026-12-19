"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "../lib/auth";
import { createPersonalTodo, deletePersonalTodo, setPersonalTodoCompleted } from "../lib/personal-todos";

export type TodoResult = { ok?: string; error?: string };

async function withUser(action: (userId: number) => void): Promise<TodoResult> {
  const user = await getCurrentUser();
  if (!user) return { error: "登录状态已失效，请重新登录" };
  try { action(user.id); revalidatePath("/"); return { ok: "已保存" }; }
  catch (error) { return { error: error instanceof Error ? error.message : "操作失败，请稍后重试" }; }
}

export async function createTodo(_previous: TodoResult, data: FormData): Promise<TodoResult> {
  return withUser((userId) => { createPersonalTodo(userId, data.get("title")); });
}

export async function toggleTodo(data: FormData): Promise<TodoResult> {
  return withUser((userId) => {
    const id = Number(data.get("id"));
    const completed = data.get("completed") === "true";
    if (!Number.isSafeInteger(id) || id < 1) throw new Error("无效的待办项目");
    if (!setPersonalTodoCompleted(userId, id, completed)) throw new Error("待办不存在或无权操作");
  });
}

export async function removeTodo(data: FormData): Promise<TodoResult> {
  return withUser((userId) => {
    const id = Number(data.get("id"));
    if (!Number.isSafeInteger(id) || id < 1) throw new Error("无效的待办项目");
    if (!deletePersonalTodo(userId, id)) throw new Error("待办不存在或无权操作");
  });
}
