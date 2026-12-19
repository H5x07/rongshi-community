"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { createProposal, editOwnProposalAction, proposalCommentAction, setProposalStatus } from "../actions";

type ProposalComment = { id: number; authorId: number; authorName: string; body: string; createdAt: string };
type Proposal = { id: number; authorId: number; authorName: string; title: string; body: string; status: string; createdAt: string; updatedAt?: string; comments: ProposalComment[] };
type Module = { id: number; displayName: string; runtimeStatus: string; status: string; enabled: boolean; proposals: Proposal[] };
type Result = { ok?: string; error?: string };
type ProposalContext = { projectId: number; moduleId: number; proposalId: number };

const proposalNames: Record<string, string> = { open: "待评审", accepted: "已采纳", rejected: "未采纳", archived: "已归档" };
const runtimeNames: Record<string, string> = { pending: "待开始", active: "进行中", completed: "已结束", skipped: "已跳过" };

function dateLabel(value: string) {
  return new Date(value).toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
}

function useProposalAction(action: (previous: Result, formData: FormData) => Promise<Result>) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(action, {} as Result);
  useEffect(() => { if (state.ok) router.refresh(); }, [router, state]);
  return { state, formAction, pending };
}

function Feedback({ state }: { state: Result }) {
  if (state.error) return <p className="runtime-feedback runtime-feedback-error" role="alert">{state.error}</p>;
  if (state.ok) return <p className="runtime-feedback runtime-feedback-ok" role="status">{state.ok}</p>;
  return null;
}

function HiddenContext({ projectId, moduleId, proposalId }: { projectId: number; moduleId: number; proposalId?: number }) {
  return <>
    <input type="hidden" name="projectId" value={projectId} />
    <input type="hidden" name="moduleId" value={moduleId} />
    {proposalId !== undefined && <input type="hidden" name="proposalId" value={proposalId} />}
  </>;
}

function CreateProposalForm({ projectId, moduleId }: { projectId: number; moduleId: number }) {
  const action = useProposalAction(createProposal);
  return <form action={action.formAction} className="runtime-form">
    <HiddenContext projectId={projectId} moduleId={moduleId} />
    <label>提案标题<input name="title" maxLength={160} required placeholder="简要概括你的提议" /></label>
    <label>提案内容<textarea name="body" rows={4} maxLength={5000} required placeholder="说明背景、方案和预期影响" /></label>
    <button className="primary-button" disabled={action.pending}>{action.pending ? "提交中…" : "提交提案"}</button>
    <Feedback state={action.state} />
  </form>;
}

function ProposalCommentForm(context: ProposalContext) {
  const action = useProposalAction(proposalCommentAction);
  return <form action={action.formAction} className="runtime-form">
    <HiddenContext {...context} />
    <label>参与讨论<textarea name="body" rows={2} maxLength={5000} required placeholder="留下你的意见或补充说明" /></label>
    <button className="secondary-button" disabled={action.pending}>{action.pending ? "发布中…" : "发布讨论"}</button>
    <Feedback state={action.state} />
  </form>;
}

