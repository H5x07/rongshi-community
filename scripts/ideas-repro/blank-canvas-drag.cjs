// Real Chromium; never inject graph/viewport values or call application handlers.
const { chromium } = require(process.env.APPDATA + '/npm/node_modules/playwright');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const output = process.env.DRAG_EVIDENCE || path.join(__dirname, 'drag-after.json');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function main() {
  const managed = !process.env.IDEAS_REPRO_EXTERNAL;
  const directory = managed ? fs.mkdtempSync(path.join(process.env.LOCALAPPDATA, 'Temp/opencode/ideas-drag-')) : null;
  let server, browser;
  const evidence = { result: 'RUNNING', scenarios: [], errors: [], failures: [] };
  try {
    if (managed) {
      const env = { ...process.env, DATABASE_URL: path.join(directory, 'fixture.db'), UI_PREVIEW_USER_ID: '1' };
      const fixture = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/ideas-repro/blank-canvas-fixture.ts'], { cwd: root, env, encoding: 'utf8' });
      if (fixture.status !== 0) throw new Error(fixture.stdout + fixture.stderr);
      const fd = fs.openSync(path.join(directory, 'server.log'), 'w');
      server = spawn('cmd.exe', ['/d', '/s', '/c', 'npm run dev -- --port 3107'], { cwd: root, env, stdio: ['ignore', fd, fd] });
      fs.closeSync(fd);
      let ready = false;
      for (let i = 0; i < 120; i++) {
        try { ready = (await fetch('http://localhost:3107/ideas/new')).ok; } catch {}
        if (ready) break;
        await delay(500);
      }
      if (!ready) throw new Error('Dev server not ready: ' + fs.readFileSync(path.join(directory, 'server.log'), 'utf8'));
    }
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => evidence.errors.push(String(error)));
    page.on('console', message => { if (message.type() === 'error') evidence.errors.push(message.text()); });
    const button = name => page.getByRole('button', { name, exact: true });
    async function state() {
      return page.evaluate(() => {
        const workspace = document.querySelector('.idea-workspace');
        let fiber = workspace[Object.keys(workspace).find(key => key.startsWith('__reactFiber$'))];
        while (fiber && fiber.type?.name !== 'IdeaCanvas') fiber = fiber.return;
        // DOM fiber can point at the alternate; choose the currently committed tree.
        let top = fiber; while (top?.return) top = top.return;
        if (top?.stateNode?.current !== top) fiber = fiber?.alternate || fiber;
        const hooks = []; for (let hook = fiber?.memoizedState; hook; hook = hook.next) hooks.push(hook.memoizedState);
        const graph = hooks.find(value => Array.isArray(value?.nodes) && Array.isArray(value?.edges));
        const flowIndex = hooks.findIndex(value => typeof value?.current?.getViewport === 'function');
        const flow = hooks[flowIndex]?.current;
        const dragStart = hooks[flowIndex + 1]?.current;
        if (!graph || !flow) throw new Error('Cannot inspect committed IdeaCanvas state');
        const canvas = document.querySelector('.react-flow').getBoundingClientRect();
        const dom = [...document.querySelectorAll('.react-flow__node')];
        return { graph: graph.nodes.length, rendered: dom.length, visible: dom.filter(node => {
          const rect = node.getBoundingClientRect(), style = getComputedStyle(node);
          return style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 0 && rect.height > 0 && rect.right > canvas.left && rect.left < canvas.right && rect.bottom > canvas.top && rect.top < canvas.bottom;
        }).length, dom: dom.map(node => ({ id: node.dataset.id, visibility: getComputedStyle(node).visibility, rect: node.getBoundingClientRect().toJSON() })), positions: graph.nodes.map(node => ({ id: node.id, x: node.x, y: node.y, finite: Number.isFinite(node.x) && Number.isFinite(node.y), collapsed: node.collapsed })),
          dragStart: !!dragStart, transform: document.querySelector('.react-flow__viewport')?.style.transform, viewport: flow.getViewport(),
          internal: flow.getNodes().map(node => ({ id: node.id, position: node.position, measured: node.measured, hidden: !!node.hidden, dragging: !!node.dragging })) };
      });
    }
    let scenario;
    async function snapshot(name, check = true) {
      await page.waitForTimeout(300);
      const value = await state();
      scenario.steps.push({ name, ...value, errors: [...evidence.errors] });
      const blank = value.graph > 0 && (!value.visible || !value.rendered);
      if (check && (blank || value.positions.some(node => !node.finite))) evidence.failures.push({ scenario: scenario.name, step: name, reason: blank ? 'blank canvas' : 'non-finite position' });
      console.log(`${check && blank ? 'FAIL' : 'SNAP'} ${scenario.name} / ${name}: graph=${value.graph} DOM=${value.rendered} visible=${value.visible} dragStart=${value.dragStart} ${value.transform}`);
      return value;
    }
    async function fresh(name) {
      scenario = { name, steps: [] }; evidence.scenarios.push(scenario);
      await page.goto('http://localhost:3107/ideas/new');
      await page.getByLabel('一句话念头').fill('Drag regression ' + name);
      await button('记下来').click(); await page.waitForURL(/\/ideas\/\d+$/);
      await page.locator('.react-flow__node').first().waitFor(); await page.waitForTimeout(800);
      await snapshot('initial');
    }
    async function drag(dx = 100, dy = 60, steps = 12, finish = true, index = 0) {
      const box = await page.locator('.react-flow__node').nth(index).boundingBox();
      if (!box) throw new Error('No draggable node');
      const x = box.x + Math.min(40, box.width / 3), y = box.y + Math.min(16, box.height / 4);
      await page.mouse.move(x, y); await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps });
      if (finish) await page.mouse.up();
    }
    async function save() {
      await button('保存 / 重试').click(); await page.locator('[data-save-state="saved"]').waitFor();
      const remote = await (await page.request.get(page.url() + '/data')).json();
      const value = await state();
      if (value.graph !== remote.graph.nodes.length) throw new Error(`GET count mismatch ${value.graph} != ${remote.graph.nodes.length}`);
      return value.graph;
    }
    async function addChild() {
      await page.locator('.idea-workspace').focus(); await page.keyboard.press('Tab');
      await page.getByRole('textbox', { name: '节点内容' }).fill('child'); await page.keyboard.press('Enter');
    }
    await fresh('a normal long and fast');
    await drag(); await snapshot('normal'); await drag(-240, 200, 30); await snapshot('long'); await drag(180, -150, 1); await snapshot('fast');
    await fresh('b zoomed');
    const canvas = await page.locator('.react-flow').boundingBox();
    await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2); await page.mouse.wheel(0, 600);
    await snapshot('zoom out'); await drag(180, 100); await snapshot('drag at zoom != 1');
    await fresh('c editing blur race');
    await page.locator('.react-flow__node').first().locator('.idea-node-kind').dblclick(); await page.getByRole('textbox', { name: '节点内容' }).fill('unsubmitted edit'); await page.waitForTimeout(500);
    await drag(); await snapshot('drag without submit');
    await fresh('d release outside canvas');
    const box = await page.locator('.react-flow__node').first().boundingBox();
    await page.mouse.move(box.x + 40, box.y + 16); await page.mouse.down();
    await page.mouse.move(1420, 80, { steps: 20 }); await snapshot('outside while held', false);
    await page.mouse.up(); await snapshot('outside release');
    await fresh('e immediate save then drag');
    await drag(); await save(); await snapshot('immediate save'); await drag(-80, 40); await snapshot('next drag');
    await fresh('f undo then drag');
    await drag(); await page.locator('.idea-workspace').focus(); await page.keyboard.press('Control+z'); await snapshot('Ctrl+Z'); await drag(-80, 40); await snapshot('next drag');
    await fresh('g selection rectangle group drag');
    await page.locator('.react-flow__node').first().click(); await addChild();
    // Rectangle selects the visible nodes (selectionOnDrag), not synthetic selection changes.
    const bounds = await page.locator('.react-flow').boundingBox();
    await page.keyboard.down('Shift');
    await page.mouse.move(bounds.x + 15, bounds.y + 15); await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width - 20, bounds.y + bounds.height - 20, { steps: 15 }); await page.mouse.up();
    await page.keyboard.up('Shift'); await snapshot('rectangle selection');
    const selection = page.locator('.react-flow__nodesselection-rect');
    if (await selection.count()) { const r = await selection.boundingBox(); await page.mouse.move(r.x + r.width / 2, r.y + 5); await page.mouse.down(); await page.mouse.move(r.x + r.width / 2 + 120, r.y + 65, { steps: 12 }); await page.mouse.up(); }
    else { scenario.note = 'Group selection rectangle missing'; evidence.failures.push({ scenario: scenario.name, reason: scenario.note }); }
    await snapshot('group drag');
    await fresh('h collapsed branch child');
    await page.locator('.react-flow__node').first().click(); await addChild(); await addChild();
    await page.locator('.react-flow__controls-fitview').click(); await page.waitForTimeout(500);
    await page.locator('.react-flow__node').first().getByRole('button', { name: '折叠分支' }).click(); await snapshot('collapse');
    await drag(80, 40, 12, true, 1); await snapshot('visible child drag');
    await fresh('i sidebar resize while dragging');
    await drag(80, 40, 12, false); await snapshot('held', false);
    // A second pointer/keyboard can activate the toolbar while the mouse remains held.
    await page.getByRole('button', { name: /^(收起|展开)右栏$/ }).focus(); await page.keyboard.press('Enter');
    await snapshot('sidebar changed while held', false); await page.mouse.up(); await snapshot('release after resize');
    await fresh('window blur interruption');
    await drag(100, 60, 12, false);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await snapshot('window blur', false); await page.mouse.up(); await snapshot('release after blur');
    await fresh('30 drag + save rounds');
    for (let i = 0; i < 30; i++) { await drag(i % 2 ? -55 : 55, i % 2 ? -30 : 30); const count = await save(); await snapshot(`round ${i + 1} GET=${count}`); console.log(`PASS round ${i + 1}: graph = GET nodes = ${count}`); }
    if (process.env.IDEAS_REPRO_PREVIOUS) {
      const previous = spawnSync(process.execPath, ['scripts/ideas-repro/blank-canvas-repro.cjs'], { cwd: root, encoding: 'utf8' });
      fs.writeFileSync(path.join(__dirname, 'drag-previous.log'), previous.stdout + previous.stderr);
      console.log(previous.stdout); if (previous.status !== 0) throw new Error('Previous regression failed: ' + previous.stderr);
    }
    evidence.result = evidence.failures.length ? 'FAIL' : 'PASS';
    console.log(JSON.stringify({ result: evidence.result, failures: evidence.failures, errors: evidence.errors }));
    if (evidence.failures.length || evidence.errors.length) process.exitCode = 1;
  } catch (error) { evidence.result = 'ERROR'; evidence.error = String(error.stack); console.error(error); process.exitCode = 1; }
  finally {
    fs.writeFileSync(output, JSON.stringify(evidence, null, 2));
    if (browser) await browser.close();
    if (server) spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { encoding: 'utf8' });
    if (directory) fs.rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
}
main();
