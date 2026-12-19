const { chromium } = require(process.env.APPDATA + '/npm/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { createServer } = require('node:http');
const delay = ms => new Promise(r => setTimeout(r, ms));
async function main() {
  const directory = fs.mkdtempSync(path.join(process.env.LOCALAPPDATA, 'Temp/opencode/ideas-phase3-'));
  const env = { ...process.env, DATABASE_URL: path.join(directory, 'fixture.db'), UI_PREVIEW_USER_ID: '1', AI_CONFIG_SECRET: 'phase3-isolated-test-secret-'.repeat(3) };
  let server, browser, mock;
  const results = [];
  try {
    if (!env.PHASE3_REAL_AI) {
      mock = createServer(async (req, res) => {
        let body = ''; for await (const chunk of req) body += chunk;
        const context = JSON.parse(JSON.parse(body).messages[1].content);
        const reply = { nodes: Array.from({ length: context.action === 'expand' ? 4 : 6 }, (_, i) => ({ kind: 'idea', body: `方向${i + 1}`, parent: context.nodeId || context.nodes.find(n => n.kind === 'root').id, label: '包含', reason: '围绕主题补充' })) };
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }));
      });
      await new Promise(resolve => mock.listen(0, '127.0.0.1', resolve));
      env.PHASE3_MOCK_URL = `http://127.0.0.1:${mock.address().port}/v1`;
    }
    const fixture = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/ideas-repro/phase3-fixture.ts'], { env, encoding: 'utf8' });
    assert.equal(fixture.status, 0, fixture.stderr);
    const fd = fs.openSync(path.join(directory, 'server.log'), 'w');
    server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--port', '3113'], { env, stdio: ['ignore', fd, fd] });
    fs.closeSync(fd);
    for (let i = 0; i < 120; i++) {
      try { if ((await fetch('http://localhost:3113/ideas/new')).ok) break; } catch {}
      await delay(500);
    }
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(60000);
    const button = name => page.getByRole('button', { name, exact: true });
    async function fresh() {
      await page.goto('http://localhost:3113/ideas/new');
      await page.getByLabel('一句话念头').fill('Phase3 regression');
      await button('记下来').click();
      await page.waitForURL(/\/ideas\/\d+$/, { timeout: 60000 });
      await page.locator('.react-flow__node').first().waitFor();
      await delay(800);
    }
    const remote = async () => (await (await page.request.get(page.url() + '/data')).json()).graph;
    async function dragBlank(offset = 0, side = 'right') {
      const node = page.locator('.react-flow__node').first();
      await node.hover();
      const h = await node.locator(`[data-handle-side="${side}"]`).boundingBox();
      const canvas = await page.locator('.react-flow').boundingBox();
      await page.mouse.move(h.x + h.width / 2 + (side === 'top' || side === 'bottom' ? offset : 0), h.y + h.height / 2 + (side === 'left' || side === 'right' ? offset : 0));
      await page.mouse.down();
      await page.mouse.move(canvas.x + canvas.width - 90, canvas.y + canvas.height * .35, { steps: 15 });
      await page.mouse.up();
    }
    async function test(name, action) {
      try { await fresh(); await action(); results.push({ name, result: 'PASS' }); }
      catch (e) { results.push({ name, result: 'FAIL', error: e.message }); }
      finally { await page.context().setOffline(false); }
    }
    await test('P0-2 blank drag preview/cancel/atomic save/offline retry', async () => {
      const before = await remote();
      await dragBlank();
      await page.getByLabel('新节点内容').waitFor();
      await page.keyboard.press('Escape');
      assert.deepEqual(await remote(), before);
      await dragBlank();
      await page.mouse.click(15 + (await page.locator('.react-flow').boundingBox()).x, 15 + (await page.locator('.react-flow').boundingBox()).y);
      assert.equal(await page.getByLabel('新节点内容').count(), 0);
      assert.deepEqual(await remote(), before);
      await dragBlank();
      await page.getByLabel('新节点内容').fill('新方向');
      await page.getByLabel('新节点关系词').fill('支持');
      await page.context().setOffline(true);
      await page.getByLabel('新节点关系词').press('Enter');
      await delay(1000);
      await page.context().setOffline(false);
      assert.deepEqual(await remote(), before);
      await button('保存 / 重试').click();
      await page.locator('[data-save-state="saved"]').waitFor();
      const after = await remote();
      assert.equal(after.nodes.length, before.nodes.length + 1);
      assert.equal(after.edges.length, before.edges.length + 1);
      assert.equal(after.edges.at(-1).label, '支持');
    });
    await test('P0-3 existing-node connection auto relation Enter/Escape', async () => {
      await button('加节点').click();
      await page.getByLabel('节点内容').fill('目标');
      await page.keyboard.press('Enter');
      await button('整理全图').click();
      await delay(500);
      const source = page.locator('.react-flow__node').first(), target = page.locator('.react-flow__node').last();
      await source.hover();
      const a = await source.locator('[data-handle-side="right"]').boundingBox();
      const b = await target.boundingBox();
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down(); await page.mouse.move(b.x + 2, b.y + b.height / 2, { steps: 15 }); await page.mouse.up();
      await page.getByLabel('关系词', { exact: true }).waitFor();
      assert.equal(await page.getByLabel('关系词', { exact: true }).evaluate(el => el === document.activeElement), true);
      await page.keyboard.type('supports'); await page.keyboard.press('Escape');
      await button('保存 / 重试').click(); await page.locator('[data-save-state="saved"]').waitFor();
      assert.equal((await remote()).edges.at(-1).label, '');
      await page.getByRole('button', { name: '编辑关系词' }).last().click();
      await page.getByLabel('关系词', { exact: true }).fill('支持');
      await page.keyboard.press('Enter');
      await button('保存 / 重试').click(); await page.locator('[data-save-state="saved"]').waitFor();
      assert.equal((await remote()).edges.at(-1).label, '支持');
    });
    await test('P0-4 handle ±10px hit zone', async () => {
      for (const side of ['top', 'right', 'bottom', 'left']) for (const offset of [-10, 10]) {
        await dragBlank(offset, side);
        await page.getByLabel('新节点内容').waitFor();
        await page.keyboard.press('Escape');
      }
    });
    await test('P0-5 focus only changes visual weight', async () => {
      await page.goto('http://localhost:3113/ideas/1');
      await page.locator('.idea-node-root').waitFor();
      await page.locator('.react-flow__node').first().click();
      const count = await page.locator('.react-flow__node').count(), edges = await page.locator('.react-flow__edge').count();
      await page.getByLabel('聚焦', { exact: true }).check();
      assert.equal(await page.locator('.react-flow__node').count(), count);
      assert.equal(await page.locator('.react-flow__edge').count(), edges);
      assert.ok(await page.locator('.idea-focus-muted').count() > 0);
      assert.ok(await page.locator('.react-flow__edge-path').evaluateAll(paths => paths.some(p => Number(getComputedStyle(p).opacity) < .3)));
      await page.getByLabel('聚焦', { exact: true }).uncheck();
      assert.equal(await page.locator('.idea-focus-muted').count(), 0);
    });
    await test('P0-1 root anchor, branch isolation, grayscale tree/link', async () => {
      await page.goto('http://localhost:3113/ideas/1');
      await page.locator('.idea-node-root').waitFor();
      await button('整理全图').click();
      await button('保存 / 重试').click(); await page.locator('[data-save-state="saved"]').waitFor();
      const before = await remote();
      const root = await page.locator('.idea-node-root').boundingBox(), canvas = await page.locator('.react-flow').boundingBox();
      assert.ok(Math.abs(root.x + root.width / 2 - canvas.x - canvas.width / 2) < canvas.width * .15);
      assert.ok(Math.abs(root.y + root.height / 2 - canvas.y - canvas.height / 2) < canvas.height * .15);
      const branchNode = before.nodes.find(n => n.body === '分支1');
      await page.locator(`.react-flow__node[data-id="${branchNode.id}"]`).click();
      await button('整理当前分支').click();
      await button('保存 / 重试').click(); await page.locator('[data-save-state="saved"]').waitFor();
      const after = await remote();
      const children = new Set([branchNode.id]);
      for (const e of before.edges.filter(e => e.kind === 'tree')) if (children.has(e.source)) children.add(e.target);
      for (const n of before.nodes.filter(n => !children.has(n.id))) assert.deepEqual(after.nodes.find(a => a.id === n.id), n);
      const styles = await page.locator('.react-flow__edge-path').evaluateAll(paths => paths.map(p => getComputedStyle(p).strokeDasharray));
      assert.ok(styles.includes('none') && styles.some(s => s !== 'none'));
      await page.locator('.idea-canvas').evaluate(el => el.style.filter = 'grayscale(1)');
      await page.locator('.idea-canvas').screenshot({ path: path.join(__dirname, 'phase3-grayscale.png') });
    });
    await test(`P1-1/P1-2 suggestions + per-item cumulative undo (${env.PHASE3_REAL_AI ? 'REAL upstream' : 'MOCK upstream'})`, async () => {
      for (const [mode, min, max] of [['发散想法', 6, 10], ['展开节点', 3, 8]]) {
        await page.locator('.react-flow__node').first().click();
        const before = await remote(), rootId = before.nodes[0].id;
        await button(mode).click();
        await page.locator('[data-ai-ghost]').first().waitFor({ timeout: 90000 });
        const count = await page.locator('[data-ai-ghost]').count();
        assert.ok(count >= min && count <= max, `suggestions=${count}`);
        assert.deepEqual(await remote(), before);
        for (let i = 0; i < count; i++) {
          await button('接受').click();
          await button('保存 / 重试').click(); await page.locator('[data-save-state="saved"]').waitFor();
        }
        const after = await remote();
        assert.equal(after.nodes.length, before.nodes.length + count);
        assert.equal(after.edges.length, before.edges.length + count);
        // This aligned mock returns the selected root; arbitrary valid existing
        // parents are no longer rejected by the frontend.
        for (const e of after.edges.slice(before.edges.length)) assert.equal(e.source, rootId);
        await button('撤销这次 AI 操作').click();
        await button('保存 / 重试').click(); await page.locator('[data-save-state="saved"]').waitFor();
        assert.deepEqual(await remote(), before);
        console.log(`PASS ${mode}: ${count} ghosts, unchanged GET before acceptance, per-item persisted, one AI undo restores all`);
      }
    });
    console.log(JSON.stringify(results, null, 2));
    fs.writeFileSync(path.join(__dirname, process.env.PHASE3_BEFORE ? 'phase3-before.json' : env.PHASE3_REAL_AI ? 'phase3-real-after.json' : 'phase3-after.json'), JSON.stringify(results, null, 2));
    if (results.some(r => r.result === 'FAIL')) process.exitCode = 1;
  } finally {
    await browser?.close();
    if (server) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F']);
    if (mock) await new Promise(resolve => mock.close(resolve));
    try { fs.rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); }
    catch {
      // Windows may retain inherited handles until child process reaping settles.
      await delay(1000);
      const cleanup = spawnSync('pwsh', ['-NoProfile', '-Command', 'Remove-Item -LiteralPath $env:PHASE3_CLEANUP_DIR -Recurse -Force -ErrorAction Stop'], { env: { ...process.env, PHASE3_CLEANUP_DIR: directory }, encoding: 'utf8' });
      assert.equal(cleanup.status, 0, cleanup.stderr);
    }
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
