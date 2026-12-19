// Supplemental assertions; the before/after reproduction script stays unchanged.
const { chromium } = require(process.env.APPDATA + '/npm/node_modules/playwright');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
async function main() {
  const directory = fs.mkdtempSync(path.join(process.env.LOCALAPPDATA, 'Temp/opencode/ideas-drag-extra-'));
  const env = { ...process.env, DATABASE_URL: path.join(directory, 'fixture.db'), UI_PREVIEW_USER_ID: '1' };
  let server, browser;
  const snapshots = [];
  try {
    const fixture = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/ideas-repro/blank-canvas-fixture.ts'], { env, encoding: 'utf8' });
    if (fixture.status !== 0) throw new Error(fixture.stderr);
    const fd = fs.openSync(path.join(directory, 'server.log'), 'w');
    server = spawn('cmd.exe', ['/d', '/s', '/c', 'npm run dev -- --port 3107'], { env, stdio: ['ignore', fd, fd] }); fs.closeSync(fd);
    let ready = false;
    for (let i = 0; i < 120; i++) {
      try { ready = (await fetch('http://localhost:3107/ideas/new')).ok; } catch {}
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    if (!ready) throw new Error('Dev server did not start');
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(90000);
    page.on('dialog', dialog => dialog.accept());
    const errors = []; page.on('pageerror', error => errors.push(String(error)));
    const button = name => page.getByRole('button', { name, exact: true });
    async function state(label) {
      await page.waitForTimeout(350);
      const value = await page.evaluate(() => {
        const element = document.querySelector('.idea-workspace');
        let fiber = element[Object.keys(element).find(key => key.startsWith('__reactFiber$'))];
        while (fiber && fiber.type?.name !== 'IdeaCanvas') fiber = fiber.return;
        let top = fiber; while (top.return) top = top.return;
        if (top.stateNode.current !== top) fiber = fiber.alternate;
        const hooks = []; for (let hook = fiber.memoizedState; hook; hook = hook.next) hooks.push(hook.memoizedState);
        const graph = hooks.find(value => Array.isArray(value?.nodes) && Array.isArray(value?.edges));
        const index = hooks.findIndex(value => typeof value?.current?.getViewport === 'function');
        return { nodes: graph.nodes, dragStart: !!hooks[index + 1].current, rendered: document.querySelectorAll('.react-flow__node').length };
      });
      snapshots.push({ label, ...value }); return value;
    }
    function check(condition, message) { if (!condition) throw new Error(message); }
    async function drag(index, finish = true, sign = 1) {
      const before = await state('before drag ' + index);
      const node = page.locator('.react-flow__node').nth(index), box = await node.boundingBox();
      await page.mouse.move(box.x + 30, box.y + 12); await page.mouse.down();
      await page.mouse.move(box.x + 30 + 50 * sign, box.y + 12 + 30 * sign, { steps: 10 });
      const held = await state('held drag ' + index);
      check(held.dragStart, 'gesture must start');
      check(held.nodes.length === before.nodes.length, 'held drag changed node count');
      check(held.nodes.some(node => { const previous = before.nodes.find(n => n.id === node.id); return previous.x !== node.x || previous.y !== node.y; }), 'gesture did not move a node');
      if (finish) { await page.mouse.up(); const after = await state('released drag ' + index); check(!after.dragStart && after.nodes.length === before.nodes.length, 'release/count invariant failed'); }
    }
    async function save() {
      await button('保存 / 重试').click(); await page.locator('[data-save-state="saved"]').waitFor();
      const local = await state('saved'), remote = await (await page.request.get(page.url() + '/data')).json();
      check(local.nodes.length === remote.graph.nodes.length, 'GET count mismatch');
      for (const node of local.nodes) check(remote.graph.nodes.some(n => n.body === node.body && n.x === node.x && n.y === node.y), 'saved position/content mismatch');
    }
    await page.goto('http://localhost:3107/ideas/new'); await page.getByLabel('一句话念头').fill('Extra drag assertions'); await button('记下来').click(); await page.waitForURL(/\/ideas\/\d+$/);
    await page.locator('.react-flow__node').first().waitFor(); await page.waitForTimeout(800);
    for (const body of ['second drag node', 'third drag node']) { await button('加节点').click(); await page.getByRole('textbox', { name: '节点内容' }).fill(body); await page.keyboard.press('Enter'); }
    await page.locator('.react-flow__controls-fitview').click(); await page.waitForTimeout(500); await save();
    await drag(0); await save(); await drag(1); await save();
    console.log('PASS immediate save then drag a different node: graph = GET = 3; positions/content match');
    for (const event of ['pointercancel', 'blur']) {
      await drag(1, false);
      // Explicitly exercise an interruption without invoking onNodeDragStop.
      await page.evaluate(type => window.dispatchEvent(new Event(type)), event);
      check(!(await state(event + ' without stop')).dragStart, event + ' left dragStart active');
      await page.mouse.up(); await save();
      console.log('PASS ' + event + ' clears gesture before mouseup; node count = 3');
    }
    for (let round = 0; round < 30; round++) {
      await drag(1, true, round % 2 ? -1 : 1); await save();
      console.log(`PASS multi-node round ${round + 1}: before = held = released = GET = 3; saved positions/content match`);
    }
    // UI draft recovery, not just the server-side verify-ideas draft parser.
    await page.route('**/ideas/*/data', route => route.request().method() === 'POST' ? route.abort('failed') : route.continue());
    await drag(1); const unsaved = await state('unsaved drag');
    const draft = await page.evaluate(() => Object.keys(localStorage).filter(key => key.includes('idea')).map(key => ({ key, value: JSON.parse(localStorage.getItem(key)) })).find(item => item.value.nodes?.length === 3));
    check(!!draft, 'drag did not persist a local draft');
    await page.reload(); await button('恢复草稿').waitFor(); await button('恢复草稿').click();
    const recovered = await state('restored draft');
    check(recovered.nodes.length === 3, 'draft lost nodes');
    for (const node of unsaved.nodes) check(recovered.nodes.some(n => n.body === node.body && n.x === node.x && n.y === node.y), 'draft lost moved coordinates');
    await page.unroute('**/ideas/*/data'); await save();
    console.log('PASS offline drag draft survives reload and UI recovery, including all coordinates; GET = 3');
    check(!errors.length, 'page errors: ' + errors.join('; '));
    fs.writeFileSync(path.join(__dirname, 'drag-extra.json'), JSON.stringify({ result: 'PASS', snapshots, errors }, null, 2));
  } catch (error) { fs.writeFileSync(path.join(__dirname, 'drag-extra.json'), JSON.stringify({ result: 'FAIL', error: String(error.stack), snapshots }, null, 2)); throw error; }
  finally {
    if (browser) await browser.close();
    if (server) spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F']);
    // Windows may retain the just-terminated server's file handles briefly.
    await new Promise(resolve => setTimeout(resolve, 2000));
    try { fs.rmSync(directory, { recursive: true, force: true, maxRetries: 60, retryDelay: 250 }); }
    catch (error) {
      const cleanup = spawnSync('pwsh', ['-NoProfile', '-Command', 'Remove-Item -LiteralPath $env:IDEAS_CLEANUP -Recurse -Force -ErrorAction Stop'], { env: { ...process.env, IDEAS_CLEANUP: directory }, encoding: 'utf8' });
      if (cleanup.status !== 0) throw new Error(String(error) + '\n' + cleanup.stderr);
    }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
