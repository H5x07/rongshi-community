"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { InteractionTask } from "../../../lib/projects";
import TaskRecordControls from "./task-record-controls";
import {
  assignRoleSlot,
  claimRoleSlot,
  castVote,
  closeVote,
  createProposal,
  createRoleSlot,
  createTask,
  reviewApplication,
  saveVoteConfiguration,
  setProposalStatus,
  submitApplication,
  taskAction,
  taskUpdateAction,
  taskCommentAction,
} from "../actions";

type RuntimeResult = { ok?: string; error?: string };
type Module = { id: number; projectId: number; moduleType: string; displayName: string; status: string; runtimeStatus: string; config: Record<string, unknown>; plannedEndAt: string | null; runtimeData?: RuntimeData };
type Member = { id: number; name: string; role: string };
type RuntimeData = {
  myApplication: { status: string; message: string } | null;
  applications: { id: number; applicantId: number; applicantName: string; message: string; answers: string; status: string; createdAt: string }[];
  proposals: { id: number; authorId: number; authorName: string; title: string; body: string; status: string; createdAt: string }[];
  vote: { question: string; options: string[]; deadline: string | null; anonymous: boolean; total: number; results: { option: string; count: number }[]; myOption: string | null; configured: boolean } | null;
  slots: { id: number; name: string; group: string; description: string; memberId: number | null; memberName: string | null }[];
  tasks: InteractionTask[];
};

const emptyData: RuntimeData = { myApplication: null, applications: [], proposals: [], vote: null, slots: [], tasks: [] };
const typeNames: Record<string, string> = { recruitment: "成员招募", proposal: "项目提案", vote: "项目投票", assignment: "角色分工", task: "任务协作" };
const runtimeNames: Record<string, string> = { pending: "待开始", active: "进行中", completed: "已结束", skipped: "已跳过" };
const applicationNames: Record<string, string> = { pending: "待审核", approved: "已通过", rejected: "未通过", withdrawn: "已撤回" };
const proposalNames: Record<string, string> = { open: "待评审", accepted: "已采纳", rejected: "未采纳", archived: "已归档" };
const taskNames: Record<string, string> = { todo: "待处理", in_progress: "进行中", done: "已完成" };

function useRuntimeAction(action: (previous: RuntimeResult, formData: FormData) => Promise<RuntimeResult>) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(action, {} as RuntimeResult);
  useEffect(() => { if (state.ok) router.refresh(); }, [router, state]);
  return { state, formAction, pending };
}

function Feedback({ state }: { state: RuntimeResult }) {
  if (state.error) return <p className="runtime-feedback runtime-feedback-error" role="alert">{state.error}</p>;
  if (state.ok) return <p className="runtime-feedback runtime-feedback-ok" role="status">{state.ok}</p>;
  return null;
}

function HiddenContext({ projectId, moduleId }: { projectId: number; moduleId: number }) {
  return <><input type="hidden" name="projectId" value={projectId} /><input type="hidden" name="moduleId" value={moduleId} /></>;
}

function dateLabel(value: string | null) {
  if (!value) return "未设截止时间";
  return new Date(value).toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
}

