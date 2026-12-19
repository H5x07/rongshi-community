import type { ModuleType } from "./projects";

export type NormalizedModuleConfig = {
  config: Record<string, unknown>;
  vote?: { question: string; options: string[]; deadline: Date | null; anonymous: boolean; passThreshold: number };
};

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("模块配置无效");
  return value as Record<string, unknown>;
}

function text(value: unknown, max: number, label = "模块配置字段") {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") throw new Error(`${label}格式无效`);
  const result = value.trim();
  if (result.length > max) throw new Error(`${label}不能超过 ${max} 个字符`);
  return result;
}

function dateOnly(value: unknown, fieldName: string): Date | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new Error(`${fieldName}格式无效`);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error(`${fieldName}请使用日期格式`);
  const [, year, month, day] = match;
  const parsed = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 23, 59, 59, 999));
  if (parsed.getUTCFullYear() !== Number(year) || parsed.getUTCMonth() !== Number(month) - 1 || parsed.getUTCDate() !== Number(day)) throw new Error(`${fieldName}不是有效日期`);
  return parsed;
}

export function normalizeOptions(value: unknown) {
  const candidates = Array.isArray(value) ? value : typeof value === "string" ? value.split(/\r?\n/) : [];
  const options = candidates.map((option) => text(option, 100, "投票选项")).filter(Boolean);
  if (options.length < 2 || options.length > 12) throw new Error("投票选项需要 2 至 12 项");
  const unique = new Set(options.map((option) => option.toLocaleLowerCase()));
  if (unique.size !== options.length) throw new Error("投票选项不能重复");
  return options;
}

export function normalizeModuleConfig(type: ModuleType, value: unknown): NormalizedModuleConfig {
  const input = record(value);
  if (type === "recruitment") {
    const capacity = input.capacity === undefined || input.capacity === "" ? 0 : Number(input.capacity);
    if (!Number.isInteger(capacity) || capacity < 0 || capacity > 1000) throw new Error("招募人数上限需为 0 至 1000 的整数，0 表示不限");
    const approval = input.approval ?? "manual";
    if (approval !== "manual" && approval !== "open") throw new Error("招募审批方式无效");
    return { config: { capacity, approval } };
  }
  if (type === "vote") {
    const question = text(input.question, 240, "投票问题");
    if (!question) throw new Error("投票问题必填");
    const options = normalizeOptions(input.options);
    const deadlineValue = input.deadline;
    const deadline = dateOnly(deadlineValue, "投票截止日期");
    const anonymous = input.anonymous === true;
    const passRule = input.passRule ?? "majority";
    if (passRule !== "majority" && passRule !== "twoThirds" && passRule !== "threshold") throw new Error("投票通过规则无效");
    const passThreshold = passRule === "twoThirds" ? 67 : passRule === "majority" ? 50 : Number(input.passThreshold ?? 50);
    if (!Number.isInteger(passThreshold) || passThreshold < 1 || passThreshold > 100) throw new Error("投票通过阈值需为 1 至 100 的整数百分比");
    const settlementMode = input.settlementMode ?? "threshold";
    if (settlementMode !== "best" && settlementMode !== "threshold") throw new Error("投票结算形式无效");
    return { config: { question, options, deadline: typeof deadlineValue === "string" ? deadlineValue : "", anonymous, passRule, passThreshold, settlementMode }, vote: { question, options, deadline, anonymous, passThreshold } };
  }
  if (type === "proposal") {
    return { config: { reviewRequired: input.reviewRequired !== false } };
  }
  if (type === "assignment") {
    const mode = input.mode ?? "manual";
    if (mode !== "manual" && mode !== "selfSelect") throw new Error("分工方式无效");
    const slots = (Array.isArray(input.slots) ? input.slots : typeof input.slots === "string" ? input.slots.split(/\r?\n/) : [])
      .map((slot) => text(slot, 80, "角色名称")).filter(Boolean);
    if (slots.length > 30) throw new Error("分工角色最多 30 个");
    if (new Set(slots.map((slot) => slot.toLocaleLowerCase())).size !== slots.length) throw new Error("分工角色不能重名");
    const rawGroups = input.slotGroups === undefined ? {} : record(input.slotGroups);
    const slotGroups = Object.fromEntries(slots.map((name) => [name, text(rawGroups[name], 80, "分工组名")]));
    return { config: { mode, slots, slotGroups } };
  }
  if (type === "task") {
    const claimMode = input.claimMode ?? "assigned";
    if (claimMode !== "open" && claimMode !== "assigned") throw new Error("任务认领方式无效");
    const dueDate = input.dueDate;
    dateOnly(dueDate, "任务截止日期");
    const rawTasks = (Array.isArray(input.tasks) ? input.tasks : typeof input.tasks === "string" ? input.tasks.split(/\r?\n/).filter(Boolean) : []).map((item) => { if (typeof item !== "string") return item; const [title, description = "", taskDue = ""] = item.split("|"); return { title, description, dueDate: taskDue }; });
    if (rawTasks.length > 100) throw new Error("预配置任务最多 100 项");
    const tasks = rawTasks.map((item) => {
      const row = record(item);
      const title = text(row.title, 160, "任务标题");
      if (!title) throw new Error("预配置任务标题必填");
      const description = text(row.description, 2000, "任务说明");
      const taskDate = row.dueDate ? dateOnly(row.dueDate, "任务截止日期") : dueDate ? dateOnly(dueDate, "任务截止日期") : null;
      return { title, description, dueDate: taskDate ? taskDate.toISOString().slice(0, 10) : "" };
    });
    if (new Set(tasks.map((task) => task.title.toLocaleLowerCase())).size !== tasks.length) throw new Error("预配置任务标题不能重复");
    return { config: { claimMode, dueDate: typeof dueDate === "string" ? dueDate : "", tasks } };
  }
  throw new Error("不支持的模块类型");
}

export function parseDateOnlyEnd(value: unknown, fieldName: string) {
  return dateOnly(value, fieldName);
}
