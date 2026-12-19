const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const net = require('node:net');

async function main() {
  for (const port of [3107, 3111, 3112, 3113, 3114]) await new Promise((resolve, reject) => {
    const socket = net.createServer();
    socket.once('error', reject);
    socket.listen(port, () => socket.close(resolve));
  });
  const directory = fs.mkdtempSync(path.join(process.env.LOCALAPPDATA, 'Temp/opencode/phase4-checks-'));
  const env = { ...process.env, DATABASE_URL: path.join(directory, 'fixture.db'), UI_PREVIEW_USER_ID: '1', AI_CONFIG_SECRET: 'phase4-isolated-test-secret-'.repeat(3) };
  try {
    const fixture = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/ideas-repro/phase4-fixture.ts'], { env, encoding: 'utf8' });
    assert.equal(fixture.status, 0, fixture.stderr);
    for (const [name, command] of [
      ['typecheck', 'npm run typecheck'],
      ['ideas', 'npx tsx scripts/verify-ideas.ts'],
      ['ai-actions', 'npx tsx scripts/verify-ai-actions.ts'],
      ['personal-todos', 'npm run verify:personal-todos'],
      ['build', 'npm run build'],
      ['new-assertions', 'npx tsx scripts/ideas-repro/phase4-verify.ts'],
    ]) {
      const result = spawnSync('cmd.exe', ['/d', '/s', '/c', command], { env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
      const output = `$ ${command}\n${result.stdout || ''}${result.stderr || ''}\nEXIT ${result.status}\n`;
      fs.writeFileSync(path.join(__dirname, `phase4-${name}.txt`), output);
      console.log(output);
      if (result.status) process.exitCode = 1;
    }
  } finally { fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 }); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
