import type { WorkspaceState } from "./index";
import { layouts, stages } from "./options";

export type Room = NonNullable<WorkspaceState["current"]>;
export function dashboard(room: Room) {
  const generated = new Date().toISOString();
  const orders = room.playlists.map(({ id, name, version, tracks, assets, approval, packaged, fields }) => {
    const count = tracks.length;
    const status = packaged ? "已打包" : approval ? "已确认" : stages[fields.status];
    const total = (kind: string) => assets.filter(f => f.kind === kind).length;
    return {
      ...fields, id: String(id), brand: name, author: fields.author || room.owner, count, version: `v${version}`,
      layout_label: layouts[fields.layout], status, status_kind: packaged ? "packed" : approval ? "approved" : fields.status,
      tracks: tracks.map(({ id, title, artist }, i) => ({ index: i + 1, title, artist,
        extras: assets.filter(f => f.trackId === id).length })),
      lyrics: total("lyrics"), remarks: total("notes"), files: assets.length,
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

export function workbenchDocument(template: string, room: Room, active?: number) {
  const data = { ...dashboard(room), active };
  // Keep untrusted strings inside the JSON script, including literal replacement patterns ($&, $').
  const json = JSON.stringify(data).replaceAll("<", "\\u003c");
  return template.replace("__WORKBENCH_TOKEN__", "").replace("__WORKBENCH_DATA__", () => json);
}
