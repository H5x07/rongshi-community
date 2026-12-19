"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";

export default function AuthForm({ mode, next = "/" }: { mode: "login" | "register"; next?: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const response = await fetch(`/api/auth/${mode}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    const result = await response.json();
    if (!response.ok) { setError(result.error || "操作失败"); setBusy(false); return; }
    router.push(next); router.refresh();
  }
  return <main className="auth-page"><section className="auth-panel"><p className="auth-brand"><span className="brand-seal brand-seal-lg" aria-hidden="true">溶</span>我爱溶蚀战队</p><h1>{mode === "login" ? "登录工作台" : "加入溶蚀战队"}</h1><p className="auth-copy">这是一个私有社区，只有持有邀请码的成员可以注册。</p><form onSubmit={submit} className="auth-form">{mode === "register" && <label>邀请码<input name="inviteCode" required autoComplete="off" placeholder="输入一次性邀请码" /></label>}<label>用户名<input name="username" required minLength={3} maxLength={24} autoComplete="username" placeholder="字母、数字或下划线" /></label><label>密码<input name="password" required minLength={8} maxLength={128} type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder="至少 8 位" /></label>{error && <p className="auth-error" role="alert">{error}</p>}<button className="primary-button auth-submit" disabled={busy}>{busy ? "处理中..." : mode === "login" ? "登录" : "创建成员账号"}</button></form><p className="auth-switch">{mode === "login" ? <>还没有账号？<Link href={`/register?next=${encodeURIComponent(next)}`}>使用邀请码注册</Link></> : <>已有账号？<Link href={`/login?next=${encodeURIComponent(next)}`}>返回登录</Link></>}</p></section></main>;
}
