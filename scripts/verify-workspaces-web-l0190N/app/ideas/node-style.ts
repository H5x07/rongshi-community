export type NodeShape = "rectangle" | "rounded" | "capsule" | "ellipse" | "note" | "skew";
export type NodeStyle = {
  fillColor?: string | null; textColor?: string | null; fontSize?: number;
  nodeWidth?: number; shape?: NodeShape;
};
export const nodeShapes: readonly { id: NodeShape; label: string }[] = [
  { id: "rectangle", label: "矩形" },
  { id: "rounded", label: "圆角" },
  { id: "capsule", label: "胶囊" },
  { id: "ellipse", label: "椭圆" },
  { id: "note", label: "便签" },
  { id: "skew", label: "平行四边形" },
];
export const nodeShapeIds = nodeShapes.map((shape) => shape.id) as NodeShape[];
export const defaultNodeStyle = { fillColor: null, textColor: null, fontSize: 14, nodeWidth: 220, shape: "rounded" } as const;
export const colorPattern = /^#[0-9a-fA-F]{6}$/;
export function validNodeStyle(n: NodeStyle) {
  return [n.fillColor, n.textColor].every((c) => c == null || (typeof c === "string" && colorPattern.test(c)))
    && (n.fontSize === undefined || (Number.isInteger(n.fontSize) && n.fontSize >= 12 && n.fontSize <= 28))
    && (n.nodeWidth === undefined || (Number.isInteger(n.nodeWidth) && n.nodeWidth >= 140 && n.nodeWidth <= 420))
    && (n.shape === undefined || nodeShapeIds.includes(n.shape));
}
function luminance(hex: string) {
  const c = hex.slice(1).match(/../g)!.map((s) => parseInt(s, 16) / 255).map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return c[0] * .2126 + c[1] * .7152 + c[2] * .0722;
}
export function readableText(fill: string, text: string) {
  const a = luminance(fill), b = luminance(text);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05) >= 4.5 ? text : a > .179 ? "#000000" : "#FFFFFF";
}
type ShapeStyle = { borderRadius: number | string; padding?: string; paddingInline?: number; textAlign?: "center"; clipPath?: string };
function shapeStyle(shape: NodeShape): ShapeStyle {
  switch (shape) {
    // Oval and skewed shapes need extra breathing room so the outline never
    // cuts through the first or last line of text.
    case "rectangle": return { borderRadius: 0 };
    case "capsule": return { borderRadius: 999 };
    case "ellipse": return { borderRadius: "50%", padding: "26px 32px", textAlign: "center" };
    case "note": return { borderRadius: "4px 22px 4px 4px" };
    case "skew": return { borderRadius: 4, clipPath: "polygon(7% 0, 100% 0, 93% 100%, 0 100%)", paddingInline: 30 };
    default: return { borderRadius: 6 };
  }
}
export function nodePresentation(n: NodeStyle) {
  const safe = validNodeStyle(n) ? { ...defaultNodeStyle, ...n } : defaultNodeStyle;
  return {
    width: safe.nodeWidth, fontSize: safe.fontSize,
    backgroundColor: safe.fillColor ?? "var(--node-sheet)",
    // An explicit text color is always shown exactly as chosen. Only the
    // derived default (no explicit color) is auto-corrected for contrast.
    color: safe.textColor ?? (safe.fillColor ? readableText(safe.fillColor, "#1F1B16") : "var(--ink)"),
    ...shapeStyle(safe.shape as NodeShape),
  };
}
