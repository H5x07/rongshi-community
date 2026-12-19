"use client";

import Link from "next/link";
import { useActionState, useState, type ChangeEvent } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Check, ChevronRight, CircleHelp, Plus, Save, Trash2 } from "lucide-react";
import { saveProject } from "../actions";
import ModuleConfigFields from "../module-config-fields";

type ModuleType = "recruitment" | "vote" | "proposal" | "assignment" | "task";
type Config = Record<string, unknown>;
type Module = { id: string; type: ModuleType; displayName: string; config: Config; plannedStartAt: string; plannedEndAt: string };
type Stage = { id: string; name: string; description: string; modules: Module[] };
type BuilderState = { name: string; detail: string; source: "member" | "official"; stages: Stage[] };

const labels: Record<ModuleType, string> = { recruitment: "招募", vote: "投票", proposal: "提案", assignment: "分工", task: "任务" };
const descriptions: Record<ModuleType, string> = { recruitment: "收集参与申请，配置名额和审批方式。", vote: "发起一次投票，配置截止时间和通过规则。", proposal: "收集提案并配置是否需要评审。", assignment: "定义角色分配方式，承载后续分工协作。", task: "拆分执行事项，配置截止日期和认领方式。" };
const defaultConfigs: Record<ModuleType, Config> = {
  recruitment: { capacity: 10, approval: "manual" }, vote: { question: "", options: ["赞成", "反对"], deadline: "", anonymous: false, passRule: "majority", passThreshold: 50, settlementMode: "threshold" }, proposal: { reviewRequired: true }, assignment: { mode: "manual", slots: [] }, task: { dueDate: "", claimMode: "open", tasks: [] },
};
const configLabels: Record<string, string> = { capacity: "人数上限（0 表示不限）", approval: "申请方式", question: "投票问题", options: "投票选项", deadline: "截止日期", anonymous: "匿名投票", passRule: "通过规则", passThreshold: "通过阈值（%）", settlementMode: "结算形式", reviewRequired: "需要评审", mode: "分配方式", slots: "分工角色", tasks: "预置任务", dueDate: "默认截止日期", claimMode: "认领方式" };

