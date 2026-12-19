const { chromium } = require(process.env.APPDATA + '/npm/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');
const { createServer } = require('node:http');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  for (const port of [3107, 3111, 3112, 3113, 3114]) await new Promise((resolve, reject) => {
    const socket = net.createServer(); socket.once('error', reject); socket.listen(port, () => socket.close(resolve));
  });
  const directory = fs.mkdtempSync(path.join(process.env.LOCALAPPDATA, 'Temp/opencode/phase4-browser-'));
  const env = { ...process.env, DATABASE_URL: path.join(directory, 'fixture.db'), UI_PREVIEW_USER_ID: '1', AI_CONFIG_SECRET: 'phase4-isolated-test-secret-'.repeat(3) };
  let server, browser, mock, calls = 0;
  const results = [];
  try {
    mock = createServer(async (req, res) => {
      let body = ''; for await (const chunk of req) body += chunk;
      const payload = JSON.parse(body);
      const context = JSON.parse(payload.messages[1].content);
      assert.equal(context.action, 'document');
      assert.ok(context.nodes.length >= 3);
      assert.match(payload.messages[0].content, /客观总结/);
      calls++;
      const reply = { charter: { title: '立项书', bodyMd: '# 背景\n社区技能交流活动' }, prd: { title: '需求文档', bodyMd: '# 范围\n木工与编程' }, suggestion: '# 立项建议\n待确认', intro: { title: '社区技能交流活动介绍', bodyMd: '本图记录社区技能交流活动。\n## 活动主题\n木工与编程。\n## 参与方式\n线下交流。\n具体时间待补充。' } };
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }));
    });
    await new Promise(resolve => mock.listen(0, '127.0.0.1', resolve));
    env.PHASE4_MOCK_URL = `http://127.0.0.1:${mock.address().port}/v1`;
    const fixture = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/ideas-repro/phase4-fixture.ts'], { env, encoding: 'utf8' });
    assert.equal(fixture.status, 0, fixture.stderr);
    const fd = fs.openSync(path.join(directory, 'server.log'), 'w');
    server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--port', '3114'], { env, stdio: ['ignore', fd, fd] });
    fs.closeSync(fd);
    let ready = false;
    for (let i = 0; i < 120; i++) {
      try { if ((await fetch('http://localhost:3114/ideas/1')).ok) { ready = true; break; } } catch {}
      await delay(500);
    }
    assert.ok(ready, 'dev server failed to start');
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(20000);
    const button = name => page.getByRole('button', { name, exact: true });
    await page.goto('http://localhost:3114/ideas/1');
    await page.locator('.idea-node-root').waitFor();
    const responsePromise = page.waitForResponse(r => r.url().endsWith('/api/ideas/1/ai') && r.request().method() === 'POST');
    await button('生成文档').click();
    const response = await responsePromise;
    assert.equal(response.status(), 200);
    assert.equal((await response.json()).documents.length, 4);
    for (const title of ['项目书', '介绍书']) await page.getByRole('heading', { name: title, exact: true, level: 4 }).waitFor();
    assert.deepEqual(await page.locator('.idea-ai-document-group > h4').allTextContents(), ['项目书', '介绍书']);
    assert.deepEqual(await page.locator('.idea-ai-document-row > button').allTextContents(), ['立项书', '需求文档', '立项建议', '介绍书']);
    assert.equal(await button('立项建议').isVisible(), true);
    await button('介绍书').click();
    assert.equal(await button('介绍书').getAttribute('aria-expanded'), 'true');
    await page.locator('#idea-document-intro').getByText('木工与编程。', { exact: true }).waitFor();
    await page.locator('.idea-assistant').screenshot({ path: path.join(__dirname, 'phase4-documents.png') });
    await button('介绍书').click();
    assert.equal(await page.locator('#idea-document-intro').count(), 0);
    results.push('PASS Chromium: generate returns four; 项目书/介绍书 groups in order; 立项建议 visible; intro expands/collapses');
    await page.reload();
    await button('介绍书').waitFor();
    assert.equal(await page.locator('.idea-ai-document-row time').count(), 4);
    assert.equal(await page.locator('.idea-ai-document-row').filter({ hasText: '版本 1' }).count(), 4);
    await button('介绍书').click();
    await page.locator('#idea-document-intro').waitFor();
    results.push('PASS Chromium: reload restores all four documents, versions and generation times');
    await button('立项').click();
    await page.getByText('勾选生成项目文档时，同时生成介绍书。', { exact: true }).waitFor();
    await page.getByLabel('生成项目文档', { exact: true }).check();
    const promotionResponse = page.waitForResponse(r => r.url().endsWith('/ideas/1/data') && r.request().method() === 'POST');
    await button('确认').click();
    const promoted = await promotionResponse;
    assert.equal(promoted.status(), 200);
    assert.deepEqual(await promoted.json(), { projectId: null, documentsGenerated: 4 });
    await page.locator('.idea-ai-document-row').filter({ hasText: '版本 2' }).first().waitFor();
    assert.equal(await page.locator('.idea-ai-document-row').filter({ hasText: '版本 2' }).count(), 4);
    assert.equal(calls, 2);
    results.push('PASS Chromium: promote checkbox unchanged; 同时生成介绍书 explanation; all four saved at version 2; exactly two local mock calls');
    console.log(results.join('\n'));
    fs.writeFileSync(path.join(__dirname, 'phase4-browser.txt'), results.join('\n') + '\n');
  } finally {
    await browser?.close();
    if (server && server.exitCode === null) {
      const exited = new Promise(resolve => server.once('exit', resolve));
      spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F']);
      await exited;
    }
    if (mock) await new Promise(resolve => mock.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
