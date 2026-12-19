const { chromium } = require(process.env.APPDATA + '/npm/node_modules/playwright');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const button = name => page.getByRole('button', { name, exact: true });
  try {
    await page.goto('http://localhost:3107/ideas/new');
    await page.getByLabel('一句话念头').fill('Connection and collapse regression');
    await button('记下来').click();
    await page.waitForURL(/\/ideas\/\d+$/);
    await page.locator('.react-flow__node').waitFor();
    const root = await page.locator('.react-flow__node').getAttribute('data-id');
    await page.locator('.idea-node-kind').click();
    for (let i = 0; i < 3; i++) {
      await page.locator('.idea-workspace').focus();
      await page.keyboard.press('Tab');
      await page.getByRole('textbox', { name: '节点内容' }).fill('child ' + i);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(260);
    }
    assert.equal(await page.locator('.react-flow__node').count(), 4);
    await button('整理布局').click();
    await page.getByRole('button', { name: '适应视图', exact: true }).count().then(async count => {
      if (count) await page.getByRole('button', { name: '适应视图', exact: true }).click();
      else await page.locator('.react-flow__controls-fitview').click();
    });
    await page.waitForTimeout(300);
    await page.locator(`[data-id="${root}"]`).getByRole('button', { name: '折叠分支' }).click();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.react-flow__node').count(), 2);
    await page.locator(`[data-id="${root}"]`).getByRole('button', { name: '展开分支' }).click();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.react-flow__node').count(), 4);
    console.log('PASS depth-3 tree collapse/expand: rendered 4 -> 2 -> 4');
    const source = await page.locator(`[data-id="${root}"] .react-flow__handle.source`).boundingBox();
    const target = await page.locator('.react-flow__node').last().locator('.react-flow__handle.target').boundingBox();
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 15 });
    await page.mouse.up();
    await button('保存 / 重试').click();
    await page.locator('[data-save-state="saved"]').waitFor();
    const data = await (await page.request.get(page.url() + '/data')).json();
    assert.equal(data.graph.edges.length, 4);
    console.log('PASS real handle drag connects root to leaf: GET edges = 4');
    for (let i = 0; i < 8; i++) await button('加节点').click();
    await page.keyboard.press('Enter');
    await button('保存 / 重试').click();
    await page.locator('[data-save-state="saved"]').waitFor();
    const final = await (await page.request.get(page.url() + '/data')).json();
    assert.equal(await page.locator('.react-flow__node').count(), final.graph.nodes.length);
    assert.ok(!/NaN|Infinity/.test(await page.locator('.react-flow__viewport').getAttribute('style')));
    assert.deepEqual(errors, []);
    console.log(`PASS rapid adds with animated setCenter: rendered = GET nodes = ${final.graph.nodes.length}; console errors = []`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
