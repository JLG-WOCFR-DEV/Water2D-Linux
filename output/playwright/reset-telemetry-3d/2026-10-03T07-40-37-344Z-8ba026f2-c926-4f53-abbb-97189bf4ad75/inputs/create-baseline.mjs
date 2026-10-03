import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const directory = fileURLToPath(new URL('.', import.meta.url));
const base = '15c6317af476d93ead3e8fd2dbb0411f6d75d3e5';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const acquired = JSON.parse(await readFile(root + 'docs/reviews/2026-10-03-ink-appearance-3d/proxy-software-copy-proof.json', 'utf8'));
if (execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== base) throw Error('Unexpected RT3 base');
const hashes = {};
for (const [file, expected] of Object.entries(acquired.sourceHashes)) {
  const actual = sha(execFileSync('git', ['-C', root, 'show', base + ':' + file]));
  if (actual !== expected) throw Error('Historical source differs at RT3 base: ' + file);
  hashes[file] = actual;
}
const report = { ok: true, base, generatedAt: new Date().toISOString(), sourceAndTestFiles: Object.keys(hashes).length,
  hashes, qualification: 'Immutable Git base source/test manifest only; no new software or GPU execution.' };
await writeFile(directory + 'baseline.json', JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ ok: true, base, sourceAndTestFiles: report.sourceAndTestFiles }));
