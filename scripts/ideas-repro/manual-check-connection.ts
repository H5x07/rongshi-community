// Repro: drag from a node handle to blank space, then create the connected node
// with the keyboard only (no click into the input, no extra click elsewhere).
// Runs against an already started dev server (default :3113, preview user).
import { createRequire } from "node:module";
import { join } from "node:path";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
let playwright: any;
try { playwright = require("playwright"); } catch { playwright = require(join(process.env.APPDATA!, "npm/node_modules/playwright")); }

const base = process.env.CHECK_BASE ?? "http://localhost:3113";

async function main() {
  const browser = await playwright.chromium.launch({ headless: true });
  try {
    for (const mode of ["desktop", "touch"] as const) {
      const context = await browser.newContext(mode === "touch"
        ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
        : { viewport: { width: 1440, height: 1000 } });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error: Error) => errors.push(String(error)));
      page.on("console", (message: any) => { const text = message.text(); if (text.startsWith("CE")) console.log("[page]", text); });
      await page.goto(`${base}/ideas/3`, { waitUntil: "domcontentloaded", timeout: 180000 });
      await page.locator(".react-flow__node").first().waitFor({ timeout: 180000 });
      const before = await page.locator(".react-flow__node").count();

      const node = page.locator(".react-flow__node").first();
      await node.scrollIntoViewIfNeeded();
      if (mode === "desktop") await node.hover();
      const handle = node.locator('[data-handle-side="right"]');
      const canvas = await page.locator(".idea-canvas").boundingBox();
      assert.ok(canvas, "canvas missing");
      // Pick a real empty pane point: bottom-right may be the MiniMap.
      const drop = await page.evaluate((rect: { x: number; y: number; width: number; height: number }) => {
        const nodes = [...document.querySelectorAll(".react-flow__node")].map((el) => el.getBoundingClientRect());
        for (let gy = 0.8; gy >= 0.2; gy -= 0.08) for (let gx = 0.5; gx <= 0.92; gx += 0.04) {
          const x = rect.x + rect.width * gx, y = rect.y + rect.height * gy;
          const el = document.elementFromPoint(x, y);
          if (!el || !el.classList.contains("react-flow__pane")) continue;
          // Far enough that connectionRadius=24 cannot snap onto an existing node.
          if (nodes.some((b) => !(x < b.left - 48 || x > b.right + 48 || y < b.top - 48 || y > b.bottom + 48))) continue;
          return { x, y };
        }
        return null;
      }, canvas);
      assert.ok(drop, "no empty pane point found");
      console.log(`${mode}: dropping at ${drop!.x.toFixed(0)},${drop!.y.toFixed(0)}`);

      if (mode === "desktop") {
        const box = await handle.boundingBox();
        assert.ok(box, "handle missing");
        const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const at = await page.evaluate((p: { x: number; y: number }) => {
          const el = document.elementFromPoint(p.x, p.y);
          return { cls: el?.getAttribute("class") ?? null, side: el?.getAttribute("data-handle-side") ?? null, tag: el?.tagName ?? null };
        }, start);
        console.log(`${mode}: start=${start.x.toFixed(0)},${start.y.toFixed(0)} element=${JSON.stringify(at)} canvas=${JSON.stringify({x: Math.round(canvas.x), y: Math.round(canvas.y), w: Math.round(canvas.width), h: Math.round(canvas.height)})}`);
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(start.x + 20, start.y + 20, { steps: 3 });
        console.log(`${mode}: connecting=${await page.locator(".idea-workspace.idea-is-connecting").count()} line=${await page.locator(".react-flow__connection").count()}`);
        await page.mouse.move(drop!.x, drop!.y, { steps: 12 });
        await page.mouse.up();
        console.log(`${mode}: after up form=${await page.locator(".idea-connection-editor").count()} stillConnecting=${await page.locator(".idea-workspace.idea-is-connecting").count()}`);
        if (!(await page.locator(".idea-connection-editor").count())) {
          await page.screenshot({ path: "scripts/ideas-repro/connection-miss.png" });
          console.log(`${mode}: screenshot written to scripts/ideas-repro/connection-miss.png`);
        }
      } else {
        await node.tap();
        const box = await handle.boundingBox();
        assert.ok(box, "handle missing");
        const client = await context.newCDPSession(page);
        const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const end = drop!;
        await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...start }] });
        for (let i = 1; i <= 10; i++) {
          await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: start.x + (end.x - start.x) * i / 10, y: start.y + (end.y - start.y) * i / 10 }] });
        }
        await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      }

      const form = page.locator(".idea-connection-editor");
      await form.waitFor({ timeout: 15000 });
      // Focus must already be in the content field: no click allowed here.
      const focused = await page.evaluate(() => {
        const active = document.activeElement as HTMLInputElement | null;
        return { name: active?.getAttribute("name") ?? null, tag: active?.tagName ?? null };
      });
      console.log(`${mode}: form visible; activeElement = ${JSON.stringify(focused)}`);

      const input = form.locator('input[name="body"]');
      await page.keyboard.type(`回车创建-${mode}`);
      await page.keyboard.press("Enter");
      await page.waitForFunction((n: number) => document.querySelectorAll(".react-flow__node").length > n, before, { timeout: 15000 });
      assert.equal(await form.count(), 0, `${mode}: editor should close after Enter`);
      // The new node must be finished immediately: no expanded editor, and draggable.
      assert.equal(await page.locator(".idea-node textarea").count(), 0, `${mode}: created node must not open an editor`);
      const created = page.locator(".react-flow__node").last();
      const createdText = await created.innerText();
      assert.match(createdText, new RegExp(`回车创建-${mode}`), `${mode}: created node should show its text`);
      const beforeBox = await created.boundingBox();
      assert.ok(beforeBox, `${mode}: created node box missing`);
      // Pick a point actually owned by this node: the MiniMap can overlap it.
      const dragPoint = await created.evaluate((el: HTMLElement) => {
        const rect = el.getBoundingClientRect();
        for (const fx of [0.5, 0.35, 0.65, 0.2, 0.8]) for (const fy of [0.5, 0.3, 0.7, 0.15, 0.85]) {
          const x = rect.left + rect.width * fx, y = rect.top + rect.height * fy;
          const hit = document.elementFromPoint(x, y) as HTMLElement | null;
          if (hit?.closest(".react-flow__node") === el) return { x, y };
        }
        return null;
      });
      assert.ok(dragPoint, `${mode}: no uncovered point on the created node`);
      if (mode === "desktop") {
        await page.mouse.move(dragPoint!.x, dragPoint!.y);
        await page.mouse.down();
        await page.mouse.move(dragPoint!.x + 60, dragPoint!.y + 40, { steps: 8 });
        await page.mouse.up();
      } else {
        const client = await context.newCDPSession(page);
        const sx = dragPoint!.x, sy = dragPoint!.y;
        await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: sx, y: sy }] });
        for (let i = 1; i <= 8; i++) await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: sx + i * 8, y: sy + i * 6 }] });
        await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      }
      const afterBox = await created.boundingBox();
      assert.ok(afterBox && (Math.abs(afterBox.x - beforeBox.x) > 8 || Math.abs(afterBox.y - beforeBox.y) > 8), `${mode}: created node should be draggable`);
      console.log(`${mode}: created; nodes ${before} -> ${await page.locator(".react-flow__node").count()}; no editor; drag delta ${Math.round(afterBox!.x - beforeBox.x)},${Math.round(afterBox!.y - beforeBox.y)}; errors=${errors.length}`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
  console.log("PASS connected-node creation via Enter without clicking the input");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
