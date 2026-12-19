import { resourceForUser, runWorkspaceForUser, uploadAssetForUser, WorkspaceError } from "../workspaces";
import { runOverviewForUser } from "../workspaces/overview";
import { kinds, layouts, limit, stages } from "../workspaces/options";
import { dashboard } from "../workspaces/workbench";

type Args = Record<string, unknown>;
type Run = (userId: number, args: Args) => unknown;
type Tool = { scope: string; description: string; inputSchema: Args; run: Run };
type Scope = "read" | "write" | "members" | "delete" | "approve" | "package";
type Field = { type: "string" | "integer"; minimum?: number; maximum?: number; minLength?: number;
  maxLength?: number; pattern?: string; enum?: (string | number)[]; optional?: boolean };
export const workspaceTools: Record<string, Tool> = {};

function invalid(field: string): never {
  throw new WorkspaceError(400, `工作区参数无效：${field}`);
}
function validate(fields: Record<string, Field>, args: Args) {
  if (!args || typeof args !== "object" || Array.isArray(args) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(args)) ||
    Object.keys(args).some(k => !Object.hasOwn(fields, k))) invalid("对象或未知字段");
  for (const [key, f] of Object.entries(fields)) {
    if (f.optional && !Object.hasOwn(args, key)) continue;
    const value = args[key];
    if (!Object.hasOwn(args, key)) invalid(key);
    if (f.type === "integer") {
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < f.minimum! || value > f.maximum!) invalid(key);
    } else if (typeof value !== "string" || value.length > f.maxLength! ||
        (f.minLength && !value.trim()) || (f.pattern && !new RegExp(f.pattern).test(value))) invalid(key);
    if (f.enum && !f.enum.includes(value)) invalid(key);
  }
}
function tool(action: string, scope: Scope, description: string, fields: Record<string, Field>, run: Run = runWorkspaceForUser) {
  const properties = Object.fromEntries(Object.entries(fields).map(([k, { optional, ...schema }]) => [k, schema]));
  const required = Object.keys(fields).filter(k => !fields[k].optional);
  workspaceTools[`workspace.${action}`] = {
    scope: `workspaces:${scope}`, description,
    inputSchema: { type: "object", additionalProperties: false, properties, required },
    run(userId, args) {
      validate(fields, args);
      return run(userId, { ...args, action });
    },
  };
}
const id: Field = { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
const str = (maxLength: number, minLength = 1): Field => ({ type: "string", maxLength, minLength });
const choice = (values: string[]): Field => ({ ...str(Math.max(...values.map(v => v.length))), enum: values });
const uuid: Field = { ...str(36), pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$" };
const room = { workspaceId: id };
const member = { ...room, membershipId: id };
const list = { ...room, playlistId: id, version: id };
const proof = { ...list, hash: { ...str(64), pattern: "^[0-9a-f]{64}$" } };
const track = { ...list, trackId: uuid };
const song = { title: str(120), artist: str(120) };
const task = { title: str(160), description: { ...str(2000, 0), optional: true }, assigneeId: { ...id, optional: true } };
const notice = { ...room, announcementId: id };
const overview = runOverviewForUser;

tool("list", "read", "列出自己的工作区和待处理邀请", {});
tool("create", "write", "创建私有工作区", { name: str(60) });
tool("open", "read", "打开工作区，读取成员、订单、曲目、素材、版本、校样哈希和交付状态", room);
tool("dashboard", "read", "查看歌单工作台订单、统计和进度", room, (uid, args) =>
  dashboard(runWorkspaceForUser(uid, { ...args, action: "open" }).current!));
tool("overview", "read", "查看资料、公告、任务、成员和共享歌单", room, (uid, args) => overview(uid, { ...args, action: "open" }));
tool("invite", "members", "创建者按社区用户名邀请成员", { ...room, username: str(60) });
tool("accept", "members", "接受自己的邀请", member);
tool("decline", "members", "拒绝自己的邀请", member);
tool("revoke", "members", "创建者撤回待接受邀请", member);
tool("remove", "members", "创建者移除正式成员", member);
tool("leave", "members", "非创建者退出工作区", room);

tool("profile", "write", "创建者保存简介和 HTTPS 封面，空串清空", { ...room, description: str(1000, 0), cover: str(4096, 0) }, (uid, args) => {
  if (args.cover && (!URL.canParse(String(args.cover)) || new URL(String(args.cover)).protocol !== "https:")) invalid("cover");
  return overview(uid, args);
});
tool("deleteProfile", "delete", "创建者删除简介及封面资料，不删除工作区", room, overview);
tool("announce", "write", "创建者发布公告", { ...room, body: str(2000) }, overview);
tool("editAnnouncement", "write", "创建者修改公告正文", { ...notice, body: str(2000) }, overview);
tool("deleteAnnouncement", "delete", "创建者删除公告", notice, overview);
tool("task", "write", "创建者新增任务，assigneeId 为正式成员的 userId", { ...room, ...task }, overview);
tool("editTask", "write", "创建者全量编辑任务，省略说明或负责人即清空对应字段，保留完成状态", { ...room, taskId: id, ...task }, overview);
tool("deleteTask", "delete", "创建者删除任务", { ...room, taskId: id }, overview);
tool("completeTask", "write", "完成指派给自己的任务", { ...room, taskId: id }, overview);

tool("playlist", "write", "新增共享歌单订单", { ...room, name: str(60) });
tool("deletePlaylist", "delete", "创建者删除歌单及其订单、素材和校样", list);
tool("metadata", "write", "全量保存歌单名称、订单资料、阶段和版式", {
  ...list, name: str(60), orderNumber: str(60), customer: str(60, 0), author: str(60, 0), notes: str(1000, 0),
  year: { ...str(4), pattern: "^[0-9]{4}$" }, layout: choice(Object.keys(layouts)), status: choice(Object.keys(stages)),
});
tool("add", "write", "添加曲目", { ...list, ...song });
tool("edit", "write", "修改曲名和歌手", { ...track, ...song });
tool("move", "write", "曲目上移一位 (-1) 或下移一位 (1)", { ...track, delta: { ...id, minimum: -1, maximum: 1, enum: [-1, 1] } });
tool("delete", "delete", "删除曲目，关联素材保留在歌单", track);
tool("deleteFile", "delete", "删除歌单素材", { ...list, fileId: uuid });
tool("upload", "write", "上传标准带填充 Base64 素材，省略 trackId 关联整张歌单；图片限 5 MiB，文本限 256 KiB", {
  ...list, name: str(165), kind: choice(Object.keys(kinds)), mime: choice(["image/png", "image/jpeg", "image/webp", "text/plain"]),
  trackId: { ...uuid, optional: true }, base64: str(Math.ceil(limit / 3) * 4),
}, (uid, args) => uploadAssetForUser(uid, args, async () => {
  const bytes = Buffer.from(args.base64 as string, "base64");
  if (bytes.length > limit || bytes.toString("base64") !== args.base64) invalid("base64");
  return { bytes, name: args.name as string, kind: args.kind as string, mime: args.mime as string, trackId: args.trackId as string ?? null };
}));
const download: Run = (uid, args) => {
  const { name, mime, bytes } = resourceForUser(uid, args);
  return { name, mime, size: bytes.length, base64: bytes.toString("base64") };
};
tool("preview", "read", "预览素材，返回 MIME 和 Base64 原文", { ...proof, fileId: uuid }, download);
tool("download", "read", "下载单个素材为 Base64", { ...proof, fileId: uuid }, download);
tool("approve", "approve", "创建者确认当前校样，必须填写理由", { ...proof, reason: str(500) });
tool("package", "package", "创建者为已确认版本生成 ZIP", proof);
tool("downloadZip", "read", "下载已打包的当前版本 ZIP 为 Base64", proof, (uid, args) => download(uid, { ...args, fileId: "zip" }));
