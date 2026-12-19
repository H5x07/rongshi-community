import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, resolve } from "node:path";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import sharp from "sharp";

async function main() {
  const path = process.env.DATABASE_URL;
  assert(path && basename(path) === "verify.db" && !existsSync(path) &&
    /^agent-workspaces-[a-f0-9]{32}$/.test(basename(dirname(path))) &&
    dirname(realpathSync(dirname(resolve(path)))) === realpathSync(tmpdir()), "仅允许父进程指定全新临时库，见 docs/agent-workspaces.md");
  const { db } = await import("../lib/db");
  const { users, sessions } = await import("../lib/db/schema");
  const { workspaceTools: tools } = await import("../lib/agents/workspaces");
  const { WorkspaceError, runWorkspace, resource, uploadAsset } = await import("../lib/workspaces");
  const { runOverview, completeTask } = await import("../lib/workspaces/overview");
  migrate(db, { migrationsFolder: "./drizzle" });
  const now = new Date();
  const account = (username: string) => db.insert(users).values({ username, passwordHash: "unused", createdAt: now, updatedAt: now }).returning().get().id;
  const a = account("owner"), b = account("editor"), c = account("other");
  const done = new Set<string>();
  type Args = Record<string, unknown>;
  async function run(uid: number, name: string, args: Args = {}): Promise<any> {
    const key = `workspace.${name}`;
    const result = await tools[key].run(uid, args);
    done.add(key);
    return result;
  }
  const status = (n: number) => (error: unknown) => error instanceof WorkspaceError && error.status === n;
  const fail = (n: number, uid: number, name: string, args: Args = {}) => assert.rejects(run(uid, name, args), status(n));
  const scopes: Record<string, string> = {
    read: "list open overview dashboard preview download downloadZip", members: "invite accept decline revoke remove leave",
    write: "create profile announce editAnnouncement task editTask completeTask playlist metadata add edit move upload",
    delete: "deleteProfile deleteAnnouncement deleteTask delete deleteFile deletePlaylist", approve: "approve", package: "package",
  };
  for (const [scope, names] of Object.entries(scopes)) for (const name of names.split(" ")) {
    const tool = tools[`workspace.${name}`];
    assert.equal(tool.scope, `workspaces:${scope}`);
    assert.equal(tool.inputSchema.additionalProperties, false);
    await fail(400, a, name, { actor: b });
  }
  for (const fn of [() => runWorkspace(undefined, { action: "list", userId: a }), () => runOverview(undefined, { userId: a }),
    () => completeTask(undefined, {}), () => resource(undefined, {})]) assert.throws(fn, status(401));
  await assert.rejects(uploadAsset(undefined, {}, async () => { throw Error("不得读取"); }), status(401));
  for (const bad of [{ userId: a }, { action: "create" }, { token: "ignored" }, { actorId: b }]) await fail(400, b, "list", bad);
  for (const workspaceId of ["1", 0, 1.5, 2 ** 53, null]) await fail(400, a, "open", { workspaceId });
  await fail(401, 123456, "list");
  db.update(users).set({ disabledAt: now }).where(eq(users.id, c)).run();
  await fail(401, c, "list");
  db.update(users).set({ disabledAt: null }).where(eq(users.id, c)).run();
  const room = { workspaceId: (await run(a, "create", { name: "年度" })).current.id };
  const other = { workspaceId: (await run(a, "create", { name: "独立" })).current.id };
  const invite = async () => {
    const result = await run(a, "invite", { ...room, username: "editor" });
    return { ...room, membershipId: result.current.people[0].id };
  };
  const first = await invite();
  assert.equal((await run(b, "list")).spaces[0].membershipId, first.membershipId);
  await fail(403, b, "open", room);
  await fail(404, c, "accept", first);
  await run(a, "revoke", first);
  await fail(404, b, "accept", first);
  await run(b, "decline", await invite());
  await run(b, "accept", await invite());
  const accepted = { ...room, membershipId: (await run(a, "open", room)).current.people.find((p: any) => p.userId === b).id };
  await fail(403, b, "invite", { ...room, username: "other" });
  await fail(403, a, "leave", room);
  await fail(403, b, "remove", accepted);
  const profile = { ...room, description: "简介", cover: "https://example.org/cover.png" };
  await fail(403, b, "profile", profile);
  await fail(400, a, "profile", { ...profile, cover: "http://example.org" });
  await run(a, "profile", profile);
  assert.equal((await run(a, "profile", { ...profile, description: "更新" })).current.profile.description, "更新");
  assert.equal((await run(a, "deleteProfile", room)).current.profile, null);
  const announcementId = (await run(a, "announce", { ...room, body: "发布" })).current.announcements[0].id;
  await fail(404, a, "deleteAnnouncement", { ...other, announcementId });
  await fail(403, b, "deleteAnnouncement", { ...room, announcementId });
  await run(a, "editAnnouncement", { ...room, announcementId, body: "更新" });
  const current = (await run(b, "overview", room)).current;
  assert.equal(current.announcements[0].body, "更新");
  assert.equal(current.people[0].userId, b);
  await run(a, "deleteAnnouncement", { ...room, announcementId });
  await fail(400, a, "task", { ...room, title: "越界", assigneeId: c });
  const taskId = (await run(a, "task", { ...room, title: "录入" })).current.tasks[0].id;
  await fail(403, b, "completeTask", { ...room, taskId });
  await fail(404, a, "editTask", { ...other, taskId, title: "跨区" });
  await run(a, "editTask", { ...room, taskId, title: "复核", description: "检查", assigneeId: b });
  await fail(403, a, "completeTask", { ...room, taskId });
  assert.equal((await run(b, "completeTask", { ...room, taskId })).current.completedTasks, 1);
  await run(a, "deleteTask", { ...room, taskId });
  let list = (await run(b, "playlist", { ...room, name: "年度歌单" })).current.playlists[0];
  const target = () => ({ ...room, playlistId: list.id, version: list.version });
  const proof = () => ({ ...target(), hash: list.hash });
  async function change(action: string, data: Args, uid = b) {
    const version = list.version;
    list = (await run(uid, action, { ...target(), ...data })).current.playlists[0];
    assert.equal(list.version, version + 1);
  }
  const initial = target();
  const fields = { name: "改名", orderNumber: "P01", customer: "客户", author: "作者", notes: "备注", year: "2026", status: "proof", layout: "full-gallery" };
  await fail(400, b, "metadata", { ...initial, ...fields, layout: "invalid" });
  await change("metadata", fields);
  assert.equal(list.fields.notes, fields.notes);
  const song = { title: "甲", artist: "歌手" };
  await fail(409, a, "add", { ...initial, ...song });
  await fail(404, a, "add", { ...target(), ...other, ...song });
  await change("add", song);
  await change("add", { ...song, title: "乙" });
  const trackId = list.tracks[1].id;
  await change("edit", { ...song, title: "丙", trackId });
  await change("move", { trackId, delta: -1 });
  assert.equal(list.tracks[0].title, "丙");
  await fail(400, a, "move", { ...target(), trackId, delta: 0 });
  await change("move", { trackId, delta: 1 });
  const text = { name: "歌词.lrc", kind: "lyrics", mime: "text/plain", base64: Buffer.from("曲目").toString("base64"), trackId };
  await fail(403, c, "upload", { ...target(), ...text });
  await fail(400, b, "upload", { ...target(), ...text, base64: "???" });
  await fail(415, b, "upload", { ...target(), ...text, name: "../歌.lrc" });
  await change("upload", text);
  const fileId = list.assets[0].id;
  const stale = { ...proof(), fileId };
  assert.equal((await run(a, "preview", stale)).base64, text.base64);
  await change("delete", { trackId });
  assert.equal(list.assets[0].trackId, null);
  await fail(409, a, "download", stale);
  await fail(409, a, "download", { ...proof(), fileId, hash: "0".repeat(64) });
  assert.equal((await run(b, "download", { ...proof(), fileId })).base64, text.base64);
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: "red" } }).png().toBuffer();
  await change("upload", { name: "校样.png", kind: "image", mime: "image/png", base64: png.toString("base64") });
  for (const kind of ["manual", "notes"]) await change("upload", { name: `${kind}.txt`, kind, mime: text.mime, base64: text.base64 });
  const approve = { ...proof(), reason: "已复核" };
  await fail(403, b, "approve", approve);
  await fail(409, a, "approve", { ...approve, hash: "0".repeat(64) });
  await fail(409, a, "package", proof());
  await run(a, "approve", approve);
  await fail(409, a, "approve", approve);
  await fail(403, b, "package", proof());
  await fail(404, b, "downloadZip", proof());
  const packaged = (await run(a, "package", proof())).current.playlists[0].packaged;
  assert.equal((await run(b, "dashboard", room)).orders[0].status_kind, "packed");
  await fail(403, c, "downloadZip", proof());
  const zip = Buffer.from((await run(b, "downloadZip", proof())).base64, "base64");
  assert.equal(createHash("sha256").update(zip).digest("hex"), packaged.digest);
  assert(zip.includes(png) && zip.includes("playlist.json") && zip.includes("歌词.lrc"));
  await change("deleteFile", { fileId });
  assert.equal(list.approval, null);
  assert.equal(list.packaged, null);
  await fail(404, b, "downloadZip", proof());
  await run(a, "deletePlaylist", target());
  await run(a, "remove", accepted);
  await fail(403, b, "preview", { ...proof(), fileId: list.assets[0].id });
  await run(b, "accept", await invite());
  await run(b, "leave", room);
  await fail(403, b, "overview", room);
  assert.equal((await run(a, "open", room)).current.people.length, 0);
  assert.deepEqual([...done].sort(), Object.keys(tools).sort());
  assert.equal(db.select().from(sessions).all().length, 0);
  console.log(`PASS ${done.size} workspace tools, 6 scopes, 3 users, 2 rooms, 0 sessions`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
