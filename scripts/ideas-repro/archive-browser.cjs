// Run after build. Uses global Playwright, normal login, isolated migrated SQLite.
const { chromium } = require(process.env.APPDATA + '/npm/node_modules/playwright');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const assert = require('node:assert/strict');
async function main() {
  const dir = fs.mkdtempSync(path.join(process.env.LOCALAPPDATA, 'Temp/opencode/archive-smoke-'));
  const env = { ...process.env, DATABASE_URL: path.join(dir, 'fixture.db'), UI_PREVIEW_USER_ID: '', AI_CONFIG_SECRET: 'archive-smoke-isolated-secret-32-bytes' };
  const fixture = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/ideas-repro/archive-fixture.ts'], { env, encoding: 'utf8' });
  assert.equal(fixture.status, 0, fixture.stderr);
  const reservation = net.createServer();
  await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const log = fs.openSync(path.join(dir, 'server.log'), 'a');
  const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', String(port)], { env: { ...env, NODE_ENV: 'development' }, stdio: ['ignore', log, log] });
  let browser;
  const errors = [], requests = [];
  try {
    for (let i = 0; i < 90; i++) {
      try { if ((await fetch(base + '/login')).ok) break; } catch {}
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    page.on('pageerror', error => errors.push(String(error)));
    await page.route('**/*', route => {
      if (!route.request().url().startsWith(base + '/')) return route.abort();
      return route.continue();
    });
    page.on('request', req => { if (req.method() === 'POST' && req.url().endsWith('/data')) requests.push(JSON.parse(req.postData())); });
    const button = name => page.getByRole('button', { name, exact: true });
    await page.goto(base + '/login?next=/ideas/new');
    await page.getByLabel('用户名').fill('archive_smoke');
    await page.getByLabel('密码', { exact: true }).fill('archive-smoke-only');
    await button('登录').click();
    await page.waitForURL(u => u.pathname === '/ideas/new');
    await page.getByLabel('一句话念头').fill('Archive browser smoke');
    await button('记下来').click();
    await page.waitForURL(/\/ideas\/\d+$/);
    const url = page.url(), dataUrl = url + '/data';
    await page.locator('.react-flow__node').first().waitFor();
    await button('归档').click();
    await page.getByRole('dialog').waitFor();
    await button('取消').click();
    assert.notEqual((await (await page.request.get(dataUrl)).json()).idea.status, 'archived');
    await button('加节点').click();
    await page.getByRole('textbox', { name: '节点内容' }).fill('pending retained archive node');
    await page.keyboard.press('Enter');
    // Hold the graph response so archive confirmation must await the pending save.
    let release, held;
    const hold = new Promise(resolve => { release = resolve; });
    await page.route('**/ideas/*/data', async route => {
      const body = route.request().postDataJSON();
      if (body?.action === 'graph') { held = true; await hold; }
      await route.continue();
    });
    await button('保存 / 重试').click();
    await page.waitForTimeout(100);
    assert.ok(held, 'graph save is in flight');
    await button('归档').click();
    await button('确认归档').click();
    assert.notEqual(requests.at(-1)?.status, 'archived', 'archive must wait for graph save');
    release();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    const remote = await (await page.request.get(dataUrl)).json();
    assert.equal(remote.idea.status, 'archived');
    assert.ok(remote.graph.nodes.some(n => n.body === 'pending retained archive node'));
    assert.ok(requests.findIndex(r => r.action === 'graph') < requests.findIndex(r => r.status === 'archived'));
    await page.reload();
    await page.locator('.idea-archive-note').waitFor();
    assert.equal(await page.locator('.react-flow__node').count(), remote.graph.nodes.length);
    assert.ok(await button('加节点').isDisabled());
    assert.ok(await button('整理全图').isDisabled());
    assert.equal(await button('立项').count(), 0);
    await page.screenshot({ path: path.join(dir, 'archived.png'), fullPage: true });
    await page.goto(base + '/ideas');
    const archived = page.locator('section.home-section').filter({ has: page.getByRole('heading', { name: /^已归档/ }) });
    assert.equal(await archived.getByRole('link', { name: /Archive browser smoke/ }).count(), 1);
    const active = page.locator('section.home-section').filter({ has: page.getByRole('heading', { name: /^在写/ }) });
    assert.equal(await active.getByRole('link', { name: /Archive browser smoke/ }).count(), 0);
    await page.goto(url);
    await button('恢复编辑').first().click();
    await page.locator('.idea-archive-note').waitFor({ state: 'hidden' });
    assert.ok(await button('加节点').isEnabled());
    assert.ok(await button('立项').isEnabled());
    assert.ok(await page.getByRole('button', { name: /发酵罐/ }).isEnabled());
    await page.reload();
    assert.ok(await button('加节点').isEnabled());
    assert.equal(await page.locator('.react-flow__node').count(), remote.graph.nodes.length);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ result: 'PASS', base, dir, serverPid: server.pid, authentication: 'normal login', checks: ['new', 'archive cancel/confirm', 'pending graph save precedes archive', 'nodes retained after reload', 'separate archived group', 'editing locked', 'restore persists', 'active ferment/promote entries'], requests, errors }, null, 2));
  } finally {
    if (browser) await browser.close();
    // Only the exact server launched above; no broad process termination.
    if (server.exitCode === null) server.kill();
    await new Promise(resolve => { if (server.exitCode !== null) resolve(); else server.once('exit', resolve); });
    fs.closeSync(log);
    console.log(`Stopped own server ${server.pid}; artifacts: ${dir}`);
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
