import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { eq } from "drizzle-orm";

async function main() {
  const path = process.env.DATABASE_URL;
  assert(path && basename(path) === "verify.db" && resolve(path).startsWith(join(tmpdir(), "opencode", "workspaces-")),
    "请在父进程将 DATABASE_URL 设为临时目录 opencode/workspaces-*/verify.db");
  const { db } = await import("../lib/db");
  const { users, sessions } = await import("../lib/db/schema");
  const { runWorkspace, WorkspaceError } = await import("../lib/workspaces");
  const { SESSION_COOKIE } = await import("../lib/auth");
  migrate(db, { migrationsFolder: "./drizzle" });
  const suffix = randomUUID().slice(0, 6);
  const now = new Date();
  function account(name: string) {
    const username = `${name}_${suffix}`;
    const { id } = db.insert(users).values({ username, passwordHash: "unused", createdAt: now, updatedAt: now }).returning().get();
    const token = randomUUID();
    db.insert(sessions).values({ userId: id, tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(+now + 3600000), createdAt: now, updatedAt: now }).run();
    return { username, id, token, run: (action: string, data = {}) => runWorkspace(token, { action, ...data }) };
  }
  const a = account("alice"), b = account("bob"), c = account("chen");
  process.env.UI_PREVIEW_USER_ID = String(c.id);
  const fails = (status: number, fn: () => unknown) => assert.throws(fn, (e: unknown) => e instanceof WorkspaceError && e.status === status);
  fails(401, () => runWorkspace(undefined, { action: "list" }));
  assert.equal(a.run("list").user.id, a.id);
  const room = { workspaceId: a.run("create", { name: "排练" }).current!.id };
  const other = { workspaceId: a.run("create", { name: "私藏" }).current!.id };
  assert.equal(a.run("list").spaces.length, 2);
  assert.equal(b.run("list").spaces.length, 0);
  const invite = (username: string) => {
    const state = a.run("invite", { ...room, username });
    return { ...room, membershipId: state.current!.people.find(p => p.username === username)!.id };
  };
  fails(400, () => invite(a.username));
  fails(404, () => invite("missing"));
  db.update(users).set({ disabledAt: now }).where(eq(users.id, c.id)).run();
  fails(404, () => invite(c.username));
  fails(401, () => c.run("list"));
  db.update(users).set({ disabledAt: null }).where(eq(users.id, c.id)).run();
  const first = invite(b.username);
  fails(409, () => invite(b.username));
  fails(403, () => b.run("open", room));
  fails(404, () => c.run("accept", first));
  fails(404, () => c.run("decline", first));
  fails(404, () => b.run("accept", { ...first, ...other }));
  fails(409, () => a.run("revoke", { ...first, ...other }));
  b.run("decline", first);
  const second = invite(b.username);
  a.run("revoke", second);
  const third = invite(b.username);
  fails(404, () => b.run("accept", second));
  b.run("accept", third);
  fails(409, () => a.run("revoke", third));
  fails(403, () => b.run("invite", { ...room, username: c.username }));
  fails(403, () => b.run("remove", third));
  fails(403, () => a.run("leave", room));
  const chen = invite(c.username);
  assert.equal(b.run("open", room).current!.people.length, 1);
  c.run("accept", chen);
  const playlist = b.run("playlist", { ...room, name: "合奏" }).current!.playlists[0];
  const data = { ...room, playlistId: playlist.id, version: 1, title: "初雪", artist: "甲" };
  fails(403, () => b.run("open", other));
  fails(404, () => a.run("add", { ...data, ...other }));
  const trackId = c.run("add", data).current!.playlists[0].tracks[0].id;
  fails(409, () => a.run("add", data));
  const edit = { ...data, trackId, version: 2, title: "夜雪", artist: "乙" };
  b.run("edit", edit);
  fails(409, () => c.run("edit", { ...edit, title: "覆盖" }));
  fails(409, () => c.run("delete", edit));
  const extra = a.run("add", { ...data, version: 3 }).current!.playlists[0].tracks[1];
  const another = a.run("playlist", { ...other, name: "独奏" }).current!.playlists[0];
  fails(404, () => a.run("delete", { ...other, playlistId: another.id, trackId, version: 1 }));
  const sorted = b.run("move", { ...edit, version: 4, delta: 1 }).current!.playlists[0];
  assert.deepEqual(sorted.tracks, [extra, { id: trackId, title: "夜雪", artist: "乙" }]);
  fails(409, () => a.run("remove", { ...third, ...other }));
  a.run("remove", third);
  fails(403, () => b.run("open", room));
  fails(403, () => b.run("delete", { ...edit, version: 5 }));
  assert.equal(b.run("list").spaces.length, 0);
  c.run("delete", { ...edit, version: 5 });
  c.run("leave", room);
  fails(403, () => c.run("playlist", { ...room, name: "失权" }));
  assert.deepEqual(a.run("open", room).current!.playlists[0].tracks, [extra]);
  const { uploadAsset, resource } = await import("../lib/workspaces");
  const { workbenchFiles } = await import("../lib/db/schema");
  const base = { ...room, playlistId: playlist.id };
  const current = () => a.run("open", room).current!.playlists[0];
  const key = () => {
    const { hash, version } = current();
    return { ...base, hash, version, reason: "客户书面确认" };
  };
  const original = { name: "歌词.lrc", mime: "text/plain", kind: "lyrics", bytes: Buffer.from("夜雪"), trackId: extra.id };
  const upload = (file = original, input = key(), token = a.token) => uploadAsset(token, input, async () => file);
  const reject = (status: number, promise: Promise<unknown>) =>
    assert.rejects(promise, (e: unknown) => e instanceof WorkspaceError && e.status === status);
  await reject(403, upload(original, key(), c.token));
  await reject(404, upload(original, { ...key(), ...other }));
  await reject(404, upload({ ...original, trackId }));
  for (const name of ["../a.txt", "C:\\abc.txt", "x\r\n.txt", "x.svg", "x.html", "script.js.txt", "NUL.txt"]) {
    await reject(415, upload({ ...original, name }));
  }
  await reject(415, upload({ ...original, mime: "image/png" }));
  await reject(415, upload({ ...original, name: "a.png", kind: "image", mime: "image/png" }));
  await reject(415, upload({ ...original, bytes: Buffer.alloc(5 * 1024 ** 2 + 1) }));
  const stale = key();
  const race = await Promise.allSettled([upload(), upload()]);
  assert.equal(race.filter(r => r.status === "fulfilled").length, 1);
  await reject(409, upload(original, stale));
  const proof = key();
  const asset = current().assets[0];
  const file = { ...proof, fileId: asset.id };
  fails(401, () => resource(undefined, file));
  fails(403, () => resource(c.token, file));
  fails(404, () => resource(a.token, { ...file, ...other }));
  fails(409, () => a.run("approve", stale));
  fails(409, () => a.run("approve", { ...proof, hash: "0".repeat(64) }));
  fails(400, () => a.run("approve", { ...proof, reason: " " }));
  fails(409, () => a.run("package", proof));
  a.run("approve", proof);
  const tamper = (bytes: Buffer) => db.update(workbenchFiles).set({ bytes }).where(eq(workbenchFiles.id, asset.id)).run();
  tamper(Buffer.from("白雪"));
  fails(409, () => a.run("package", proof));
  fails(409, () => resource(a.token, file));
  tamper(original.bytes);
  fails(409, () => a.run("package", { ...proof, hash: stale.hash }));
  a.run("package", proof);
  const zip = { ...proof, fileId: "zip" };
  const bytes = resource(a.token, zip).bytes;
  assert.equal(createHash("sha256").update(bytes).digest("hex"), current().packaged!.digest);
  assert.equal(bytes.readUInt16LE(bytes.length - 12), 2);
  assert(bytes.includes(original.bytes) && bytes.includes(Buffer.from("playlist.json")));
  tamper(Buffer.from("白雪"));
  fails(409, () => resource(a.token, zip));
  tamper(original.bytes);
  a.run("metadata", { ...proof, ...current().fields, name: "北国", layout: "grid" });
  assert(!current().approval && !current().packaged);
  fails(409, () => resource(a.token, zip));
  fails(409, () => resource(a.token, file));
  a.run("approve", key());
  await upload();
  assert(!current().approval);
  a.run("approve", key());
  a.run("deleteFile", { ...key(), fileId: asset.id });
  assert(!current().approval);
  a.run("approve", key());
  a.run("edit", { ...key(), trackId: extra.id, title: "雪", artist: "山" });
  assert(!current().approval);
  fails(409, () => a.run("package", key()));
  console.log("PASS 素材、竞态、文件篡改、确认失效和 ZIP");
  console.log("PASS 三人邀请、会话、跨区隔离、成员失权、曲目编辑排序与冲突");
  if (process.argv.includes("--browser")) await browserCheck(dirname(path), SESSION_COOKIE, a, b);
}

