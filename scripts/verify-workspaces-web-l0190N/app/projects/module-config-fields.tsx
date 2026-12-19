"use client";

type Config = Record<string, unknown>;
type Props = { type: string; config: Config; onChange: (config: Config) => void };
const defaults: Record<string, Config> = {
  recruitment: { capacity: 0, approval: "manual" }, proposal: { reviewRequired: true },
  vote: { question: "", options: ["赞成", "反对"], deadline: "", anonymous: false, settlementMode: "threshold", passRule: "majority", passThreshold: 50 },
  assignment: { mode: "manual", slots: [], slotGroups: {} }, task: { claimMode: "open", dueDate: "", tasks: [] },
};
const labels: Record<string, string> = { capacity: "人数上限（0 为不限）", approval: "申请审核", reviewRequired: "需要评审", question: "投票问题", deadline: "投票截止日期（UTC）", anonymous: "匿名投票", settlementMode: "结算形式", passRule: "通过规则", passThreshold: "通过阈值（%）", mode: "分工方式", claimMode: "任务认领方式", dueDate: "默认截止日期（UTC）" };
const choices: Record<string, [string, string][]> = {
  approval: [["manual", "管理者审核"], ["open", "自动通过"]], settlementMode: [["threshold", "按通过规则结算"], ["best", "票数最高的意见（并列保留）"]],
  passRule: [["majority", "过半数"], ["twoThirds", "三分之二"], ["threshold", "自定义百分比"]], mode: [["manual", "管理者分配"], ["selfSelect", "成员自选"]], claimMode: [["open", "成员自由认领"], ["assigned", "管理者分配"]],
};
export default function ModuleConfigFields({ type, config, onChange }: Props) {
  const update = (key: string, value: unknown) => onChange({ ...config, [key]: value });
  return <div className="runtime-config-grid">{Object.entries(defaults[type] ?? {}).map(([key, fallback]) => {
    const value = config[key] ?? fallback;
    if (key === "slotGroups") return null;
    if (key === "tasks") {
      const tasks = (Array.isArray(value) ? value : []).map((item) => typeof item === "string" ? { title: item, description: "", dueDate: "" } : item as { title: string; description: string; dueDate: string });
      return <fieldset key={key}><legend>预配置任务</legend>{tasks.map((task, index) => <div className="runtime-form" key={index}>
        <label>任务标题<input value={task.title} required maxLength={160} onChange={(e) => update(key, tasks.map((row, i) => i === index ? { ...row, title: e.target.value } : row))}/></label>
        <label>任务说明<textarea value={task.description} maxLength={2000} rows={2} onChange={(e) => update(key, tasks.map((row, i) => i === index ? { ...row, description: e.target.value } : row))}/></label>
        <label>任务截止日期<input type="date" value={task.dueDate} onChange={(e) => update(key, tasks.map((row, i) => i === index ? { ...row, dueDate: e.target.value } : row))}/></label>
        <button type="button" className="small-secondary-button" onClick={() => update(key, tasks.filter((_, i) => i !== index))}>删除任务</button>
      </div>)}<button type="button" className="small-secondary-button" disabled={tasks.length >= 100} onClick={() => update(key, [...tasks, { title: "", description: "", dueDate: "" }])}>添加任务</button></fieldset>;
    }
    if (key === "options" || key === "slots") {
      const values = Array.isArray(value) ? value as string[] : String(value).split(/\r?\n/).filter(Boolean);
      const groups = (config.slotGroups ?? {}) as Record<string, string>;
      return <fieldset key={key}><legend>{key === "options" ? "投票选项" : "分工角色与分组"}</legend>{values.map((item, index) => <div className="dynamic-text-row" key={index}><input aria-label={`${key === "options" ? "选项" : "角色"} ${index + 1}`} value={item} required maxLength={key === "options" ? 100 : 80} onChange={(e) => { const next = values.map((row, i) => i === index ? e.target.value : row); onChange({ ...config, [key]: next, ...(key === "slots" ? { slotGroups: { ...groups, [e.target.value]: groups[item] ?? "" } } : {}) }); }}/>{key === "slots" && <input aria-label={`角色 ${index + 1} 的分组`} placeholder="分组（可选）" maxLength={80} value={groups[item] ?? ""} onChange={(e) => update("slotGroups", { ...groups, [item]: e.target.value })}/>}<button type="button" className="small-secondary-button" onClick={() => update(key, values.filter((_, i) => i !== index))}>删除</button></div>)}<button type="button" className="small-secondary-button" disabled={values.length >= (key === "options" ? 12 : 30)} onClick={() => update(key, [...values, ""])}>添加{key === "options" ? "选项" : "分工"}</button></fieldset>;
    }
    if (typeof value === "boolean") return <label key={key} className="runtime-check"><input type="checkbox" checked={value} onChange={(e) => update(key, e.target.checked)}/>{labels[key]}</label>;
    return <label key={key}>{labels[key]}{choices[key] ? <select value={String(value)} onChange={(e) => update(key, e.target.value)}>{choices[key].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select> : <input type={typeof value === "number" ? "number" : key === "deadline" || key === "dueDate" ? "date" : "text"} value={String(value)} required={key === "question"} maxLength={key === "question" ? 240 : undefined} min={key === "capacity" ? 0 : 1} max={key === "capacity" ? 1000 : key === "passThreshold" ? 100 : undefined} onChange={(e) => update(key, typeof value === "number" ? Number(e.target.value) : e.target.value)}/>}</label>;
  })}</div>;
}
