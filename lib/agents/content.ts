import { createHash } from "node:crypto";
import { and, desc, eq, isNull, or } from "drizzle-orm";
import { db } from "../db";
import { users, projectMembers, projects, projectStages, projectModules, projectHistory, ideaDocuments } from "../db/schema";
import * as community from "../community-content";
import * as ideas from "../ideas";
import * as todos from "../personal-todos";
import { createProjectProposal, createProjectTask, createTaskUpdate } from "../project-runtime";
import { readProjectRuntime, readProjectWorkflow } from "../projects";
import { normalizeModuleConfig } from "../project-config";
import { syncModuleResources } from "../project-workflow";
import { requireProjectManager } from "../project-permissions";
import { defaultNodeStyle } from "../../app/ideas/node-style";

type Tool = { scope: string; description: string; inputSchema: Record<string, unknown>; run: (userId: number, args: Record<string, unknown>) => unknown; publicWrite?: boolean };
export const contentTools: Record<string, Tool> = Object.create(null);

type Field = { type: "string" | "integer" | "number"; minimum?: number; maximum?: number; minLength?: number; maxLength?: number; enum?: readonly string[]; optional?: boolean };
type Value<F extends Field> = F extends { enum: readonly (infer S)[] } ? S : F["type"] extends "string" ? string : number;
type Args<P extends Record<string, Field>> = { [K in keyof P]: P[K] extends { optional: true } ? Value<P[K]> | undefined : Value<P[K]> };
const id = { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER } as const;
const coord = { type: "number", minimum: -1e7, maximum: 1e7 } as const;
const str = (maxLength: number, minLength = 1) => ({ type: "string", minLength, maxLength } as const);
const choice = <const T extends string[]>(...values: T) => ({ type: "string", enum: values } as const);
const opt = <F extends Field>(field: F) => ({ ...field, optional: true } as const);
const page = { limit: opt({ ...id, maximum: 100 }), offset: opt({ ...id, minimum: 0 }) };
function slice<T>(items: T[], { offset = 0, limit = 30 }: Args<typeof page>) { return items.slice(offset, offset + limit); }
function valid(f: Field, v: unknown) {
  if (f.type === "string") return typeof v === "string" && (!f.minLength || !!v.trim()) && v.length <= (f.maxLength ?? Infinity) && (!f.enum || f.enum.includes(v));
  return typeof v === "number" && Number.isFinite(v) && (f.type !== "integer" || Number.isSafeInteger(v)) && v >= f.minimum! && v <= f.maximum!;
}
function tool<const P extends Record<string, Field>>(name: `${"community" | "ideas" | "projects" | "todos"}.${string}`, mode: "read" | "write" | "public", description: string, fields: P, execute: (userId: number, args: Args<P>) => unknown) {
  const properties = Object.fromEntries(Object.entries(fields).map(([k, { optional: _optional, ...schema }]) => [k, schema]));
  const required = Object.keys(fields).filter(k => !fields[k].optional);
  contentTools[name] = {
    scope: `${name.split(".")[0]}:${mode === "read" ? "read" : "write"}`, description,
    ...(mode === "public" ? { publicWrite: true } : {}),
    inputSchema: { type: "object", properties, required, additionalProperties: false },
    run(userId, args) {
      if (!valid(id, userId) || !args || typeof args !== "object" || Array.isArray(args) || ![null, Object.prototype].includes(Object.getPrototypeOf(args))) throw new Error("调用参数无效");
      const clean = Object.create(null);
      for (const key of Object.keys(args)) {
        const value = args[key];
        if (!Object.hasOwn(fields, key) || !valid(fields[key], value)) throw new Error(`无效参数：${key}`);
        clean[key] = value;
      }
      if (required.some(k => !Object.hasOwn(clean, k))) throw new Error("缺少必填参数");
      return db.$client.transaction(() => {
        const user = db.select({ disabled: users.disabledAt }).from(users).where(eq(users.id, userId)).get();
        if (!user || user.disabled) throw new Error("账号不可用");
        return execute(userId, clean);
      })();
    },
  };
}
function check(actual: number | string, expected: number | string) {
  if (actual !== expected) throw new Error("版本冲突，请重新读取后核对");
}
// Forum timestamps can collide within one millisecond. Bind edits to the exact visible text instead.
function revision(item: { id: number; body: string; title?: string }) {
  return createHash("sha256").update(JSON.stringify([item.id, item.title, item.body])).digest("hex");
}
function post(postId: number) {
  const row = community.getForumPost(postId);
  if (!row) throw new Error("主题不可用");
  return { ...row, version: revision(row), comments: row.comments.map(c => ({ ...c, version: revision(c) })) };
}
const title = str(160), body = str(5000), expectedRevision = str(64, 64);
tool("community.search", "read", "按关键词搜索已发布主题，省略 q 查看最新主题", { q: opt(str(120)), ...page }, (_, a) => {
  const q = a.q?.trim().toLowerCase() ?? "";
  return slice(community.listForumPosts().filter(p => [p.title, p.body, p.author, p.category, p.tags].some(s => s?.toLowerCase().includes(q))), a);
});
tool("community.getPost", "read", "读取已发布主题和可见评论及各自版本", { postId: id }, (_, a) => post(a.postId));
tool("community.createPost", "public", "发表论坛主题，tags 用英文逗号分隔", { title, body: str(20000), category: opt(str(50)), tags: opt(str(247)) }, (u, a) => {
  const tags = a.tags?.split(",") ?? [];
  if (tags.length > 8 || tags.some(t => !t.trim() || t.trim().length > 30)) throw new Error("标签最多 8 个，每个 1–30 字");
  return community.createForumPost(u, a.title, a.body, a.category, a.tags);
});
tool("community.editPost", "public", "修改自己发布的主题，传入 getPost 返回的 version", { postId: id, title, body: str(20000), expectedVersion: expectedRevision }, (u, a) => {
  const row = post(a.postId);
  if (row.authorId !== u) throw new Error("只能编辑自己的主题");
  check(row.version, a.expectedVersion);
  community.editForumPost(u, "member", row.id, a.title, a.body);
  return { id: row.id };
});
tool("community.createComment", "public", "评论主题或回复同主题评论", { postId: id, body, parentId: opt(id) }, (u, a) => community.createForumComment(u, a.postId, a.body, a.parentId));
tool("community.editComment", "public", "修改自己的可见评论，传入评论版本", { postId: id, commentId: id, body, expectedVersion: expectedRevision }, (u, a) => {
  const row = post(a.postId).comments.find(c => c.id === a.commentId && c.authorId === u);
  if (!row) throw new Error("只能编辑自己的可见评论");
  check(row.version, a.expectedVersion);
  community.editForumComment(u, "member", row.id, a.body);
  return { id: row.id };
});
tool("community.listSuggestions", "read", "读取公开讨论中的社区共建建议", page, (u, a) => slice(community.listCommunityEntries(u).filter(entry => entry.status === "discussion"), a));
tool("community.createSuggestion", "public", "发布社区共建建议", { type: choice("feature", "optimization", "bug", "source"), title, body }, (u, a) => community.createCommunityEntry(u, a.type, a.title, a.body));