function ModuleRuntime({ projectId, module, data, isMember, canManage, members, userId, projectActive }: {
  projectId: number; module: Module; data?: RuntimeData; isMember: boolean; canManage: boolean; members: Member[]; userId: number; projectActive: boolean;
}) {
  const runtime = data ?? emptyData;
  const enabled = projectActive && module.status === "active" && module.runtimeStatus === "active";
  const configurable = projectActive && module.status === "active" && module.runtimeStatus !== "completed" && module.runtimeStatus !== "skipped";
  const config = module.config;
  let section: React.ReactNode;

  if (module.moduleType === "recruitment") {
    section = <RecruitmentRuntime projectId={projectId} module={module} data={runtime} isMember={isMember} canManage={canManage} enabled={enabled && userId > 0} />;
  } else if (module.moduleType === "proposal") {
    section = <ProposalRuntime projectId={projectId} module={module} data={runtime} isMember={isMember} canManage={canManage} enabled={enabled} />;
  } else if (module.moduleType === "vote") {
    section = <VoteRuntime projectId={projectId} module={module} vote={runtime.vote} isMember={isMember} canManage={canManage} enabled={enabled} configurable={configurable} />;
  } else if (module.moduleType === "assignment") {
    section = <AssignmentRuntime projectId={projectId} module={module} slots={runtime.slots} members={members} isMember={isMember} canManage={canManage} configurable={configurable} />;
  } else if (module.moduleType === "task") {
    section = <TaskRuntime projectId={projectId} module={module} tasks={runtime.tasks} members={members} isMember={isMember} canManage={canManage} userId={userId} enabled={enabled} />;
  }

  return <section className={`runtime-module notebook-runtime ${enabled ? "runtime-module-active" : ""}`}>
    <div className="runtime-module-head"><div className="runtime-module-mark">{(typeNames[module.moduleType] || module.moduleType).slice(0, 1)}</div><div className="runtime-module-name"><strong>{module.displayName}</strong><span>{typeNames[module.moduleType] || "协作模块"}</span></div><span className={`badge badge-state badge-state-${module.runtimeStatus}`}>{runtimeNames[module.runtimeStatus] || "待开始"}</span></div>
    {!enabled && <p className="runtime-status-note">{module.runtimeStatus === "pending" ? "模块开始后开放成员操作。" : module.runtimeStatus === "completed" ? "该模块已结束，历史记录仍可查看。" : module.runtimeStatus === "skipped" ? "该模块已跳过。" : "该模块当前不可操作。"}</p>}
    {section}
  </section>;
}

function RecruitmentRuntime({ projectId, module, data, isMember, canManage, enabled }: { projectId: number; module: Module; data: RuntimeData; isMember: boolean; canManage: boolean; enabled: boolean }) {
  const apply = useRuntimeAction(submitApplication);
  return <div className="runtime-content">
    <p className="runtime-config-summary">{Number(module.config.capacity) > 0 ? `名额上限 ${module.config.capacity} 人` : "名额不限"} · {module.config.approval === "open" ? "申请后自动加入" : "提交后由项目管理者审核"}</p>
    {isMember ? <p className="runtime-notice">你已是项目成员{data.myApplication ? ` · 申请状态：${applicationNames[data.myApplication.status] || data.myApplication.status}` : ""}</p> : data.myApplication && data.myApplication.status !== "rejected" ? <p className="runtime-notice">你的申请：<strong>{applicationNames[data.myApplication.status] || data.myApplication.status}</strong>{data.myApplication.message ? ` · ${data.myApplication.message}` : ""}</p> : enabled ? <form action={apply.formAction} className="runtime-form"><HiddenContext projectId={projectId} moduleId={module.id} /><label>申请说明<textarea name="message" rows={3} maxLength={2000} placeholder="介绍你希望参与的方向或经验" /></label><label>补充回答（可选）<textarea name="answers" rows={2} maxLength={4000} placeholder="申请问题的回答" /></label><button className="primary-button" disabled={apply.pending}>{apply.pending ? "提交中…" : "提交加入申请"}</button><Feedback state={apply.state} /></form> : <p className="runtime-empty">模块开始后可提交申请。</p>}
    {canManage && <div className="runtime-subsection"><h4>申请列表 <span>{data.applications.length}</span></h4>{data.applications.length === 0 ? <p className="runtime-empty">暂无申请。</p> : <div className="runtime-list">{data.applications.map((application) => <article className="runtime-list-item notebook-application-row" key={application.id}><div className="runtime-list-main"><div className="runtime-item-title"><strong>{application.applicantName}</strong><span className={`badge notebook-status notebook-status-${application.status}`}>{applicationNames[application.status] || application.status}</span></div><time className="notebook-timestamp" dateTime={application.createdAt}>{dateLabel(application.createdAt)}</time><p>{application.message || "未填写申请说明"}</p>{application.answers && <small>补充回答：{application.answers}</small>}</div>{enabled && application.status === "pending" && <div className="runtime-inline-actions notebook-row-actions"><ApplicationDecision projectId={projectId} moduleId={module.id} applicationId={application.id} decision="approved" label="通过" /><ApplicationDecision projectId={projectId} moduleId={module.id} applicationId={application.id} decision="rejected" label="拒绝" /></div>}</article>)}</div>}</div>}
  </div>;
}

