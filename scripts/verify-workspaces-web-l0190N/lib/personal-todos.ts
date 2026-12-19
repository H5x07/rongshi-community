import { and, desc, eq } from "drizzle-orm";
import { db } from "./db";
import { personalTodos } from "./db/schema";

export const PERSONAL_TODO_TITLE_MAX = 160;

export function validatePersonalTodoTitle(value: unknown): string {
  if (typeof value !== "string") throw new Error("请输入待办内容");
  const title = value.trim();
  if (!title) throw new Error("待办内容不能为空");
  if (title.length > PERSONAL_TODO_TITLE_MAX) throw new Error(`待办内容不能超过 ${PERSONAL_TODO_TITLE_MAX} 个字符`);
  return title;
}

export function listPersonalTodos(userId: number) {
  return db.select().from(personalTodos).where(eq(personalTodos.userId, userId)).orderBy(desc(personalTodos.createdAt)).all();
}

export function createPersonalTodo(userId: number, value: unknown) {
  const title = validatePersonalTodoTitle(value);
  const now = new Date();
  return db.insert(personalTodos).values({ userId, title, completed: false, createdAt: now, updatedAt: now }).returning().get();
}

export function setPersonalTodoCompleted(userId: number, id: number, completed: boolean) {
  return db.update(personalTodos).set({ completed, updatedAt: new Date() }).where(and(eq(personalTodos.id, id), eq(personalTodos.userId, userId))).returning().get();
}

export function deletePersonalTodo(userId: number, id: number) {
  return db.delete(personalTodos).where(and(eq(personalTodos.id, id), eq(personalTodos.userId, userId))).returning().get();
}
