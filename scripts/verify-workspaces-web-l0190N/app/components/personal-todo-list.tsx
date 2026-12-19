"use client";

import { useActionState, useState, useTransition } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { createTodo, removeTodo, toggleTodo, type TodoResult } from "../personal-todo-actions";
import type { listPersonalTodos } from "../../lib/personal-todos";

type Todo = ReturnType<typeof listPersonalTodos>[number];

export function PersonalTodoList({ todos }: { todos: Todo[] }) {
  const [state, action, pending] = useActionState(createTodo, {} as TodoResult);
  const [message, setMessage] = useState("");
  const [busy, startTransition] = useTransition();
  function submitMutation(form: FormData, mutate: (data: FormData) => Promise<TodoResult>) {
    startTransition(async () => { const result = await mutate(form); setMessage(result.ok ? "操作成功" : result.error || "操作失败"); });
  }
  return <section className="side-block personal-todos">
    <div className="side-block-head"><h3>个人待办清单</h3><span className="section-count">{todos.filter((todo) => !todo.completed).length} 项未完成</span></div>
    <p className="side-note side-note-top">只属于你的待办；与项目任务分开管理。</p>
    <form action={action} className="personal-todo-form"><label className="sr-only" htmlFor="personal-todo-title">新的个人待办</label><input id="personal-todo-title" name="title" required maxLength={160} placeholder="写下一件要做的事" /><button className="primary-button" disabled={pending}><Plus size={16}/>{pending ? "添加中…" : "添加待办"}</button></form>
    {state.error && <p className="todo-feedback todo-error" role="alert">{state.error}</p>}{state.ok && <p className="todo-feedback" role="status">{state.ok}</p>}{message && <p className="todo-feedback" role="status">{message}</p>}
    {todos.length ? <ul className="personal-todo-items">{todos.map((todo) => <li key={todo.id}><form action={(form) => submitMutation(form, toggleTodo)}><input type="hidden" name="id" value={todo.id}/><input type="hidden" name="completed" value={String(!todo.completed)}/><button type="submit" className={`check-button ${todo.completed ? "checked" : ""}`} aria-label={todo.completed ? "重新打开待办" : "标记完成"} disabled={busy}>{todo.completed && <Check size={13}/>}</button></form><span className={todo.completed ? "task-done" : ""}>{todo.title}</span><button className="todo-delete" type="button" aria-label={`删除：${todo.title}`} disabled={busy} onClick={() => { const form = new FormData(); form.set("id", String(todo.id)); submitMutation(form, removeTodo); }}><Trash2 size={16}/></button></li>)}</ul> : <div className="todo-empty"><Check size={17}/><span>还没有个人待办。写下第一件要做的事吧。</span></div>}
  </section>;
}
