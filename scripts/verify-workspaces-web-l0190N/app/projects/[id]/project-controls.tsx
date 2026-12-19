"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import DiscussionItem from "./discussion-item";
import { deleteProjectAction, inviteMemberAction, lifecycleAction, moduleLifecycleAction, projectContentAction, projectMemberAction, projectRoleAction, transferOwnershipAction, editProjectAction } from "../actions";

type Result = { ok?: string; error?: string };
function Feedback({ state }: { state: Result }) { return state.error ? <p className="runtime-feedback runtime-feedback-error" role="alert">{state.error}</p> : state.ok ? <p className="runtime-feedback runtime-feedback-ok" role="status">{state.ok}</p> : null; }
function useRefreshOnSuccess(state: Result) { const router = useRouter(); useEffect(() => { if (state.ok) router.refresh(); }, [router, state]); }
function ConfirmButton({ children, className = "secondary-button" }: { children: React.ReactNode; className?: string }) { return <button className={className} type="submit" onClick={(event) => { if (!window.confirm("确认执行此项目操作吗？")) event.preventDefault(); }}>{children}</button>; }
export function WorkflowManagementLink() {
  return <a className="secondary-button" href="#project-workflow" onClick={() => { const editor = document.getElementById("project-workflow"); if (editor instanceof HTMLDetailsElement) editor.open = true; }}>流程管理</a>;
}

function LifecycleForm({ projectId, status, label }: { projectId: number; status: string; label: string }) {
  const [state, action, pending] = useActionState(async (_: Result, data: FormData) => lifecycleAction(data), {} as Result);
  useRefreshOnSuccess(state);
  return <form action={action}><input type="hidden" name="projectId" value={projectId}/><input type="hidden" name="status" value={status}/><ConfirmButton>{pending ? "处理中…" : label}</ConfirmButton><Feedback state={state}/></form>;
}
function ModuleForm({ projectId, moduleId, status, label }: { projectId: number; moduleId: number; status: string; label: string }) {
  const [state, action, pending] = useActionState(async (_: Result, data: FormData) => moduleLifecycleAction(data), {} as Result);
  useRefreshOnSuccess(state);
  return <form action={action}><input type="hidden" name="projectId" value={projectId}/><input type="hidden" name="moduleId" value={moduleId}/><input type="hidden" name="status" value={status}/><ConfirmButton className="small-secondary-button">{pending ? "处理中…" : label}</ConfirmButton><Feedback state={state}/></form>;
}
export function EditProjectForm({ projectId, name, detail }: { projectId: number; name: string; detail: string }) {
  const [state, action, pending] = useActionState(async (_: Result, data: FormData) => editProjectAction(data), {} as Result);
  useRefreshOnSuccess(state);
  return <details className="project-edit"><summary className="secondary-button">编辑项目</summary><form action={action} className="runtime-inline-form"><input type="hidden" name="projectId" value={projectId}/><label>项目名称<input name="name" defaultValue={name} required maxLength={120}/></label><label>项目简介<textarea name="detail" defaultValue={detail} required maxLength={500} rows={3}/></label><button className="secondary-button" disabled={pending}>{pending ? "保存中…" : "保存修改"}</button><Feedback state={state}/></form></details>;
}

export function ProjectLifecycleControls({ projectId, current, archived }: { projectId: number; current: string; archived: boolean }) {
  const options: Record<string, [string, string][]> = { draft: [["recruiting", "开放招募"], ["active", "开始"], ["archived", "归档"]], recruiting: [["active", "开始"], ["paused", "暂停"], ["completed", "完成"], ["archived", "归档"]], active: [["paused", "暂停"], ["completed", "完成"], ["archived", "归档"]], paused: [["active", "恢复"], ["completed", "完成"], ["archived", "归档"]], completed: [["active", "重新开放"], ["archived", "归档"]], archived: [["active", "重新开放"]] };
  return <div className="detail-actions">{!archived && (options[current] || []).map(([status, label]) => <LifecycleForm key={status} projectId={projectId} status={status} label={label}/>)}{archived && <LifecycleForm projectId={projectId} status="active" label="重新开放"/>}</div>;
}
export function ProjectDeleteControl({ projectId }: { projectId: number }) {
  const [state, action, pending] = useActionState(async (_: Result, data: FormData) => deleteProjectAction(data), {} as Result);
  const router = useRouter();
  useEffect(() => { if (state.ok) router.push("/projects"); }, [router, state]);
  return <form action={action}><input type="hidden" name="projectId" value={projectId}/><button className="small-secondary-button" disabled={pending} onClick={(event) => { if (!window.confirm("删除后项目将从所有项目看板消失，但历史数据仍保留在数据库中。确认删除？")) event.preventDefault(); }}>{pending ? "删除中…" : "删除项目"}</button><Feedback state={state}/></form>;
}

export function ModuleLifecycleControls({ projectId, moduleId, current, archived }: { projectId: number; moduleId: number; current: string; archived: boolean }) {
  if (archived) return null;
  const options: Record<string, [string, string][]> = { pending: [["active", "开始"], ["skipped", "跳过"]], active: [["pending", "暂停"], ["completed", "完成"], ["skipped", "跳过"]], completed: [["active", "重新开放"]], skipped: [["active", "重新开放"]] };
  return <div className="runtime-inline-actions">{(options[current] || []).map(([status, label]) => <ModuleForm key={status} projectId={projectId} moduleId={moduleId} status={status} label={label}/>)}</div>;
}

