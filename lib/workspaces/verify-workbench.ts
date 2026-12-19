import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
async function main() {
  const directory = mkdtempSync(join(tmpdir(), "opencode", "workbench-"));
  process.env.DATABASE_URL = join(directory, "verify.db");
  const { db } = await import("../db");
  const { users, sessions } = await import("../db/schema");
  const { runWorkspace } = await import("../workspaces");
  const { SESSION_COOKIE } = await import("../auth");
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
  const room = { workspaceId: a.run("create", { name: "合唱团" }).current!.id };
  const other = { workspaceId: b.run("create", { name: "另一区" }).current!.id };
  const secret = b.run("playlist", { ...other, name: "不可混入" }).current!.playlists[0];
  const invitation = a.run("invite", { ...room, username: b.username }).current!.people[0];
  b.run("accept", { ...room, membershipId: invitation.id });
  const list = b.run("playlist", { ...room, name: "冬季合唱" }).current!.playlists[0];
  const title = "初雪</script><script>throw 1</script>$&";
  const track = b.run("add", { ...room, playlistId: list.id, title, artist: "山谷", version: 1 }).current!.playlists[0].tracks[0];
  a.run("playlist", { ...room, name: "空歌单" });
  const port = 3487, host = "127.0.0.1", url = `http://${host}:${port}`;
  const probe = createServer();
  await new Promise<void>((ok, fail) => {
    probe.once("error", fail).listen(port, host, () => probe.close(() => ok()));
  });
  const require = createRequire(import.meta.url);
  let playwright;
  try { playwright = require("playwright"); }
  catch { playwright = require(join(process.env.APPDATA!, "npm/node_modules/playwright")); }
  // Keep Next and its webpack loaders on the same drive, outside the real .next.
  cpSync("lib", join(directory, "lib"), { recursive: true });
  const cwd = mkdtempSync(resolve("lib/workspaces/.verify-"));
  cpSync(join(directory, "lib"), join(cwd, "lib"), { recursive: true });
  rmSync(join(directory, "lib"), { recursive: true });
  for (const file of ["app", "package.json", "tsconfig.json", "next.config.ts"]) cpSync(file, join(cwd, file), { recursive: true });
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
    const path = `${url}/workspaces/${room.workspaceId}/workbench`;
    await guest.goto(path);
    await guest.waitForURL("**/login?**");
    const login = (page: any, token: string) => page.context().addCookies([{ name: SESSION_COOKIE, value: token, url }]);
    await login(guest, c.token);
    await guest.goto(path);
    assert.equal(await guest.locator("iframe[title='歌单工作台']").count(), 0);
    assert(!((await guest.content()).includes("冬季合唱")));
    const post = (page: any, data: object) => page.request.post(url + "/api/workspaces", { data });
    assert.equal((await post(guest, { ...room, action: "open" })).status(), 403);
    const errors: string[] = [];
    for (const width of [1366, 375]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.on("pageerror", (e: Error) => errors.push(e.message));
      await login(page, b.token);
      const fresh = b.run("create", {name:`新建测试${width}`}).current!;
      const here = `${url}/workspaces/${fresh.id}/workbench`;
      await page.goto(here, {waitUntil:"networkidle"});
      const inside = page.frameLocator("iframe");
      const click = (name:string) => page.getByRole("button",{name,exact:true}).click({timeout:6000});
      const create = async (name:string) => {
        await page.getByPlaceholder("歌单名称").fill(name);
        await click("创建并添加曲目");
        await page.getByRole("heading", {name,exact:true}).waitFor({timeout:6000});
        assert.equal(page.url(),here);
      };
      await inside.getByText("创建第一张歌单").click({timeout:6000});
      await create("第一张");
      for(const name of ["春天","秋天"]) {
        await page.getByLabel("曲名", {exact:true}).fill(name);
        await page.getByLabel("歌手", {exact:true}).fill("乐队");
        await click("添加曲目");
        await page.getByText(name,{exact:true}).waitFor({timeout:6000});
      }
      await click("上移 秋天");
      await page.getByText(/版本 4/).waitFor({timeout:6000});
      assert.deepEqual(b.run("open", {workspaceId:fresh.id}).current!.playlists[0].tracks.map(t=>t.title),["秋天","春天"]);
      assert(await page.locator("dialog").evaluate((el:HTMLElement)=>el.scrollWidth<=el.clientWidth),"mobile tracks overflow");
      await page.screenshot({path:join(directory,`tracks-${width}.png`)});
      page.once("dialog",(d:any)=>d.accept());
      await click("删除 春天");
      await page.getByText(/版本 5/).waitFor({timeout:6000});
      await click("关闭");
      await inside.locator('[data-filter="ready"]').click();
      await inside.locator("#orderSearch").fill("秋天");
      await click("＋ 新建歌单");
      await create("第二张");
      await click("关闭");
      await inside.locator(".is-active h3").filter({hasText:"第二张"}).waitFor({timeout:6000});
      assert.equal(await inside.locator("#orderSearch").inputValue(),"");
      assert.equal(page.url(),here);
      console.log("PASS",width,"空态创建、原地增删排序、筛选下新建");
      await page.goto(path, { waitUntil: "networkidle" });
      const selector = "iframe[title='歌单工作台']";
      const frame = page.frameLocator(selector);
      await frame.getByText("冬季合唱", { exact: true }).first().waitFor();
      assert.equal(await page.locator(selector).getAttribute("sandbox"), "allow-scripts");
      const html = await page.locator(selector).getAttribute("srcdoc");
      assert.doesNotMatch(html, /DEMO-|不可混入|\/api\/|<form/);
      const data = JSON.parse(await frame.locator("#workbench-data").textContent());
      assert.equal(data.actions_enabled, false);
      assert.equal(await frame.locator('meta[name="workbench-token"]').getAttribute("content"), "");
      assert.deepEqual(data.orders.map((o: {brand:string}) => o.brand), ["空歌单", "冬季合唱"]);
      assert.equal(await frame.locator("html").evaluate((el: HTMLElement) =>
        new URL("demo/assets/test.webp", el.baseURI).href), "https://haoo-7.github.io/annual-playlist-workbench/demo/assets/test.webp");
      await frame.locator("#orderSearch").fill("山谷");
      await frame.getByText("查看曲目", { exact: true }).click();
      assert.equal(await frame.locator(".track-name").innerText(), title);
      assert.equal(await frame.locator(".track-artist").innerText(), "山谷");
      for (const root of [page, frame]) {
        assert(await root.locator("html").evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth), `overflow ${width}`);
      }
      await page.screenshot({ path: join(directory, `${width}.png`) });
      await frame.getByText("编辑歌单").click();
      await page.getByRole("dialog", {name:"管理歌单"}).waitFor();
      assert.equal(page.url(), path);
      await page.getByRole("button", { name: `编辑 ${title}` }).click();
      await page.getByRole("button", { name: "保存", exact: true }).waitFor();
      console.log("PASS", width, "映射、筛选、隔离、编辑入口", directory);
      if (width === 375) {
        await page.getByLabel("曲名", { exact: true }).fill("夜雪");
        await page.getByRole("button", { name: "保存", exact: true }).click();
        await page.getByText("夜雪", { exact: true }).waitFor();
        const edit = { ...room, action: "edit", playlistId: list.id, version: 2, trackId: track.id, title, artist: "山谷" };
        assert.equal((await post(page, edit)).status(), 409);
        assert.equal((await post(page, { ...edit, ...other })).status(), 404);
        assert.deepEqual(b.run("open", other).current!.playlists, [secret]);
        assert.deepEqual(a.run("open", room).current!.playlists[1].tracks, [{ ...track, title: "夜雪" }]);
        assert.equal(page.url(), path);
        await page.getByRole("button", {name:"关闭", exact:true}).click();
        await frame.getByText("夜雪", {exact:true}).waitFor();
        await page.getByText("← 返回共享歌单").click();
        await page.getByRole("button", {name:"编辑 夜雪"}).waitFor();
        await page.getByText("歌单工作台 →").click();
        await page.frameLocator(selector).getByText(/夜雪/).first().waitFor();
      }
    }
    const page = await browser.newPage({ viewport: { width: 375, height: 850 } });
    page.on("pageerror", (e: Error) => errors.push(e.message));
    await login(page, a.token);
    await page.goto(path, { waitUntil: "networkidle" });
    const frame = page.frameLocator("iframe[title='歌单工作台']");
    await frame.locator("#orderSearch").fill("夜雪");
    await frame.getByText("订单信息", { exact: true }).click();
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await page.getByLabel("客户", { exact: true }).fill("测试客户");
    await page.getByLabel("版式").selectOption("full-gallery");
    await page.getByLabel("制作状态").selectOption("proof");
    await button("保存订单").click();
    await page.getByText("已保存").waitFor();
    await button("文件管理").click();
    const image = await (await import("sharp")).default({ create: { width: 20, height: 25, channels: 3, background: "#ffee22" } }).png().toBuffer();
    await page.getByLabel("选择素材").setInputFiles({ name: "成图.png", mimeType: "image/png", buffer: image });
    await button("上传素材").click();
    await button("预览").waitFor();
    assert(await page.locator("dialog").evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth));
    await button("预览").click();
    await page.locator("dialog img").evaluate((img: HTMLImageElement) => img.decode());
    await page.keyboard.press("Escape");
    await button("关闭预览").waitFor({ state: "hidden" });
    assert(await button("预览").evaluate((el: HTMLElement) => el === document.activeElement));
    await page.getByLabel("素材类别").selectOption("lyrics");
    await page.getByLabel("选择素材").setInputFiles({ name: "夜雪.txt", mimeType: "text/plain", buffer: Buffer.from(title) });
    await button("上传素材").click();
    await page.getByText("夜雪.txt", { exact: true }).waitFor();
    await button("预览").first().click();
    await button("关闭预览").waitFor();
    if (!(await page.locator("dialog pre").count())) await page.keyboard.press("ArrowRight");
    await page.locator("dialog pre").filter({ hasText: title }).waitFor();
    assert.equal(await page.locator("dialog pre").innerText(), title);
    await page.keyboard.press("ArrowLeft");
    await page.locator("dialog img").waitFor();
    await page.keyboard.press("Escape");
    const assetUrl = url + await page.getByRole("link", { name: "打开" }).first().getAttribute("href");
    const anonymous = await browser.newPage();
    assert.equal((await anonymous.request.get(assetUrl)).status(), 401);
    assert.equal((await guest.request.get(assetUrl)).status(), 403);
    const member = await browser.newPage();
    await login(member, b.token);
    const asset = await member.request.get(assetUrl);
    assert.equal(asset.status(), 200);
    assert.match(asset.headers()["content-disposition"], /^inline;/);
    assert.match(asset.headers()["cache-control"], /no-store/);
    assert.equal((await member.request.get(assetUrl.replace(`workspaceId=${room.workspaceId}`, `workspaceId=${other.workspaceId}`))).status(), 404);
    const current = a.run("open", room).current!.playlists[1];
    const input = { ...room, playlistId: list.id, version: current.version, hash: current.hash, reason: "已核实" };
    assert.equal((await post(member, { ...input, action: "approve" })).status(), 403);
    assert.equal((await page.request.post(url + "/api/workspaces", { headers: { origin: "https://invalid.example" },
      data: { ...input, action: "approve" } })).status(), 400);
    await button("校样与交付").click();
    await page.getByLabel("客户确认理由").fill("客户书面确认");
    await button("确认校样").click();
    await button("生成 ZIP").waitFor();
    assert.equal((await post(member, { ...input, action: "package" })).status(), 403);
    await button("生成 ZIP").click();
    const zipUrl = url + await page.getByRole("link", { name: /下载 ZIP/ }).getAttribute("href");
    const zip = await member.request.get(zipUrl);
    assert.equal(zip.status(), 200);
    assert.match(zip.headers()["content-disposition"], /^attachment;/);
    assert.equal((await zip.body()).readUInt32LE(), 0x04034b50);
    assert.equal((await guest.request.get(zipUrl)).status(), 403);
    assert.equal((await anonymous.request.get(zipUrl)).status(), 401);
    await page.screenshot({ path: join(directory, "proof.png") });
    await button("关闭").click();
    await frame.locator('[data-filter="full-gallery"]').click();
    await frame.locator('[data-panel="delivery"]').filter({ hasText: "下载 ZIP" }).waitFor();
    await frame.locator('[data-panel="preview"]').click();
    await button("关闭预览").click();
    await button("关闭").click();
    b.run("add", { ...input, title: "变更", artist: "测试" });
    for (const link of [zipUrl, assetUrl]) assert.equal((await member.request.get(link)).status(), 409);
    a.run("remove", { ...room, membershipId: invitation.id });
    for (const link of [zipUrl, assetUrl]) assert.equal((await member.request.get(link)).status(), 403);
    assert.deepEqual(errors, []);
    console.log("PASS 未登录、非成员、持久化、跨区拒绝、旧版本拒绝");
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
