import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const directory = fileURLToPath(new URL('.', import.meta.url));
const copy = process.argv[2];
if (!copy || !copy.startsWith('/private/tmp/water2d-m5-')) throw Error('Unexpected validation copy');
const sha = data => createHash('sha256').update(data).digest('hex');
const files = [];
async function visit(base, relative = '') {
  for (const item of await readdir(base + relative, { withFileTypes: true })) {
    const name = relative + item.name;
    if (['node_modules', '.git', '.impeccable', 'output', 'dist'].includes(item.name)) continue;
    if (item.isDirectory()) await visit(base, name + '/');
    else if (/\.(ts|mjs|wgsl|html|json)$/.test(name) && !name.endsWith('software-tests.json')
      && !name.endsWith('software-copy-proof.json')) files.push(name);
  }
}
await visit(root);
const sourceHashes = {};
const verified = new Set();
for (const file of files.sort()) {
  const source = sha(await readFile(root + file));
  if (source !== sha(await readFile(copy + '/' + file))) throw Error('Software copy diverged: ' + file);
  if (file.startsWith('src/') || file.startsWith('tests/')) sourceHashes[file] = source;
  verified.add(file);
}
const baseline = JSON.parse(await readFile(directory + 'baseline-product-hashes.json', 'utf8'));
for (const [file, expected] of Object.entries(baseline.protectedFiles)) {
  if (!verified.has(file) || sourceHashes[file] !== expected) throw Error('Protected source changed: ' + file);
}
const materialFile = 'src/fluidMaterialGpu3d.ts';
const originalMaterial = execFileSync('git', ['-C', root, 'show', baseline.head + ':' + materialFile], { encoding: 'utf8' });
const currentMaterial = await readFile(root + materialFile, 'utf8');
const materialPrograms = source => {
  const first = source.indexOf('const HEADER=');
  const last = source.indexOf('export class PassiveInkGpu3D');
  if (first < 0 || last <= first) throw Error('Cannot isolate M4 programs');
  return sha(source.slice(first, last));
};
const m4ProgramsHash = materialPrograms(originalMaterial);
if (materialPrograms(currentMaterial) !== m4ProgramsHash) throw Error('M4 transport programs changed in M5');
const report = { ok: true, createdAt: new Date().toISOString(), copy, files: verified.size,
  sourceAndTestFiles: Object.keys(sourceHashes).length, protectedFiles: baseline.protectedFiles,
  m4ProgramsHash, m4ProgramsUnchanged: true, sourceHashes,
  scope: 'Exact software validation copy; not GPU or image qualification.' };
await writeFile(directory + 'software-copy-proof.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ok: true, copy, files: report.files, sourceAndTestFiles: report.sourceAndTestFiles }));
