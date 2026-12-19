"use client";
import { useActionState } from "react";
import { newIdea } from "./actions";

export default function NewIdeaPage() {
  const [state, action, pending] = useActionState(newIdea, { error: "" });
  return <section className="home-section"><h2 className="section-title">新建想法</h2><p className="muted-copy">随便写，之后慢慢长。</p><form action={action} className="idea-form"><label htmlFor="idea-title">一句话念头</label><input id="idea-title" name="title" autoFocus required maxLength={200} placeholder="我想……"/>{state.error && <p role="alert">{state.error}</p>}<button className="primary-button" disabled={pending}>{pending ? "正在记下……" : "记下来"}</button></form></section>;
}