function MemberAction({ projectId, memberId, actionName, role, label, confirm }: { projectId: number; memberId: number; actionName: string; role?: string; label: string; confirm?: boolean }) {
  const [state, action, pending] = useActionState(async (_: Result, data: FormData) => projectMemberAction(data), {} as Result);
  useRefreshOnSuccess(state);
  return <form action={action}><input type="hidden" name="projectId" value={projectId}/><input type="hidden" name="memberId" value={memberId}/><input type="hidden" name="action" value={actionName}/>{role && <input type="hidden" name="role" value={role}/>}<button className="small-secondary-button" disabled={pending} onClick={(event) => { if (confirm && !window.confirm("确认移除该成员吗？")) event.preventDefault(); }}>{pending ? "处理中…" : label}</button><Feedback state={state}/></form>;
}

export function MemberPanel({ projectId, members, currentUserId, canManage, archived }: { projectId: number; members: { userId: number; username: string; displayName: string | null; role: string }[]; currentUserId: number; canManage: boolean; archived: boolean }) {
  const [inviteState, invite, pending] = useActionState(async (_: Result, data: FormData) => inviteMemberAction(data), {} as Result);
  useRefreshOnSuccess(inviteState);
  const [transferState, transfer, transferPending] = useActionState(async (_: Result, data: FormData) => transferOwnershipAction(data), {} as Result);
  useRefreshOnSuccess(transferState);
  const [roleState, roleAction, rolePending] = useActionState(async (_: Result, data: FormData) => projectRoleAction(data), {} as Result);
  useRefreshOnSuccess(roleState);
  const currentOwner = members.find((member) => member.userId === currentUserId && member.role === "owner");
   return <section className="panel member-panel notebook-members"><div className="panel-heading"><div><h2>项目成员</h2><p className="muted-copy">成员身份和角色由服务端事务维护。</p></div><span className="result-count">{members.length} 人</span></div>
    {canManage && !archived && <form action={invite} className="runtime-inline-form"><input type="hidden" name="projectId" value={projectId}/><label>邀请站内用户<input name="username" required maxLength={80} placeholder="用户名"/></label><button className="secondary-button" disabled={pending}>{pending ? "邀请中…" : "邀请加入"}</button><Feedback state={inviteState}/></form>}
     <div className="member-list">{members.length ? members.map((member) => <div className="member-row-detail" key={member.userId}><div className="notebook-member-identity"><span className="notebook-member-avatar" aria-hidden="true">{(member.displayName || member.username).slice(0, 1)}</span><span className="notebook-member-name"><strong>{member.displayName || member.username}</strong><small>@{member.username}</small></span><span className={`badge notebook-role notebook-role-${member.role}`}>{member.role === "owner" ? "项目发起者" : member.role === "project_admin" ? "项目管理员" : "项目成员"}</span></div>{canManage && !archived && member.role !== "owner" && <div className="member-actions notebook-row-actions">{currentOwner && <form action={roleAction}><input type="hidden" name="projectId" value={projectId}/><input type="hidden" name="memberId" value={member.userId}/><input type="hidden" name="role" value={member.role === "project_admin" ? "member" : "project_admin"}/><button className="small-secondary-button" disabled={rolePending}>{rolePending ? "处理中…" : member.role === "project_admin" ? "撤销管理员" : "任命管理员"}</button></form>}<MemberAction projectId={projectId} memberId={member.userId} actionName="remove" label="移除" confirm/></div>}</div>) : <p className="runtime-empty">暂无活跃成员。</p>}{roleState.error && <Feedback state={roleState}/>}</div>
     {currentOwner && !archived && members.length > 1 && <form action={transfer} className="runtime-inline-form ownership-form"><input type="hidden" name="projectId" value={projectId}/><label>转移项目所有权<select name="memberId" defaultValue=""><option value="" disabled>选择新所有者</option>{members.filter((member) => member.userId !== currentUserId).map((member) => <option value={member.userId} key={member.userId}>{member.displayName || member.username}</option>)}</select></label><button className="secondary-button" disabled={transferPending}>{transferPending ? "转移中…" : "转移所有权"}</button><Feedback state={transferState}/></form>}
    {!currentOwner && members.some((member) => member.userId === currentUserId) && !archived && <MemberAction projectId={projectId} memberId={currentUserId} actionName="leave" label="退出项目" confirm/>}
  </section>;
}

type Content = { id: number; parentId: number | null; authorId: number; kind: string; body: string; createdAt: Date; author: string };
export function ProjectDiscussion({ projectId, content, canManage, canPost, archived, userId }: { projectId: number; content: Content[]; canManage: boolean; canPost: boolean; archived: boolean; userId: number }) {
  const [state, action, pending] = useActionState(projectContentAction, {} as Result); useRefreshOnSuccess(state);
  return <section className="panel project-discussion notebook-discussion" id="project-discussion"><h2>公告与项目讨论</h2>{canPost && !archived && <form action={action} className="runtime-form"><input type="hidden" name="projectId" value={projectId}/><select name="kind" defaultValue="comment"><option value="comment">发表评论</option>{canManage && <option value="announcement">发布公告</option>}</select><textarea name="body" required maxLength={10000} rows={3}/><button className="primary-button" disabled={pending}>发布内容</button><Feedback state={state}/></form>}<div className="content-timeline">{content.map((item) => <article key={item.id} className={item.kind === "announcement" ? "content-announcement" : ""}><div className="content-meta"><strong>{item.author}</strong><span className={`badge notebook-content-kind ${item.kind === "announcement" ? "badge-orange" : "badge-gray"}`}>{item.kind === "announcement" ? "公告" : "讨论"}</span><time className="notebook-timestamp" dateTime={item.createdAt.toISOString()}>{item.createdAt.toLocaleString("zh-CN")}</time></div><p>{item.body}</p><DiscussionItem projectId={projectId} item={item} own={item.authorId === userId} enabled={canPost && !archived}/></article>)}</div></section>;
}
