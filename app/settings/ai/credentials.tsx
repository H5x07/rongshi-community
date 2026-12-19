"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import type { listAiCredentials } from "../../../lib/ideas";

type Credential = ReturnType<typeof listAiCredentials>[number];
export default function Credentials({ initial, ready, next }: { initial: Credential[]; ready: boolean; next: string }) {
  const [items, setItems] = useState(initial), [editing, setEditing] = useState<Credential | null>(null), [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const [checks, setChecks] = useState<Record<number, string>>({});
  async function test(id: number) {
    setBusy(true); setChecks((values) => ({ ...values, [id]: "正在测试……" }));
    try {
      const response = await fetch("/settings/ai/data", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "test", id }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "测试失败");
      setItems(data.items);
      setChecks((values) => ({ ...values, [id]: `${data.test.status ? `HTTP ${data.test.status} · ` : ""}${data.test.message}` }));
    } catch (error) { setChecks((values) => ({ ...values, [id]: error instanceof Error ? error.message : "上游故障或端点不可达" })); }
    finally { setBusy(false); }
  }
  async function send(body: object) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/settings/ai/data", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "没能保存，请再试一次");
      setItems(data.items); setMessage("已保存"); return true;
    } catch (error) { setMessage(error instanceof Error ? error.message : "网络未连接，请再试一次"); return false; }
    finally { setBusy(false); }
  }
  return <><p className="muted-copy">只保存你自己的配置。Key 加密存储，不会在页面显示。</p><form ref={form} key={editing?.id ?? "new"} className="idea-form" onSubmit={async (event) => {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    if (await send({ action: "save", ...(editing ? { id: editing.id } : {}), label: data.get("label"), baseUrl: data.get("baseUrl"), model: data.get("model"), key: data.get("key") })) { setEditing(null); form.current?.reset(); }
  }}><h3>{editing ? "编辑配置" : "添加配置"}</h3><label>名称<input name="label" defaultValue={editing?.label ?? "默认"} required maxLength={80}/></label><label>端点地址<input name="baseUrl" type="url" defaultValue={editing?.baseUrl ?? ""} required maxLength={2000} placeholder="https://…/v1"/></label><label>模型 id<input name="model" defaultValue={editing?.model ?? ""} required maxLength={200}/></label><label>API Key<input name="key" type="password" autoComplete="new-password" required={!editing} maxLength={4000} placeholder={editing ? "留空不修改" : "填写 API Key"}/></label><div className="section-row"><button className="primary-button" disabled={!ready || busy}>{busy ? "正在保存……" : "保存配置"}</button>{editing && <button type="button" className="secondary-button" onClick={() => setEditing(null)}>取消编辑</button>}</div></form><p role="status" aria-live="polite">{message}</p><section className="home-section"><h3 className="section-title">已保存</h3>{items.length ? <div className="ledger">{items.map((item) => <div className="ledger-row" key={item.id}><span className="ledger-main"><strong>{item.label}{item.isDefault ? " · 默认" : ""}</strong><span className="ledger-sub">{item.model} · sk-…{item.keyHint} · {item.lastCheckedAt ? item.lastCheckOk ? "上次测试通过" : "上次测试失败" : "尚未测试"}</span>{checks[item.id] && <span role="status" className="ledger-sub">{checks[item.id]}</span>}</span><div className="idea-actions"><button className="text-button" disabled={busy} onClick={() => { setEditing(item); form.current?.scrollIntoView({ block: "center" }); }}>编辑</button><button className="secondary-button" disabled={busy || !ready} onClick={() => void test(item.id)}>测试连接</button><button className="text-button" disabled={busy || item.isDefault} onClick={() => void send({ action: "default", id: item.id })}>设为默认</button><button className="text-button" disabled={busy} onClick={() => { if (window.confirm(`删除「${item.label}」？`)) void send({ action: "delete", id: item.id }); }}>删除</button></div></div>)}</div> : <p className="empty-line">还没有配置，想法可以照常写。</p>}</section><Link className="text-button" href={next}>回到想法</Link></>;
}