function newId() { return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`; }
const newStage = (index: number): Stage => ({ id: newId(), name: `阶段 ${index + 1}`, description: "", modules: [] });
const newModule = (type: ModuleType): Module => ({ id: newId(), type, displayName: labels[type], config: { ...defaultConfigs[type] }, plannedStartAt: "", plannedEndAt: "" });
function toUtcOrEmpty(value: string) { if (!value) return ""; const parsed = new Date(value); return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString(); }
function scheduleIssue(project: BuilderState) {
  for (const stage of project.stages) for (const module of stage.modules) {
    if (module.plannedStartAt && Number.isNaN(new Date(module.plannedStartAt).getTime())) return `${module.displayName} 的开始时间无效`;
    if (module.plannedEndAt && Number.isNaN(new Date(module.plannedEndAt).getTime())) return `${module.displayName} 的结束时间无效`;
    if (module.plannedStartAt && module.plannedEndAt && module.plannedEndAt <= module.plannedStartAt) return `${module.displayName} 的结束时间必须晚于开始时间`;
  }
  return "";
}
function runtimePreviewLabel(module: Module) { return module.plannedStartAt || module.plannedEndAt ? "待开始 · 按计划评估" : "待开始 · 未排期"; }

export default function Builder({ isAdmin }: { isAdmin: boolean }) {
  const [state, formAction, pending] = useActionState(saveProject, { error: "" });
  const [project, setProject] = useState<BuilderState>({ name: "", detail: "", source: "member", stages: [newStage(0)] });
  const [selectedStage, setSelectedStage] = useState(0);
  const [selectedModule, setSelectedModule] = useState<string | null>(null);
  const update = (patch: Partial<BuilderState>) => setProject((current) => ({ ...current, ...patch }));
  const updateStage = (index: number, patch: Partial<Stage>) => setProject((current) => ({ ...current, stages: current.stages.map((stage, i) => i === index ? { ...stage, ...patch } : stage) }));
  const moveStage = (index: number, direction: -1 | 1) => setProject((current) => { const target = index + direction; if (target < 0 || target >= current.stages.length) return current; const stages = [...current.stages]; [stages[index], stages[target]] = [stages[target], stages[index]]; setSelectedStage(target); return { ...current, stages }; });
  const removeStage = (index: number) => { if (project.stages.length === 1) return; setProject((current) => ({ ...current, stages: current.stages.filter((_, i) => i !== index) })); setSelectedStage(Math.max(0, Math.min(index, project.stages.length - 2))); };
  const addModule = (type: ModuleType) => { const module = newModule(type); updateStage(selectedStage, { modules: [...project.stages[selectedStage].modules, module] }); setSelectedModule(module.id); };
  const updateModule = (stageIndex: number, moduleId: string, patch: Partial<Module>) => updateStage(stageIndex, { modules: project.stages[stageIndex].modules.map((module) => module.id === moduleId ? { ...module, ...patch } : module) });
  const moveModule = (stageIndex: number, moduleIndex: number, direction: -1 | 1) => { const modules = [...project.stages[stageIndex].modules]; const target = moduleIndex + direction; if (target < 0 || target >= modules.length) return; [modules[moduleIndex], modules[target]] = [modules[target], modules[moduleIndex]]; updateStage(stageIndex, { modules }); };
  const currentStage = project.stages[selectedStage];
  const scheduleError = scheduleIssue(project);
  const payload = JSON.stringify({ ...project, stages: project.stages.map((stage) => ({ ...stage, modules: stage.modules.map((module) => ({ ...module, plannedStartAt: toUtcOrEmpty(module.plannedStartAt), plannedEndAt: toUtcOrEmpty(module.plannedEndAt) })) })) });

  return <main className="builder-page"><div className="builder-topbar"><Link href="/projects" className="back-link"><ArrowLeft size={16} />返回项目</Link><div className="builder-title"><h1>新建项目</h1></div><div className="builder-save"><span>{project.stages.length} 个阶段 · {project.stages.reduce((sum, stage) => sum + stage.modules.length, 0)} 个模块</span><button form="builder-form" className="primary-button" disabled={pending}><Save size={15} />{pending ? "保存中" : "保存项目"}</button></div></div>
     <form id="builder-form" action={formAction} className="builder-layout"><input type="hidden" name="payload" value={payload} /><section className="builder-main"><div className="builder-intro"><h2>先把协作路径搭起来</h2><p>配置保存后即可按阶段使用招募、提案、投票、分工和任务模块；项目所有者或管理员可在详情页继续调整运行设置。</p></div>
      <section className="builder-section"><div className="builder-section-heading"><div><span className="step-mark">步骤 1</span><h2>项目基本信息</h2></div></div><div className="builder-fields"><label>项目名称<input value={project.name} onChange={(e) => update({ name: e.target.value })} placeholder="例如：社区知识地图" maxLength={120} required /></label><label>项目简介<textarea value={project.detail} onChange={(e) => update({ detail: e.target.value })} placeholder="这个项目希望和大家一起完成什么？" rows={3} maxLength={500} required /></label><fieldset><legend>项目来源</legend><div className="source-options"><label className={project.source === "member" ? "source-selected" : ""}><input type="radio" name="source-preview" checked={project.source === "member"} onChange={() => update({ source: "member" })} />成员发起<span>由成员提出并组织</span></label><label className={`${project.source === "official" ? "source-selected" : ""} ${!isAdmin ? "source-disabled" : ""}`}><input type="radio" name="source-preview" checked={project.source === "official"} onChange={() => update({ source: "official" })} disabled={!isAdmin} />官方项目<span>{isAdmin ? "面向社区的管理员项目" : "仅管理员可创建"}</span></label></div></fieldset></div></section>
       <section className="builder-section"><div className="builder-section-heading"><div><span className="step-mark">步骤 2</span><h2>设计项目阶段</h2><p>阶段按顺序自动评估计划；当前 MVP 没有手动开始、完成或跳过操作。</p></div><button type="button" className="secondary-button" onClick={() => { setProject((current) => ({ ...current, stages: [...current.stages, newStage(current.stages.length)] })); setSelectedStage(project.stages.length); }}><Plus size={15} />添加阶段</button></div><div className="stage-tabs">{project.stages.map((stage, index) => <button type="button" key={stage.id} className={`stage-tab ${selectedStage === index ? "stage-tab-active" : ""}`} onClick={() => setSelectedStage(index)}><span>{String(index + 1).padStart(2, "0")}</span>{stage.name || "未命名阶段"}<small>{stage.modules.length} 个模块</small></button>)}</div><div className="stage-editor"><div className="stage-editor-heading"><span className="stage-number">{String(selectedStage + 1).padStart(2, "0")}</span><div><input className="stage-name-input" value={currentStage.name} onChange={(e) => updateStage(selectedStage, { name: e.target.value })} maxLength={80} /><p>阶段将按顺序推进</p></div><div className="inline-actions"><button type="button" className="icon-button" title="上移阶段" aria-label="上移阶段" onClick={() => moveStage(selectedStage, -1)} disabled={selectedStage === 0}><ArrowUp size={16} /></button><button type="button" className="icon-button" title="下移阶段" aria-label="下移阶段" onClick={() => moveStage(selectedStage, 1)} disabled={selectedStage === project.stages.length - 1}><ArrowDown size={16} /></button><button type="button" className="icon-button danger-icon" title="删除阶段" aria-label="删除阶段" onClick={() => removeStage(selectedStage)} disabled={project.stages.length === 1}><Trash2 size={16} /></button></div></div><label>阶段说明<textarea value={currentStage.description} onChange={(e) => updateStage(selectedStage, { description: e.target.value })} placeholder="这个阶段要达成什么？（可选）" rows={2} maxLength={300} /></label></div></section>
       <section className="builder-section"><div className="builder-section-heading"><div><span className="step-mark">步骤 3</span><h2>添加协作模块</h2><p>每个模块只归属于当前阶段，可使用按钮调整顺序。</p></div></div><div className="module-picker">{(Object.keys(labels) as ModuleType[]).map((type) => <button type="button" key={type} onClick={() => addModule(type)}><Plus size={15} /><strong>{labels[type]}</strong><span>{descriptions[type]}</span></button>)}</div><div className="module-list">{currentStage.modules.length === 0 && <div className="empty-builder"><CircleHelp size={18} /><span>还没有模块，从上方选择一个加入此阶段。</span></div>}{currentStage.modules.map((module, index) => <ModuleEditor key={module.id} module={module} index={index} total={currentStage.modules.length} selected={selectedModule === module.id} onSelect={() => setSelectedModule(selectedModule === module.id ? null : module.id)} onUpdate={(patch) => updateModule(selectedStage, module.id, patch)} onMove={(direction) => moveModule(selectedStage, index, direction)} onRemove={() => updateStage(selectedStage, { modules: currentStage.modules.filter((item) => item.id !== module.id) })} />)}</div></section>
       {(state.error || scheduleError) && <p className="builder-error">{scheduleError || state.error}</p>}<div className="builder-bottom-actions"><Link href="/projects" className="secondary-button">取消</Link><button type="submit" className="primary-button" disabled={pending || Boolean(scheduleError)}><Check size={15} />保存并查看项目</button></div></section>
        <aside className="builder-preview"><div className="preview-heading"><div><h2>工作流预览</h2></div><span className="badge badge-gray">保存前</span></div><p className="preview-copy">{project.detail || "项目简介会显示在这里"}</p><div className="preview-list">{project.stages.map((stage, index) => <div className={`preview-stage ${index === 0 ? "preview-current" : ""}`} key={stage.id}><div className="preview-stage-head"><span>{String(index + 1).padStart(2, "0")}</span><strong>{stage.name || "未命名阶段"}</strong>{index === 0 && <span className="badge">当前阶段</span>}</div>{stage.description && <p>{stage.description}</p>}{stage.modules.length > 0 ? stage.modules.map((module) => <div className="preview-module" key={module.id}><span className="module-dot" /><span>{module.displayName}<small>{runtimePreviewLabel(module)} · {module.plannedStartAt || module.plannedEndAt ? `计划 ${module.plannedStartAt || "立即"} → ${module.plannedEndAt || "未设结束"}` : "未排期 · 手动结束"}</small></span><ChevronRight size={13} /></div>) : <small>暂未添加模块</small>}</div>)}</div><div className="preview-note"><CircleHelp size={15} /><span>时间按浏览器本地输入并以 UTC 保存；打开项目时按顺序惰性评估，没有后台定时器，也没有手动推进按钮。</span></div></aside>
    </form></main>;
}

function ModuleEditor({ module, index, total, selected, onSelect, onUpdate, onMove, onRemove }: { module: Module; index: number; total: number; selected: boolean; onSelect: () => void; onUpdate: (patch: Partial<Module>) => void; onMove: (direction: -1 | 1) => void; onRemove: () => void }) {
  return <article className={`module-editor ${selected ? "module-editor-open" : ""}`}><div className="module-row"><button type="button" className="module-toggle" onClick={onSelect}><span className="module-type-mark">{labels[module.type].slice(0, 1)}</span><span><strong>{module.displayName}</strong><small>{labels[module.type]} · {descriptions[module.type]}</small></span></button><div className="inline-actions"><button type="button" className="icon-button" title="上移模块" aria-label="上移模块" onClick={() => onMove(-1)} disabled={index === 0}><ArrowUp size={15} /></button><button type="button" className="icon-button" title="下移模块" aria-label="下移模块" onClick={() => onMove(1)} disabled={index === total - 1}><ArrowDown size={15} /></button><button type="button" className="icon-button danger-icon" title="移除模块" aria-label="移除模块" onClick={onRemove}><Trash2 size={15} /></button></div></div>{selected && <div className="module-config"><label>模块显示名称<input value={module.displayName} onChange={(e) => onUpdate({ displayName: e.target.value })} maxLength={100} /></label><div className="schedule-fields"><label>计划开始时间（可选）<input type="datetime-local" value={module.plannedStartAt} onChange={(e) => onUpdate({ plannedStartAt: e.target.value })} /></label><label>计划结束时间（可选）<input type="datetime-local" value={module.plannedEndAt} min={module.plannedStartAt || undefined} onChange={(e) => onUpdate({ plannedEndAt: e.target.value })} /></label><p>省略开始时间表示前一模块结束后即可开始；省略结束时间的模块不会自动完成。</p></div><ConfigFields module={module} onUpdate={(config) => onUpdate({ config })} /></div>}</article>;
}

function ConfigFields({ module, onUpdate }: { module: Module; onUpdate: (config: Config) => void }) {
  return <ModuleConfigFields type={module.type} config={module.config} onChange={onUpdate}/>;
}

/* Legacy text-list helper retained for compatibility with local drafts. */
function LegacyConfigFields({ module, onUpdate }: { module: Module; onUpdate: (config: Config) => void }) {
  const change = (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const target = event.target;
    const value = target.type === "checkbox" ? (target as HTMLInputElement).checked : target.type === "number" ? Number(target.value) : target.value;
    onUpdate({ ...module.config, [target.name]: value });
  };
  return <div className="config-fields">{Object.entries(module.config).map(([key, value]) => {
    const label = configLabels[key] || key;
    if (typeof value === "boolean") return <label key={key} className="checkbox-label"><span>{label}</span><input type="checkbox" name={key} checked={value} onChange={change} /></label>;
    let control: React.ReactNode;
    if (key === "approval") control = <select name={key} value={String(value)} onChange={change}><option value="manual">管理员审批</option><option value="open">自动通过申请</option></select>;
    else if (key === "passRule") control = <select name={key} value={String(value)} onChange={change}><option value="majority">过半数通过</option><option value="twoThirds">三分之二通过</option><option value="threshold">自定义百分比阈值</option></select>;
    else if (key === "mode") control = <select name={key} value={String(value)} onChange={change}><option value="manual">手动分配角色</option><option value="selfSelect">成员自选角色</option></select>;
    else if (key === "settlementMode") control = <select name={key} value={String(value)} onChange={change}><option value="threshold">按通过规则结算</option><option value="best">选择票数最高的意见</option></select>;
    else if (key === "claimMode") control = <select name={key} value={String(value)} onChange={change}><option value="open">成员自由认领</option><option value="assigned">仅所有者/管理员分配</option></select>;
    else if (key === "options" || key === "slots" || key === "tasks") control = <DynamicTextList label={key === "options" ? "添加选项" : key === "slots" ? "添加分工" : "添加任务"} values={Array.isArray(value) ? value : String(value).split(/\r?\n/).filter(Boolean)} onChange={(values) => onUpdate({ ...module.config, [key]: values })} />;
    else control = <input type={key === "capacity" || key === "passThreshold" ? "number" : key.toLowerCase().includes("date") || key === "deadline" ? "date" : "text"} name={key} value={String(value)} onChange={change} min={key === "capacity" ? 0 : key === "passThreshold" ? 1 : undefined} max={key === "passThreshold" ? 100 : undefined} required={key === "question"} />;
    return <label key={key}><span>{label}</span>{control}</label>;
  })}</div>;
}

function DynamicTextList({ label, values, onChange }: { label: string; values: string[]; onChange: (values: string[]) => void }) {
  const update = (index: number, value: string) => onChange(values.map((item, itemIndex) => itemIndex === index ? value : item));
  return <div className="dynamic-text-list"><div className="dynamic-text-list-head"><span>{label}</span><button type="button" className="small-secondary-button" onClick={() => onChange([...values, ""])}><Plus size={14}/>{label}</button></div>{values.map((value, index) => <div className="dynamic-text-row" key={index}><input name={`${label}-${index}`} value={value} onChange={(event) => update(index, event.target.value)} placeholder={`${label} ${index + 1}`} /><button type="button" className="icon-button danger-icon" aria-label={`删除${label}${index + 1}`} onClick={() => onChange(values.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={14}/></button></div>)}</div>;
}