function idea(u: number, ideaId: number, edit = false) {
  const item = ideas.readIdea(ideaId, u);
  if (!item || (edit && item.idea.ownerId !== u)) throw new Error("想法不存在或不可编辑");
  if (edit && item.idea.status === "archived") throw new Error("已归档的想法只读");
  return { ...item, version: item.idea.lastTouchedAt.getTime(), metadataVersion: revision({ id: ideaId, body: JSON.stringify(item.idea) }) };
}
const graphFields = { ideaId: id, expectedVersion: id };
const nodeFields = { ...graphFields, body: str(10000), x: opt(coord), y: opt(coord) };
const edgeFields = { ...graphFields, label: opt(str(100, 0)), kind: opt(choice("tree", "link")) };
tool("ideas.list", "read", "列出自己的和团队可见的想法", page, (u, a) => slice(ideas.listIdeas(u), a));
tool("ideas.get", "read", "读取想法、图谱和版本，节点及连线 ID 为十进制字符串", { ideaId: id }, (u, a) => idea(u, a.ideaId));
tool("ideas.create", "write", "创建私人想法和根节点", { title: str(200) }, (u, a) => {
  const id = ideas.createIdea(u, a.title);
  return { id, ...idea(u, id) };
});
tool("ideas.edit", "write", "修改自己想法的标题，expectedVersion 使用 metadataVersion", { ideaId: id, title: str(200), expectedVersion: expectedRevision }, (u, a) => {
  check(idea(u, a.ideaId, true).metadataVersion, a.expectedVersion);
  ideas.updateIdea(a.ideaId, u, { title: a.title.trim() });
  return { id: a.ideaId, metadataVersion: idea(u, a.ideaId).metadataVersion };
});
function save(u: number, a: Args<typeof graphFields>, mutate: (graph: ideas.IdeaGraph) => { node?: string; edge?: string }) {
  const { graph, version } = idea(u, a.ideaId, true);
  check(version, a.expectedVersion);
  const target = mutate(graph);
  const result = ideas.saveIdeaGraph(a.ideaId, u, graph, version);
  return { id: Number(target.node ? result.nodeIds[target.node] : result.edgeIds[target.edge!]), version: result.version };
}
tool("ideas.addNode", "write", "添加想法节点，expectedVersion 使用图谱 version", nodeFields, (u, a) => save(u, a, graph => {
  graph.nodes.push({ ...defaultNodeStyle, id: "-1", kind: "idea", body: a.body, x: a.x ?? 0, y: a.y ?? 0, collapsed: false, aiGenerated: true });
  return { node: "-1" };
}));
tool("ideas.editNode", "write", "编辑指定节点正文和可选坐标，nodeId 传正整数", { ...nodeFields, nodeId: id }, (u, a) => save(u, a, graph => {
  const n = graph.nodes.find(n => n.id === String(a.nodeId));
  if (!n) throw new Error("节点不属于该想法");
  Object.assign(n, { body: a.body, x: a.x ?? n.x, y: a.y ?? n.y, aiGenerated: true });
  return { node: n.id };
}));
tool("ideas.addEdge", "write", "新增连线，source、target 传节点正整数 ID，默认 link", { ...edgeFields, source: id, target: id }, (u, a) => save(u, a, graph => {
  graph.edges.push({ id: "-1", source: String(a.source), target: String(a.target), kind: a.kind ?? "link", label: a.label ?? "", aiGenerated: true });
  return { edge: "-1" };
}));
tool("ideas.editEdge", "write", "修改连线的标签、类型或端点", { ...edgeFields, edgeId: id, source: opt(id), target: opt(id) }, (u, a) => save(u, a, graph => {
  const e = graph.edges.find(e => e.id === String(a.edgeId));
  if (!e || [a.label, a.kind, a.source, a.target].every(v => v === undefined)) throw new Error("连线或修改内容无效");
  Object.assign(e, { source: String(a.source ?? e.source), target: String(a.target ?? e.target), kind: a.kind ?? e.kind, label: a.label ?? e.label, aiGenerated: true });
  return { edge: e.id };
}));
const docKind = choice("charter", "prd", "suggestion", "intro");
tool("ideas.listDocuments", "read", "读取想法的项目书、需求、建议和介绍书版本", { ideaId: id, ...page }, (u, a) => {
  idea(u, a.ideaId);
  return db.select({ id: ideaDocuments.id, kind: ideaDocuments.kind, title: ideaDocuments.title, bodyMd: ideaDocuments.bodyMd, version: ideaDocuments.version }).from(ideaDocuments).where(eq(ideaDocuments.ideaId, a.ideaId)).orderBy(desc(ideaDocuments.id)).limit(a.limit ?? 30).offset(a.offset ?? 0).all();
});
tool("ideas.createDocument", "write", "向自己的想法追加文档版本，expectedVersion 为同类最新版本，首次填 0", { ideaId: id, kind: docKind, title: str(200), bodyMd: str(10000), expectedVersion: { ...id, minimum: 0 } }, (u, a) => {
  idea(u, a.ideaId, true);
  const last = db.select({ version: ideaDocuments.version }).from(ideaDocuments).where(and(eq(ideaDocuments.ideaId, a.ideaId), eq(ideaDocuments.kind, a.kind))).orderBy(desc(ideaDocuments.version)).get();
  check(last?.version ?? 0, a.expectedVersion);
  const now = new Date();
  return db.insert(ideaDocuments).values({ ideaId: a.ideaId, kind: a.kind, title: a.title, bodyMd: a.bodyMd, version: a.expectedVersion + 1, model: "agent", createdAt: now, updatedAt: now }).returning({ id: ideaDocuments.id, version: ideaDocuments.version }).get();
});

