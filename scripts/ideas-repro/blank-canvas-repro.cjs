const { chromium } = require(process.env.APPDATA + '/npm/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, reducedMotion: 'reduce' });
  const errors = [], steps = [];
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  async function state() {
    return page.evaluate(() => {
      const workspace = document.querySelector('.idea-workspace');
      let fiber = workspace[Object.keys(workspace).find(k => k.startsWith('__reactFiber$'))];
      while (fiber && fiber.type?.name !== 'IdeaCanvas') fiber = fiber.return;
      let hook = fiber?.memoizedState, graph;
      while (hook) { if (Array.isArray(hook.memoizedState?.nodes) && Array.isArray(hook.memoizedState?.edges)) { graph = hook.memoizedState; break; } hook = hook.next; }
      if (!graph) throw new Error('Cannot inspect IdeaCanvas graph');
      const canvas = document.querySelector('.react-flow').getBoundingClientRect();
      const nodes = [...document.querySelectorAll('.react-flow__node')];
      return { graph: graph.nodes.length, hidden: graph.nodes.filter(n => n.collapsed).map(n => n.id), transform: document.querySelector('.react-flow__viewport')?.style.transform,
        rendered: nodes.length, visible: nodes.filter(n => { const r = n.getBoundingClientRect(); return r.width && r.height && r.right > canvas.left && r.left < canvas.right && r.bottom > canvas.top && r.top < canvas.bottom; }).length,
        positions: graph.nodes.slice(-3).map(n => ({ id: n.id, x: n.x, y: n.y })) };
    });
  }
  async function step(name, action) {
    const before = await state();
    await action();
    await page.waitForTimeout(280);
    const after = await state(); steps.push(name);
    if (after.graph > 0 && (!after.rendered || /NaN/.test(after.transform) || !after.visible)) {
      const evidence = { result: 'FAIL blank canvas', steps, before, after, errors };
      console.log(JSON.stringify(evidence, null, 2));
      fs.writeFileSync(process.env.LOCALAPPDATA + '/Temp/opencode/canvas-failure.json', JSON.stringify(evidence, null, 2));
      throw new Error('blank canvas reproduced');
    }
  }
  const button = name => page.getByRole('button', { name, exact: true });
  async function drag() {
    const node = page.locator('.react-flow__node').last();
    const box = await node.boundingBox();
    if (!box) return;
    await page.mouse.move(box.x + 35, box.y + 16); await page.mouse.down();
    await page.mouse.move(box.x + 85, box.y + 50, { steps: 8 }); await page.mouse.up();
  }
  async function edit(text) {
    const node = page.locator('.react-flow__node').last();
    await node.dblclick();
    await page.getByRole('textbox', { name: '节点内容' }).fill(text);
    await page.keyboard.press('Enter');
  }
  try {
    await page.goto('http://localhost:3107/ideas/new');
    await page.getByLabel('一句话念头').fill('Blank canvas regression');
    await button('记下来').click();
    await page.waitForURL(/\/ideas\/\d+$/);
    const dataUrl = page.url() + '/data';
    await page.locator('.react-flow__node').first().waitFor();
    await page.waitForTimeout(800);
    for (let round = 0; round < 20; round++) {
      await step(`${round}: add`, () => button('加节点').click());
      await step(`${round}: edit`, () => edit(`round ${round}`));
      await step(`${round}: drag`, drag);
      await step(`${round}: undo`, () => button('撤销').click());
      await step(`${round}: toggle sidebar`, () => page.getByRole('button', { name: /^(收起|展开)右栏$/ }).click());
      await step(`${round}: resize`, () => page.setViewportSize({ width: round % 2 ? 1440 : 1100, height: 1100 }));
      await step(`${round}: layout`, () => button('整理布局').click());
      await button('保存 / 重试').click();
      await page.locator('[data-save-state="saved"]').waitFor();
      const remote = await (await page.request.get(dataUrl)).json();
      assert.equal(await page.locator('.react-flow__node').count(), remote.graph.nodes.length);
      console.log(`PASS round ${round + 1}: rendered = GET nodes = ${remote.graph.nodes.length}`);
    }
    await step('pan to distant canvas', async () => {
      const box = await page.locator('.react-flow').boundingBox();
      await page.keyboard.down('Space');
      for (let i = 0; i < 8; i++) {
        await page.mouse.move(box.x + box.width - 50, box.y + 200);
        await page.mouse.down();
        await page.mouse.move(box.x + 50, box.y + 200, { steps: 6 });
        await page.mouse.up();
      }
      await page.keyboard.up('Space');
      console.log('PAN', JSON.stringify(await state()));
      // Panning away is intentional, not the failure under test. Add at the new location before checking.
      await page.mouse.dblclick(box.x + box.width / 2, box.y + 250);
      await page.getByRole('textbox', { name: '节点内容' }).fill('distant node');
      await page.keyboard.press('Enter');
    });
    await step('layout after adding at distant viewport', () => button('整理布局').click());
    console.log(JSON.stringify({ result: 'PASS all operations remain visible', steps, state: await state(), errors }));
  } finally { await browser.close(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
