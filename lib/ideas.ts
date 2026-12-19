import { and, asc, desc, eq, or, sql } from "drizzle-orm";
import { db } from "./db";
import { ideas, ideaNodes, ideaEdges, projects, projectStages, projectMembers, projectHistory, userAiCredentials, users } from "./db/schema";
import { encryptAiKey, decryptAiKey, aiConfigReady } from "./ai-crypto";
import { IDEA_LIMITS, canEditIdea } from "../app/ideas/graph-shared";
import { defaultNodeStyle, validNodeStyle, type NodeStyle } from "../app/ideas/node-style";
export { IDEA_LIMITS } from "../app/ideas/graph-shared";

export const nodeKinds = ["root", "idea", "question", "risk", "resource", "task", "note"] as const;
export type IdeaNode = NodeStyle & { id: string; kind: typeof nodeKinds[number]; body: string; x: number; y: number; collapsed: boolean; aiGenerated: boolean };
export type IdeaEdge = { id: string; source: string; target: string; label: string; kind: "tree" | "link"; aiGenerated: boolean };
export type IdeaGraph = { nodes: IdeaNode[]; edges: IdeaEdge[] };
export class IdeaError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
function text(value: unknown, max: number, required = false): string {
  if (typeof value !== "string" || value.length > max || (required && !value.trim())) throw new IdeaError("内容不完整或过长");
  return value;
}
function owner(ideaId: number, userId: number) {
  if (!Number.isSafeInteger(ideaId) || ideaId < 1) throw new IdeaError("想法不存在", 404);
  const idea = db.select().from(ideas).where(eq(ideas.id, ideaId)).get();
  const user = db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, userId)).get();
  if (!idea || !user || !canEditIdea(idea, user)) throw new IdeaError("想法不存在", 404);
  return idea;
}
export function readIdea(ideaId: number, userId: number) {
  if (!Number.isSafeInteger(ideaId) || ideaId < 1) return null;
  const idea = db.select().from(ideas).where(and(eq(ideas.id, ideaId), or(eq(ideas.ownerId, userId), eq(ideas.visibility, "team")))).get();
  if (!idea) return null;
  const nodes = db.select().from(ideaNodes).where(eq(ideaNodes.ideaId, ideaId)).orderBy(asc(ideaNodes.id)).all();
  const edges = db.select().from(ideaEdges).where(eq(ideaEdges.ideaId, ideaId)).orderBy(asc(ideaEdges.id)).all();
  return { idea, graph: { nodes: nodes.map((n) => ({ id: String(n.id), kind: n.kind, body: n.body, x: n.x, y: n.y, collapsed: n.collapsed, aiGenerated: n.aiGenerated, fillColor: n.fillColor, textColor: n.textColor, fontSize: n.fontSize, nodeWidth: n.nodeWidth, shape: n.shape })), edges: edges.map((e) => ({ id: String(e.id), source: String(e.sourceId), target: String(e.targetId), kind: e.kind, label: e.label, aiGenerated: e.aiGenerated })) } satisfies IdeaGraph };
}
export function listIdeas(userId: number) {
  // Explicit outer qualification: single-table selections strip interpolated
  // column qualifiers, which otherwise binds "id" to the inner idea_nodes row.
  return db.select({ id: ideas.id, title: ideas.title, status: ideas.status, visibility: ideas.visibility, ownerId: ideas.ownerId, fermentNote: ideas.fermentNote, createdAt: ideas.createdAt, lastTouchedAt: ideas.lastTouchedAt, nodeCount: sql<number>`(select count(*) from idea_nodes where idea_nodes.idea_id = ideas.id)` })
    .from(ideas).where(or(eq(ideas.ownerId, userId), eq(ideas.visibility, "team"))).orderBy(desc(ideas.lastTouchedAt)).all();
}
export function listFermentingIdeas(userId: number) { return listIdeas(userId).filter((i) => i.status === "fermenting"); }
export function createIdea(userId: number, title: unknown) {
  const clean = text(title, 200, true).trim();
  return db.transaction((tx) => {
    const now = new Date();
    const idea = tx.insert(ideas).values({ ownerId: userId, title: clean, lastTouchedAt: now, createdAt: now, updatedAt: now }).returning().get();
    tx.insert(ideaNodes).values({ ideaId: idea.id, kind: "root", body: clean, createdAt: now, updatedAt: now }).run();
    return idea.id;
  });
}
function validateGraph(input: IdeaGraph) {
  if (!input || !Array.isArray(input.nodes) || !Array.isArray(input.edges)) throw new IdeaError("图数据无效");
  const validId = (id: unknown) => typeof id === "string" && /^-?[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id));
  const ids = new Set<string>();
  for (const n of input.nodes) {
    if (!n || !validId(n.id) || ids.has(n.id) || !nodeKinds.includes(n.kind) || !Number.isFinite(n.x) || !Number.isFinite(n.y) || Math.abs(n.x) > 1e7 || Math.abs(n.y) > 1e7 || typeof n.collapsed !== "boolean" || typeof n.aiGenerated !== "boolean") throw new IdeaError("节点数据无效");
    if (!validNodeStyle(n)) throw new IdeaError("节点样式无效：颜色须为 #RRGGBB，宽度 140–420，字号 12–28");
    text(n.body, 10000); ids.add(n.id);
  }
  const edgeIds = new Set<string>(), tuples = new Set<string>(), parent = new Map<string, string>();
  for (const e of input.edges) {
    if (!e || !validId(e.id) || edgeIds.has(e.id) || !ids.has(e.source) || !ids.has(e.target) || e.source === e.target || !["tree", "link"].includes(e.kind) || typeof e.aiGenerated !== "boolean") throw new IdeaError("连线数据无效，不能连接自身");
    text(e.label, 100);
    const tuple = `${e.source}/${e.target}/${e.kind}`;
    if (tuples.has(tuple)) throw new IdeaError("连线重复");
    if (e.kind === "tree") {
      if (parent.has(e.target)) throw new IdeaError("主干节点只能有一个父节点");
      parent.set(e.target, e.source);
    }
    tuples.add(tuple); edgeIds.add(e.id);
  }
  for (const id of ids) {
    const seen = new Set<string>(); let cursor: string | undefined = id;
    while (cursor !== undefined) {
      if (seen.has(cursor)) throw new IdeaError("主干不能形成环");
      seen.add(cursor); cursor = parent.get(cursor);
    }
  }
}
export function saveIdeaGraph(ideaId: number, userId: number, graph: IdeaGraph, expectedVersion?: number) {
  validateGraph(graph);
  return db.transaction((tx) => {
    const idea = owner(ideaId, userId);
    if (idea.status === "archived") throw new IdeaError("想法已归档，先恢复再编辑", 409);
    if (expectedVersion !== undefined && idea.lastTouchedAt.getTime() !== expectedVersion) throw new IdeaError("另一页已修改这颗想法。请先复制本页内容，再刷新核对，避免覆盖。", 409);
    const now = new Date(Math.max(Date.now(), idea.lastTouchedAt.getTime() + 1));
    const oldNodes = tx.select().from(ideaNodes).where(eq(ideaNodes.ideaId, ideaId)).all();
    const oldEdges = tx.select().from(ideaEdges).where(eq(ideaEdges.ideaId, ideaId)).all();
    if (graph.nodes.length > Math.max(IDEA_LIMITS.nodes, oldNodes.length) || graph.edges.length > Math.max(IDEA_LIMITS.edges, oldEdges.length)) throw new IdeaError(`图最多支持 ${IDEA_LIMITS.nodes} 个节点、${IDEA_LIMITS.edges} 条连线；超限旧图只能编辑或删减`);
    const nodeIds: Record<string, string> = {}, edgeIds: Record<string, string> = {};
    // Positive IDs must already belong to this graph. Never upsert another idea's rows.
    for (const n of graph.nodes) if (Number(n.id) > 0 && !oldNodes.some((o) => o.id === Number(n.id))) throw new IdeaError("节点不属于这个想法");
    for (const e of graph.edges) if (Number(e.id) > 0 && !oldEdges.some((o) => o.id === Number(e.id))) throw new IdeaError("连线不属于这个想法");
    for (const e of oldEdges) if (!graph.edges.some((n) => Number(n.id) === e.id)) tx.delete(ideaEdges).where(eq(ideaEdges.id, e.id)).run();
    for (const n of oldNodes) if (!graph.nodes.some((v) => Number(v.id) === n.id)) tx.delete(ideaNodes).where(eq(ideaNodes.id, n.id)).run();
    for (const n of graph.nodes) {
      const values = { fillColor: n.fillColor ?? defaultNodeStyle.fillColor, textColor: n.textColor ?? defaultNodeStyle.textColor, fontSize: n.fontSize ?? defaultNodeStyle.fontSize, nodeWidth: n.nodeWidth ?? defaultNodeStyle.nodeWidth, shape: n.shape ?? defaultNodeStyle.shape, kind: Number(n.id) > 0 ? oldNodes.find((o) => o.id === Number(n.id))!.kind : "idea" as const, body: n.body, x: n.x, y: n.y, collapsed: n.collapsed, aiGenerated: n.aiGenerated, updatedAt: now };
      if (Number(n.id) > 0) { tx.update(ideaNodes).set(values).where(eq(ideaNodes.id, Number(n.id))).run(); nodeIds[n.id] = n.id; }
      else nodeIds[n.id] = String(tx.insert(ideaNodes).values({ ...values, ideaId, createdAt: now }).returning({ id: ideaNodes.id }).get().id);
    }
    // Remove changed endpoints first, so exchanging two existing edges cannot hit the unique index halfway through.
    for (const e of graph.edges) {
      const old = oldEdges.find((o) => o.id === Number(e.id));
      if (old && (old.sourceId !== Number(nodeIds[e.source]) || old.targetId !== Number(nodeIds[e.target]) || old.kind !== e.kind)) tx.delete(ideaEdges).where(eq(ideaEdges.id, old.id)).run();
    }
    for (const e of graph.edges) {
      const values = { ideaId, sourceId: Number(nodeIds[e.source]), targetId: Number(nodeIds[e.target]), label: e.label, kind: e.kind, aiGenerated: e.aiGenerated, updatedAt: now };
      if (Number(e.id) > 0) {
        tx.insert(ideaEdges).values({ ...values, id: Number(e.id), createdAt: oldEdges.find((o) => o.id === Number(e.id))!.createdAt }).onConflictDoUpdate({ target: ideaEdges.id, set: values }).run(); edgeIds[e.id] = e.id;
      } else edgeIds[e.id] = String(tx.insert(ideaEdges).values({ ...values, createdAt: now }).returning({ id: ideaEdges.id }).get().id);
    }
    tx.update(ideas).set({ lastTouchedAt: now, updatedAt: now, status: idea.status === "seed" ? "growing" : idea.status }).where(eq(ideas.id, ideaId)).run();
    return { nodeIds, edgeIds, version: now.getTime() };
  });
}
export function updateIdea(ideaId: number, userId: number, input: { title?: string; visibility?: "private" | "team"; status?: "growing" | "fermenting" | "dropped" | "archived"; fermentNote?: string }) {
  return db.transaction((tx) => {
    const idea = owner(ideaId, userId);
    if (input.title !== undefined) text(input.title, 200, true);
    if (input.fermentNote !== undefined) text(input.fermentNote, 4000);
    if (input.visibility !== undefined && !["private", "team"].includes(input.visibility)) throw new IdeaError("可见范围无效");
    if (input.status !== undefined) {
      if (!["growing", "fermenting", "dropped", "archived"].includes(input.status) || idea.projectId) throw new IdeaError("已立项的想法不能更改状态");
      if (idea.status === "archived" && !["archived", "growing"].includes(input.status)) throw new IdeaError("归档的想法请先恢复再修改", 409);
    }
    const now = new Date(Math.max(Date.now(), idea.lastTouchedAt.getTime() + 1));
    tx.update(ideas).set({ ...input, updatedAt: now }).where(eq(ideas.id, ideaId)).run();
  });
}
// Also used before document generation; the transactional check remains authoritative.
export function assertIdeaPromotable(ideaId: number, userId: number) {
  const idea = owner(ideaId, userId);
  if (idea.status === "archived") throw new IdeaError("已归档的想法请先恢复再立项", 409);
  return idea;
}
export function promoteIdea(ideaId: number, userId: number, options: { project: boolean; documents: boolean }) {
  if (!options.project) throw new IdeaError("至少选一项");
  return db.transaction((tx) => {
    const idea = assertIdeaPromotable(ideaId, userId);
    if (idea.projectId) return idea.projectId; // idempotent: no duplicate projects
    const graph = readIdea(ideaId, userId)!.graph, now = new Date();
    const project = tx.insert(projects).values({ name: idea.title, detail: idea.summary || idea.title, ownerId: userId, source: "member", status: "draft", createdAt: now, updatedAt: now }).returning().get();
    tx.insert(projectMembers).values({ projectId: project.id, userId, role: "owner", status: "active", joinedAt: now, createdAt: now, updatedAt: now }).run();
    tx.insert(projectHistory).values({ projectId: project.id, actorId: userId, kind: "project_created", detail: `由想法「${idea.title}」立项`, createdAt: now }).run();
    const tree = graph.edges.filter((e) => e.kind === "tree");
    const roots = graph.nodes.filter((n) => !tree.some((e) => e.target === n.id));
    const queue = roots.map((n) => n.id), ordered: IdeaNode[] = [], seen = new Set<string>();
    while (queue.length) {
      const id = queue.shift()!; if (seen.has(id)) continue; seen.add(id);
      const node = graph.nodes.find((n) => n.id === id)!;
      if (node.kind !== "root" && tree.some((e) => e.source === id || e.target === id)) ordered.push(node);
      queue.push(...tree.filter((e) => e.source === id).map((e) => e.target));
    }
    const stages = ordered.length ? ordered : [{ body: idea.title }];
    stages.forEach((n, index) => tx.insert(projectStages).values({ projectId: project.id, name: n.body.trim().slice(0, 80) || "待确认", description: n.body, orderIndex: index, status: index === 0 ? "current" : "upcoming", createdAt: now, updatedAt: now }).run());
    tx.update(ideas).set({ projectId: project.id, status: "promoted", updatedAt: now }).where(eq(ideas.id, ideaId)).run();
    return project.id;
  });
}

