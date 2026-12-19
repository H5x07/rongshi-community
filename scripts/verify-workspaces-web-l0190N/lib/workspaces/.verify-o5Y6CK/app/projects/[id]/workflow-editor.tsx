"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Archive } from "lucide-react";
import { workflowAction } from "../actions";
import { ModuleLifecycleControls } from "./project-controls";
import ModuleConfigFields from "../module-config-fields";

type Result = { ok?: string; error?: string };
type ModuleType = "recruitment" | "proposal" | "vote" | "assignment" | "task";
type Module = { id: number; moduleType: ModuleType; displayName: string; config: Record<string, unknown>; plannedStartAt: string | null; plannedEndAt: string | null; status: string; runtimeStatus: string };
export type EditorStage = { id: number; name: string; description: string; status: string; modules: Module[] };
const labels: Record<ModuleType, string> = { recruitment: "招募", proposal: "提案", vote: "投票", assignment: "分工", task: "任务" };
const defaults: Record<ModuleType, Record<string, unknown>> = {
   recruitment: { capacity: 0, approval: "manual" }, proposal: { reviewRequired: true },
  vote: { question: "", options: ["赞成", "反对"], deadline: "", anonymous: false, passRule: "majority", passThreshold: 50 },
   assignment: { mode: "manual", slots: [] }, task: { claimMode: "open", dueDate: "", tasks: [] },
};
const fieldLabels: Record<string, string> = { capacity: "人数上限（0 为不限）", approval: "申请审核", reviewRequired: "需要评审", question: "投票问题", options: "投票选项（每行一项）", deadline: "投票截止日期（UTC）", anonymous: "匿名投票", passRule: "通过规则", passThreshold: "通过阈值（%）", mode: "分工方式", slots: "角色槽位（每行一个，已有槽位需保留）", claimMode: "任务认领方式", dueDate: "默认截止日期（UTC）", tasks: "预配置任务（每行：标题|说明|截止日期）" };
const choices: Record<string, [string, string][]> = {
  approval: [["manual", "项目管理者审核"], ["open", "自动通过"]], passRule: [["majority", "过半数"], ["twoThirds", "三分之二"], ["threshold", "自定义阈值"]],
  mode: [["manual", "管理者分配"], ["selfSelect", "成员自选（当前由管理者分配）"]], claimMode: [["open", "成员自由认领"], ["assigned", "管理者分配"]],
};
function useWorkflowAction() {
  const [state, action, pending] = useActionState(workflowAction, {} as Result);
  const router = useRouter();
  useEffect(() => { if (state.ok) router.refresh(); }, [router, state]);
  return { state, action, pending };
}
function Feedback({ state }: { state: Result }) { return state.error ? <p role="alert" className="runtime-feedback runtime-feedback-error">{state.error}</p> : state.ok ? <p role="status" className="runtime-feedback runtime-feedback-ok">{state.ok}</p> : null; }
function Context({ projectId, stageId, moduleId, action }: { projectId: number; stageId?: number; moduleId?: number; action: string }) {
  return <><input type="hidden" name="projectId" value={projectId}/><input type="hidden" name="action" value={action}/>{stageId && <input type="hidden" name="stageId" value={stageId}/>} {moduleId && <input type="hidden" name="moduleId" value={moduleId}/>}</>;
}
function StageForm({ projectId, stage }: { projectId: number; stage?: EditorStage }) {
  const { state, action, pending } = useWorkflowAction();
  return <form action={action} className="runtime-form"><Context projectId={projectId} stageId={stage?.id} action={stage ? "edit_stage" : "add_stage"}/><label>阶段名称<input name="name" defaultValue={stage?.name ?? ""} required maxLength={80}/></label><label>阶段说明<textarea name="description" defaultValue={stage?.description ?? ""} rows={2} maxLength={300}/></label><button className="secondary-button" disabled={pending}>{pending ? "保存中…" : stage ? "保存阶段" : "追加阶段到末尾"}</button><Feedback state={state}/></form>;
}
function ArchiveForm({ projectId, stageId, moduleId, deletable = false }: { projectId: number; stageId: number; moduleId?: number; deletable?: boolean }) {
  const { state, action, pending } = useWorkflowAction();
  return <><form action={action}><Context projectId={projectId} stageId={stageId} moduleId={moduleId} action={moduleId ? "archive_module" : "archive_stage"}/><button className="small-secondary-button" disabled={pending} onClick={(event) => { if (!window.confirm(moduleId ? "归档此模块？执行数据和历史将保留。" : "归档此阶段及其全部模块？执行数据和历史将保留。")) event.preventDefault(); }}><Archive size={14}/>{pending ? "归档中…" : moduleId ? "归档模块" : "归档阶段"}</button><Feedback state={state}/></form>{moduleId && deletable && <DeleteModuleForm projectId={projectId} stageId={stageId} moduleId={moduleId}/>}</>;
}
function MoveForm({ projectId, stageId, moduleId, direction }: { projectId: number; stageId: number; moduleId?: number; direction: "up" | "down" }) {
  const { state, action, pending } = useWorkflowAction();
  const movingStage = !moduleId;
  return <form action={action} className="runtime-inline-actions"><Context projectId={projectId} stageId={stageId} moduleId={moduleId} action={movingStage ? "move_stage" : "move_module"}/><input type="hidden" name="direction" value={direction}/><button className="small-secondary-button" disabled={pending}>{direction === "up" ? "上移" : "下移"}</button><Feedback state={state}/></form>;
}
function DeleteModuleForm({ projectId, stageId, moduleId }: { projectId: number; stageId: number; moduleId: number }) {
  const { state, action, pending } = useWorkflowAction();
  return <form action={action}><Context projectId={projectId} stageId={stageId} moduleId={moduleId} action="delete_module"/><button className="small-secondary-button" disabled={pending}>删除待开始模块（无执行数据）</button><Feedback state={state}/></form>;
}
function ConfigFields({ type, config, setConfig }: { type: ModuleType; config: Record<string, unknown>; setConfig: (value: Record<string, unknown>) => void }) {
  return <ModuleConfigFields type={type} config={config} onChange={setConfig}/>;
}
function LegacyConfigFields({ type, config, setConfig }: { type: ModuleType; config: Record<string, unknown>; setConfig: (value: Record<string, unknown>) => void }) {
  return <div className="runtime-config-grid">{Object.keys(defaults[type]).map((key) => {
    const value = config[key] ?? defaults[type][key];
    const update = (value: unknown) => setConfig({ ...config, [key]: value });
    if (typeof value === "boolean") return <label key={key} className="runtime-check"><input type="checkbox" checked={value} onChange={(e) => update(e.target.checked)}/>{fieldLabels[key]}</label>;
     return <label key={key}>{fieldLabels[key]}{choices[key] ? <select value={String(value)} onChange={(e) => update(e.target.value)}>{choices[key].map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select> : key === "options" || key === "slots" || key === "tasks" ? <textarea value={key === "tasks" && Array.isArray(value) ? value.map((task) => { const item = task as { title?: string; description?: string; dueDate?: string }; return `${item.title || ""}|${item.description || ""}|${item.dueDate || ""}`; }).join("\n") : Array.isArray(value) ? value.join("\n") : String(value)} rows={3} onChange={(e) => update(e.target.value)}/> : <input type={typeof value === "number" ? "number" : key === "deadline" || key === "dueDate" ? "date" : "text"} value={String(value)} required={key === "question"} maxLength={key === "question" ? 240 : undefined} min={key === "capacity" ? 0 : 1} max={key === "capacity" ? 1000 : key === "passThreshold" ? 100 : undefined} onChange={(e) => update(typeof value === "number" ? Number(e.target.value) : e.target.value)}/>}</label>;
  })}</div>;
}
function ModuleForm({ projectId, stageId, module }: { projectId: number; stageId: number; module?: Module }) {
  const { state, action, pending } = useWorkflowAction();
  const [type, setType] = useState<ModuleType>(module?.moduleType ?? "task");
  const [config, setConfig] = useState(module?.config ?? defaults.task);
  function isoToLocal(value?: string | null) {
    if (!value) return "";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function localToIso(value: string) {
    if (!value) return "";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    const offset = -d.getTimezoneOffset();
    const sign = offset >= 0 ? "+" : "-";
    const hh = pad(Math.floor(Math.abs(offset) / 60));
    const mm = pad(Math.abs(offset) % 60);
    return `${value.length === 16 ? `${value}:00` : value}${sign}${hh}:${mm}`;
  }
  const [startLocal, setStartLocal] = useState(() => isoToLocal(module?.plannedStartAt));
  const [endLocal, setEndLocal] = useState(() => isoToLocal(module?.plannedEndAt));
  return <form action={action} className="runtime-form"><Context projectId={projectId} stageId={stageId} moduleId={module?.id} action={module ? "edit_module" : "add_module"}/><input type="hidden" name="config" value={JSON.stringify(config)}/><label>模块类型<select name="type" value={type} disabled={Boolean(module)} onChange={(e) => { const type = e.target.value as ModuleType; setType(type); setConfig(defaults[type]); }}>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>显示名称<input name="displayName" defaultValue={module?.displayName ?? ""} required maxLength={100}/></label><ConfigFields type={type} config={config} setConfig={setConfig}/>
    <div className="runtime-config-grid">
      <label>计划开始<input type="datetime-local" value={startLocal} onChange={(e) => setStartLocal(e.target.value)}/></label>
      <input type="hidden" name="plannedStartAt" value={localToIso(startLocal)}/>
      <label>计划结束<input type="datetime-local" value={endLocal} onChange={(e) => setEndLocal(e.target.value)}/></label>
      <input type="hidden" name="plannedEndAt" value={localToIso(endLocal)}/>
    </div>
    <p className="muted-copy">开始留空则在前一模块结束后开始；结束留空则手动结束。</p><button className="secondary-button" disabled={pending}>{pending ? "保存中…" : module ? "保存模块" : "追加模块到此阶段末尾"}</button><Feedback state={state}/></form>;
}
const runtimeNames: Record<string, string> = { pending: "待开始", active: "进行中", completed: "已结束", skipped: "已跳过" };
function RuntimeTag({ status }: { status: string }) {
  const key = status || "pending";
  return <span className={`badge ${key === "active" ? "badge-green" : "badge-gray"}`}>{runtimeNames[key] ?? key}</span>;
}
export default function WorkflowEditor({ projectId, stages, readOnly }: { projectId: number; stages: EditorStage[]; readOnly: boolean }) {
  return <div className="workflow-editor">
    {readOnly ? <p className="permission-note">项目已完成或归档，流程为只读；由所有者重新开放项目后，可单独重新开放已完成模块。</p> : <details className="runtime-setup"><summary><Plus size={15}/>新增阶段</summary><StageForm projectId={projectId}/></details>}
    {stages.map((stage, index) => {
      const stageEditable = !readOnly && stage.status !== "archived";
      return <section key={stage.id} className="workflow-editor-stage">
        <header className="workflow-editor-stage-head">
          <div className="workflow-editor-stage-title">
            <span className="step-mark">第 {index + 1} 阶段</span>
            <h3>{stage.name}{stage.status === "archived" && <span className="badge badge-gray">已归档</span>}</h3>
            {stage.description && <p>{stage.description}</p>}
          </div>
          {stageEditable && <div className="workflow-editor-tools"><MoveForm projectId={projectId} stageId={stage.id} direction="up"/><MoveForm projectId={projectId} stageId={stage.id} direction="down"/></div>}
        </header>
        {stage.modules.map((module) => {
          const moduleEditable = stageEditable && module.status !== "archived";
          const typeLabel = labels[module.moduleType];
          return <div key={`${module.id}-${JSON.stringify(module.config)}`} className="workflow-editor-module">
            <div className="workflow-editor-module-head">
              <strong>{module.displayName}</strong>
              {module.displayName !== typeLabel && <span className="workflow-editor-type">{typeLabel}</span>}
              {module.status === "archived" ? <span className="badge badge-gray">已归档</span> : <RuntimeTag status={module.runtimeStatus}/>}
            </div>
            <p className="schedule-line">{module.plannedStartAt || "前序结束后"} → {module.plannedEndAt || "手动结束"}</p>
            {moduleEditable && <>
              <div className="workflow-editor-toolbar">
                <div className="workflow-editor-tools"><MoveForm projectId={projectId} stageId={stage.id} moduleId={module.id} direction="up"/><MoveForm projectId={projectId} stageId={stage.id} moduleId={module.id} direction="down"/></div>
                <ModuleLifecycleControls projectId={projectId} moduleId={module.id} current={module.runtimeStatus || "pending"} archived={module.status === "archived"}/>
                <div className="workflow-editor-tools workflow-editor-tools-end"><ArchiveForm projectId={projectId} stageId={stage.id} moduleId={module.id} deletable={(module.runtimeStatus || "pending") === "pending"}/></div>
              </div>
              <details className="runtime-setup"><summary>编辑模块</summary><ModuleForm projectId={projectId} stageId={stage.id} module={module}/></details>
            </>}
          </div>;
        })}
        {stageEditable && <div className="workflow-editor-stage-foot">
          <details className="runtime-setup"><summary><Plus size={15}/>向此阶段新增模块</summary><ModuleForm projectId={projectId} stageId={stage.id}/></details>
          <details className="runtime-setup"><summary>编辑阶段</summary><StageForm projectId={projectId} stage={stage}/></details>
          <div className="workflow-editor-tools workflow-editor-tools-end"><ArchiveForm projectId={projectId} stageId={stage.id}/></div>
        </div>}
      </section>;
    })}
  </div>;
}