type Account = { token: string; username: string };
async function browserCheck(directory: string, cookie: string, a: Account, b: Account) {
  const port = 3472, host = "127.0.0.1", url = `http://${host}:${port}`;
  const probe = createServer();
  await new Promise<void>((ok, fail) => {
    probe.once("error", fail).listen(port, host, () => probe.close(() => ok()));
  });
  const require = createRequire(import.meta.url);
  let playwright;
  try { playwright = require("playwright"); }
  catch { playwright = require(join(process.env.APPDATA!, "npm/node_modules/playwright")); }
  // Keep Next and its webpack loaders on the same drive, outside the real .next.
  const cwd = mkdtempSync(resolve("scripts/verify-workspaces-web-"));
  for (const file of ["app", "lib", "package.json", "tsconfig.json", "next.config.ts"]) cpSync(file, join(cwd, file), { recursive: true });
  const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "-H", host, "-p", String(port)], {
    cwd, env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", DATABASE_URL: resolve(process.env.DATABASE_URL!) },
    detached: process.platform !== "win32",
  });
  let logs = "", browser: any;
  try {
    await new Promise<void>((ok, fail) => {
      const timer = setTimeout(() => fail(Error("Next 启动超时")), 60000);
      child.on("error", fail).on("exit", () => { clearTimeout(timer); fail(Error("Next 退出")); });
      child.stderr.on("data", chunk => logs += chunk);
      child.stdout.on("data", chunk => {
        logs += chunk;
        if (logs.includes("Ready in")) { clearTimeout(timer); ok(); }
      });
    });
    browser = await playwright.chromium.launch({ headless: true });
    const guest = await browser.newPage();
    const guestResult = await guest.request.post(url + "/api/workspaces", { data: { action: "list" } });
    assert.equal(guestResult.status(), 401);
    await guest.goto(url + "/workspaces");
    await guest.waitForURL("**/login?**");
    const errors: string[] = [];
    async function visit(account: Account, width: number) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.on("pageerror", (e: Error) => errors.push(e.message));
      await page.context().addCookies([{ name: cookie, value: account.token, url }]);
      await page.goto(url + "/workspaces", { waitUntil: "networkidle" });
      return page;
    }
    const owner = await visit(a, 1366);
    const click = async (page: any, name: string) => {
      await page.getByRole("button", { name, exact: true }).click();
      await page.locator("fieldset[aria-busy=false]").waitFor();
    };
    const fill = (page: any, name: string, value: string) => page.getByPlaceholder(name, { exact: true }).fill(value);
    await fill(owner, "工作区名称", "周末合唱团");
    await click(owner, "创建工作区");
    await owner.locator("summary").click();
    await fill(owner, "社区用户名", b.username);
    await click(owner, "发送邀请");
    await owner.getByText("待接受").waitFor();
    await fill(owner, "歌单名称", "冬日排练");
    await click(owner, "新建歌单");
    const mobile = await visit(b, 375);
    await click(mobile, "接受");
    for (const title of ["晴天", "星空"]) {
      await fill(mobile, "曲名", title);
      await fill(mobile, "歌手", "合唱团");
      await click(mobile, "添加曲目");
    }
    await click(mobile, "上移 星空");
    await click(owner, "刷新");
    await owner.getByText("星空", { exact: true }).waitFor();
    await owner.screenshot({ path: join(directory, "desktop.png"), fullPage: true });
    await mobile.screenshot({ path: join(directory, "mobile.png"), fullPage: true });
    assert(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await click(mobile, "编辑 星空");
    await fill(mobile, "曲名", "星光");
    await click(mobile, "保存");
    await click(owner, "下移 星空");
    await owner.getByText(/未保存/).waitFor();
    await click(owner, "刷新");
    await owner.getByText("星光", { exact: true }).waitFor();
    owner.once("dialog", (dialog: any) => dialog.accept());
    await click(owner, "移除成员");
    await click(mobile, "刷新");
    await mobile.getByText(/已不是成员/).waitFor();
    assert.deepEqual(errors, []);
    console.log("PASS Chromium 3472 桌面与移动端", directory);
  } catch (e) {
    console.error(logs.slice(-3000));
    throw e;
  } finally {
    try { await browser?.close(); }
    finally {
      if (child.pid && child.exitCode === null) {
        if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
        else process.kill(-child.pid, "SIGTERM");
      }
      rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

main().catch(e => { console.error(e); process.exitCode = 1; });
