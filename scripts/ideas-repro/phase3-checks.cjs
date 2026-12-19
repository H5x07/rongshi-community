const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const directory = fs.mkdtempSync(path.join(process.env.LOCALAPPDATA, 'Temp/opencode/phase3-checks-'));
const env = { ...process.env, DATABASE_URL: path.join(directory, 'fixture.db'), UI_PREVIEW_USER_ID: '1' };
const commands = [
  ['npm run typecheck', ['node_modules/typescript/bin/tsc', '--noEmit']],
  ['npx tsx scripts/verify-ideas.ts', ['node_modules/tsx/dist/cli.mjs', 'scripts/verify-ideas.ts']],
  ['npx tsx scripts/verify-ai-actions.ts', ['node_modules/tsx/dist/cli.mjs', 'scripts/verify-ai-actions.ts']],
  ['npm run verify:personal-todos', ['node_modules/tsx/dist/cli.mjs', 'scripts/verify-personal-todos.ts']],
  ['npm run build', ['node_modules/next/dist/bin/next', 'build']],
];
const output = [];
try {
  const fixture = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/ideas-repro/phase3-fixture.ts'], { env, encoding: 'utf8' });
  if (fixture.status !== 0) throw new Error(fixture.stderr);
  for (const [label] of commands) {
    const result = spawnSync('cmd.exe', ['/d', '/s', '/c', label], { env, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
    const text = `$ ${label}\n${result.stdout}${result.stderr}\nEXIT ${result.status}\n`;
    output.push(text); console.log(text);
    if (result.status !== 0) process.exitCode = 1;
  }
} finally {
  fs.writeFileSync(path.join(__dirname, 'phase3-checks.txt'), output.join('\n'));
  const cleanup = spawnSync('pwsh', ['-NoProfile', '-Command', 'Remove-Item -LiteralPath $env:PHASE3_CLEANUP_DIR -Recurse -Force -ErrorAction Stop'], { env: { ...process.env, PHASE3_CLEANUP_DIR: directory }, encoding: 'utf8' });
  if (cleanup.status !== 0) { console.error(cleanup.stderr); process.exitCode = 1; }
}
