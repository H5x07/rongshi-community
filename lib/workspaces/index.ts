import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, gt, isNull, or } from "drizzle-orm";
import { db } from "../db";
import { getTableColumns } from "drizzle-orm";
import { workbenchFiles as files, workbenchOrders as orders, type OrderFields } from "../db/schema";
import { archive } from "./archive";
import { layouts, stages } from "./options";
import { validAsset } from "./upload";
import { profiles, sessions, users, workspaceMembers as members, workspacePlaylists as lists, workspaces as spaces } from "../db/schema";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Input = Record<string, unknown>;

export class WorkspaceError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function check(ok: unknown, message = "请求参数无效", status = 400): asserts ok {
  if (!ok) throw new WorkspaceError(status, message);
}

function id(value: unknown) {
  check(typeof value === "number" && Number.isSafeInteger(value) && value > 0);
  return value;
}

function text(value: unknown, label: string, max = 60) {
  check(typeof value === "string" && value.trim() && value.length <= max, `${label}需填写 1 至 ${max} 个字符`);
  return value.trim();
}

function session(tx: Tx, token?: string) {
  check(token, "请先登录社区", 401);
  const hash = createHash("sha256").update(token).digest("hex");
  const user = tx.select({ id: users.id, username: users.username, role: users.role, displayName: profiles.displayName })
    .from(sessions).innerJoin(users, eq(sessions.userId, users.id)).leftJoin(profiles, eq(profiles.userId, users.id))
    .where(and(eq(sessions.tokenHash, hash), gt(sessions.expiresAt, new Date()), isNull(users.disabledAt))).get();
  check(user, "会话已失效，请重新登录", 401);
  return user;
}

export type WorkspaceIdentity = { token: string | undefined } | { userId: number };

// Identity is supplied by a trusted caller, never taken from the action payload.
export function workspaceUser(tx: Tx, identity: WorkspaceIdentity) {
  if ("token" in identity) return session(tx, identity.token);
  const user = tx.select({ id: users.id, username: users.username, role: users.role, displayName: profiles.displayName })
    .from(users).leftJoin(profiles, eq(profiles.userId, users.id))
    .where(and(eq(users.id, id(identity.userId)), isNull(users.disabledAt))).get();
  check(user, "账号不可用", 401);
  return user;
}

function directory(tx: Tx, actor: number) {
  const own = tx.select({ id: spaces.id, name: spaces.name, ownerId: spaces.ownerId, owner: users.username,
    membershipId: members.id, status: members.status })
    .from(spaces).innerJoin(users, eq(spaces.ownerId, users.id))
    .leftJoin(members, and(eq(members.workspaceId, spaces.id), eq(members.userId, actor)))
    .where(or(eq(spaces.ownerId, actor), eq(members.userId, actor))).orderBy(desc(spaces.id)).all();
  const pending = tx.select({ id: spaces.id, name: spaces.name, ownerId: spaces.ownerId, owner: users.username,
    membershipId: members.id, status: members.status })
    .from(members).innerJoin(spaces, eq(spaces.id, members.workspaceId)).innerJoin(users, eq(users.id, spaces.ownerId))
    .where(and(eq(members.userId, actor), eq(members.status, "pending"))).orderBy(desc(spaces.id)).all();
  return [...new Map([...own, ...pending].map(row => [row.id, row])).values()];
}

function access(tx: Tx, actor: number, workspaceId: number) {
  const space = directory(tx, actor).find(row => row.id === workspaceId);
  check(space && (space.ownerId === actor || space.status === "active"), "工作区不存在或你已不是成员", 403);
  return space;
}

function detail(tx: Tx, actor: number, workspaceId: number) {
  const space = access(tx, actor, workspaceId);
  const owner = space.ownerId === actor;
  const people = tx.select({ id: members.id, userId: members.userId, username: users.username, status: members.status })
    .from(members).innerJoin(users, eq(users.id, members.userId))
    .where(and(eq(members.workspaceId, workspaceId), owner ? undefined : eq(members.status, "active"))).all();
  const playlists = tx.select().from(lists).where(eq(lists.workspaceId, workspaceId)).orderBy(desc(lists.id)).all()
    .map(list => snapshot(tx, list, space.ownerId));
  return { ...space, people, playlists };
}