const projectFields = { projectId: id, moduleId: id };
function myProjects(u: number) {
  return db.select({ id: projects.id, name: projects.name, status: projects.status, ownerId: projects.ownerId }).from(projects)
    .leftJoin(projectMembers, and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, u), eq(projectMembers.status, "active")))
    .where(and(isNull(projects.deletedAt), or(eq(projects.ownerId, u), eq(projectMembers.userId, u)))).orderBy(desc(projects.id)).all();
}
tool("projects.list", "read", "列出自己拥有或仍参与的项目", page, (u, a) => slice(myProjects(u), a));
tool("projects.get", "read", "读取参与项目的阶段、模块、提案、任务进展和公告文档", { projectId: id }, (u, a) => {
  if (!myProjects(u).some(p => p.id === a.projectId)) throw new Error("项目不可用");
  const workflow = readProjectWorkflow(a.projectId), runtime = readProjectRuntime(a.projectId, u);
  if (!workflow || !runtime?.isMember) throw new Error("项目不可用");
  return { ...workflow.project, canManage: runtime.canManage,
    stages: workflow.stages.filter(s => s.status !== "archived").map(s => ({ id: s.id, name: s.name, status: s.status, description: s.description,
      modules: s.modules.filter(m => m.status === "active").map(m => {
        const data = runtime.runtimeByModule[m.id];
        return { id: m.id, type: m.moduleType, name: m.displayName, status: m.runtimeStatus, proposals: m.runtimeStatus !== "pending" ? data?.proposals : undefined, tasks: m.runtimeStatus !== "pending" ? data?.tasks : undefined };
      }) })),
    announcements: community.listProjectContent(a.projectId).filter(c => c.kind === "announcement") };
});
// A restricted preset of saveProject: member projects only, no management transitions.
tool("projects.create", "public", "创建个人发起的项目，默认提案和任务模块待开启", { name: str(120), detail: str(500), stageName: opt(str(80)) }, (u, a) => db.transaction(tx => {
  const now = new Date(), times = { createdAt: now, updatedAt: now }, name = a.name.trim();
  const { id: projectId } = tx.insert(projects).values({ name, detail: a.detail.trim(), source: "member", status: "active", ownerId: u, ...times }).returning({ id: projects.id }).get();
  tx.insert(projectMembers).values({ projectId, userId: u, role: "owner", status: "active", joinedAt: now, ...times }).run();
  tx.insert(projectHistory).values({ projectId, actorId: u, kind: "project_created", detail: name, createdAt: now }).run();
  const { id: stageId } = tx.insert(projectStages).values({ projectId, name: a.stageName?.trim() ?? "项目执行", orderIndex: 0, status: "current", ...times }).returning({ id: projectStages.id }).get();
  (["proposal", "task"] as const).forEach((moduleType, orderIndex) => {
    const normalized = normalizeModuleConfig(moduleType, {});
    const module = tx.insert(projectModules).values({ projectId, stageId, moduleType, orderIndex, displayName: moduleType === "proposal" ? "提案" : "任务", config: JSON.stringify(normalized.config), status: "active", runtimeStatus: "pending", ...times }).returning({ id: projectModules.id }).get();
    syncModuleResources(tx, projectId, module.id, moduleType, normalized, now, u);
  });
  return { id: projectId };
}));
tool("projects.createProposal", "public", "向运行中的提案模块提交提案", { ...projectFields, title, body }, (u, a) => ({ id: createProjectProposal(u, a.projectId, a.moduleId, a.title, a.body).id }));
tool("projects.createTask", "public", "项目负责人或项目管理员创建任务，dueDate 为 YYYY-MM-DD", { ...projectFields, title, description: opt(str(2000)), dueDate: opt(str(10, 10)) }, (u, a) => ({ id: createProjectTask(u, a.projectId, a.moduleId, a.title, a.description ?? "", a.dueDate ?? "").id }));
tool("projects.createProgress", "public", "任务负责人或项目管理者提交进度或反馈", { ...projectFields, taskId: id, body: str(10000), kind: opt(choice("progress", "feedback")) }, (u, a) => ({ id: createTaskUpdate(u, a.projectId, a.moduleId, a.taskId, a.body, a.kind ?? "progress").id }));
tool("projects.createDocument", "public", "项目管理者将文档作为项目公告发布，标题和正文合计含格式最多 10000 字", { projectId: id, title, body: str(10000) }, (u, a) => {
  const { project } = requireProjectManager(a.projectId, u);
  if (project.status !== "active") throw new Error("项目当前不可写");
  return community.createProjectContent(u, a.projectId, "announcement", `# ${a.title.trim()}\n\n${a.body.trim()}`);
});

tool("todos.list", "read", "读取自己的个人待办", page, (u, a) => slice(todos.listPersonalTodos(u), a));
tool("todos.create", "write", "创建个人待办", { title }, (u, a) => todos.createPersonalTodo(u, a.title));
tool("todos.complete", "write", "将自己的指定待办标为完成", { todoId: id }, (u, a) => {
  const row = todos.setPersonalTodoCompleted(u, a.todoId, true);
  if (!row) throw new Error("待办不存在");
  return row;
});
