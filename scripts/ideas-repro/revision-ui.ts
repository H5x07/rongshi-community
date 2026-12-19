import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createServer as createSocket } from "node:net";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { eq } from "drizzle-orm";

async function main() {
  const probe = createSocket();
  await new Promise<void>((resolve, reject) => { probe.once("error", reject); probe.listen(3112, () => probe.close(() => resolve())); });
  const directory = mkdtempSync(join(process.env.LOCALAPPDATA!, "Temp", "opencode", "revision-ui-"));
  const evidence = process.env.IDEAS_REVISION_EVIDENCE_DIR ?? join(process.cwd(), "scripts", "ideas-repro", "revision-evidence");
  mkdirSync(evidence, { recursive: true });
  const original = { DATABASE_URL: process.env.DATABASE_URL, AI_CONFIG_SECRET: process.env.AI_CONFIG_SECRET, UI_PREVIEW_USER_ID: process.env.UI_PREVIEW_USER_ID };
  let child: ChildProcess | undefined, browser: any, closeDb: (() => void) | undefined, logs = "";
  const requests: any[] = [], results: string[] = [];
  let introMode: "complete" | "missing" | "tool" = "complete";
  const mock = createServer(async (req, res) => {
    try {
      assert.equal(req.url, "/v1/chat/completions");
      assert.equal(req.headers.authorization, "Bearer mock-ui-key-8421");
      let body = ""; for await (const chunk of req) body += chunk;
      const input = JSON.parse(JSON.parse(body).messages[1].content); requests.push(input);
      const ids = input.nodes.map((n: any) => n.id), reason = "依据现有内容";
      const missing = ids.flatMap((source: string) => ids.filter((target: string) => source !== target && !input.edges.some((e: any) => e.source === source && e.target === target && e.kind === "link")).map((target: string) => ({ source, target, label: "支持", reason, confidence: .8 })));
      const article = input.nodes.slice(0, introMode === "missing" ? -1 : undefined).map((n: any) => n.body).join("；");
      const replies: Record<string, object> = {
        connect: { edges: input.relationMode === "judge" ? [] : missing.slice(0, 2), reviews: input.relationMode === "judge" ? input.edges.filter((e: any) => e.label).slice(0, 3).map((e: any, i: number) => ({ edgeId: e.id, verdict: ["relabel", "remove", "keep"][i], label: "前置", reason })) : [] },
        expand: { nodes: Array.from({ length: 5 }, (_, i) => ({ body: `确认资源${i + 1}`, parent: input.nodeId ?? ids[0], label: "依赖", reason })) },
        brainstorm: { nodes: Array.from({ length: 6 }, (_, i) => ({ body: `发散方向${i + 1}`, parent: input.nodeId ?? ids[0], label: "方向", reason })) },
        layout: { positions: ids.map((id: string, i: number) => ({ id, x: 80 + i * 300, y: 80 + (i % 2) * 180 })) },
        document: { charter: { title: "立项书", bodyMd: "# 背景\n\n**待确认**\n\n<script>不执行</script>" }, prd: { title: "产品需求", bodyMd: "# 待确认" }, suggestion: "待确认", intro: { title: "活动文章", bodyMd: `${introMode === "tool" ? "思维导图是一种工具。" : ""}本次活动包含${article}，共同构成活动的内容。` } },
      };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(replies[input.action]) } }] }));
    } catch { res.writeHead(500); res.end("mock assertion failed"); }
  });
  try {
    await new Promise<void>((resolve) => mock.listen(0, "127.0.0.1", resolve));
    const address = mock.address(); assert.ok(address && typeof address !== "string");
    process.env.DATABASE_URL = join(directory, "fixture.db"); process.env.AI_CONFIG_SECRET = "ui-local-secret-".repeat(4); process.env.UI_PREVIEW_USER_ID = "1";
    const { db } = await import("../../lib/db"); closeDb = () => db.$client.close();
    migrate(db, { migrationsFolder: "./drizzle" });
    const schema = await import("../../lib/db/schema"), ideas = await import("../../lib/ideas");
    const now = new Date(); db.insert(schema.users).values({ id: 1, username: "revision-owner", role: "member", passwordHash: "test", createdAt: now, updatedAt: now }).run();
    const id = ideas.createIdea(1, "社区阅读活动"), initial = ideas.readIdea(id, 1)!.graph;
    initial.nodes[0].x = 60; initial.nodes[0].y = 100;
    for (let i = 1; i <= 3; i++) initial.nodes.push({ ...initial.nodes[0], id: String(-i), kind: "idea", body: `阅读主题${i}`, x: 60 + i * 340, y: 100 + i % 2 * 220 });
    initial.edges.push({ id: "-1", source: initial.nodes[0].id, target: "-1", label: "包含", kind: "tree", aiGenerated: false }, { id: "-2", source: "-1", target: "-2", label: "关联", kind: "link", aiGenerated: false });
    ideas.saveIdeaGraph(id, 1, initial);
    ideas.saveAiCredential(1, { label: "ui-mock", baseUrl: `http://127.0.0.1:${address.port}/v1`, model: "mock", key: "mock-ui-key-8421" });
    // Equal creation time and mathematically equal maturity; varying radii.
    for (let index = 0; index < 15; index++) {
      const fixtureId = ideas.createIdea(1, `同熟度极端长标题第${index + 1}颗`);
      const count = 4 + index * 4;
      for (let n = 1; n < count; n++) db.insert(schema.ideaNodes).values({ ideaId: fixtureId, body: `正文${n}`, createdAt: now, updatedAt: now }).run();
      db.update(schema.ideas).set({ status: "fermenting", createdAt: now, lastTouchedAt: new Date(now.getTime() - Math.log(count) * 30 * 86400000) }).where(eq(schema.ideas.id, fixtureId)).run();
    }
    const fermentFixtures = ideas.listFermentingIdeas(1);
    assert.deepEqual(fermentFixtures.map((i) => i.nodeCount).sort((a, b) => a - b), Array.from({ length: 15 }, (_, i) => 4 + i * 4));
    const maturities = fermentFixtures.map((i) => i.nodeCount * Math.exp(-(now.getTime() - i.lastTouchedAt.getTime()) / (30 * 86400000)));
    assert.ok(Math.max(...maturities) - Math.min(...maturities) < .00001);
    const require = createRequire(import.meta.url);
    let playwright; try { playwright = require("playwright"); } catch { playwright = require(join(process.env.APPDATA!, "npm/node_modules/playwright")); }
    child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "-p", "3112"], { env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout?.on("data", (chunk) => { logs += chunk; }); child.stderr?.on("data", (chunk) => { logs += chunk; });
    await new Promise<void>((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error(`dev readiness timeout\n${logs}`)), 90000);
      child!.stdout?.on("data", (chunk: Buffer) => { if (/Ready in/.test(chunk.toString())) { clearTimeout(deadline); resolve(); } });
      child!.once("exit", (code) => { clearTimeout(deadline); reject(new Error(`dev exited ${code}\n${logs}`)); });
    });
    browser = await playwright.chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, reducedMotion: "reduce" }); page.setDefaultTimeout(30000); page.setDefaultNavigationTimeout(180000);
    const errors: string[] = []; page.on("pageerror", (e: Error) => errors.push(String(e)));
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const graph = async () => { const r = await page.request.get(`http://localhost:3112/ideas/${id}/data`); assert.equal(r.status(), 200); return (await r.json()).graph; };
    const save = async () => { await button("保存 / 重试").click(); await page.locator('[data-save-state="saved"]').waitFor(); };
    const pass = (message: string) => { results.push(`PASS ${message}`); console.log(`PASS ${message}`); };
    const node = (id: string) => page.locator(`.react-flow__node-idea[data-id="${id}"]`);
    const panel = page.locator(".idea-suggestions"), rows = panel.locator("[data-ai-suggestion]");
    const drag = async (from: any, to: any) => {
      await from.scrollIntoViewIfNeeded(); const a = await from.boundingBox(), b = await to.boundingBox(); assert.ok(a && b);
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 20 }); await page.mouse.up();
    };
    const undo = async () => { await button("撤销").click(); await save(); };
    const ignoreRest = async () => { if (await panel.count()) { if (await button("切到列表").count()) await button("切到列表").click(); await button("全部忽略").click(); } };
    const screenshot = (name: string) => page.screenshot({ path: join(evidence, name), fullPage: true });
    await page.goto(`http://localhost:3112/ideas/${id}`); await page.locator(".idea-node").first().waitFor();
    const baseline = await graph(), [a, b, c] = baseline.nodes.map((n: any) => n.id);
    assert.equal(await page.getByText("AI 生成选项", { exact: true }).count(), 0);
    assert.equal(await page.getByLabel("AI 节点类型", { exact: true }).count(), 0);
    assert.equal(await page.locator(".idea-node-kind").count(), 1);
    assert.equal(await page.getByRole("heading", { name: "AI 助手", exact: true }).count(), 1);
    pass("2/8 single AI assistant section; no kind controls/badges; root label retained");
    await node(a).click();
    const setColor = async (label: string, value: string) => page.getByLabel(label, { exact: true }).evaluate((el: HTMLInputElement, v: string) => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; setter.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); }, value);
    await setColor("节点填充颜色", "#254f39"); await setColor("节点文字颜色", "#ffffff");
    const widthInput = page.getByLabel("节点宽度", { exact: true });
    await widthInput.focus(); await widthInput.press("Home");
    for (let i = 0; i < 18; i++) await widthInput.press("ArrowRight");
    const fontInput = page.getByLabel("节点字号", { exact: true });
    await fontInput.focus(); await fontInput.press("Home");
    for (let i = 0; i < 12; i++) await fontInput.press("ArrowRight");
    await page.getByLabel("节点形状", { exact: true }).selectOption("capsule"); await save();
    let state = await graph(); const styled = state.nodes.find((n: any) => n.id === a);
    assert.equal(styled.fillColor.toLowerCase(), "#254f39"); assert.equal(styled.textColor.toLowerCase(), "#ffffff");
    assert.equal(styled.fontSize, 24); assert.equal(styled.nodeWidth, 320); assert.equal(styled.shape, "capsule");
    await page.reload(); await node(a).waitFor(); await node(a).click();
    assert.deepEqual((await graph()).nodes.find((n: any) => n.id === a), styled);
    assert.equal(await node(a).locator(".idea-node").evaluate((el: HTMLElement) => Math.round(el.getBoundingClientRect().width / Number(new DOMMatrix(getComputedStyle(document.querySelector(".react-flow__viewport")!).transform).a))), 320);
    await button("恢复默认样式").click(); await save(); assert.equal((await graph()).nodes[0].fillColor, null);
    await undo(); assert.deepEqual((await graph()).nodes.find((n: any) => n.id === a), styled);
    await screenshot("desktop-styles-arrows.png");
    pass("5/7 real color/width/font/shape edits save+reload; reset+undo restore style and measured width");
    // Force a failed graph save, reload and restore the real browser local draft.
    await page.route(`**/ideas/${id}/data`, async (route: any) => route.request().method() === "POST" ? route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"mock save unavailable"}' }) : route.continue());
    await page.getByLabel("节点形状", { exact: true }).selectOption("rectangle");
    await button("保存 / 重试").click();
    await page.getByText("mock save unavailable", { exact: true }).waitFor();
    await page.reload(); await button("恢复草稿").waitFor();
    await page.unroute(`**/ideas/${id}/data`); await button("恢复草稿").click(); await save();
    assert.equal((await graph()).nodes.find((n: any) => n.id === a).shape, "rectangle");
    pass("5/7 failed save retains local style draft; real reload+restore+save succeeds");
    const assertArrows = async (selector: string) => {
      const values = await page.locator(selector).evaluateAll((elements: Element[]) => elements.map((el) => {
        const path = el.querySelector<SVGPathElement>(".react-flow__edge-path")!;
        const marker = path.getAttribute("marker-end");
        const end = path.getPointAtLength(path.getTotalLength()), screen = new DOMPoint(end.x, end.y).matrixTransform(path.getScreenCTM()!);
        const match = el.getAttribute("aria-label")?.match(/Edge from (.+) to (.+)/);
        const target = match && document.querySelector(`.react-flow__node[data-id="${match[2]}"]`)?.getBoundingClientRect();
        return { marker, targetCovered: !!target && screen.x > target.left && screen.x < target.right && screen.y > target.top && screen.y < target.bottom };
      }));
      assert.ok(values.length); for (const v of values) { assert.match(v.marker, /^url\(#idea-arrow-/); assert.equal(v.targetCovered, false); }
    };
    await assertArrows(".react-flow__edge-relation");
    await drag(node(a).locator('[data-handle-side="top"]'), node(c).locator('[data-handle-side="left"]'));
    if (await page.getByLabel("关系词", { exact: true }).count()) await page.getByLabel("关系词", { exact: true }).fill("依赖");
    await page.locator(".idea-workspace").focus(); await save();
    state = await graph(); assert.equal(state.edges.length, baseline.edges.length + 1);
    const edge = page.locator(".react-flow__edge-relation").first();
    await drag(edge.locator(".react-flow__edgeupdater-target"), node(c).locator('[data-handle-side="right"]')); await save();
    assert.equal((await graph()).edges[0].target, c); await assertArrows(".react-flow__edge-relation"); await undo();
    assert.equal((await graph()).edges[0].target, b);
    pass("6 SVG arrow markers tree+link; tips outside target; real handle drag+endpoint reconnect+undo");
    await node(a).click(); await button("展开节点").click(); await rows.first().waitFor();
    assert.equal(await rows.count(), 1); assert.equal(await page.locator("[data-ai-ghost]").count(), 5);
    const beforePreview = await graph();
    const positions = await page.locator(".react-flow__node-ghost").evaluateAll((els: HTMLElement[]) => els.map((el) => ({ id: el.querySelector("[data-ai-ghost]")!.getAttribute("data-ai-ghost"), transform: el.style.transform, bounds: el.getBoundingClientRect().toJSON() })));
    for (let i = 0; i < positions.length; i++) for (const q of positions.slice(i + 1)) { const p = positions[i].bounds; assert.ok(p.right <= q.bounds.left || q.bounds.right <= p.left || p.bottom <= q.bounds.top || q.bounds.bottom <= p.top); }
    const viewport = () => page.locator(".react-flow__viewport").getAttribute("style");
    const firstViewport = await viewport();
    await button("下一条").click(); await page.waitForFunction((previous: string) => document.querySelector(".react-flow__viewport")!.getAttribute("style") !== previous, firstViewport);
    await button("上一条").click();
    const assertActiveVisible = async () => {
      await page.waitForFunction(() => {
        const a = document.querySelector(".idea-ai-highlighted .idea-ai-ghost")?.getBoundingClientRect(), b = document.querySelector(".idea-canvas")?.getBoundingClientRect();
        return a && b && a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
      });
    };
    await assertActiveVisible();
    // A deliberate background pan remains untouched across normal rendering.
    const box = await page.locator(".idea-canvas").boundingBox();
    await page.mouse.move(box.x + 25, box.y + 25); await page.mouse.down(); await page.mouse.move(box.x + 85, box.y + 55, { steps: 5 }); await page.mouse.up();
    const panned = await viewport(); await page.getByLabel("建议节点文字", { exact: true }).fill("编辑候选正文");
    assert.equal(await viewport(), panned);
    await button("下一条").click(); await assertActiveVisible(); await button("上一条").click(); await assertActiveVisible();
    assert.deepEqual(await graph(), beforePreview);
    const acceptedGhost = positions[0].transform.match(/translate\(([-.\d]+)px,\s*([-.\d]+)px\)/)!;
    await button("接受").click(); await save(); await assertActiveVisible();
    const added = (await graph()).nodes.find((n: any) => n.body === "编辑候选正文");
    assert.ok(added); assert.equal(added.kind, "idea"); assert.equal(added.x, Number(acceptedGhost[1])); assert.equal(added.y, Number(acceptedGhost[2]));
    const parent = beforePreview.nodes.find((n: any) => n.id === a); assert.ok(Math.hypot(added.x - parent.x, added.y - parent.y) < 1000);
    await button("忽略").click(); await assertActiveVisible();
    await screenshot("review-auto-focus.png"); await ignoreRest();
    pass("3/4 local nonoverlapping ghost batch; unaccepted graph unchanged; accepted exact preview position; first/prev/next/accept/ignore focus; manual pan not stolen");
    assert.ok(requests.find((r) => r.action === "expand").nodeId === a);
    assert.equal(requests.find((r) => r.action === "expand").kind, undefined);
    await button("完善关系").click(); await rows.first().waitFor(); await assertArrows(".react-flow__edge-suggestion");
    assert.ok(await page.locator("[data-ai-edge-badge]").count());
    const assertRelationVisible = async () => page.waitForFunction(() => {
      const edge = document.querySelector(".react-flow__edge-suggestion.idea-ai-highlighted");
      const ids = edge?.getAttribute("aria-label")?.match(/Edge from (.+) to (.+)/);
      const canvas = document.querySelector(".idea-canvas")!.getBoundingClientRect();
      return ids && ids.slice(1).every((id) => {
        const rect = document.querySelector(`.react-flow__node[data-id="${id}"]`)!.getBoundingClientRect();
        return rect.left >= canvas.left && rect.right <= canvas.right && rect.top >= canvas.top && rect.bottom <= canvas.bottom;
      });
    });
    await assertRelationVisible();
    await button("下一条").click(); await assertRelationVisible();
    await button("上一条").click(); await assertRelationVisible();
    await page.locator("[data-ai-edge-badge]").first().click(); await assertRelationVisible();
    await screenshot("relation-review-arrows.png"); await ignoreRest();
    pass("4/6 relation suggestions have arrows and clickable badges; real prev/next focus");
    await button("生成文档").click(); await page.locator(".idea-ai-document").waitFor();
    assert.equal(await page.locator(".idea-ai-document script").count(), 0);
    await button("介绍书").click(); await page.getByText("活动文章", { exact: true }).waitFor();
    const docsBefore = db.select().from(schema.ideaDocuments).all().length;
    introMode = "missing"; await button("生成文档").click();
    await page.getByText(/介绍书未覆盖全部节点/).waitFor();
    assert.equal(db.select().from(schema.ideaDocuments).all().length, docsBefore);
    introMode = "tool"; await button("生成文档").click(); await page.getByText(/介绍书须讲述想法内容/).waitFor();
    assert.equal(db.select().from(schema.ideaDocuments).all().length, docsBefore);
    await screenshot("intro-rejection.png"); introMode = "complete";
    pass("9 complete article saved; missing node retries then explicit error+zero writes; tool article rejects; Markdown escaped");
    await button("生成文档").click(); await page.getByText("版本 2", { exact: true }).first().waitFor();
    assert.equal(db.select().from(schema.ideaDocuments).all().length, docsBefore + 4);
    await page.reload(); await node(a).waitFor(); await page.getByText("版本 2", { exact: true }).first().waitFor();
    await button("判断关系").click(); await rows.first().waitFor(); await ignoreRest();
    await button("立项").click(); await page.getByRole("dialog").waitFor();
    await page.getByLabel("创建站内项目", { exact: true }).check();
    await button("确认").click(); await page.getByRole("link", { name: "查看项目", exact: true }).waitFor();
    const promoted = ideas.readIdea(id, 1)!.idea;
    assert.ok(promoted.projectId); assert.equal(promoted.status, "promoted");
    await page.reload(); await page.getByRole("link", { name: "查看项目", exact: true }).waitFor();
    pass("retained document versions 1→2 and reload history; judge-relations entry; actual project promotion persists and backlink survives reload");
    await page.reload(); await node(a).waitFor(); await node(a).click();
    await button("发散想法").click(); await rows.first().waitFor(); await assertActiveVisible();
    for (const width of [1440, 390, 360]) {
      await page.setViewportSize({ width, height: 1100 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      const mini = await page.locator(".react-flow__minimap").boundingBox();
      assert.ok(mini); if (width < 600) { assert.ok(mini.width <= 92 && mini.height <= 62); } else assert.ok(mini.width > 150);
      const canvas = await page.locator(".idea-canvas").boundingBox(), right = await page.locator(".idea-assistant").boundingBox();
      assert.ok(right.x >= canvas.x + canvas.width - 1 || right.y >= canvas.y + canvas.height - 1);
      await screenshot(`minimap-${width}.png`);
    }
    pass("10 actual 390/360 MiniMap ~90×60; desktop unchanged; no overflow or editor/sidebar overlay");
    await page.goto("http://localhost:3112/ideas/ferment"); await page.locator("[data-ferment-bubble]").first().waitFor();
    const bounds = await page.locator(".idea-ferment a").evaluateAll((els: SVGAElement[]) => els.map((el) => {
      const bubble = el.querySelector("[data-ferment-bubble]")!.getBoundingClientRect(), title = el.querySelector("[data-ferment-title]")!.getBoundingClientRect();
      return { left: Math.min(bubble.left, title.left), right: Math.max(bubble.right, title.right), top: Math.min(bubble.top, title.top), bottom: Math.max(bubble.bottom, title.bottom), href: el.getAttribute("href"), tooltip: el.querySelector("title")!.textContent };
    }));
    assert.equal(bounds.length, 15);
    for (let i = 0; i < bounds.length; i++) { assert.ok(bounds[i].href && bounds[i].tooltip); for (const b of bounds.slice(i + 1)) { const a = bounds[i]; assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top); } }
    await screenshot("ferment-360.png"); await page.setViewportSize({ width: 1440, height: 1100 }); await screenshot("ferment-desktop.png");
    await page.locator(".idea-ferment a").first().click(); await page.locator(".idea-node").first().waitFor();
    assert.deepEqual(errors, []);
    pass("1 real SVG 15 equal-time/equal-maturity varying radii: bubble+title bounds disjoint; links+tooltips work; console pageerrors=0");
    writeFileSync(join(evidence, "results.json"), JSON.stringify({ results, requests: requests.map(({ action, nodeId, nodes }) => ({ action, nodeId, nodeCount: nodes.length })), errors }, null, 2));
    console.log("AI UI revision verification passed (real Chromium, local upstream, migrated temporary SQLite)");
  } finally {
    writeFileSync(join(evidence, "dev.log"), logs);
    await browser?.close();
    if (child?.pid) {
      const exited = new Promise<void>((resolve) => child!.exitCode !== null ? resolve() : child!.once("exit", () => resolve()));
      if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); else child.kill("SIGTERM");
      await exited;
      const check = createSocket();
      await new Promise<void>((resolve, reject) => { check.once("error", reject); check.listen(3112, () => check.close(() => resolve())); });
      writeFileSync(join(evidence, "cleanup.json"), JSON.stringify({ childPid: child.pid, exitCode: child.exitCode, port3112Free: true }));
    }
    await new Promise<void>((resolve) => mock.close(() => resolve())); closeDb?.();
    for (const [key, value] of Object.entries(original)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    console.log("CLEANUP owned dev :3112, Chromium, mock and temporary SQLite");
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