type List = typeof lists.$inferSelect;
type Upload = Pick<typeof files.$inferSelect, "name" | "kind" | "mime" | "bytes" | "trackId">;
const sha = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");
const { bytes: _bytes, ...columns } = getTableColumns(files);

function snapshot(tx: Tx, list: List, owner: number) {
  const { id, workspaceId, name, tracks, version } = list;
  const record = tx.select().from(orders).where(eq(orders.playlistId, id)).get();
  const fields: OrderFields = record?.fields ?? {
    orderNumber: String(id), author: "", customer: "", year: String(list.createdAt.getUTCFullYear()),
    status: "draft", layout: "list", notes: "",
  };
  const assets = tx.select(columns).from(files).where(eq(files.playlistId, id)).orderBy(files.id).all();
  const content = { workspaceId, id, name, tracks, version, fields, assets };
  const hash = sha(JSON.stringify(content));
  const valid = (v?: { version: number; hash: string } | null) => v?.version === version && v.hash === hash;
  const approval = record?.approval?.actor === owner && valid(record.approval) ? record.approval : null;
  const packaged = approval && valid(record?.packaged) ? record!.packaged : null;
  return { ...content, hash, approval, packaged };
}
type Snapshot = ReturnType<typeof snapshot>;

function verified(bytes: Buffer, hash: string) {
  check(sha(bytes) === hash, "文件校验失败，请重新上传并确认", 409);
  return bytes;
}

function contents(tx: Tx, list: Snapshot, assets = list.assets) {
  return assets.map(asset => {
    const row = tx.select({ bytes: files.bytes }).from(files)
      .where(and(eq(files.playlistId, list.id), eq(files.id, asset.id))).get();
    check(row && row.bytes.length === asset.size, "文件已失效", 409);
    return { name: `assets/${asset.id}-${asset.name}`, bytes: verified(row.bytes, asset.hash) };
  });
}

function bundle(tx: Tx, list: Snapshot) {
  check(list.approval, "当前版本尚未确认", 409);
  const { packaged, approval, ...manifest } = list;
  return archive([{ name: "playlist.json", bytes: Buffer.from(JSON.stringify(manifest, null, 2)) },
    ...contents(tx, list)]);
}

function targetList(tx: Tx, workspaceId: number, input: Input) {
  const target = and(eq(lists.workspaceId, workspaceId), eq(lists.id, id(input.playlistId)));
  const playlist = tx.select().from(lists).where(target).get();
  check(playlist, "找不到该歌单", 404);
  const version = id(input.version);
  const conflict = "其他成员已更新歌单，本次修改未保存。请刷新后核对再编辑。";
  check(playlist.version === version, conflict, 409);
  return { playlist, target, conflict, version };
}

