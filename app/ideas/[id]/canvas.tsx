"use client";
import Link from "next/link";
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent } from "react";
import { Background, BaseEdge as FlowBaseEdge, ConnectionMode, Controls, EdgeLabelRenderer, Handle, MiniMap, Position, ReactFlow, useInternalNode, type Connection, type Edge, type EdgeProps, type Node, type NodeProps, type ReactFlowInstance } from "@xyflow/react";
import dagre from "dagre";
import "@xyflow/react/dist/style.css";
import type { IdeaGraph, IdeaNode } from "../../../lib/ideas";
import { ideaDraftKey, parseIdeaDraft, ideaLimitMessage, type IdeaDraft } from "../graph-shared";
import { defaultNodeStyle, nodePresentation, nodeShapes, type NodeStyle } from "../node-style";
import { acceptSuggestions, placeGhosts, previewLayout, validSuggestions, plainNodeText, dimensionLabels, verdictLabels, type Suggestion, type Ghost, type LayoutPreview, type Feasibility, type AiDocument, type AiAction } from "../suggestions";

// Keep server database/crypto imports out of the client bundle.
type FlowNode = Node<IdeaNode & { label: string }, "idea">;
type CanvasContextValue = { readOnly: boolean; editing: string | null; relationEditing: string | null; editRelation: (id: string | null) => void; edit: (id: string | null) => void; body: (id: string, body: string) => void; relation: (id: string, label: string) => void; collapse: (id: string) => void; inspect: (id: string) => void };
const CanvasContext = createContext<CanvasContextValue>(null!);
function BaseEdge(props: ComponentProps<typeof FlowBaseEdge>) {
  const id = `idea-arrow-${useId().replace(/:/g, "")}`;
  return <><defs><marker id={id} viewBox="0 0 12 12" refX="11" refY="6" markerWidth="12" markerHeight="12" orient="auto" markerUnits="userSpaceOnUse"><path d="M1 1 L11 6 L1 11 Z" fill={props.style?.stroke ?? "var(--edge-line)"}/></marker></defs><FlowBaseEdge {...props} markerEnd={`url(#${id})`}/></>;
}
function NodeSettings({ node, disabled, change }: { node: IdeaNode; disabled: boolean; change: (style: NodeStyle) => void }) {
  return <fieldset className="idea-node-settings" disabled={disabled}>
    <label>填充颜色<input type="color" aria-label="节点填充颜色" value={node.fillColor ?? "#FFFDF8"} onChange={(e) => change({ fillColor: e.target.value })}/></label>
    <label>文字颜色<input type="color" aria-label="节点文字颜色" value={node.textColor ?? "#1F1B16"} onChange={(e) => change({ textColor: e.target.value })}/></label>
    <small>文字按所选颜色显示；与填充太接近时请手动换色。</small>
    <label>宽度<input aria-label="节点宽度" type="range" min={140} max={420} step={10} value={node.nodeWidth ?? 220} onChange={(e) => change({ nodeWidth: Number(e.target.value) })}/><output>{node.nodeWidth ?? 220}px</output></label>
    <label data-setting="font">字号<input aria-label="节点字号" type="range" min={12} max={28} value={node.fontSize ?? 14} onChange={(e) => change({ fontSize: Number(e.target.value) })}/><output>{node.fontSize ?? 14}px</output></label>
    <label>形状<select aria-label="节点形状" value={node.shape ?? "rounded"} onChange={(e) => change({ shape: e.target.value as NodeStyle["shape"] })}>{nodeShapes.map((shape) => <option key={shape.id} value={shape.id}>{shape.label}</option>)}</select></label>
    <button type="button" className="text-button" onClick={() => change(defaultNodeStyle)}>恢复默认样式</button>
  </fieldset>;
}
function nodeText(body: string) {
  // Lightweight inline markdown. React escapes all text; raw HTML is never interpreted.
  return plainNodeText(body).split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, index) => part.startsWith("**") && part.endsWith("**") ? <strong key={index}>{part.slice(2, -2)}</strong> : part.startsWith("`") && part.endsWith("`") ? <code key={index}>{part.slice(1, -1)}</code> : part);
}
function NodeHandles({ disabled = false }: { disabled?: boolean }) {
  return <>{([Position.Top, Position.Right, Position.Bottom, Position.Left] as const).map((side) => <Handle key={side} id={side} data-handle-side={side} type="source" position={side} isConnectable={!disabled}/>)}</>;
}
function useFloatingPath(props: EdgeProps): [string, number, number] {
  const source = useInternalNode(props.source), target = useInternalNode(props.target);
  const box = (node: typeof source, x: number, y: number) => ({ x: node?.internals.positionAbsolute.x ?? x, y: node?.internals.positionAbsolute.y ?? y, w: node?.measured.width ?? 220, h: node?.measured.height ?? 100 });
  const a = box(source, props.sourceX, props.sourceY), b = box(target, props.targetX, props.targetY);
  const dx = b.x + b.w / 2 - a.x - a.w / 2, dy = b.y + b.h / 2 - a.y - a.h / 2;
  const intersect = (r: typeof a, sign: number) => {
    const scale = 1 / Math.max(Math.abs(dx) / (r.w / 2), Math.abs(dy) / (r.h / 2), .000001);
    return { x: r.x + r.w / 2 + sign * dx * scale, y: r.y + r.h / 2 + sign * dy * scale };
  };
  const start = intersect(a, 1), end = intersect(b, -1), length = Math.hypot(dx, dy) || 1;
  // Arrow tip stays outside the target's fill and border, even after reconnect.
  end.x -= dx / length * 10; end.y -= dy / length * 10;
  const bend = Math.min(24, length * .06), cx = (start.x + end.x) / 2 - dy / length * bend, cy = (start.y + end.y) / 2 + dx / length * bend;
  return [`M ${start.x},${start.y} Q ${cx},${cy} ${end.x},${end.y}`, (start.x + 2 * cx + end.x) / 4, (start.y + 2 * cy + end.y) / 4];
}
function IdeaNodeView({ id, data, selected }: NodeProps<FlowNode>) {
  const context = useContext(CanvasContext), input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { if (context.editing === id) { input.current?.focus(); input.current?.select(); } }, [context.editing, id]);
  return <div style={nodePresentation(data)} className={`idea-node ${data.kind === "root" ? "idea-node-root" : ""} ${data.aiGenerated ? "idea-node-ai" : ""} ${selected ? "idea-node-selected" : ""}`} onDoubleClick={() => { if (!context.readOnly) context.edit(id); }}>
    <NodeHandles disabled={context.readOnly}/>{data.kind === "root" && <div className="idea-node-kind">◆ 主题</div>}{context.editing === id && !context.readOnly ? <textarea className="nodrag nowheel" ref={input} defaultValue={data.body} aria-label="节点内容" maxLength={10000} onChange={(e) => context.body(id, e.target.value)} onBlur={(e) => { context.body(id, e.target.value); context.edit(null); }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) { e.preventDefault(); e.currentTarget.blur(); } }}/> : <div className="idea-node-body">{data.body ? nodeText(data.body) : "双击写点什么"}</div>}
    <button className="nodrag idea-node-fold" aria-label={data.collapsed ? "展开分支" : "折叠分支"} onClick={() => context.collapse(id)} disabled={context.readOnly}>{data.collapsed ? "+" : "−"}</button>
  </div>;
}
function RelationEdge(props: EdgeProps) {
  const context = useContext(CanvasContext), editing = context.relationEditing === props.id;
  const [path, x, y] = useFloatingPath(props);
  const anchor = useRef<SVGGElement>(null);
  // React Flow positions its reconnect hit areas at static handles. Move only
  // their SVG geometry to the floating path ends; retain its native drag logic.
  useLayoutEffect(() => {
    const points = path.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)?.map(Number);
    if (!points || points.length !== 6) return;
    const dx = points[4] - points[0], dy = points[5] - points[1], length = Math.hypot(dx, dy) || 1;
    for (const [side, offset] of [["source", 0], ["target", 4]] as const) {
      const circle = anchor.current?.parentElement?.querySelector<SVGCircleElement>(`.react-flow__edgeupdater-${side}`);
      // Place the hit area just outside the node, on the edge, so node handles
      // (which are layered above SVG edges) cannot steal a reconnect gesture.
      const direction = side === "source" ? 1 : -1;
      if (circle) { circle.style.setProperty("cx", `${points[offset] + direction * dx / length * 12}px`); circle.style.setProperty("cy", `${points[offset + 1] + direction * dy / length * 12}px`); }
    }
  });
  return <><g ref={anchor}><BaseEdge id={props.id} path={path} style={{ stroke: props.selected ? "var(--ink)" : "var(--edge-line)", strokeWidth: props.selected ? 2 : props.data?.kind === "tree" ? 2 : 1.2, strokeDasharray: props.data?.kind === "tree" ? undefined : "6 4", opacity: props.data?.dimmed ? .18 : props.data?.kind === "tree" ? 1 : .65 }} interactionWidth={20}/></g><EdgeLabelRenderer><div className="idea-edge-label nodrag nopan" style={{ opacity: props.data?.dimmed ? .18 : 1, transform: `translate(-50%, -50%) translate(${x}px,${y}px)` }}>{editing ? <input autoFocus aria-label="关系词" defaultValue={String(props.label ?? "")} maxLength={6} onBlur={(e) => { context.relation(props.id, Array.from(e.target.value).slice(0, 6).join("")); context.editRelation(null); }} onKeyDown={(e) => { e.stopPropagation(); if (!e.nativeEvent.isComposing && (e.key === "Enter" || e.key === "Escape")) { e.preventDefault(); if (e.key === "Escape") e.currentTarget.value = ""; e.currentTarget.blur(); } }}/> : <button disabled={context.readOnly} aria-label="编辑关系词" onClick={() => context.editRelation(props.id)}>{String(props.label || "+ 关系")}</button>}</div></EdgeLabelRenderer></>;
}
type GhostFlowNode = Node<Ghost & { label: string }, "ghost">;
function GhostNodeView({ data }: NodeProps<GhostFlowNode>) {
  const context = useContext(CanvasContext);
  return <button className="idea-node idea-ai-ghost nodrag nopan" data-ai-ghost={data.id} aria-label={`查看建议：${plainNodeText(data.body)}`} onClick={() => context.inspect(data.id)}><NodeHandles disabled/><span className="idea-ai-tag">AI</span><span className="idea-node-body">{nodeText(data.body)}</span></button>;
}
function SuggestionEdgeView(props: EdgeProps) {
  const context = useContext(CanvasContext), [path, x, y] = useFloatingPath(props);
  return <><BaseEdge id={props.id} path={path} style={{ stroke: "var(--edge-ai)", strokeDasharray: "6 4", opacity: props.data?.checked === false ? .4 : props.data?.highlighted ? 1 : .6, strokeWidth: props.data?.highlighted ? 3 : 1.5 }}/><EdgeLabelRenderer><div className="idea-ai-edge-label nodrag nopan" style={{ transform: `translate(-50%, -50%) translate(${x}px,${y}px)` }}><button className="idea-ai-badge" data-ai-edge-badge aria-label="查看连线建议" onClick={() => context.inspect(String(props.data?.suggestionId))}>?</button></div></EdgeLabelRenderer></>;
}
function Markdown({ text }: { text: string }) {
  return <>{text.split(/\n\s*\n/).map((block, i) => {
    const lines = block.split("\n");
    if (lines.every((line) => /^\s*([-*]|\d+\.)\s+/.test(line))) { const List = /^\s*\d+\./.test(lines[0]) ? "ol" : "ul"; return <List key={i}>{lines.map((line, j) => <li key={j}>{nodeText(line.replace(/^\s*([-*]|\d+\.)\s+/, ""))}</li>)}</List>; }
    return <div key={i}>{lines.map((line, j) => /^#{1,6}\s/.test(line) ? <h4 key={j}>{nodeText(line.replace(/^#{1,6}\s+/, ""))}</h4> : <p key={j}>{nodeText(line)}</p>)}</div>;
  })}</>;
}
const nodeTypes = { idea: IdeaNodeView, ghost: GhostNodeView }, edgeTypes = { relation: RelationEdge, suggestion: SuggestionEdgeView };
type CanvasFlowNode = FlowNode | GhostFlowNode;
const clone = (graph: IdeaGraph): IdeaGraph => JSON.parse(JSON.stringify(graph));
const minZoom = 0.1, maxZoom = 1.5;
const safeZoom = (zoom: number) => Number.isFinite(zoom) ? Math.max(minZoom, Math.min(maxZoom, zoom)) : 1;
const finitePoint = (point: { x: number; y: number }) => Number.isFinite(point.x) && Number.isFinite(point.y);
function safePosition(node: IdeaNode, previous?: IdeaNode) {
  return finitePoint(node) ? node : { ...node, x: previous && finitePoint(previous) ? previous.x : 0, y: previous && finitePoint(previous) ? previous.y : 0 };
}
type IdeaInfo = { id: number; title: string; status: string; visibility: "private" | "team"; projectId: number | null; fermentNote: string; version: number };

export default function IdeaCanvas({ idea: initialIdea, initial, readOnly: permissionReadOnly, hasCredential: initialHasCredential }: { idea: IdeaInfo; initial: IdeaGraph; readOnly: boolean; hasCredential: boolean }) {
  const [hasCredential, setHasCredential] = useState(initialHasCredential);
  const [idea, setIdea] = useState(initialIdea), [graph, setGraph] = useState(initial), [selected, setSelected] = useState<string[]>([]), [selectedEdges, setSelectedEdges] = useState<string[]>([]), [editing, setEditing] = useState<string | null>(null), [assistant, setAssistant] = useState(true), [notice, setNotice] = useState(""), [saveStatus, setSaveStatus] = useState("已保存"), [revision, setRevision] = useState(0), [modal, setModal] = useState<"ferment" | "promote" | "archive" | null>(null), [project, setProject] = useState(false), [documents, setDocuments] = useState(false), [busy, setBusy] = useState(false), [treeLink, setTreeLink] = useState(false);
  const readOnly = permissionReadOnly || idea.status === "archived";
  const current = useRef(initial), undo = useRef<IdeaGraph[]>([]), redo = useRef<IdeaGraph[]>([]), flow = useRef<ReactFlowInstance<CanvasFlowNode, Edge> | null>(null), dragStart = useRef<IdeaGraph | null>(null);
  const [pending, setPending] = useState<Suggestion[]>([]);
  const [aiLoading, setAiLoading] = useState<AiAction | null>(null), aiLock = useRef(false), [aiStatus, setAiStatus] = useState("");
  const [preview, setPreview] = useState<LayoutPreview | null>(null), [comparing, setComparing] = useState(false), [feasibility, setFeasibility] = useState<Feasibility | null>(null), [aiDocuments, setAiDocuments] = useState<AiDocument[]>([]), [documentKind, setDocumentKind] = useState<AiDocument["kind"] | null>("charter");
  const [aiUndo, setAiUndo] = useState<IdeaGraph | null>(null);
  const aiUndoRun = useRef<number | null>(null);
  const [relationEditing, setRelationEditing] = useState<string | null>(null), [focused, setFocused] = useState(false), [connecting, setConnecting] = useState(false);
  const connectionCancelled = useRef(false);
  const [newConnection, setNewConnection] = useState<{ source: string; x: number; y: number; left: number; top: number; kind: "tree" | "link" } | null>(null);
  const [aiLabel, setAiLabel] = useState("");
  // Narrow screens keep the font control beside the top toolbar buttons; touch
  // screens only expose connection handles on the selected node (mis-touch guard).
  const [narrow, setNarrow] = useState(false), [touch, setTouch] = useState(false);
  useEffect(() => {
    const width = window.matchMedia("(max-width: 900px)"), coarse = window.matchMedia("(pointer: coarse)");
    const apply = () => { setNarrow(width.matches); setTouch(coarse.matches); };
    apply(); width.addEventListener("change", apply); coarse.addEventListener("change", apply);
    return () => { width.removeEventListener("change", apply); coarse.removeEventListener("change", apply); };
  }, []);
  const [docExcluded, setDocExcluded] = useState<Set<string>>(new Set());
  const [docKinds, setDocKinds] = useState<Set<AiDocument["kind"]>>(new Set(["charter", "prd", "suggestion", "intro"]));
  const connectionForm = useRef<HTMLFormElement>(null), connectionInput = useRef<HTMLInputElement>(null), connectionOpenedAt = useRef(0);
  // Layout effect, not rAF: the focus call must still run inside the pointer
  // gesture task, otherwise mobile browsers refuse to open the keyboard.
  useLayoutEffect(() => {
    if (newConnection) connectionInput.current?.focus({ preventScroll: true });
  }, [newConnection]);
  useEffect(() => {
    if (!newConnection) return;
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setNewConnection(null); setConnecting(false); }
      else if (event.key === "Enter" && (event.target as HTMLElement | null)?.tagName !== "BUTTON") { event.preventDefault(); event.stopPropagation(); connectionForm.current?.requestSubmit(); }
    };
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("keydown", key, true); };
  }, [newConnection]);
  const ghostCache = useRef(new Map<string, Ghost>());
  const [reviewMode, setReviewMode] = useState(true), [reviewIndex, setReviewIndex] = useState(0);
  const [processed, setProcessed] = useState<Set<string>>(new Set());
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set()), [highlighted, setHighlighted] = useState<string | null>(null), [suggestionsCollapsed, setSuggestionsCollapsed] = useState(false);
  const suggestionCard = useRef<HTMLElement>(null);
  const audit = useRef(new Map<number, { accepted: Suggestion[]; rejected: Suggestion[]; before?: IdeaGraph }>()), auditQueue = useRef(Promise.resolve());
  // Flow measurements belong to the controlled view, not the persisted IdeaGraph.
  const [measurements, setMeasurements] = useState<Record<string, { width: number; height: number }>>({});
  const [dragEpoch, setDragEpoch] = useState(0), dragRecorded = useRef(false);
  function finishDrag(notify = true) {
    if (!dragStart.current) return;
    dragStart.current = null; dragRecorded.current = false;
    // Re-run visibility reconciliation even when the last position was unchanged.
    if (notify && live.current) setDragEpoch((epoch) => epoch + 1);
  }
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<IdeaDraft | null>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const version = useRef(initialIdea.version), editRecorded = useRef(false);
  const nextId = useRef(-1), rev = useRef(0), saved = useRef(0), saving = useRef<Promise<void> | null>(null), timer = useRef<ReturnType<typeof setTimeout> | null>(null), live = useRef(true);
  const nodeMap = useRef<Record<string, string>>(Object.fromEntries(initial.nodes.map((n) => [n.id, n.id]))), edgeMap = useRef<Record<string, string>>(Object.fromEntries(initial.edges.map((e) => [e.id, e.id])));
  const temporary = () => String(nextId.current--);
  async function loadAiHistory(signal?: AbortSignal) {
    const response = await fetch(`/api/ideas/${initialIdea.id}/ai`, { signal, cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "读取 AI 历史失败，请刷新重试");
    if (signal?.aborted) return;
    const latest = data.feasibility[0];
    setFeasibility(latest ? { ...latest, assessedAt: new Date(latest.createdAt).getTime() } : null);
    setAiDocuments(data.documents);
    setHasCredential(data.hasCredential);
  }
  useEffect(() => {
    const controller = new AbortController();
    void loadAiHistory(controller.signal).catch((error) => { if (!controller.signal.aborted) setAiStatus(error instanceof Error ? error.message : "读取 AI 历史失败"); });
    return () => controller.abort();
  }, [initialIdea.id]);
  function edit(id: string | null) { if (id !== null) editRecorded.current = false; setEditing(id); }
  function persistDraft() {
    if (readOnly || saved.current === rev.current) return;
    const source = current.current;
    const value: IdeaDraft = { nodes: source.nodes.map((n) => ({ ...n, id: nodeMap.current[n.id] ?? n.id })), edges: source.edges.map((e) => ({ ...e, id: edgeMap.current[e.id] ?? e.id, source: nodeMap.current[e.source] ?? e.source, target: nodeMap.current[e.target] ?? e.target })), baseVersion: version.current, savedAt: Date.now() };
    try { localStorage.setItem(ideaDraftKey(initialIdea.id), JSON.stringify(value)); }
    catch { if (live.current) setNotice("本地草稿写入失败，请勿离页，先复制内容。"); }
  }
  useEffect(() => {
    if (!readOnly) {
      try { setDraft(parseIdeaDraft(localStorage.getItem(ideaDraftKey(initialIdea.id)))); }
      catch { setNotice("无法读取本地草稿，请检查浏览器存储权限。"); }
    }
  }, [initialIdea.id, readOnly]);
  useEffect(() => {
    if (modal && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [modal]);
  function publish(next: IdeaGraph, history = true) {
    if (readOnly) return;
    // A move may change positions/content, never the set of nodes. Explicit
    // structural actions end the gesture before publishing their own transaction.
    if (dragStart.current && (next.nodes.length !== dragStart.current.nodes.length || next.nodes.length !== current.current.nodes.length || current.current.nodes.some((node) => !next.nodes.some((candidate) => candidate.id === node.id)))) return;
    next = { ...next, nodes: next.nodes.map((node) => safePosition(node, current.current.nodes.find((previous) => previous.id === node.id))) };
    if (JSON.stringify(next) === JSON.stringify(current.current)) return;
    // A snapshot is safe only until the next graph transaction. Never restore
    // an old AI snapshot over subsequent manual edits or ordinary undo/redo.
    setAiUndo(null);
    aiUndoRun.current = null;
    if (dragStart.current ? !dragRecorded.current : history) {
      undo.current = [...undo.current, clone(dragStart.current ?? current.current)].slice(-50); redo.current = [];
      if (dragStart.current) dragRecorded.current = true;
    }
    current.current = next; setGraph(next); rev.current++; setRevision(rev.current); setSaveStatus("尚未保存");
    persistDraft();
  }
  async function request(body: object) {
    const response = await fetch(`/ideas/${idea.id}/data`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: JSON.stringify(body).length < 50000 });
    const data = await response.json(); if (!response.ok) throw new Error(data.reason === "no_credential" ? "先去配 Key，再生成项目文档。" : data.error || "没能保存，请重试"); return data;
  }
  async function flush() {
    if (readOnly) return;
    finishDrag();
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (saving.current) { await saving.current; if (saved.current < rev.current) return flush(); return; }
    if (saved.current === rev.current) return;
    const run = async () => {
      const snapshotRevision = rev.current, snapshot = clone(current.current);
      const nIds = Object.fromEntries(snapshot.nodes.map((n) => [n.id, nodeMap.current[n.id] ?? temporary()]));
      const eIds = Object.fromEntries(snapshot.edges.map((e) => [e.id, edgeMap.current[e.id] ?? temporary()]));
      const payload: IdeaGraph = { nodes: snapshot.nodes.map((n) => ({ ...n, id: nIds[n.id] })), edges: snapshot.edges.map((e) => ({ ...e, id: eIds[e.id], source: nIds[e.source], target: nIds[e.target] })) };
      if (live.current) setSaveStatus("正在保存……");
      try {
        const data = await request({ action: "graph", graph: payload, version: version.current });
        version.current = data.version;
        nodeMap.current = Object.fromEntries(snapshot.nodes.map((n) => [n.id, data.nodeIds[nIds[n.id]]]));
        edgeMap.current = Object.fromEntries(snapshot.edges.map((e) => [e.id, data.edgeIds[eIds[e.id]]]));
        saved.current = snapshotRevision;
        if (saved.current === rev.current) {
          try { localStorage.removeItem(ideaDraftKey(initialIdea.id)); } catch { /* Storage may be disabled. */ }
          if (live.current) setDraft(null);
        } else persistDraft();
        if (live.current) setSaveStatus(rev.current === snapshotRevision ? "已保存" : "尚未保存");
      } catch (error) {
        persistDraft();
        if (live.current) setSaveStatus(error instanceof Error ? error.message : "网络未连接，尚未保存");
        throw error;
      }
    };
    saving.current = run();
    try { await saving.current; } finally { saving.current = null; }
    if (saved.current < rev.current) return flush();
  }
  useEffect(() => {
    if (readOnly || revision === 0) return;
    const autosave = () => {
      // Do not split a long held gesture into many undo entries. Every move
      // already persists its local draft; save the network snapshot on release.
      if (dragStart.current) { timer.current = setTimeout(autosave, 600); return; }
      void flush().catch(() => {});
    };
    timer.current = setTimeout(autosave, 600);
    return () => { if (timer.current) clearTimeout(timer.current); };
    // Snapshot writes are serialized by refs; no overlapping network writes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, readOnly]);
  useEffect(() => {
    live.current = true;
    const before = (event: BeforeUnloadEvent) => { finishDrag(); if (saved.current !== rev.current) { persistDraft(); event.preventDefault(); event.returnValue = ""; } };
    const navigate = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || saved.current === rev.current) return;
      const link = (event.target as Element).closest?.("a"), href = link?.getAttribute("href");
      if (!href || href.startsWith("#") || link?.getAttribute("target") === "_blank" || link?.hasAttribute("download")) return;
      const target = new URL(href, window.location.href);
      if (target.origin !== window.location.origin) return;
      event.preventDefault(); event.stopImmediatePropagation();
      void flush().then(() => window.location.assign(target.href)).catch(() => setNotice("尚未保存，已留在本页。请重试或复制内容。"));
    };
    window.addEventListener("beforeunload", before);
    document.addEventListener("click", navigate, true);
    return () => {
      live.current = false; window.removeEventListener("beforeunload", before); document.removeEventListener("click", navigate, true);
      // Back/forward navigation can bypass link clicks. Start a serialized keepalive write on unmount.
      if (!readOnly && saved.current !== rev.current) { persistDraft(); void flush().catch(() => persistDraft()); }
    };
  }, []);
  useEffect(() => {
    let pending: ReturnType<typeof setTimeout> | undefined;
    // Let React Flow process its final mouseup position before ending our gesture.
    const release = () => { clearTimeout(pending); pending = setTimeout(() => finishDrag(), 0); };
    const interrupt = () => { clearTimeout(pending); finishDrag(); };
    const visibility = () => { if (document.hidden) interrupt(); };
    window.addEventListener("pointerup", release);
    window.addEventListener("mouseup", release);
    window.addEventListener("pointercancel", interrupt);
    window.addEventListener("blur", interrupt);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      clearTimeout(pending); finishDrag(false);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("mouseup", release);
      window.removeEventListener("pointercancel", interrupt);
      window.removeEventListener("blur", interrupt);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  function history(forward: boolean) {
    finishDrag();
    const from = forward ? redo : undo, to = forward ? undo : redo, previous = from.current.pop();
    if (!previous) return; to.current = [...to.current, clone(current.current)].slice(-50); publish(previous, false);
  }
  function inspect(id: string) {
    setReviewMode(true); setReviewIndex(reviewItems.findIndex((s) => s.id === id)); setSuggestionsCollapsed(false);
    requestAnimationFrame(() => suggestionCard.current?.focus({ preventScroll: true }));
  }
  async function aiRequest(body: object) {
    const response = await fetch(`/api/ideas/${idea.id}/ai`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    return data;
  }
  function report(runId: number, status: "applied" | "rejected", applied: object) {
    // The backend replaces appliedPayload: serialize cumulative decisions for each run.
    auditQueue.current = auditQueue.current.then(() => aiRequest({ action: "apply", runId, status, applied })).then(() => {}, () => {});
  }
  function branchIds(source: string, sourceGraph = current.current) {
    const ids = new Set([source]); let changed = true;
    while (changed) { changed = false; for (const edge of sourceGraph.edges) if (edge.kind === "tree" && ids.has(edge.source) && !ids.has(edge.target)) { ids.add(edge.target); changed = true; } }
    return ids;
  }
  function centerRoot(sourceGraph: IdeaGraph) {
    const root = sourceGraph.nodes.find((n) => n.kind === "root");
    if (root) void flow.current?.setCenter(root.x + (measurements[root.id]?.width ?? 220) / 2, root.y + (measurements[root.id]?.height ?? 100) / 2, { zoom: safeZoom(flow.current.getZoom()), duration: 0 });
  }
  function arrange(scope: "all" | "branch") {
    if (readOnly || preview || (scope === "branch" && !selected[0])) return;
    finishDrag();
    const before = current.current, ids = scope === "branch" ? branchIds(selected[0]) : new Set(before.nodes.map((n) => n.id));
    const layout = new dagre.graphlib.Graph().setGraph({ rankdir: "LR", nodesep: 50, ranksep: 90 }).setDefaultEdgeLabel(() => ({}));
    [...before.nodes].sort((a, b) => Number(b.kind === "root") - Number(a.kind === "root")).filter((n) => ids.has(n.id)).forEach((n) => layout.setNode(n.id, measurements[n.id] ?? { width: 220, height: 100 }));
    before.edges.filter((e) => e.kind === "tree" && ids.has(e.source) && ids.has(e.target)).forEach((e) => layout.setEdge(e.source, e.target));
    dagre.layout(layout);
    const anchor = scope === "branch" ? before.nodes.find((n) => n.id === selected[0]) : undefined;
    const anchorPoint = anchor && layout.node(anchor.id);
    const offset = anchor && anchorPoint ? { x: anchor.x - anchorPoint.x + (measurements[anchor.id]?.width ?? 220) / 2, y: anchor.y - anchorPoint.y + (measurements[anchor.id]?.height ?? 100) / 2 } : { x: 0, y: 0 };
    const next = { ...before, nodes: before.nodes.map((n) => {
      if (!ids.has(n.id)) return n;
      const p = layout.node(n.id), size = measurements[n.id] ?? { width: 220, height: 100 };
      return p && finitePoint(p) ? { ...n, x: p.x - size.width / 2 + offset.x, y: p.y - size.height / 2 + offset.y } : n;
    }) };
    publish(next);
    if (scope === "all") centerRoot(next);
  }
  const [layoutScope, setLayoutScope] = useState<"all" | "branch">("all");
  async function runAi(action: AiAction, scope: "all" | "branch" = "all", relationMode?: "complete" | "judge") {
    if (readOnly || !hasCredential || aiLock.current) return;
    aiLock.current = true; setAiLoading(action); setAiStatus("");
    try {
      await flush();
      const serverId = (id: string) => nodeMap.current[id] ?? id;
      const documentPick = action === "document" ? current.current.nodes.filter((n) => n.body.trim()) : [];
      const documentKinds = action === "document" ? [...docKinds] : [];
      if (action === "document" && !documentKinds.length) throw new Error("请至少选择一种要生成的文档类型");
      const documentIds = documentPick.filter((n) => !docExcluded.has(n.id)).map((n) => serverId(n.id));
      if (action === "document" && documentPick.length && !documentIds.length) throw new Error("请至少勾选一个要写进文档的节点");
      const nodeId = selected.find((id) => current.current.nodes.some((n) => n.id === id));
      if (action === "layout" && scope === "branch" && !nodeId) throw new Error("请先选中节点");
      const data = await aiRequest({ action, ...(action === "connect" ? { relationMode } : {}), ...(action === "document" && documentPick.length ? { nodeIds: documentIds } : {}), ...(action === "document" ? { kinds: documentKinds } : {}), ...(action === "layout" ? { scope, ...(scope === "branch" && nodeId ? { nodeId: serverId(nodeId) } : {}) } : {}), ...(action === "connect" && nodeId ? { nodeIds: selected.filter((id) => current.current.nodes.some((n) => n.id === id)).map(serverId) } : {}), ...((action === "expand" || action === "brainstorm") ? { ...(aiLabel.trim() ? { label: aiLabel.trim() } : {}), nodeId: serverId(nodeId ?? current.current.nodes.find((n) => n.kind === "root")?.id ?? current.current.nodes[0].id) } : {}) });
      if (!live.current) return;
      const localId = (id: string) => Object.keys(nodeMap.current).find((key) => nodeMap.current[key] === id) ?? id;
      if (data.suggestions) {
        const suggestions: Suggestion[] = data.suggestions.map((s: { id: string; source?: string; target?: string; parent?: string; label: string; reason: string; confidence: number; kind: IdeaNode["kind"]; body: string }) => action === "connect" ? { ...s, relationMode, runId: data.runId, type: "edge", source: localId(s.source!), target: localId(s.target!) } : { ...s, runId: data.runId, type: "node", parent: localId(s.parent!) });
        for (const r of data.reviews ?? []) {
          const edge = current.current.edges.find((e) => (edgeMap.current[e.id] ?? e.id) === r.edgeId);
          if (edge) suggestions.push({ ...r, relationMode, id: `review-${data.runId}-${edge.id}`, runId: data.runId, type: "review", edgeId: edge.id, source: edge.source, target: edge.target, oldLabel: edge.label, label: r.label ?? "" });
        }
        const remaining = validSuggestions(current.current, pending.filter((s) => !processed.has(s.id)));
        setPending([...remaining, ...suggestions]); setProcessed(new Set()); setUnchecked(new Set()); setReviewIndex(0); setReviewMode(true);
        setSuggestionsCollapsed(false);
        setAiStatus(suggestions.length ? "预览建议，可逐条或批量接受。" : relationMode === "complete" ? "没有待补充关系" : relationMode === "judge" ? "没有可判断的已填写关系" : "这次没有新的建议。");
      } else if (action === "layout") {
        if (preview) report(preview.runId, "rejected", { positions: preview.positions });
        const ids = scope === "branch" && nodeId ? branchIds(nodeId) : null;
        const positions = data.positions.map((p: { id: string; x: number; y: number }) => ({ ...p, id: localId(p.id) })).filter((p: { id: string }) => !ids || ids.has(p.id));
        {
          const anchor = current.current.nodes.find((n) => scope === "branch" ? n.id === nodeId : n.kind === "root"), point = positions.find((p: { id: string }) => p.id === anchor?.id);
          if (anchor && point) { const dx = anchor.x - point.x, dy = anchor.y - point.y; for (const p of positions) { p.x += dx; p.y += dy; } }
        }
        setPreview({ runId: data.runId, scope, positions }); setComparing(false);
        if (scope === "all") centerRoot(previewLayout(current.current, positions));
      } else if (action === "feasibility") setFeasibility({ ...data, assessedAt: Date.now() });
      else if (action === "document") { setAiDocuments(data.documents.map((doc: AiDocument) => ({ ...doc, createdAt: data.generatedAt }))); setDocumentKind(data.documents[0]?.kind ?? "charter"); }
    } catch (error) { if (live.current) setAiStatus(error instanceof Error ? error.message : String(error)); }
    finally { aiLock.current = false; if (live.current) setAiLoading(null); }
  }
  const viewGraph = preview && !comparing ? previewLayout(graph, preview.positions) : graph;
  useEffect(() => {
    const relations = pending.filter((s) => s.type !== "node" && !processed.has(s.id));
    if (validSuggestions(graph, relations).length !== relations.length) setAiStatus("部分关系已修改或删除，已跳过过期建议。");
  }, [graph, pending, processed]);
   const suggestions = validSuggestions(graph, pending.filter((s) => !processed.has(s.id)));
   const ghosts = placeGhosts(viewGraph, suggestions, measurements, ghostCache.current).map((g) => {
     const previous = ghostCache.current.get(g.id);
     const positioned = previous ? { ...g, x: previous.x, y: previous.y } : g;
     ghostCache.current.set(g.id, positioned); return positioned;
   });
  const reviewItems = pending.filter((s) => processed.has(s.id) || suggestions.some((v) => v.id === s.id));
  const activeReview = reviewItems[Math.min(reviewIndex, reviewItems.length - 1)];
  const activeHighlight = reviewMode ? activeReview?.id : highlighted;
  function decide(items: Suggestion[], accept: boolean) {
    if (readOnly || !items.length || (accept && preview)) return false;
    finishDrag();
    const before = clone(current.current);
    items = items.filter((s) => !processed.has(s.id));
    if (accept && validSuggestions(before, items).length !== items.length) setAiStatus("部分关系已修改或删除，已跳过过期建议。");
    if (!items.length) return false;
    const next = accept ? acceptSuggestions(before, items, ghosts, temporary, aiLabel) : before;
    const limit = ideaLimitMessage(before, next.nodes.length - before.nodes.length, next.edges.length - before.edges.length);
    if (accept && limit) { setAiStatus(limit); return false; }
    if (accept && JSON.stringify(before) !== JSON.stringify(next)) {
      const runId = items[0].runId;
      const continuing = !!aiUndo && aiUndoRun.current === runId;
      const snapshot = continuing ? aiUndo! : before;
      publish(next, !continuing); setAiUndo(snapshot); aiUndoRun.current = runId;
    }
    for (const runId of new Set(items.map((s) => s.runId))) {
      const record = audit.current.get(runId) ?? { accepted: [], rejected: [] };
      if (accept && !record.before) record.before = before;
      record[accept ? "accepted" : "rejected"].push(...items.filter((s) => s.runId === runId)); audit.current.set(runId, record);
      report(runId, record.accepted.length ? "applied" : "rejected", { ...record, accepted: [...record.accepted], rejected: [...record.rejected], after: next });
    }
    setProcessed((previous) => new Set([...previous, ...items.map((s) => s.id)]));
    const remaining = suggestions.filter((s) => !items.some((item) => item.id === s.id));
    if (!remaining.length) { setPending([]); setProcessed(new Set()); setAiStatus("本次建议已处理完"); }
    else {
      const next = reviewItems.findIndex((s, i) => i > reviewIndex && remaining.some((r) => r.id === s.id));
      setReviewIndex(next >= 0 ? next : reviewItems.findIndex((s) => remaining.some((r) => r.id === s.id)));
    }
    return true;
  }
  function acceptSelected() {
    if (decide(suggestions.filter((s) => !unchecked.has(s.id)), true)) decide(suggestions.filter((s) => unchecked.has(s.id)), false);
  }
  function canAccept(s: Suggestion) { return s.type === "review" ? s.verdict !== "relabel" || !!s.label.trim() : !!(s.type === "node" ? s.body : s.label).trim(); }
  function endpointText(id: string) { return plainNodeText(graph.nodes.find((n) => n.id === id)?.body ?? "").slice(0, 40); }
  function connect(connection: Connection, previous?: Edge) {
    if (readOnly || preview || (!previous && connectionCancelled.current)) return;
    finishDrag();
    const before = current.current, kind = previous ? before.edges.find((e) => e.id === previous.id)?.kind : treeLink ? "tree" : "link";
    if (!kind || !connection.source || !connection.target) return;
    if (connection.source === connection.target) { setNotice("不能连接自身"); return; }
    if (![connection.source, connection.target].every((id) => before.nodes.some((n) => n.id === id))) { setNotice("节点不存在"); return; }
    const others = before.edges.filter((e) => e.id !== previous?.id);
    if (others.some((e) => e.source === connection.source && e.target === connection.target && e.kind === kind)) { setNotice("这条关系已存在"); return; }
    if (!previous) { const limit = ideaLimitMessage(before, 0, 1); if (limit) { setNotice(limit); return; } }
    if (kind === "tree") {
      const descendants = new Set([connection.target]); let changed = true;
      while (changed) { changed = false; for (const e of others.filter((e) => e.kind === "tree")) if (descendants.has(e.source) && !descendants.has(e.target)) { descendants.add(e.target); changed = true; } }
      if (descendants.has(connection.source) || others.some((e) => e.kind === "tree" && e.target === connection.target)) { setNotice("主干不能成环，也不能有两个父节点"); return; }
    }
    const endpoints = { source: connection.source, target: connection.target };
    const edgeId = previous?.id ?? temporary();
    publish({ ...before, edges: previous ? before.edges.map((e) => e.id === previous.id ? { ...e, ...endpoints } : e) : [...before.edges, { id: edgeId, ...endpoints, kind, label: "", aiGenerated: false }] });
    if (!previous) setRelationEditing(edgeId);
    setNotice(previous ? "已重新连接" : "");
  }
  function centerSuggestion(s: Suggestion) {
    const a = s.type === "node" ? ghostCache.current.get(s.id) : viewGraph.nodes.find((n) => n.id === s.source);
    const b = s.type !== "node" ? viewGraph.nodes.find((n) => n.id === s.target) : a;
    const instance = flow.current, canvas = workspace.current?.querySelector(".idea-canvas");
    if (!a || !b || !instance || !canvas) return;
    const sizeA = measurements[a.id] ?? { width: 220, height: 160 }, sizeB = measurements[b.id] ?? { width: 220, height: 160 };
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    const width = Math.max(a.x + sizeA.width, b.x + sizeB.width) - x, height = Math.max(a.y + sizeA.height, b.y + sizeB.height) - y;
    const rect = canvas.getBoundingClientRect();
    const zoom = Math.max(.35, Math.min(1.15, instance.getZoom() * 1.5, rect.width / (width + 100), rect.height / (height + 100)));
    void instance.setCenter(x + width / 2, y + height / 2, { zoom, duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220 });
  }
  useEffect(() => {
    if (!reviewMode || suggestionsCollapsed || !activeReview) return;
    const frame = requestAnimationFrame(() => centerSuggestion(activeReview));
    return () => cancelAnimationFrame(frame);
    // Only a review identity/mode transition may move the viewport, never edits or panning.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeReview?.id, reviewMode, suggestionsCollapsed]);
  function rewriteSuggestion(s: Suggestion, text: string) {
    const value = plainNodeText(text);
    setPending((all) => all.map((item) => item.id !== s.id ? item : item.type === "node" ? { ...item, body: value } : { ...item, label: Array.from(value).slice(0, 6).join("") }));
  }
  function finishPreview(apply: boolean) {
    if (!preview) return;
    finishDrag(); const before = clone(current.current), after = previewLayout(before, preview.positions);
    if (apply) { publish(after); setAiUndo(before); }
    report(preview.runId, apply ? "applied" : "rejected", { before, ...(apply ? { after } : {}), positions: preview.positions });
    setPreview(null); setComparing(false);
    if (apply && preview.scope === "all") centerRoot(after);
  }
  function createConnected(form: HTMLFormElement) {
    if (!newConnection || readOnly || preview) return;
    const values = new FormData(form), body = String(values.get("body") ?? "").trim(), label = Array.from(String(values.get("label") ?? "").trim()).slice(0, 6).join("");
    if (!body) return;
    const before = current.current, limit = ideaLimitMessage(before, 1, 1);
    if (limit) { setNotice(limit); return; }
    if (!before.nodes.some((n) => n.id === newConnection.source)) { setNewConnection(null); return; }
    finishDrag();
    const id = temporary();
    publish({ nodes: [...before.nodes.map((n) => n.id === newConnection.source ? { ...n, collapsed: false } : n), { id, kind: "idea", body, x: newConnection.x, y: newConnection.y, collapsed: false, aiGenerated: false }], edges: [...before.edges, { id: temporary(), source: newConnection.source, target: id, kind: newConnection.kind, label, aiGenerated: false }] });
    // The body was typed in the form: show the finished node immediately and keep
    // it draggable instead of opening a second editor the user must click into.
    setNewConnection(null); setSelected([id]); edit(null);
  }
  function add(parent?: string, point?: { x: number; y: number }) {
    if (readOnly) return;
    finishDrag();
    if (point && !finitePoint(point)) return;
    const limit = ideaLimitMessage(current.current, 1, parent ? 1 : 0);
    if (limit) { setNotice(limit); return; }
    const source = current.current.nodes.find((n) => n.id === parent), id = temporary();
    const node: IdeaNode = { id, kind: "idea", body: "", x: point?.x ?? (source ? source.x + 280 : 100), y: point?.y ?? (source ? source.y + 120 : 100), collapsed: false, aiGenerated: false };
    if (!finitePoint(node) || !finitePoint({ x: node.x + 110, y: node.y + 60 })) return;
    publish({ nodes: [...current.current.nodes.map((n) => n.id === parent ? { ...n, collapsed: false } : n), node], edges: [...current.current.edges, ...(parent ? [{ id: temporary(), source: parent, target: id, kind: "tree" as const, label: "", aiGenerated: false }] : [])] });
    setSelected([id]); edit(id);
    void flow.current?.setCenter(node.x + 110, node.y + 60, { zoom: Math.min(safeZoom(flow.current.getZoom()), 1), duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220 });
  }
  function removeSelected() {
    finishDrag();
    publish({ nodes: current.current.nodes.filter((n) => !selected.includes(n.id)), edges: current.current.edges.filter((e) => !selectedEdges.includes(e.id) && !selected.includes(e.source) && !selected.includes(e.target)) }); setSelected([]); setSelectedEdges([]);
  }
  function keyboard(e: KeyboardEvent<HTMLDivElement>) {
    if (readOnly || (e.target as HTMLElement).closest("input,textarea,select,button,[role=dialog]")) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); history(e.shiftKey); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeSelected(); }
    else if ((e.key === "Tab" || e.key === "Enter") && selected[0]) {
      e.preventDefault(); const parent = e.key === "Tab" ? selected[0] : current.current.edges.find((edge) => edge.kind === "tree" && edge.target === selected[0])?.source;
      add(parent);
    }
  }
  const hidden = new Set<string>();
  for (const node of graph.nodes.filter((n) => n.collapsed)) {
    // Keep the first child layer visible; hide its descendants.
    const queue = graph.edges.filter((e) => e.kind === "tree" && e.source === node.id).flatMap((e) => graph.edges.filter((v) => v.kind === "tree" && v.source === e.target).map((v) => v.target));
    while (queue.length) { const id = queue.shift()!; if (hidden.has(id)) continue; hidden.add(id); queue.push(...graph.edges.filter((e) => e.kind === "tree" && e.source === id).map((e) => e.target)); }
  }
  const focusIds = new Set(selected);
  if (focused) for (const edge of graph.edges) if (selected.includes(edge.source) || selected.includes(edge.target)) { focusIds.add(edge.source); focusIds.add(edge.target); }
  const dimNode = (id: string) => focused && selected.length > 0 && !focusIds.has(id);
  const dimEdge = (source: string, target: string) => focused && selected.length > 0 && !selected.includes(source) && !selected.includes(target);
  const nodes: CanvasFlowNode[] = viewGraph.nodes.map((raw) => { const n = safePosition(raw); return { id: n.id, type: "idea", position: { x: n.x, y: n.y }, className: `${preview && !comparing ? "idea-ai-preview" : ""} ${dimNode(n.id) ? "idea-focus-muted" : ""}`, draggable: !preview && !readOnly, measured: measurements[n.id], data: { ...n, label: n.body }, selected: selected.includes(n.id), hidden: hidden.has(n.id), connectable: !readOnly && (!touch || selected.includes(n.id)) }; });
  nodes.push(...ghosts.map((s): GhostFlowNode => ({ id: `ai-${s.id}`, type: "ghost", position: { x: s.x, y: s.y }, className: `${activeHighlight === s.id ? "idea-ai-highlighted" : ""} ${unchecked.has(s.id) || (reviewMode && activeHighlight !== s.id) ? "idea-ai-unchecked" : ""}`, data: { ...s, label: s.body }, draggable: false, selectable: false, connectable: false })));
  const edges: Edge[] = graph.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, label: e.label, type: "relation", data: { kind: e.kind, dimmed: dimEdge(e.source, e.target) }, selected: selectedEdges.includes(e.id), hidden: hidden.has(e.source) || hidden.has(e.target) }));
  edges.push(...suggestions.filter((s) => s.type === "edge").map((s): Edge => ({ id: `ai-${s.id}`, source: s.source, target: s.target, type: "suggestion", reconnectable: false, className: activeHighlight === s.id ? "idea-ai-highlighted" : "", data: { suggestionId: s.id, checked: !unchecked.has(s.id), highlighted: activeHighlight === s.id }, selectable: false, hidden: hidden.has(s.source) || hidden.has(s.target) })));
  const selectedNode = graph.nodes.find((n) => n.id === selected[0]);
  // Document generation is content-selective: unchecked nodes are never written.
  const docPicks = graph.nodes.filter((n) => n.body.trim()), docChecked = docPicks.filter((n) => !docExcluded.has(n.id)).length;
  useEffect(() => {
    // Reconcile graph/size changes, not viewport changes: deliberate panning must remain possible.
    // Layout, history and collapsing can move the entire visible graph away from the old viewport.
    let frame = 0;
    const recover = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const instance = flow.current, canvas = workspace.current?.querySelector(".react-flow");
        if (!instance || !canvas || dragStart.current) return;
        const { width, height } = canvas.getBoundingClientRect();
        const visible = nodes.filter((n) => !n.hidden);
        if (!width || !height || !visible.length) return;
        const viewport = instance.getViewport();
        const intersects = (n: CanvasFlowNode, x: number, y: number, zoom: number) => {
          const left = n.position.x * zoom + x, top = n.position.y * zoom + y;
          const measured = instance.getNode(n.id)?.measured;
          return left < width && top < height && left + (measured?.width ?? 220) * zoom > 0 && top + (measured?.height ?? 100) * zoom > 0;
        };
        if (finitePoint(viewport) && Number.isFinite(viewport.zoom) && viewport.zoom >= minZoom && viewport.zoom <= maxZoom && visible.some((n) => intersects(n, viewport.x, viewport.y, viewport.zoom))) return;
        const first = visible[0];
        const x = Math.min(...visible.map((n) => n.position.x)), y = Math.min(...visible.map((n) => n.position.y));
        const bounds = { x, y, width: Math.max(...visible.map((n) => n.position.x + 220)) - x, height: Math.max(...visible.map((n) => n.position.y + 100)) - y };
        if (Object.values(bounds).every(Number.isFinite)) {
          const zoom = Math.min(1, safeZoom(Math.min(width / (bounds.width * 1.4), height / (bounds.height * 1.4))));
          const centerX = x + bounds.width / 2, centerY = y + bounds.height / 2;
          if (finitePoint({ x: centerX, y: centerY }) && visible.some((n) => intersects(n, width / 2 - centerX * zoom, height / 2 - centerY * zoom, zoom))) {
            void instance.setCenter(centerX, centerY, { zoom, duration: 0 });
            return;
          }
        }
        // At minZoom widely separated nodes may still miss the viewport; focus a real node.
        const center = { x: first.position.x + 110, y: first.position.y + 50 };
        if (finitePoint(center)) void instance.setCenter(center.x, center.y, { zoom: 1, duration: 0 });
      });
    };
    recover();
    const observer = new ResizeObserver(recover);
    const canvas = workspace.current?.querySelector(".react-flow");
    if (canvas) observer.observe(canvas);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
    // Nodes are derived from graph; selection/editing changes must not reset user panning.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, dragEpoch, preview, comparing]);
  async function update(body: object) { await flush(); await request({ action: "update", ...body }); }
  return <CanvasContext.Provider value={{ readOnly, editing, relationEditing, editRelation: setRelationEditing, edit, inspect, body: (id, body) => { publish({ ...current.current, nodes: current.current.nodes.map((n) => n.id === id ? { ...n, body } : n) }, !editRecorded.current); editRecorded.current = true; }, relation: (id, label) => publish({ ...current.current, edges: current.current.edges.map((e) => e.id === id ? { ...e, label } : e) }), collapse: (id) => publish({ ...current.current, nodes: current.current.nodes.map((n) => n.id === id ? { ...n, collapsed: !n.collapsed } : n) }) }}>
    <div ref={workspace} className={`idea-workspace ${connecting ? "idea-is-connecting" : ""}`} onKeyDownCapture={(e) => { if (e.key === "Escape") { connectionCancelled.current = true; setNewConnection(null); setConnecting(false); } }} onKeyDown={keyboard} tabIndex={0} aria-label="想法画布，Tab 加子节点，Enter 加同级，Delete 删除，Ctrl Z 撤销">
      {draft && idea.status !== "archived" && <div role="status">检测到未保存的草稿（保存于 {new Date(draft.savedAt).toLocaleString()}） <button className="text-button" onClick={() => {
        finishDrag();
        setAiUndo(null);
        version.current = draft.baseVersion;
        nodeMap.current = Object.fromEntries(draft.nodes.filter((n) => Number(n.id) > 0).map((n) => [n.id, n.id]));
        edgeMap.current = Object.fromEntries(draft.edges.filter((e) => Number(e.id) > 0).map((e) => [e.id, e.id]));
        nextId.current = Math.min(-1, ...draft.nodes.map((n) => Number(n.id) - 1), ...draft.edges.map((e) => Number(e.id) - 1));
        current.current = clone({ nodes: draft.nodes, edges: draft.edges }); setGraph(current.current); rev.current++; setRevision(rev.current); setSaveStatus("尚未保存"); persistDraft(); setDraft(null);
      }}>恢复草稿</button><button className="text-button" onClick={() => { try { localStorage.removeItem(ideaDraftKey(initialIdea.id)); setDraft(null); } catch { setNotice("无法清除本地草稿。"); } }}>丢弃</button></div>}
      <div className="section-row"><h2 className="section-title">{idea.title}</h2><div className="idea-actions"><span aria-live="polite" data-save-state={saved.current === rev.current ? "saved" : "pending"} className="muted-copy">{permissionReadOnly ? "团队只读" : idea.status === "archived" ? "已归档" : saveStatus}</span>{!readOnly && <button className="text-button" onClick={() => void flush().catch(() => {})}>保存 / 重试</button>}<button className="text-button" onClick={() => setAssistant(!assistant)}>{assistant ? "收起右栏" : "展开右栏"}</button></div></div>
      {idea.status === "archived" && <p className="idea-archive-note" role="status">这颗想法已归档，导图已锁定。需要继续修改请点「恢复编辑」。</p>}
      <div className="idea-toolbar"><div className="idea-toolbar-group"><button className="secondary-button" disabled={readOnly} onClick={() => add()}>加节点</button><button className="secondary-button" disabled={readOnly || !undo.current.length} onClick={() => history(false)}>撤销</button><button className="secondary-button" disabled={readOnly || !redo.current.length} onClick={() => history(true)}>重做</button><button className="secondary-button" disabled={readOnly || (!selected.length && !selectedEdges.length)} onClick={removeSelected}>删除选中</button>{narrow && selectedNode && <label className="idea-toolbar-font">字号<input aria-label="工具栏字号" type="range" min={12} max={28} value={selectedNode.fontSize ?? 14} onChange={(e) => publish({ ...current.current, nodes: current.current.nodes.map((n) => n.id === selectedNode.id ? { ...n, fontSize: Number(e.target.value) } : n) })}/><output>{selectedNode.fontSize ?? 14}px</output></label>}<button className="secondary-button" disabled={readOnly || !!preview} onClick={() => arrange("all")}>整理全图</button><button className="secondary-button" disabled={readOnly || !!preview || !selectedNode} onClick={() => arrange("branch")}>整理当前分支</button><details><summary>布局预览</summary><button className="text-button" disabled={readOnly || !hasCredential || !!aiLoading} onClick={() => void runAi("layout", "all")}>预览全图布局</button><button className="text-button" disabled={readOnly || !hasCredential || !!aiLoading || !selectedNode} onClick={() => void runAi("layout", "branch")}>预览分支布局</button></details><label><input type="checkbox" checked={focused} onChange={(e) => setFocused(e.target.checked)}/>聚焦</label><label><input type="checkbox" checked={treeLink} disabled={readOnly} onChange={(e) => setTreeLink(e.target.checked)}/>新连线作主干</label></div><div className="idea-toolbar-group idea-toolbar-end">{idea.projectId ? <Link className="text-button" href={`/projects/${idea.projectId}`}>查看项目</Link> : idea.status === "archived" ? <><span className="muted-copy">已归档</span><button className="secondary-button" disabled={permissionReadOnly || busy} onClick={async () => { setBusy(true); try { await update({ status: "growing" }); setIdea({ ...idea, status: "growing" }); setNotice("已恢复编辑。"); } catch (error) { setNotice(error instanceof Error ? error.message : "没能保存，请重试"); } finally { setBusy(false); } }}>恢复编辑</button></> : <><button className="secondary-button" disabled={readOnly} onClick={() => setModal("ferment")}>丢进发酵罐</button><button className="secondary-button" disabled={readOnly || busy} onClick={() => setModal("archive")}>归档</button><button className="primary-button" disabled={readOnly} onClick={() => { setProject(false); setDocuments(false); setModal("promote"); }}>立项</button></>}</div></div>
      {aiStatus && <p className="idea-ai-status" role="status">{aiStatus}</p>}
      {aiUndo && <div className="idea-ai-bar"><button className="text-button" onClick={() => { finishDrag(); publish(clone(aiUndo)); setAiUndo(null); }}>撤销这次 AI 操作</button></div>}
      {preview && <div className="idea-ai-bar" data-ai-layout><strong>预览{preview.scope === "branch" ? "当前分支" : "全图"}布局 · {preview.positions.length} 个节点</strong><button className="text-button" onClick={() => finishPreview(true)}>应用</button><button className="text-button" onClick={() => finishPreview(false)}>取消</button><button className="secondary-button" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setComparing(true); }} onPointerUp={() => setComparing(false)} onPointerCancel={() => setComparing(false)} onLostPointerCapture={() => setComparing(false)} onBlur={() => setComparing(false)} onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); setComparing(true); } }} onKeyUp={() => setComparing(false)}>按住对比</button></div>}
      <div className={`idea-canvas-layout ${assistant ? "" : "idea-canvas-wide"}`}><div className={`idea-preview-workspace ${suggestions.length && !suggestionsCollapsed ? "has-suggestions" : ""}`}><div className="idea-canvas"><ReactFlow<CanvasFlowNode, Edge> nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onInit={(instance) => {
        flow.current = instance;
        // Fit a small mind map on first open only. Never reset a manual pan or zoom on resize.
        if (document.documentElement.dataset.theme === "ukiyo" && window.matchMedia("(max-width: 680px)").matches) {
          void instance.fitView({ padding: "12px", minZoom: 0.42, maxZoom: 1, duration: 0 });
        }
      }} fitView fitViewOptions={{ maxZoom: 1, minZoom: 0.72 }} minZoom={minZoom} maxZoom={maxZoom} nodesDraggable={!readOnly && !preview} nodesConnectable={!readOnly} elementsSelectable deleteKeyCode={null} selectionOnDrag onNodesChange={(changes) => {
        const dimensions = changes.getByType("dimensions");
        if (dimensions.length) setMeasurements((previous) => {
          let next = previous;
          for (const change of dimensions) {
            const size = change.dimensions;
            if (!size || !Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width <= 0 || size.height <= 0 || (previous[change.id]?.width === size.width && previous[change.id]?.height === size.height)) continue;
            if (next === previous) next = { ...previous };
            next[change.id] = { width: size.width, height: size.height };
          }
          return next;
        });
        const selection = changes.getByType("select");
        if (selection.length) setSelected((ids) => { const next = new Set(ids); for (const c of selection) if (c.type === "select") { if (c.selected) next.add(c.id); else next.delete(c.id); } return [...next]; });
        if (readOnly || preview) return;
        const positions = changes.getByType("position");
        if (positions.length) { const next = { ...current.current, nodes: current.current.nodes.map((n) => { const change = positions.find((c) => c.type === "position" && c.id === n.id); return change?.type === "position" && change.position && finitePoint(change.position) ? { ...n, x: change.position.x, y: change.position.y } : n; }) }; publish(next); }
      }} onEdgesChange={(changes) => { setSelectedEdges((ids) => { const next = new Set(ids); for (const c of changes) if (c.type === "select") { if (c.selected) next.add(c.id); else next.delete(c.id); } return [...next]; }); }} onNodeDragStart={() => { finishDrag(); dragStart.current = clone(current.current); }} onNodeDragStop={() => finishDrag()} onSelectionDragStart={() => { finishDrag(); dragStart.current = clone(current.current); }} onSelectionDragStop={() => finishDrag()} onConnect={(connection) => {
        connect(connection);
      }} onConnectStart={() => { connectionCancelled.current = false; setConnecting(true); setNewConnection(null); }} onConnectEnd={(event, state) => {
        setConnecting(false);
        if (readOnly || preview || connectionCancelled.current || state.isValid || !state.fromNode || state.fromNode.type !== "idea") return;
        if (state.toNode) return;
        const pointer = "changedTouches" in event ? event.changedTouches[0] : event;
        if (!pointer) return;
        // Pointer capture keeps event.target on the handle, so hit-test the real
        // drop point instead of trusting the event target.
        const under = document.elementFromPoint(pointer.clientX, pointer.clientY);
        if (!under?.closest(".react-flow__pane")) return;
        const limit = ideaLimitMessage(current.current, 1, 1);
        if (limit) { setNotice(limit); return; }
        const point = flow.current?.screenToFlowPosition({ x: pointer.clientX, y: pointer.clientY }), bounds = workspace.current?.querySelector(".idea-canvas")?.getBoundingClientRect();
        if (!point || !finitePoint(point) || !bounds) return;
        connectionOpenedAt.current = Date.now();
        setNewConnection({ source: state.fromNode.id, ...point, kind: treeLink ? "tree" : "link", left: Math.max(4, Math.min(bounds.width - 284, pointer.clientX - bounds.left)), top: Math.max(4, Math.min(bounds.height - 210, pointer.clientY - bounds.top)) });
      }} connectionMode={ConnectionMode.Loose} connectionRadius={touch ? 12 : 24} edgesReconnectable={!readOnly && !preview} onReconnect={(edge, connection) => connect(connection, edge)} onPaneClick={() => {
        // Tapping the blank canvas must not throw away a half-typed node; only an
        // older, empty editor closes. Cancel/Escape remain explicit exits.
        setSelected([]); setSelectedEdges([]);
        const form = connectionForm.current;
        if (!form) return;
        const typed = (form.querySelector('input[name="body"]') as HTMLInputElement | null)?.value.trim();
        if (!typed && Date.now() - connectionOpenedAt.current > 500) setNewConnection(null);
      }} onDoubleClick={(e) => {
        if (!readOnly && (e.target as HTMLElement).classList.contains("react-flow__pane")) add(undefined, flow.current?.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
      }} zoomOnDoubleClick={false}><Background color="var(--canvas-dot)" gap={20}/><Controls showInteractive={!readOnly}/><MiniMap nodeColor="var(--edge-line)" maskColor="var(--paper-deep)" pannable zoomable/></ReactFlow>
      {newConnection && <form ref={connectionForm} className="idea-connection-editor nodrag nopan" aria-label="新建关联节点" style={{ left: newConnection.left, top: newConnection.top }} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); createConnected(e.currentTarget); }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter" && e.nativeEvent.isComposing) e.preventDefault(); }}><strong>新建关联节点</strong><label>内容<input ref={connectionInput} autoFocus name="body" aria-label="新节点内容" maxLength={10000} required/></label><label>关系词<input name="label" aria-label="新节点关系词" maxLength={6}/></label><div><button className="primary-button" type="submit">创建</button><button className="text-button" type="button" onClick={() => setNewConnection(null)}>取消</button></div><small>Enter 创建 · Escape / 点空白取消</small></form>}
      </div>{suggestions.length > 0 && <section ref={suggestionCard} className={`idea-suggestions ${suggestionsCollapsed ? "is-collapsed" : ""}`} data-ai-batch aria-label="AI 建议框" tabIndex={0} onKeyDown={(e) => {
        e.stopPropagation();
        if (!reviewMode || !activeReview || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;
        if (e.key === "Enter" || e.key === "Escape") {
          e.preventDefault();
          if (!processed.has(activeReview.id) && (e.key === "Escape" || canAccept(activeReview))) decide([activeReview], e.key === "Enter");
        }
      }}>
        <header><strong>{reviewMode ? `建议 ${Math.min(reviewIndex + 1, reviewItems.length)} / ${reviewItems.length}` : `本次待处理 ${suggestions.length} 条`}</strong><button className="text-button" aria-expanded={!suggestionsCollapsed} onClick={() => setSuggestionsCollapsed(!suggestionsCollapsed)}>{suggestionsCollapsed ? "展开建议" : "折叠建议"}</button></header>
        {!suggestionsCollapsed && <>
          <div className="idea-suggestions-actions"><button className="text-button" onClick={() => setReviewMode(!reviewMode)}>{reviewMode ? "切到列表" : "逐条看"}</button>{!reviewMode && <><button className="text-button" disabled={!!preview || suggestions.some((s) => !canAccept(s))} onClick={() => decide(suggestions, true)}>全部接受</button><button className="text-button" onClick={() => decide(suggestions, false)}>全部忽略</button></>}</div>
          {preview && <p className="muted-copy">先应用或取消布局，再接受建议</p>}
          <div className="idea-suggestions-list">{(reviewMode ? activeReview ? [activeReview] : [] : [...suggestions.filter((s) => s.type !== "review"), ...suggestions.filter((s) => s.type === "review")]).map((s, index, rows) => <div key={s.id}>
            {s.type === "review" && (reviewMode || index === 0 || rows[index - 1].type !== "review") && <h4 className="idea-review-group">已有关系</h4>}
            <div className={`idea-suggestion-row ${reviewMode ? "is-single" : ""} ${unchecked.has(s.id) ? "is-unchecked" : ""}`} data-ai-suggestion={s.id} data-ai-processed={processed.has(s.id)} onMouseEnter={() => setHighlighted(s.id)} onMouseLeave={() => setHighlighted(null)}>
              {!reviewMode && <input type="checkbox" aria-label={`选择建议 ${s.id}`} checked={!unchecked.has(s.id)} onChange={(e) => setUnchecked((previous) => { const next = new Set(previous); if (e.target.checked) next.delete(s.id); else next.add(s.id); return next; })}/>}
              <div className="idea-suggestion-content">
                <button className="text-button" onClick={() => centerSuggestion(s)}>{s.type === "node" ? "定位" : s.type === "review" ? { keep: "保留", relabel: "改词", remove: "删除" }[s.verdict] : "新关系"}</button>
                {s.type !== "node" && <p className="idea-suggestion-endpoints">{endpointText(s.source)} → {s.type === "review" ? `〔${s.oldLabel}〕` : ""}{endpointText(s.target)}{s.type === "edge" ? `〔${s.label}〕` : ""}</p>}
                {s.type === "node" && <input aria-label="建议节点文字" value={plainNodeText(s.body)} maxLength={60} disabled={processed.has(s.id)} onChange={(e) => rewriteSuggestion(s, e.target.value)}/>}
                {s.type === "node" && <p className="muted-copy">来源：{endpointText(s.parent)}</p>}
                <p className="muted-copy" data-ai-row-reason>依据：{s.reason}</p>
                {(s.type !== "review" || s.verdict === "relabel") && <label>关系：<input aria-label="建议关系词" value={s.label ?? ""} maxLength={6} disabled={processed.has(s.id)} onChange={(e) => setPending((all) => all.map((item) => item.id === s.id ? { ...item, label: Array.from(e.target.value).slice(0, 6).join("") } : item))}/></label>}
                {processed.has(s.id) && <p role="status">已处理，不会重复生效</p>}
              </div>
            </div>
          </div>)}</div>
          <footer>{reviewMode && activeReview ? <>
            <button className="primary-button" disabled={processed.has(activeReview.id) || !canAccept(activeReview) || !!preview} onClick={() => decide([activeReview], true)}>{activeReview.type === "review" ? { keep: "保留", relabel: "改词", remove: "删除" }[activeReview.verdict] : "接受"}</button>
            <button className="text-button" disabled={processed.has(activeReview.id)} onClick={() => decide([activeReview], false)}>忽略</button>
            <button className="text-button" disabled={reviewIndex <= 0} onClick={() => setReviewIndex((i) => i - 1)}>上一条</button>
            <button className="text-button" disabled={reviewIndex >= reviewItems.length - 1} onClick={() => setReviewIndex((i) => i + 1)}>下一条</button>
          </> : <button className="primary-button" disabled={!!preview || !suggestions.some((s) => !unchecked.has(s.id)) || suggestions.some((s) => !unchecked.has(s.id) && !canAccept(s))} onClick={acceptSelected}>接受选中 {suggestions.filter((s) => !unchecked.has(s.id)).length}</button>}</footer>
        </>}
      </section>}</div>{assistant && <aside className="idea-assistant">
        {selectedNode && <section><h3>节点</h3><NodeSettings node={selectedNode} disabled={readOnly} change={(style) => publish({ ...current.current, nodes: current.current.nodes.map((n) => n.id === selectedNode.id ? { ...n, ...style } : n) })}/><button className="text-button" disabled={readOnly} onClick={() => edit(selectedNode.id)}>编辑内容</button></section>}
        <section><h3>AI 助手</h3><label>关系词<input aria-label="父级关系词" maxLength={6} placeholder="父级关系，可空" value={aiLabel} disabled={readOnly} onChange={(e) => setAiLabel(Array.from(e.target.value).slice(0, 6).join(""))}/></label><p className="muted-copy">{hasCredential ? "围绕选中节点生成；未选中时围绕主题。建议可编辑、逐条或批量接受。" : "还没配 Key，想法照常写。"}</p><Link href={`/settings/ai?next=/ideas/${idea.id}`} className="text-button">去配置</Link>{([["expand", "展开节点"], ["brainstorm", "发散想法"]] as const).map(([action, label]) => <button className="secondary-button" key={action} disabled={readOnly || !hasCredential || !!aiLoading || !graph.nodes.length} onClick={() => void runAi(action)}>{aiLoading === action ? `${label}中……` : label}</button>)}
          <label>AI 布局范围<select aria-label="AI 布局范围" value={layoutScope} onChange={(e) => setLayoutScope(e.target.value as "all" | "branch")}><option value="all">全图</option><option value="branch">当前分支</option></select></label>
          <button className="secondary-button" disabled={readOnly || !hasCredential || !!aiLoading || (layoutScope === "branch" && !selectedNode)} onClick={() => void runAi("layout", layoutScope)}>AI 整理布局</button>
          {layoutScope === "branch" && !selectedNode && <p className="muted-copy">请先选中分支节点。</p>}
          <p className="muted-copy">AI 围绕主题整理；工具栏整理为本地布局。关系操作使用全图或已选节点上下文。</p>
          <button className="secondary-button" disabled={readOnly || !hasCredential || !!aiLoading} onClick={() => void runAi("connect", "all", "complete")}>完善关系</button>
          <button className="secondary-button" disabled={readOnly || !hasCredential || !!aiLoading} onClick={() => void runAi("connect", "all", "judge")}>判断关系</button>
        </section>
        {feasibility && <section><h3>历史可行性</h3><time className="muted-copy" dateTime={new Date(feasibility.assessedAt).toISOString()}>最近评估：{new Date(feasibility.assessedAt).toLocaleString()}</time>{(Object.keys(dimensionLabels) as (keyof typeof dimensionLabels)[]).map((key) => <div className="idea-ai-score" key={key} data-ai-dimension={key}><label htmlFor={`score-${key}`}>{dimensionLabels[key]}<span>{feasibility.dimensions[key]} / 5</span></label><meter id={`score-${key}`} min={0} max={5} value={feasibility.dimensions[key]}/><p className="muted-copy">{feasibility.reasons[key]}</p></div>)}<strong className="idea-ai-verdict" data-verdict={feasibility.verdict}>{verdictLabels[feasibility.verdict]}</strong><p>{feasibility.suggestion}</p><button className="secondary-button" disabled={readOnly} onClick={() => { if (feasibility.verdict === "go") { setProject(false); setDocuments(false); setModal("promote"); } else if (feasibility.verdict === "ferment") setModal("ferment"); else setAiStatus(feasibility.verdict === "split" ? "请按建议手动拆分节点，原图不会自动更改。" : "请先确认是否放弃，原图不会自动更改。"); }}>按建议处理</button></section>}
        <section><h3>生成文档</h3><p className="muted-copy">一次生成项目书（立项书、需求文档、立项建议）和介绍书两类文档。</p><fieldset className="idea-document-kinds"><legend>生成类型</legend>{([["charter", "立项书"], ["prd", "需求文档"], ["suggestion", "立项建议"], ["intro", "介绍书"]] as const).map(([kind, label]) => <label key={kind}><input type="checkbox" checked={docKinds.has(kind)} disabled={readOnly} onChange={(e) => setDocKinds((previous) => { const next = new Set(previous); if (e.target.checked) next.add(kind); else next.delete(kind); return next; })}/>{label}</label>)}</fieldset><details className="idea-document-picker"><summary>选择写入文档的内容（{docChecked} / {docPicks.length}）</summary><div className="idea-document-picker-actions"><button type="button" className="text-button" disabled={readOnly} onClick={() => setDocExcluded(new Set())}>全选</button><button type="button" className="text-button" disabled={readOnly} onClick={() => setDocExcluded(new Set(docPicks.map((n) => n.id)))}>全不选</button></div>{docPicks.length ? <ul>{docPicks.map((n) => <li key={n.id}><label><input type="checkbox" checked={!docExcluded.has(n.id)} disabled={readOnly} onChange={(e) => setDocExcluded((previous) => { const next = new Set(previous); if (e.target.checked) next.delete(n.id); else next.add(n.id); return next; })}/><span>{plainNodeText(n.body).slice(0, 40)}</span></label></li>)}</ul> : <p className="muted-copy">还没有写了内容的节点。</p>}<p className="muted-copy">不勾选的节点不会写进文档。</p></details><button className="secondary-button" disabled={readOnly || !hasCredential || !!aiLoading || !docChecked || !docKinds.size} onClick={() => void runAi("document")}>{aiLoading === "document" ? "正在生成……" : "生成文档"}</button>{aiDocuments.length > 0 && ([{ title: "项目书", kinds: ["charter", "prd", "suggestion"] }, { title: "介绍书", kinds: ["intro"] }] as const).map((group) => <div className="idea-ai-document-group" key={group.title} role="group" aria-label={group.title}><h4>{group.title}</h4>{group.kinds.flatMap((kind) => {
          const doc = aiDocuments.find((item) => item.kind === kind);
          if (!doc) return [];
          const expanded = documentKind === kind;
          return [<div className="idea-ai-document-row" key={kind}><button className="text-button" aria-expanded={expanded} aria-controls={`idea-document-${kind}`} onClick={() => setDocumentKind(expanded ? null : kind)}>{{ charter: "立项书", prd: "需求文档", suggestion: "立项建议", intro: "介绍书" }[kind]}</button><span className="muted-copy">版本 {doc.version}</span>{doc.createdAt && <time className="muted-copy" dateTime={doc.createdAt}>{new Date(doc.createdAt).toLocaleString()}</time>}{expanded && <div id={`idea-document-${kind}`} className="idea-ai-document-content"><strong>{kind === "suggestion" ? "立项建议" : doc.title}</strong><button className="text-button" onClick={async () => { try { await navigator.clipboard.writeText(doc.bodyMd); setAiStatus("已复制文档。"); } catch { setAiStatus("复制失败，请选择正文手动复制。"); } }}>复制</button><article className="idea-ai-document"><Markdown text={doc.bodyMd}/></article></div>}</div>];
        })}</div>)}</section>
        <section><h3>可见范围</h3><select aria-label="可见范围" value={idea.visibility} disabled={permissionReadOnly || busy} onChange={async (e) => { const visibility = e.target.value as "private" | "team"; setBusy(true); try { await update({ visibility }); setIdea({ ...idea, visibility }); } catch (error) { setNotice(error instanceof Error ? error.message : "没能保存"); } finally { setBusy(false); } }}><option value="private">仅自己</option><option value="team">团队只读</option></select>{["fermenting", "dropped", "archived"].includes(idea.status) && <button className="text-button" disabled={permissionReadOnly || busy} onClick={async () => { setBusy(true); try { await update({ status: "growing" }); setIdea({ ...idea, status: "growing" }); setNotice(idea.status === "archived" ? "已恢复编辑。" : "已捞回来，继续写。"); } catch { setNotice("没能保存，请重试"); } finally { setBusy(false); } }}>{idea.status === "archived" ? "恢复编辑" : "捞回来继续写"}</button>}{!idea.projectId && idea.status !== "archived" && <button className="text-button" disabled={readOnly || busy} onClick={async () => { if (!window.confirm("先放弃这颗想法？记录会保留。")) return; try { await update({ status: "dropped" }); setIdea({ ...idea, status: "dropped" }); setNotice("已放弃，仍可在列表中回看。"); } catch { setNotice("没能保存，请重试"); } }}>放弃</button>}</section>
      </aside>}</div><p className="muted-copy">双击空白加节点 · 双击节点编辑 · Tab 加子节点 · Enter 加同级 · Delete 删除 · Ctrl+Z 撤销 · Ctrl+Shift+Z 重做{narrow ? " · 手机先点选节点，再拖节点边上的圆点连线" : ""}</p>{notice && <p role="status">{notice}</p>}<Link className="text-button" href="/ideas" onClick={async (e) => { if (saved.current !== rev.current) { e.preventDefault(); try { await flush(); window.location.href = "/ideas"; } catch { setNotice("尚未保存，请先重试。"); } } }}>回到想法列表</Link>
      {modal && <dialog ref={dialog} className="idea-dialog" aria-labelledby="idea-dialog-title" onCancel={(e) => { e.preventDefault(); if (!busy) setModal(null); }}><form onSubmit={async (e) => {
        e.preventDefault(); const data = new FormData(e.currentTarget); setBusy(true); setNotice("");
        try {
          await flush();
          if (modal === "ferment") { const fermentNote = `为什么不现在做：${String(data.get("reason") || "")}\n等什么条件：${String(data.get("condition") || "")}`; await update({ status: "fermenting", fermentNote }); setIdea({ ...idea, status: "fermenting", fermentNote }); setNotice("已放进发酵罐。"); }
          else if (modal === "archive") { await update({ status: "archived" }); setIdea({ ...idea, status: "archived" }); setNotice("已归档，导图已锁定。"); }
          else {
            const result = await request({ action: "promote", project, documents });
            if (result.projectId !== null) setIdea({ ...idea, status: "promoted", projectId: result.projectId });
            setNotice(result.projectId !== null ? "已立项，项目先存为草稿。" : `已生成 ${result.documentsGenerated} 份文档，想法状态未改变。`);
            if (result.documentsGenerated) await loadAiHistory().catch(() => setAiStatus("文档已生成，读取失败，请刷新重试。"));
          }
          setModal(null);
        } catch (error) { setNotice(error instanceof Error ? error.message : "没能保存，请重试"); } finally { setBusy(false); }
      }} className="idea-form"><h3 id="idea-dialog-title">{modal === "ferment" ? "先放一放" : modal === "archive" ? "归档想法" : "立项"}</h3>{modal === "ferment" ? <><label>为什么不现在做<textarea name="reason" maxLength={1800}/></label><label>等什么条件<textarea name="condition" maxLength={1800}/></label></> : modal === "archive" ? <p>归档后导图会锁定，方便日后回看；不会创建项目，随时可以恢复编辑。</p> : <><label><input type="checkbox" checked={project} disabled={busy} onChange={(e) => setProject(e.target.checked)}/>创建站内项目</label><label><input type="checkbox" checked={documents} disabled={busy} onChange={(e) => setDocuments(e.target.checked)}/>生成项目文档</label><p className="muted-copy">勾选生成项目文档时，同时生成介绍书。</p>{documents && !hasCredential && <p>先去配 Key，再生成项目文档。<Link href={`/settings/ai?next=/ideas/${idea.id}`}>去配置</Link></p>}{!project && !documents && <p className="muted-copy">至少选一项。</p>}</>}<p role="alert">{notice}</p><div className="section-row"><button className="secondary-button" type="button" disabled={busy} onClick={() => setModal(null)}>取消</button><button className="primary-button" disabled={busy || (modal === "promote" && !project && !documents)}>{busy ? "正在保存……" : modal === "archive" ? "确认归档" : "确认"}</button></div></form></dialog>}
    </div>
  </CanvasContext.Provider>;
}
