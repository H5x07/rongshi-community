import type { WorkspaceState } from "./index";
import { kinds, layouts, stages } from "./options";

export type Room = NonNullable<WorkspaceState["current"]>;
export type Asset = Room["playlists"][number]["assets"][number];

const KIND_ORDER = Object.keys(kinds);
const PREVIEW_NAME_RE = /(preview|overview|poster|cover|总览|预览|拼图)/i;

/** Select the primary preview image for a playlist card and default lightbox. */
export function pickPreviewAsset(assets: Asset[]): Asset | null {
  const images = assets.filter(f => f.kind === "image");
  if (!images.length) return null;
  const score = (f: Asset) => {
    const isPlaylistLevel = !f.trackId ? 2 : 0;
    const isPreviewName = PREVIEW_NAME_RE.test(f.name) ? 1 : 0;
    return isPlaylistLevel + isPreviewName;
  };
  return [...images].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name, "zh-CN"))[0];
}

/** Sort assets with images (primary preview first) before lyrics, notes, and manuals. */
export function sortAssets(assets: Asset[]): Asset[] {
  const primaryId = pickPreviewAsset(assets)?.id;
  return [...assets].sort((a, b) => {
    const rankA = KIND_ORDER.indexOf(a.kind);
    const rankB = KIND_ORDER.indexOf(b.kind);
    if (rankA !== rankB) return (rankA < 0 ? 99 : rankA) - (rankB < 0 ? 99 : rankB);
    if (a.id === primaryId) return -1;
    if (b.id === primaryId) return 1;
    const scopeA = a.trackId ? 1 : 0;
    const scopeB = b.trackId ? 1 : 0;
    if (scopeA !== scopeB) return scopeA - scopeB;
    return a.name.localeCompare(b.name, "zh-CN");
  });
}

export function dashboard(room: Room, thumbs: Record<string, string> = {}) {
  const generated = new Date().toISOString();
  const orders = room.playlists.map(({ id, name, version, tracks, assets, approval, packaged, fields }) => {
    const count = tracks.length;
    const status = packaged ? "已打包" : approval ? "已确认" : stages[fields.status];
    const total = (kind: string) => assets.filter(f => f.kind === kind).length;
    const primary = pickPreviewAsset(assets);
    return {
      ...fields, id: String(id), brand: name, author: fields.author || room.owner, count, version: `v${version}`,
      layout_label: layouts[fields.layout], status, status_kind: packaged ? "packed" : approval ? "approved" : fields.status,
      tracks: tracks.map(({ id, title, artist }, i) => ({ index: i + 1, title, artist,
        extras: assets.filter(f => f.trackId === id).length })),
      images: total("image"), lyrics: total("lyrics"), remarks: total("notes"), files: assets.length,
      preview: primary ? { id: primary.id, name: primary.name, src: thumbs[primary.hash] ?? "" } : null,
      steps: [{ label: "收录曲目", done: !!count }, { label: "上传素材", done: !!assets.length },
        { label: "客户确认", done: !!approval }, { label: "生成 ZIP", done: !!packaged }],
      primary_action: { type: "preview", label: "查看曲目", href: "" },
    };
  });
  return {
    workspace: room.name, orders, actions_enabled: false, demo_mode: false, refresh_command: "",
    generated_at: generated, generated_label: generated.slice(0, 16).replace("T", " ") + " UTC",
  };
}

export function workbenchDocument(template: string, room: Room, active?: number, thumbs: Record<string, string> = {}) {
  const data = { ...dashboard(room, thumbs), active };
  // Keep untrusted strings inside the JSON script, including literal replacement patterns ($&, $').
  const json = JSON.stringify(data).replaceAll("<", "\\u003c");
  return template.replace("__WORKBENCH_TOKEN__", "").replace("__WORKBENCH_DATA__", () => json);
}
