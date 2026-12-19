"use client";
import { useActionState } from "react";
import { adminCreateInviteAction } from "./actions";
type State = { ok?: string; error?: string; code?: string };
export function InviteForm() { const [state, action, pending] = useActionState(async (_: State, data: FormData): Promise<State> => adminCreateInviteAction(data), {}); return <><form action={action} className="runtime-inline-form"><input name="label" placeholder="用途标签"/><select name="role" defaultValue="member"><option value="member">成员</option><option value="admin">管理员</option></select><button className="secondary-button" disabled={pending}>{pending ? "创建中…" : "创建邀请码"}</button></form>{state.error && <p className="auth-error">{state.error}</p>}{state.code && <p className="form-success" role="status">新邀请码（只显示一次）：<strong>{state.code}</strong></p>}</>; }