function ApplicationDecision({ projectId, moduleId, applicationId, decision, label }: { projectId: number; moduleId: number; applicationId: number; decision: string; label: string }) {
  const action = useRuntimeAction(reviewApplication);
  return <form action={action.formAction}><input type="hidden" name="projectId" value={projectId} /><input type="hidden" name="moduleId" value={moduleId} /><input type="hidden" name="applicationId" value={applicationId} /><input type="hidden" name="decision" value={decision} /><button className={decision === "approved" ? "small-primary-button" : "small-secondary-button"} disabled={action.pending}>{action.pending ? "处理中…" : label}</button><Feedback state={action.state} /></form>;
}

function ProposalRuntime({ projectId, module, data, isMember, canManage, enabled }: { projectId: number; module: Module; data: RuntimeData; isMember: boolean; canManage: boolean; enabled: boolean }) {
  const create = useRuntimeAction(createProposal);
  return <div className="runtime-content">
    {isMember && enabled && <form action={create.formAction} className="runtime-form"><HiddenContext projectId={projectId} moduleId={module.id} /><label>提案标题<input name="title" maxLength={160} required placeholder="简要概括你的提议" /></label><label>提案内容<textarea name="body" rows={4} maxLength={5000} required placeholder="说明背景、方案和预期影响" /></label><button className="primary-button" disabled={create.pending}>{create.pending ? "提交中…" : "提交提案"}</button><Feedback state={create.state} /></form>}
    {!isMember && !canManage && <p className="runtime-empty">加入项目后可查看和提交提案。</p>}
    <div className="runtime-subsection"><h4>提案记录 <span>{data.proposals.length}</span></h4>{data.proposals.length === 0 ? <p className="runtime-empty">{isMember || canManage ? "暂无提案。" : "暂无可展示的提案。"}</p> : <div className="runtime-list">{data.proposals.map((proposal) => <article className="runtime-list-item runtime-proposal" key={proposal.id}><div className="runtime-list-main"><div className="runtime-item-title"><strong>{proposal.title}</strong><span className="badge badge-gray">{proposalNames[proposal.status] || proposal.status}</span></div><small>{proposal.authorName} · {dateLabel(proposal.createdAt)}</small><p>{proposal.body}</p></div>{canManage && <ProposalStatus projectId={projectId} moduleId={module.id} proposalId={proposal.id} status={proposal.status} disabled={!enabled} />}</article>)}</div>}</div>
  </div>;
}

function ProposalStatus({ projectId, moduleId, proposalId, status, disabled }: { projectId: number; moduleId: number; proposalId: number; status: string; disabled: boolean }) {
  const action = useRuntimeAction(setProposalStatus);
  return <form action={action.formAction} className="runtime-form"><HiddenContext projectId={projectId} moduleId={moduleId}/><input type="hidden" name="proposalId" value={proposalId}/><label>处理状态<select name="status" defaultValue={status} disabled={disabled}><option value="open">待评审</option><option value="accepted">已采纳</option><option value="rejected">未采纳</option><option value="archived">已归档</option></select></label><label>处理说明<textarea name="note" maxLength={5000} rows={2} disabled={disabled}/></label><button className="small-secondary-button" disabled={disabled || action.pending}>{action.pending ? "保存中…" : "保存处理结果"}</button><Feedback state={action.state}/></form>;
}

