import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const directory = fileURLToPath(new URL('.', import.meta.url));
const base = '9df71673d664f4cb6ef1a3bf2b1604c5aa9e7f8c';
const copy = process.argv[2];
if (copy !== '/private/tmp/water2d-m5-proxy-validation') throw Error('Unexpected proxy validation copy');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const files = [];
async function visit(relative = '') {
  for (const item of await readdir(root + relative, { withFileTypes: true })) {
    const name = relative + item.name;
    if (['node_modules', '.git', '.impeccable', 'output', 'dist'].includes(item.name)) continue;
    if (item.isDirectory()) await visit(name + '/');
    else if (/\.(ts|mjs|wgsl|html|json)$/.test(name)
      && !/(?:^|\/)(?:proxy-)?software-(?:tests|copy-proof)\.json$/.test(name)) files.push(name);
  }
}
await visit();
const sourceHashes = {};
for (const file of files.sort()) {
  const bytes = await readFile(root + file);
  if (sha(bytes) !== sha(await readFile(copy + '/' + file))) throw Error('Proxy software copy diverged: ' + file);
  if (file.startsWith('src/') || file.startsWith('tests/')) sourceHashes[file] = sha(bytes);
}
const baselineFiles = execFileSync('git', ['-C', root, 'ls-tree', '-r', '--name-only', base, '--', 'src'], { encoding: 'utf8' })
  .trim().split('\n').filter(Boolean);
const allowedHostChanges = new Set(['src/render3d.ts', 'src/heightfieldSurface3d.ts', 'src/inkProxyProducer3d.ts',
  'src/inkRenderSource3d.ts', 'src/sim3d.ts']);
const unchangedProductHashes = {}, changedHostHashes = {};
for (const file of baselineFiles) {
  const baseline = sha(execFileSync('git', ['-C', root, 'show', base + ':' + file]));
  const current = sourceHashes[file];
  if (current === undefined) throw Error('Product source missing: ' + file);
  if (current !== baseline && !allowedHostChanges.has(file)) throw Error('Protected product source changed: ' + file);
  if (current === baseline) unchangedProductHashes[file] = current;
  else changedHostHashes[file] = { before: baseline, after: current };
}
const sourceBaseline = JSON.parse(await readFile(directory + 'baseline-product-hashes.json', 'utf8'));
for (const [file, expected] of Object.entries(sourceBaseline.protectedFiles)) {
  if (sourceHashes[file] !== expected) throw Error('Historical protected program changed: ' + file);
}
const report = {
  ok: true, phase: 'm5-effective-proxy-software', base, createdAt: new Date().toISOString(), copy,
  files: files.length, sourceAndTestFiles: Object.keys(sourceHashes).length,
  unchangedProductHashes, changedHostHashes, sourceHashes,
  protectedHistoricalFiles: sourceBaseline.protectedFiles,
  allowedExistingHostChanges: [...allowedHostChanges],
  scope: 'Exact copy and unchanged acquired product programs. No GPU descriptor, support, image or performance qualification.',
};
await writeFile(directory + 'proxy-software-copy-proof.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ok: true, base, files: files.length, sourceAndTestFiles: report.sourceAndTestFiles,
  unchangedProductFiles: Object.keys(unchangedProductHashes).length, changedHostFiles: Object.keys(changedHostHashes) }));
