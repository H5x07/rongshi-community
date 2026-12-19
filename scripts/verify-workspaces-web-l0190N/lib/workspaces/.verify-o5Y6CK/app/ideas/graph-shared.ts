import type { IdeaGraph } from "../../lib/ideas";
import { validNodeStyle } from "./node-style";

export const IDEA_LIMITS = { nodes: 500, edges: 2000 } as const;
export type IdeaDraft = IdeaGraph & { baseVersion: number; savedAt: number };
export const ideaDraftKey = (id: number) => `idea-draft:${id}`;
export function parseIdeaDraft(raw: string | null): IdeaDraft | null {
  try {
    const value = raw ? JSON.parse(raw) : null;
    if (!value || !Array.isArray(value.nodes) || !Array.isArray(value.edges) || !Number.isSafeInteger(value.baseVersion) || !Number.isFinite(value.savedAt)) return null;
    if (!value.nodes.every((n: unknown) => !!n && typeof n === "object" && validNodeStyle(n))) return null;
    return value as IdeaDraft;
  } catch { return null; }
}
export function ideaLimitMessage(graph: IdeaGraph, nodes = 0, edges = 0) {
  if (nodes > 0 && graph.nodes.length + nodes > IDEA_LIMITS.nodes) return `节点已达上限 ${IDEA_LIMITS.nodes}，先删一些再加。`;
  if (edges > 0 && graph.edges.length + edges > IDEA_LIMITS.edges) return `连线已达上限 ${IDEA_LIMITS.edges}，先删一些再加。`;
  return "";
}
export function canEditIdea(idea: { ownerId: number; visibility: string }, user: { id: number; role: string }) {
  return idea.ownerId === user.id || (user.role === "admin" && idea.visibility === "team");
}