function VoteRuntime({ projectId, module, vote, isMember, canManage, enabled, configurable }: { projectId: number; module: Module; vote: RuntimeData["vote"]; isMember: boolean; canManage: boolean; enabled: boolean; configurable: boolean }) {
  const configure = useRuntimeAction(saveVoteConfiguration);
  const cast = useRuntimeAction(castVote);
  const close = useRuntimeAction(closeVote);
  const optionsValue = vote?.options.join("\n") || (Array.isArray(module.config.options) ? module.config.options.join("\n") : String(module.config.options || ""));
  const deadlineValue = vote?.deadline?.slice(0, 10) || String(module.config.deadline || "");
  const expired = Boolean(vote?.deadline && new Date(vote.deadline).getTime() <= Date.now());
  const closed = !enabled || Boolean(module.config.closedAt) || Boolean(module.config.settlement) || expired;
  const settlement = module.config.settlement as { winners: string[]; total: number } | undefined;
  const setup = canManage && <details className="runtime-setup runtime-fold" open={!vote?.configured}><summary>投票设置</summary><form action={configure.formAction} className="runtime-form"><HiddenContext projectId={projectId} moduleId={module.id} /><label>投票问题<input name="question" maxLength={240} required disabled={!configurable} defaultValue={vote?.question || String(module.config.question || "")} /></label><label>投票选项（每项一个输入框）<DynamicOptionInputs name="options" initial={vote?.options || (Array.isArray(module.config.options) ? module.config.options as string[] : String(module.config.options || "").split(/\r?\n/).filter(Boolean))} disabled={!configurable} /></label><label>截止日期（UTC 当日结束）<input name="deadline" type="date" disabled={!configurable} defaultValue={deadlineValue} /></label><div className="runtime-config-grid"><label>结算形式<select name="settlementMode" disabled={!configurable} defaultValue={String(module.config.settlementMode || "threshold")}><option value="threshold">按通过规则结算</option><option value="best">选择票数最高的意见</option></select></label><label>通过规则<select name="passRule" disabled={!configurable} defaultValue={String(module.config.passRule || "majority")}><option value="majority">过半数</option><option value="twoThirds">三分之二</option><option value="threshold">自定义百分比</option></select></label><label>自定义阈值（%）<input name="passThreshold" type="number" min={1} max={100} disabled={!configurable} defaultValue={Number(module.config.passThreshold) || 50} /></label></div><label className="runtime-check"><input type="checkbox" name="anonymous" value="true" disabled={!configurable} defaultChecked={vote?.anonymous ?? module.config.anonymous === true} />匿名投票（仅显示汇总结果）</label><button className="secondary-button" disabled={!configurable || configure.pending}>{configure.pending ? "保存中…" : configurable ? "保存投票设置" : "模块关闭，不能修改设置"}</button><Feedback state={configure.state} /></form></details>;
  return <div className="runtime-content">
    {!vote?.configured ? <p className="runtime-empty">{canManage ? "填写并保存投票问题与选项后，成员即可参与。" : "投票尚未配置。"}</p> : <details className="vote-board">
      <summary>
        <span className="vote-board-question">{vote.question}</span>
        <span className="vote-board-meta">{vote.anonymous ? "匿名" : "实名"} · {vote.total} 票{closed ? " · 投票已结束" : ""}{vote.deadline ? ` · 截止 ${dateLabel(vote.deadline)}` : ""}{isMember && !vote.myOption && !closed ? " · 你还未投票" : ""}</span>
      </summary>
      <div className="vote-board-body">
      {isMember && vote.myOption && <p className="runtime-notice">你的选择已记录：<strong>{vote.myOption}</strong></p>}
      {isMember && !vote.myOption && !closed && <form action={cast.formAction} className="runtime-vote-form"><HiddenContext projectId={projectId} moduleId={module.id} /><fieldset><legend>选择一项（每人限投一次）</legend>{vote.options.map((option) => <label className="runtime-radio-option" key={option}><input type="radio" name="option" value={option} required />{option}</label>)}</fieldset><button className="primary-button" disabled={cast.pending}>{cast.pending ? "提交中…" : "提交投票"}</button><Feedback state={cast.state} /></form>}
      {!isMember && !canManage && <p className="runtime-empty">加入项目后可参与投票。</p>}
      {closed && <p className="runtime-notice">{module.config.closeNote ? `投票已提前结束：${String(module.config.closeNote)}` : vote.deadline && new Date(vote.deadline).getTime() <= Date.now() ? "投票已截止。" : "投票模块当前已关闭。"}</p>}
      <details className="runtime-fold" open>
        <summary><span>{String(module.config.settlementMode || "threshold") === "best" ? "最佳意见结算" : "当前结果"}</span><span className="runtime-fold-count">{vote.total} 票</span></summary>
        <div className="runtime-vote-results">{vote.results.map((result) => <div className={`runtime-result-row ${vote.myOption === result.option ? "notebook-result-selected" : ""}`} key={result.option}><div><span>{result.option}</span><strong>{result.count}</strong></div><div className="progress-track" aria-hidden="true"><span style={{ width: `${vote.total ? result.count / vote.total * 100 : 0}%` }} /></div></div>)}{vote.total > 0 && String(module.config.settlementMode || "threshold") === "best" && <p className="runtime-notice">当前领先意见：<strong>{vote.results.slice().sort((a, b) => b.count - a.count)[0]?.option}</strong></p>}{vote.total === 0 && <p className="runtime-empty">还没有投票记录。</p>}{settlement && <p className="runtime-notice">已保存结算结果（{settlement.total} 票）：{settlement.winners.length ? settlement.winners.join("、") : "无意见达到通过规则"}</p>}</div>
      </details>
      {canManage && enabled && !module.config.closedAt && !(vote.deadline && new Date(vote.deadline).getTime() <= Date.now()) && <details className="runtime-fold"><summary>结束投票</summary><form action={close.formAction} className="runtime-inline-form"><HiddenContext projectId={projectId} moduleId={module.id}/><label>提前结束说明<input name="note" maxLength={500} placeholder="可选，说明结束原因"/></label><button className="small-secondary-button" disabled={close.pending}>{close.pending ? "处理中…" : "提前结束投票"}</button><Feedback state={close.state}/></form></details>}
        {setup}
      </div>
    </details>}
  </div>;
}