function changePlaylist(tx: Tx, workspaceId: number, actor: number, owner: number, input: Input, upload?: Upload) {
  const { playlist, target, conflict, version } = targetList(tx, workspaceId, input);
  const list = snapshot(tx, playlist, owner);
  const playlistId = list.id;
  let { fields, name } = list;
  const save = (approval: Snapshot["approval"] = null, packaged: Snapshot["packaged"] = null) => {
    const values = { fields, approval, packaged };
    tx.insert(orders).values({ playlistId, ...values }).onConflictDoUpdate({ target: orders.playlistId, set: values }).run();
  };
  const fileTarget = eq(files.playlistId, playlistId);
  switch (input.action) {
    case "approve":
    case "package": {
      check(actor === owner, "仅工作区创建者可以确认和打包", 403);
      check(input.hash === list.hash && !list.packaged, "校样已变化或已打包", 409);
      const at = new Date().toISOString();
      if (input.action === "approve") {
        check(!list.approval && list.tracks.length && list.assets.length, "请先录入曲目、上传素材且勿重复确认", 409);
        const reason = text(input.reason, "确认理由", 500);
        contents(tx, list);
        save({ actor, reason, at, version, hash: list.hash });
      } else {
        const digest = sha(bundle(tx, list));
        save(list.approval, { digest, at, version, hash: list.hash });
      }
      return;
    }
    case "metadata": {
      name = text(input.name, "歌单名称");
      const { layout, status } = input;
      check(typeof layout === "string" && Object.hasOwn(layouts, layout) &&
        typeof status === "string" && Object.hasOwn(stages, status), "版式或状态无效");
      const optional = (v: unknown, max = 60) => v === "" ? "" : text(v, "订单信息", max);
      fields = { layout: layout as OrderFields["layout"], status: status as OrderFields["status"],
        orderNumber: text(input.orderNumber, "订单号"), customer: optional(input.customer),
        author: optional(input.author), notes: optional(input.notes, 1000), year: text(input.year, "年度", 4) };
      check(/^\d{4}$/.test(fields.year), "请输入四位年份");
      break;
    }
    case "upload": {
      check(upload, "请使用文件上传入口");
      check(list.assets.length < 64 && list.assets.reduce((sum, f) => sum + f.size, upload.bytes.length) <= 32 * 1024 ** 2,
        "每张歌单最多 64 份文件、32 MiB", 413);
      check(upload.trackId === null || list.tracks.some(t => t.id === upload.trackId), "找不到该曲目", 404);
      tx.insert(files).values({ ...upload, playlistId, id: randomUUID(), size: upload.bytes.length, hash: sha(upload.bytes) }).run();
      break;
    }
    case "deleteFile":
      check(typeof input.fileId === "string" &&
        tx.delete(files).where(and(fileTarget, eq(files.id, input.fileId))).run().changes, "文件不存在", 404);
      break;
    default:
      changeTracks(playlist, input);
      if (input.action === "delete") tx.update(files).set({ trackId: null })
        .where(and(fileTarget, eq(files.trackId, input.trackId as string))).run();
  }
  save();
  const result = tx.update(lists).set({ name, tracks: playlist.tracks, version: version + 1, updatedAt: new Date() })
    .where(and(target, eq(lists.version, version))).run();
  check(result.changes === 1, conflict, 409);
}