// Explicit projection: ciphertext must never enter an RSC payload or JSON response.
export function listAiCredentials(userId: number) {
  return db.select({ id: userAiCredentials.id, label: userAiCredentials.label, baseUrl: userAiCredentials.baseUrl, model: userAiCredentials.model, keyHint: userAiCredentials.keyHint, isDefault: userAiCredentials.isDefault, lastCheckedAt: userAiCredentials.lastCheckedAt, lastCheckOk: userAiCredentials.lastCheckOk })
    .from(userAiCredentials).where(eq(userAiCredentials.userId, userId)).orderBy(desc(userAiCredentials.isDefault), asc(userAiCredentials.id)).all();
}
export function saveAiCredential(userId: number, input: { id?: number; label: string; baseUrl: string; model: string; key: string }) {
  if (!aiConfigReady()) throw new IdeaError("运维尚未完成 AI 配置，暂不能保存", 503);
  const label = text(input.label, 80, true).trim(), model = text(input.model, 200, true).trim();
  const baseUrl = text(input.baseUrl, 2000, true).trim();
  let url: URL; try { url = new URL(baseUrl); } catch { throw new IdeaError("端点地址无效"); }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new IdeaError("请填写不含凭据或参数的 HTTP 端点");
  const key = text(input.key, 4000).trim();
  return db.transaction((tx) => {
    const existing = input.id === undefined ? undefined : tx.select({ id: userAiCredentials.id }).from(userAiCredentials).where(and(eq(userAiCredentials.id, input.id), eq(userAiCredentials.userId, userId))).get();
    if (input.id !== undefined && !existing) throw new IdeaError("配置不存在", 404);
    if (!existing && !key) throw new IdeaError("请填写 API Key");
    if (tx.select({ id: userAiCredentials.id }).from(userAiCredentials).where(and(eq(userAiCredentials.userId, userId), eq(userAiCredentials.label, label))).all().some((c) => c.id !== existing?.id)) throw new IdeaError("名称已使用");
    const now = new Date(), values = { label, model, baseUrl, updatedAt: now, ...(key ? { keyCipher: encryptAiKey(key), keyHint: key.slice(-4), lastCheckedAt: null, lastCheckOk: null } : {}) };
    if (existing) tx.update(userAiCredentials).set({ ...values, lastCheckedAt: null, lastCheckOk: null }).where(eq(userAiCredentials.id, existing.id)).run();
    else tx.insert(userAiCredentials).values({ ...values, userId, keyCipher: values.keyCipher!, keyHint: values.keyHint!, isDefault: listAiCredentials(userId).length === 0, createdAt: now }).run();
  });
}
export function changeAiCredential(userId: number, id: number, action: "default" | "delete") {
  return db.transaction((tx) => {
    const own = and(eq(userAiCredentials.userId, userId), eq(userAiCredentials.id, id));
    const row = tx.select({ id: userAiCredentials.id, isDefault: userAiCredentials.isDefault }).from(userAiCredentials).where(own).get();
    if (!row) throw new IdeaError("配置不存在", 404);
    const now = new Date();
    if (action === "default") {
      tx.update(userAiCredentials).set({ isDefault: false, updatedAt: now }).where(eq(userAiCredentials.userId, userId)).run();
      tx.update(userAiCredentials).set({ isDefault: true, updatedAt: now }).where(own).run();
    } else if (action === "delete") {
      tx.delete(userAiCredentials).where(own).run();
      if (row.isDefault) {
        const next = listAiCredentials(userId)[0];
        if (next) tx.update(userAiCredentials).set({ isDefault: true, updatedAt: now }).where(and(eq(userAiCredentials.id, next.id), eq(userAiCredentials.userId, userId))).run();
      }
    } else throw new IdeaError("操作无效");
  });
}