function AssignmentRuntime({ projectId, module, slots, members, isMember, canManage, configurable }: { projectId: number; module: Module; slots: RuntimeData["slots"]; members: Member[]; isMember: boolean; canManage: boolean; configurable: boolean }) {
  const create = useRuntimeAction(createRoleSlot);
  return <div className="runtime-content">
    {canManage && <form action={create.formAction} className="runtime-form runtime-inline-form"><HiddenContext projectId={projectId} moduleId={module.id} /><label>新增角色<input name="name" maxLength={80} required disabled={!configurable} placeholder="例如：项目协调" /></label><label>分组（可选）<input name="group" maxLength={80} disabled={!configurable} placeholder="例如：研发组" /></label><label>职责说明（可选）<input name="description" maxLength={300} disabled={!configurable} placeholder="简要说明负责内容" /></label><button className="secondary-button" disabled={!configurable || create.pending}>{create.pending ? "添加中…" : configurable ? "添加角色" : "模块关闭"}</button><Feedback state={create.state} /></form>}
    {!isMember && !canManage && <p className="runtime-empty">加入项目后可查看角色分工。</p>}
    {(isMember || canManage) && <div className="runtime-subsection"><h4>当前分工 <span>{slots.length}</span></h4>{slots.length === 0 ? <p className="runtime-empty">尚未设置角色槽位。项目所有者或管理员可在上方添加。</p> : [...new Set(slots.map((slot) => slot.group))].map((group) => <section key={group}><h4>{group || "未分组"}</h4><div className="runtime-list">{slots.filter((slot) => slot.group === group).map((slot) => <article className="runtime-list-item" key={slot.id}><div className="runtime-list-main"><strong>{slot.name}</strong><p>{slot.memberName || "待安排"}</p>{slot.description && <small>{slot.description}</small>}</div>{canManage && <AssignmentSelect key={`${slot.id}-${slot.memberId}`} projectId={projectId} moduleId={module.id} slotId={slot.id} memberId={slot.memberId} members={members} disabled={!configurable} />}{isMember && module.config.mode === "selfSelect" && !slot.memberId && <SelfSelectRole projectId={projectId} moduleId={module.id} slotId={slot.id} disabled={!configurable || module.runtimeStatus !== "active"} />}</article>)}</div></section>)}</div>}
  </div>;
}