function changeTracks(playlist: List, input: Input) {
  const { tracks } = playlist;
  const fields = () => ({ title: text(input.title, "曲名", 120), artist: text(input.artist, "歌手", 120) });
  if (input.action === "add") {
    tracks.push({ id: randomUUID(), ...fields() });
  } else {
    const i = tracks.findIndex(t => t.id === input.trackId);
    check(i >= 0, "找不到该曲目", 404);
    switch (input.action) {
      case "edit": Object.assign(tracks[i], fields()); break;
      case "delete": tracks.splice(i, 1); break;
      case "move": {
        check(input.delta === 1 || input.delta === -1);
        const j = i + input.delta;
        check(j >= 0 && j < tracks.length, "已到歌单边界");
        [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
        break;
      }
      default: throw new WorkspaceError(400, "不支持的操作");
    }
  }
}

// Return the workspace to open after the operation, or null for the directory.
function apply(tx: Tx, actor: number, input: Input) {
  const { action } = input;
  const now = new Date();
  const times = { createdAt: now, updatedAt: now };
  if (action === "list") return null;
  if (action === "create") {
    return tx.insert(spaces).values({ name: text(input.name, "工作区名称"), ownerId: actor, ...times })
      .returning({ id: spaces.id }).get().id;
  }
  const workspaceId = id(input.workspaceId);
  const here = eq(members.workspaceId, workspaceId);
  if (action === "accept" || action === "decline") {
    const pending = and(here, eq(members.id, id(input.membershipId)), eq(members.userId, actor), eq(members.status, "pending"));
    const result = action === "accept"
      ? tx.update(members).set({ status: "active", updatedAt: now }).where(pending).run()
      : tx.delete(members).where(pending).run();
    check(result.changes === 1, "邀请不存在或已失效", 404);
    return action === "accept" ? workspaceId : null;
  }
  const space = access(tx, actor, workspaceId);
  const owner = space.ownerId === actor;
  switch (action) {
    case "open": break;
    case "invite": {
      check(owner, "仅创建者可邀请成员", 403);
      const name = text(input.username, "社区用户名");
      const user = tx.select({ id: users.id }).from(users).where(and(eq(users.username, name), isNull(users.disabledAt))).get();
      check(user, "找不到有效的社区用户", 404);
      check(user.id !== actor, "不能邀请自己");
      const result = tx.insert(members).values({ workspaceId, userId: user.id, status: "pending", ...times })
        .onConflictDoNothing().run();
      check(result.changes, "该用户已加入或已收到邀请", 409);
      break;
    }
    case "revoke":
    case "remove": {
      check(owner, "仅创建者可管理成员", 403);
      const target = and(here, eq(members.id, id(input.membershipId)), eq(members.status, action === "revoke" ? "pending" : "active"));
      check(tx.delete(members).where(target).run().changes, "成员或邀请状态已改变", 409);
      break;
    }
    case "leave":
      check(!owner, "创建者不能退出工作区", 403);
      tx.delete(members).where(and(here, eq(members.userId, actor), eq(members.status, "active"))).run();
      return null;
    case "deletePlaylist": {
      check(actor === space.ownerId, "仅工作区创建者可以删除歌单", 403);
      const { target } = targetList(tx, workspaceId, input);
      tx.delete(lists).where(target).run();
      break;
    }
    case "playlist":
      tx.insert(lists).values({ workspaceId, name: text(input.name, "歌单名称"), tracks: [], ...times }).run();
      break;
    default: changePlaylist(tx, workspaceId, actor, space.ownerId, input);
  }
  return workspaceId;
}

export function runWorkspace(token: string | undefined, input: Input) {
  return execute({ token }, input);
}

export function runWorkspaceForUser(userId: number, input: Input) {
  return execute({ userId }, input);
}

function execute(identity: WorkspaceIdentity, input: Input) {
  return db.transaction(tx => {
    const user = workspaceUser(tx, identity);
    const selected = apply(tx, user.id, input);
    return { user, spaces: directory(tx, user.id), current: selected ? detail(tx, user.id, selected) : null };
  }, { behavior: input.action === "list" || input.action === "open" ? "deferred" : "immediate" });
}

export type WorkspaceState = ReturnType<typeof runWorkspace>;

function authorized(tx: Tx, identity: WorkspaceIdentity, input: Input) {
  const user = workspaceUser(tx, identity);
  const space = access(tx, user.id, id(input.workspaceId));
  const { playlist } = targetList(tx, space.id, input);
  return { user, space, playlist };
}

export async function uploadAsset(token: string | undefined, input: Input, read: () => Promise<Upload>) {
  return upload({ token }, input, read);
}

export function uploadAssetForUser(userId: number, input: Input, read: () => Promise<Upload>) {
  return upload({ userId }, input, read);
}

async function upload(identity: WorkspaceIdentity, input: Input, read: () => Promise<Upload>) {
  db.transaction(tx => authorized(tx, identity, input));
  const file = await read();
  check(await validAsset(file.name, file.kind, file.mime, file.bytes), "文件名称、类型或内容不符合要求", 415);
  return db.transaction(tx => {
    const { user, space } = authorized(tx, identity, input);
    changePlaylist(tx, space.id, user.id, space.ownerId, { ...input, action: "upload" }, file);
    return { current: detail(tx, user.id, space.id) };
  }, { behavior: "immediate" });
}

export function resource(token: string | undefined, input: Input) {
  return download({ token }, input);
}

export function resourceForUser(userId: number, input: Input) {
  return download({ userId }, input);
}

function download(identity: WorkspaceIdentity, input: Input) {
  return db.transaction(tx => {
    const { space, playlist } = authorized(tx, identity, input);
    const list = snapshot(tx, playlist, space.ownerId);
    check(list.hash === input.hash, "链接已过期", 409);
    if (input.fileId === "zip") {
      check(list.packaged, "当前版本未打包", 404);
      return { name: `playlist-${list.id}-v${list.version}.zip`, mime: "application/zip",
        bytes: verified(bundle(tx, list), list.packaged.digest) };
    }
    const asset = list.assets.find(f => f.id === input.fileId);
    check(asset, "文件不存在", 404);
    return { name: asset.name, mime: asset.mime, bytes: contents(tx, list, [asset])[0].bytes };
  });
}
