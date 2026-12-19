import type { IdeaGraph, IdeaNode } from "../../lib/ideas";

export type AiAction = "connect" | "layout" | "expand" | "brainstorm" | "feasibility" | "document";
export type EdgeSuggestion = { relationMode?: "complete" | "judge"; id: string; runId: number; type: "edge"; source: string; target: string; label: string; reason: string; confidence: number };
export type NodeSuggestion = { id: string; runId: number; type: "node"; kind: IdeaNode["kind"]; body: string; parent: string; reason: string; label?: string };
export type ReviewSuggestion = { relationMode?: "complete" | "judge"; id: string; runId: number; type: "review"; edgeId: string; source: string; target: string; oldLabel: string; verdict: "keep" | "relabel" | "remove"; label: string; reason: string };
export type Suggestion = EdgeSuggestion | NodeSuggestion | ReviewSuggestion;
export type Size = { width: number; height: number };
export type Ghost = NodeSuggestion & { x: number; y: number };
export type LayoutPreview = { runId: number; scope?: "all" | "branch"; positions: { id: string; x: number; y: number }[] };
export const dimensionLabels = { goal: "目标", resource: "资源", time: "时间", skill: "技能", dependency: "依赖", risk: "风险" };
export const verdictLabels = { go: "立项", ferment: "发酵", split: "拆分", drop: "放弃" };
export type Feasibility = { dimensions: Record<keyof typeof dimensionLabels, number>; reasons: Record<keyof typeof dimensionLabels, string>; verdict: keyof typeof verdictLabels; suggestion: string; assessedAt: number };
export type AiDocument = { kind: "charter" | "prd" | "suggestion" | "intro"; title: string; bodyMd: string; version?: number; createdAt?: string };

// Display-only fallback; never rewrite persisted user nodes automatically.
export function plainNodeText(body: string) { return body.replace(/^[\t ]*#+[\t ]*/gm, ""); }

// Account for measured, multi-line nodes and every previously placed ghost.
export function placeGhosts(graph: IdeaGraph, suggestions: Suggestion[], sizes: Record<string, Size> = {}, fixed: ReadonlyMap<string, Ghost> = new Map()): Ghost[] {
  const occupied = graph.nodes.map((n) => ({ ...n, width: sizes[n.id]?.width ?? n.nodeWidth ?? 220, height: sizes[n.id]?.height ?? 160 }));
  for (const s of suggestions) {
    const g = fixed.get(s.id);
    if (g) occupied.push({ ...g, id: `ai-${s.id}`, width: sizes[`ai-${s.id}`]?.width ?? 220, height: Math.max(160, sizes[`ai-${s.id}`]?.height ?? 0), collapsed: false, aiGenerated: true });
  }
  const result: Ghost[] = [];
  for (const s of suggestions) {
    if (s.type !== "node") continue;
    const existing = fixed.get(s.id);
    if (existing) { result.push({ ...s, x: existing.x, y: existing.y }); continue; }
    const parent = occupied.find((n) => n.id === s.parent);
    if (!parent) continue;
    let x = parent.x, y = parent.y;
    // Reserve the maximum body height even after measurement: editing a short
    // ghost into a long accepted node must not overlap its next suggestion.
    const measured = sizes[`ai-${s.id}`];
    const size = { width: measured?.width ?? 220, height: Math.max(160, measured?.height ?? 0) };
    // Nearest free ring, deterministic clockwise slots; never a fixed corner/queue.
    search: for (let ring = 1; ; ring++) {
      const radius = ring * 300, slots = Math.max(8, ring * 8);
      for (let slot = 0; slot < slots; slot++) {
        const angle = slot * Math.PI * 2 / slots;
        x = parent.x + parent.width / 2 + Math.cos(angle) * radius - size.width / 2;
        y = parent.y + parent.height / 2 + Math.sin(angle) * radius - size.height / 2;
        if (!occupied.some((n) => x < n.x + n.width + 24 && x + size.width + 24 > n.x && y < n.y + n.height + 24 && y + size.height + 24 > n.y)) break search;
      }
    }
    result.push({ ...s, x, y });
    occupied.push({ id: `ai-${s.id}`, x, y, ...size, kind: s.kind, body: s.body, collapsed: false, aiGenerated: true });
  }
  return result;
}

export function validSuggestions(graph: IdeaGraph, suggestions: Suggestion[]) {
  const ids = new Set(graph.nodes.map((n) => n.id));
  return suggestions.filter((s) => s.type === "review" ? graph.edges.some((e) => e.id === s.edgeId && (!s.relationMode || (s.relationMode === "complete" ? !e.label.trim() && s.verdict === "relabel" && !!s.label.trim() : !!e.label.trim() && e.label === s.oldLabel))) : s.type === "node" ? ids.has(s.parent) && !!s.body.trim() : s.relationMode !== "judge" && !!s.label.trim() && s.source !== s.target && ids.has(s.source) && ids.has(s.target) && !graph.edges.some((e) => e.kind === "link" && e.source === s.source && e.target === s.target));
}

export function acceptSuggestions(graph: IdeaGraph, suggestions: Suggestion[], ghosts: Ghost[], id: () => string, fallbackLabel = ""): IdeaGraph {
  const next: IdeaGraph = { nodes: graph.nodes.map((n) => ({ ...n })), edges: graph.edges.map((e) => ({ ...e })) };
  for (const s of validSuggestions(next, suggestions)) {
    if (s.type === "review") {
      if (s.verdict === "remove") next.edges = next.edges.filter((e) => e.id !== s.edgeId);
      if (s.verdict === "relabel") next.edges = next.edges.map((e) => e.id === s.edgeId ? { ...e, label: s.label } : e);
    } else if (s.type === "edge") {
      if (!next.edges.some((e) => e.kind === "link" && e.source === s.source && e.target === s.target)) next.edges.push({ id: id(), source: s.source, target: s.target, label: s.label, kind: "link", aiGenerated: true });
    } else {
      const point = ghosts.find((n) => n.id === s.id);
      if (!point) continue;
      const nodeId = id();
      next.nodes.push({ id: nodeId, kind: "idea", body: s.body, x: point.x, y: point.y, collapsed: false, aiGenerated: true });
      next.nodes = next.nodes.map((n) => n.id === s.parent ? { ...n, collapsed: false } : n);
      next.edges.push({ id: id(), source: s.parent, target: nodeId, label: s.label?.trim() || fallbackLabel.trim(), kind: "tree", aiGenerated: true });
    }
  }
  return next;
}

export function previewLayout(graph: IdeaGraph, positions: LayoutPreview["positions"]): IdeaGraph {
  const points = new Map(positions.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)).map((p) => [p.id, p]));
  return { ...graph, nodes: graph.nodes.map((n) => { const p = points.get(n.id); return p ? { ...n, x: p.x, y: p.y } : n; }) };
}