export async function testAiCredential(userId: number, id: number) {
  if (!aiConfigReady()) throw new IdeaError("运维尚未完成 AI 配置，暂不能测试", 503);
  const own = and(eq(userAiCredentials.userId, userId), eq(userAiCredentials.id, id));
  const row = db.select().from(userAiCredentials).where(own).get();
  if (!row) throw new IdeaError("配置不存在", 404);
  let ok = false, status: number | null = null, message = "上游故障或端点不可达";
  try {
    const key = decryptAiKey(row.keyCipher);
    const response = await fetch(`${row.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(20000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: row.model, max_tokens: 1, messages: [{ role: "user", content: "ping" }] }),
    });
    status = response.status; ok = response.ok;
    // Never echo an upstream body: providers may include the submitted key in errors.
    message = ok ? "连接成功" : status === 401 || status === 403 ? "key 无效或无权限" : status === 429 ? "限流" : status >= 500 ? "上游故障或端点不可达" : "上游拒绝请求，请检查端点与模型配置";
    await response.body?.cancel();
  } catch { /* Network, timeout and decryption failures use a fixed, key-free message. */ }
  db.update(userAiCredentials).set({ lastCheckedAt: new Date(), lastCheckOk: ok }).where(own).run();
  return { ok, status, message: message.slice(0, 200) };
}
