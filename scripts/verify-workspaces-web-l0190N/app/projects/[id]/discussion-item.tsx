"use client";
import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { editProjectContentAction, projectContentAction } from "../actions";
type Result = { ok?: string; error?: string };
export default function DiscussionItem({ projectId, item, own, enabled }: { projectId: number; item: { id: number; parentId: number | null; body: string }; own: boolean; enabled: boolean }) {
  const [edit, editAction, editing] = useActionState(editProjectContentAction, {} as Result);
  const [reply, replyAction, posting] = useActionState(projectContentAction, {} as Result);
  const router = useRouter(); useEffect(() => { if (edit.ok || reply.ok) router.refresh(); }, [edit, reply, router]);
  return <div className="notebook-item-tools"><small className="notebook-item-ref">#{item.id}{item.parentId ? ` · 回复 #${item.parentId}` : ""}</small>{enabled && <details className="notebook-disclosure"><summary>回复</summary><form className="runtime-form" action={replyAction}><input type="hidden" name="projectId" value={projectId}/><input type="hidden" name="parentId" value={item.id}/><input type="hidden" name="kind" value="comment"/><textarea name="body" required maxLength={10000} rows={2}/><button className="secondary-button" disabled={posting}>发布回复</button><p role="status" className={`runtime-feedback ${reply.error ? "runtime-feedback-error" : "runtime-feedback-ok"}`}>{reply.error || reply.ok}</p></form></details>}{own && enabled && <details className="notebook-disclosure"><summary>编辑我的内容</summary><form className="runtime-form" action={editAction}><input type="hidden" name="projectId" value={projectId}/><input type="hidden" name="contentId" value={item.id}/><textarea name="body" defaultValue={item.body} required maxLength={10000} rows={3}/><button className="secondary-button" disabled={editing}>保存</button><p role="status" className={`runtime-feedback ${edit.error ? "runtime-feedback-error" : "runtime-feedback-ok"}`}>{edit.error || edit.ok}</p></form></details>}</div>;
}