function ProposalStatusForm({ status, ...context }: ProposalContext & { status: string }) {
  const action = useProposalAction(setProposalStatus);
  return <form action={action.formAction} className="runtime-form">
    <HiddenContext {...context} />
    <label>处理状态<select name="status" defaultValue={status}>
      {Object.entries(proposalNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    <label>处理说明<textarea name="note" rows={2} maxLength={5000} /></label>
    <button className="small-secondary-button" disabled={action.pending}>{action.pending ? "保存中…" : "保存处理结果"}</button>
    <Feedback state={action.state} />
  </form>;
}

function EditProposalForm({ proposal, projectId, moduleId }: { proposal: Proposal; projectId: number; moduleId: number }) {
  const action = useProposalAction(editOwnProposalAction);
  return <details className="notebook-disclosure">
    <summary>编辑或撤回我的提案</summary>
    <form action={action.formAction} className="runtime-form">
      <HiddenContext projectId={projectId} moduleId={moduleId} proposalId={proposal.id} />
      <label>提案标题<input name="title" defaultValue={proposal.title} maxLength={160} required /></label>
      <label>提案内容<textarea name="body" defaultValue={proposal.body} rows={4} maxLength={5000} required /></label>
      <div className="notebook-row-actions">
        <button className="secondary-button" disabled={action.pending}>{action.pending ? "处理中…" : "保存修改"}</button>
        <button className="secondary-button" name="withdraw" value="true" disabled={action.pending}>撤回提案</button>
      </div>
      <Feedback state={action.state} />
    </form>
  </details>;
}

function ProposalCard({ projectId, module, proposal, canManage, userId }: { projectId: number; module: Module; proposal: Proposal; canManage: boolean; userId: number }) {
  return <details className="proposal-card">
    <summary>
      <ChevronRight className="proposal-caret" size={13} aria-hidden="true" />
      <span className="proposal-card-title">{proposal.title}</span>
      <span className={`badge badge-state badge-state-${proposal.status === "accepted" ? "completed" : proposal.status}`}>{proposalNames[proposal.status] || proposal.status}</span>
      <span className="proposal-card-meta">{proposal.authorName} · <time dateTime={proposal.createdAt}>{dateLabel(proposal.createdAt)}</time> · {proposal.comments.length} 条讨论</span>
    </summary>
    <div className="proposal-card-body">
      <p className="proposal-body-copy">{proposal.body}</p>
      {proposal.updatedAt && proposal.updatedAt !== proposal.createdAt && <p className="muted-copy">更新于 <time dateTime={proposal.updatedAt}>{dateLabel(proposal.updatedAt)}</time></p>}
      <div className="proposal-thread">
        <h4>提案讨论 <span>{proposal.comments.length}</span></h4>
        {proposal.comments.length ? proposal.comments.map((comment) => <article className="proposal-comment" key={comment.id}>
          <div className="notebook-thread-meta"><strong>{comment.authorName}</strong><time className="notebook-timestamp" dateTime={comment.createdAt}>{dateLabel(comment.createdAt)}</time></div>
          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{comment.body}</p>
        </article>) : <p className="runtime-empty">{module.enabled ? "还没有人讨论，来说第一句。" : "暂无讨论。"}</p>}
      </div>
      {module.enabled && <ProposalCommentForm projectId={projectId} moduleId={module.id} proposalId={proposal.id} />}
      {canManage && module.enabled && <ProposalStatusForm projectId={projectId} moduleId={module.id} proposalId={proposal.id} status={proposal.status} />}
      {proposal.authorId === userId && proposal.status === "open" && module.enabled && <EditProposalForm projectId={projectId} moduleId={module.id} proposal={proposal} />}
    </div>
  </details>;
}

export default function ProposalBoard({ projectId, modules, isMember, canManage, userId }: { projectId: number; modules: Module[]; isMember: boolean; canManage: boolean; userId: number }) {
  return <div className="runtime-content">{modules.map((module) => <section key={module.id} className={`runtime-module notebook-runtime ${module.enabled ? "runtime-module-active" : ""}`}>
    <div className="runtime-module-head">
      <div className="runtime-module-mark">提</div>
      <div className="runtime-module-name"><strong>{module.displayName}</strong><span>{module.proposals.length} 条提案</span></div>
      <span className={`badge badge-state badge-state-${module.status === "archived" ? "archived" : module.runtimeStatus}`}>{module.status === "archived" ? "已归档" : runtimeNames[module.runtimeStatus] || module.runtimeStatus}</span>
    </div>
    {!module.enabled && <p className="runtime-status-note">该模块当前不可操作，历史提案与讨论仍可查看。</p>}
    <div className="runtime-content">
      {isMember && module.enabled && <CreateProposalForm projectId={projectId} moduleId={module.id} />}
      <div className="proposal-stack">
        {module.proposals.length ? [...module.proposals].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id).map((proposal) => <ProposalCard key={proposal.id} projectId={projectId} module={module} proposal={proposal} canManage={canManage} userId={userId} />) : <p className="runtime-empty">暂无提案。</p>}
      </div>
    </div>
  </section>)}</div>;
}
