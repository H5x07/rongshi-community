// UI wiring check: the document kind checkboxes must drive the `kinds` payload,
// without calling any real upstream (the request is intercepted).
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
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    await page.goto(`${base}/ideas/3`, { waitUntil: "domcontentloaded", timeout: 180000 });
    await page.locator(".react-flow__node").first().waitFor({ timeout: 180000 });

    const captured: any[] = [];
    await page.route("**/api/ideas/*/ai", async (route: any) => {
      if (route.request().method() !== "POST") return route.continue();
      captured.push(JSON.parse(route.request().postData() || "{}"));
      await route.fulfill({ status: 502, contentType: "application/json", body: '{"error":"mock"}' });
    });

    // Default: all four kinds checked.
    for (const label of ["立项书", "需求文档", "立项建议", "介绍书"]) {
      assert.equal(await page.getByLabel(label, { exact: true }).isChecked(), true, `${label} default checked`);
    }

    await page.getByLabel("介绍书", { exact: true }).uncheck();
    await page.getByRole("button", { name: "生成文档", exact: true }).click();
    await page.waitForFunction(() => true);
    await page.waitForTimeout(800);
    assert.equal(captured.length, 1, "one document request");
    assert.deepEqual(captured[0].kinds, ["charter", "prd", "suggestion"], "intro excluded from kinds");
    assert.ok(Array.isArray(captured[0].nodeIds) && captured[0].nodeIds.length > 0, "nodeIds still sent");

    // Unchecking everything disables generation.
    for (const label of ["立项书", "需求文档", "立项建议"]) await page.getByLabel(label, { exact: true }).uncheck();
    assert.equal(await page.getByRole("button", { name: "生成文档", exact: true }).isDisabled(), true);
    console.log("PASS document kinds UI: defaults all four; unchecking intro sends charter/prd/suggestion + nodeIds; empty selection disables the button");
    await context.close();
  } finally {
    await browser.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