function DynamicOptionInputs({ name, initial, disabled }: { name: string; initial: string[]; disabled: boolean }) {
  const [values, setValues] = useState(initial.length ? initial : [""]);
  return <div className="dynamic-text-list">{values.map((value, index) => <div className="dynamic-text-row" key={index}><input name={name} value={value} required onChange={(event) => setValues(values.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} disabled={disabled} placeholder={`选项 ${index + 1}`} /><button type="button" className="small-secondary-button" disabled={disabled || values.length <= 2} onClick={() => setValues(values.filter((_, itemIndex) => itemIndex !== index))}>删除</button></div>)}<button type="button" className="small-secondary-button" disabled={disabled || values.length >= 12} onClick={() => setValues([...values, ""])}>添加选项</button></div>;
}

function SelfSelectRole({ projectId, moduleId, slotId, disabled }: { projectId: number; moduleId: number; slotId: number; disabled: boolean }) {
  const action = useRuntimeAction(claimRoleSlot);
  return <form action={action.formAction}><input type="hidden" name="projectId" value={projectId}/><input type="hidden" name="moduleId" value={moduleId}/><input type="hidden" name="slotId" value={slotId}/><button className="small-primary-button" disabled={disabled || action.pending}>{action.pending ? "选择中…" : "我选择此分工"}</button><Feedback state={action.state}/></form>;
}

function AssignmentSelect({ projectId, moduleId, slotId, memberId, members, disabled }: { projectId: number; moduleId: number; slotId: number; memberId: number | null; members: Member[]; disabled: boolean }) {
  const action = useRuntimeAction(assignRoleSlot);
  return <form action={action.formAction} className="runtime-assign-form"><input type="hidden" name="projectId" value={projectId} /><input type="hidden" name="moduleId" value={moduleId} /><input type="hidden" name="slotId" value={slotId} /><select name="memberId" defaultValue={memberId ?? ""} aria-label="分配成员" disabled={disabled}><option value="">待安排</option>{members.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}</select><button className="small-secondary-button" disabled={disabled || action.pending}>{action.pending ? "保存…" : "分配"}</button><Feedback state={action.state} /></form>;
}

function TaskRuntime({ projectId, module, tasks, members, isMember, canManage, userId, enabled }: { projectId: number; module: Module; tasks: RuntimeData["tasks"]; members: Member[]; isMember: boolean; canManage: boolean; userId: number; enabled: boolean }) {
  const create = useRuntimeAction(createTask);
  const canView = isMember || canManage;
  return <div className="runtime-content">
    {canManage && enabled && <form action={create.formAction} className="runtime-form"><HiddenContext projectId={projectId} moduleId={module.id} /><label>任务标题<input name="title" maxLength={160} required placeholder="明确、可执行的任务" /></label><label>任务说明（可选）<textarea name="description" rows={2} maxLength={2000} /></label><label>截止日期<input name="dueAt" type="date" defaultValue={String(module.config.dueDate || "")} /></label><button className="primary-button" disabled={create.pending}>{create.pending ? "创建中…" : "创建任务"}</button><Feedback state={create.state} /></form>}
    {!canView ? <p className="runtime-empty">加入项目后可查看和参与任务。</p> : <div className="runtime-subsection"><h4>任务列表 <span>{tasks.length}</span></h4>{tasks.length === 0 ? <p className="runtime-empty">{canManage ? "还没有任务，使用上方表单创建。" : "目前还没有任务。"}</p> : <div className="runtime-list">{tasks.map((task) => <TaskItem key={task.id} projectId={projectId} moduleId={module.id} task={task} members={members} userId={userId} canManage={canManage} isMember={isMember} claimMode={String(module.config.claimMode || "assigned")} enabled={enabled} />)}</div>}</div>}
  </div>;
}

function TaskItem({ projectId, moduleId, task, members, userId, canManage, isMember, claimMode, enabled }: { projectId: number; moduleId: number; task: RuntimeData["tasks"][number]; members: Member[]; userId: number; canManage: boolean; isMember: boolean; claimMode: string; enabled: boolean }) {
  const action = useRuntimeAction(taskAction);
  const update = useRuntimeAction(taskUpdateAction);
  const comment = useRuntimeAction(taskCommentAction);
  const canUpdate = canManage || (isMember && task.assigneeId === userId);
  const latest = task.updates.at(-1);
  const isOverdue = Boolean(task.dueAt && new Date(task.dueAt).getTime() < Date.now());
  return <article className="runtime-list-item runtime-task-item"><div className="runtime-list-main"><div className="runtime-item-title"><strong>{task.title}</strong><span className={`badge notebook-status notebook-status-${task.status}`}>{taskNames[task.status] || task.status}</span></div><p>{task.description || "暂无任务说明"}</p><div className="notebook-task-meta"><span>负责人：{task.assigneeName || "未分配"}</span><time className={`notebook-timestamp${isOverdue ? " is-overdue" : ""}`} dateTime={task.dueAt ?? undefined}>{task.dueAt ? `截止 ${dateLabel(task.dueAt)}` : dateLabel(null)}</time><span>提交 {task.updates.length} 条 · 评论 {task.comments.length} 条</span></div>{latest && <p>最近反馈：{latest.authorName} · {latest.body.slice(0, 160)} · {latest.status === "resolved" ? "已处理" : "待处理"}</p>}</div><div className="runtime-task-controls notebook-row-actions">
    {canManage && enabled && <form key={`assign-${task.id}-${task.assigneeId ?? "none"}`} action={action.formAction} className="runtime-assign-form"><input type="hidden" name="projectId" value={projectId} /><input type="hidden" name="moduleId" value={moduleId} /><input type="hidden" name="taskId" value={task.id} /><input type="hidden" name="action" value="assign" /><select name="assigneeId" defaultValue={task.assigneeId ?? ""} aria-label="任务负责人"><option value="">未分配</option>{members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select><button className="small-secondary-button" disabled={action.pending}>{action.pending ? "保存…" : "分配"}</button></form>}
    {!task.assigneeId && enabled && isMember && claimMode === "open" && task.status === "todo" && <form action={action.formAction}><input type="hidden" name="projectId" value={projectId} /><input type="hidden" name="moduleId" value={moduleId} /><input type="hidden" name="taskId" value={task.id} /><input type="hidden" name="action" value="claim" /><button className="small-primary-button" disabled={action.pending}>{action.pending ? "认领中…" : "认领任务"}</button></form>}
    {!task.assigneeId && enabled && isMember && claimMode !== "open" && <span className="runtime-control-hint">由所有者/管理员分配</span>}
    {canUpdate && enabled && <form action={action.formAction} className="runtime-status-form"><input type="hidden" name="projectId" value={projectId} /><input type="hidden" name="moduleId" value={moduleId} /><input type="hidden" name="taskId" value={task.id} /><input type="hidden" name="action" value="status" /><select name="status" defaultValue={task.status} aria-label="任务状态"><option value="todo">待处理</option><option value="in_progress">进行中</option><option value="done">已完成</option></select><button className="small-secondary-button" disabled={action.pending}>{action.pending ? "保存…" : "更新"}</button></form>}
    <Feedback state={action.state} />
    {enabled && isMember && <TaskRecordControls projectId={projectId} moduleId={moduleId} taskId={task.id} userId={userId} manager={canManage} records={[...task.updates.map((item) => ({ ...item, recordKind: "update" })), ...task.comments.map((item) => ({ ...item, recordKind: "comment" }))]}/>}
  </div><div className="task-interactions"><h4>提交与反馈 · {task.updates.length} 条</h4>{task.updates.map((item) => <div className="runtime-notice" key={item.id}><small>{item.authorName} · {item.kind === "feedback" ? "完成反馈/点评" : "进展提交"} · {dateLabel(item.createdAt)}</small><p>{item.body}</p></div>)}{canUpdate && enabled && <form action={update.formAction} className="runtime-form"><HiddenContext projectId={projectId} moduleId={moduleId}/><input type="hidden" name="taskId" value={task.id}/><label>提交类型<select name="kind"><option value="progress">工作进展</option><option value="feedback">完成反馈/管理者点评</option></select></label><label>工作内容<textarea name="body" required maxLength={10000} rows={3}/></label><button className="secondary-button" disabled={update.pending}>提交并保存记录</button><Feedback state={update.state}/></form>}<h4>任务讨论 · {task.comments.length} 条</h4>{task.comments.map((item) => <div className="runtime-notice" key={item.id}><small>#{item.id} · {item.authorName}{item.parentId ? ` · 回复 #${item.parentId}` : ""} · {dateLabel(item.createdAt)}</small><p>{item.body}</p></div>)}{isMember && enabled && <form action={comment.formAction} className="runtime-form"><HiddenContext projectId={projectId} moduleId={moduleId}/><input type="hidden" name="taskId" value={task.id}/><label>回复目标<select name="parentId"><option value="">新评论</option>{task.comments.map((item) => <option key={item.id} value={item.id}>#{item.id} {item.authorName}: {item.body.slice(0, 40)}</option>)}</select></label><label>评论<textarea name="body" required maxLength={5000} rows={2}/></label><button className="secondary-button" disabled={comment.pending}>发布评论</button><Feedback state={comment.state}/></form>}</div></article>;
}

export default function ProjectRuntime({ projectId, modulesByStage, isMember, canManage, members, userId, projectActive }: {
  projectId: number;
  modulesByStage: { id: number; modules: Module[] }[];
  isMember: boolean;
  canManage: boolean;
  members: Member[];
  userId: number;
  projectActive: boolean;
}) {
  return <>{modulesByStage.map((stage) => <div className="detail-modules" key={stage.id}>{stage.modules.map((module) => <ModuleRuntime
    key={module.id}
    projectId={projectId}
    module={module}
    data={module.runtimeData}
    isMember={isMember}
    canManage={canManage}
    members={members}
    userId={userId}
    projectActive={projectActive}
  />)}</div>)}</>;
}
