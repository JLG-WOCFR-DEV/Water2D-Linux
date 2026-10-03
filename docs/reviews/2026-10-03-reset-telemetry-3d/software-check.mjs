import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const directory = fileURLToPath(new URL('.', import.meta.url));
const copy = '/private/tmp/water2d-rt3-validation/';
const mode = process.argv[2];
if (!['red', 'green'].includes(mode)) throw Error('Choose red or green');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const baseline = JSON.parse(await readFile(directory + 'baseline.json', 'utf8'));
const allowed = new Set(['src/sim3d.ts', 'tests/sim3dPassiveInk.test.ts', 'tests/pausedScene3d.test.ts']);
const before = {}, changed = {};
async function files(relative) {
  const result = [];
  for (const entry of await readdir(root + relative, { withFileTypes: true })) {
    const path = relative + entry.name;
    if (entry.isDirectory()) result.push(...await files(path + '/'));
    // Same executable/data extensions as the acquired source/test manifest.
    else if (/\.(ts|mjs|wgsl|html|json)$/.test(entry.name)) result.push(path);
  }
  return result.sort();
}
for (const file of [...await files('src/'), ...await files('tests/')]) {
  const actual = sha(await readFile(root + file));
  if (actual !== sha(await readFile(copy + file))) throw Error('Software copy differs: ' + file);
  if (baseline.hashes[file] !== actual) {
    if (!allowed.has(file) || (mode === 'red' && file.startsWith('src/'))) throw Error('Unauthorized change: ' + file);
    changed[file] = { before: baseline.hashes[file], after: actual };
  }
  before[file] = actual;
}
for (const file of Object.keys(baseline.hashes)) if (!before[file]) throw Error('Baseline file missing: ' + file);
const commands = [];
function run(name, args) {
  const result = spawnSync(process.execPath, args, { cwd: copy, stdio: 'inherit' });
  commands.push({ name, exitCode: result.status, error: result.error && String(result.error) });
  return result.status === 0;
}
let success = true;
if (mode === 'green') {
  success = run('lint', ['node_modules/eslint/bin/eslint.js', '.']);
  if (success) success = run('typecheck', ['node_modules/typescript/bin/tsc', '--noEmit']);
  if (success) success = run('build', ['node_modules/vite/bin/vite.js', 'build']);
}
if (success) success = run('tests', ['node_modules/vitest/vitest.mjs', 'run',
  ...(mode === 'red' ? ['tests/sim3dPassiveInk.test.ts', 'tests/pausedScene3d.test.ts'] : []),
  '--reporter=default', '--reporter=json', '--outputFile=' + directory + mode + '-tests.json']);
const after = {};
for (const file of Object.keys(before)) after[file] = sha(await readFile(root + file));
const unchanged = JSON.stringify(before) === JSON.stringify(after);
const report = { ok: success && unchanged, mode, generatedAt: new Date().toISOString(), base: baseline.base,
  copy, commands, changedFiles: changed, sourceAndTestFiles: Object.keys(before).length,
  sourceHashesBefore: before, sourceHashesAfter: after, sourcesUnchanged: unchanged,
  qualification: mode === 'red' ? 'Targeted CPU/mock regression on unchanged pre-fix product; no GPU execution.' : 'Lint/typecheck/build and CPU tests only; no hardware, appearance or performance qualification.' };
await writeFile(directory + mode + '-software-result.json', JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ ok: report.ok, mode, commands, sourcesUnchanged: unchanged }));
process.exitCode = report.ok ? 0 : 1;
