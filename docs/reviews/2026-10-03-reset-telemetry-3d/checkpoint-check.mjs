import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { access, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const directory = fileURLToPath(new URL('.', import.meta.url));
const sha = value => createHash('sha256').update(value).digest('hex');
async function inventory(path) {
  const result = [];
  for (const item of await readdir(path, { withFileTypes: true })) {
    const full = path + '/' + item.name;
    if (item.isDirectory()) result.push(...await inventory(full));
    else if (/\.(ts|mjs|wgsl|html|json)$/.test(item.name)) result.push(full.slice(root.length));
  }
  return result;
}
const software = JSON.parse(await readFile(directory + 'green-software-result.json', 'utf8'));
const acquired = JSON.parse(await readFile(directory + 'final-evidence.json', 'utf8'));
assert.equal(acquired.ok, true);
const current = [...await inventory(root + 'src'), ...await inventory(root + 'tests')].sort();
assert.deepEqual(current, Object.keys(software.sourceHashesAfter).sort());
for (const file of current) assert.equal(sha(await readFile(root + file)), software.sourceHashesAfter[file], file);
for (const item of [...acquired.gpuArtifacts, ...acquired.exactGPUInputs, ...acquired.uiArtifacts, acquired.uiEvidence]) {
  const bytes = await readFile(root + item.file);
  assert.equal(bytes.length, item.bytes, item.file); assert.equal(sha(bytes), item.sha256, item.file);
}
for (const item of acquired.gpuArtifacts.filter(item => item.file.endsWith('.u32'))) {
  const ignored = execFileSync('git', ['check-ignore', '--', item.file], { cwd: root, encoding: 'utf8' }).trim();
  assert.equal(ignored, item.file);
}
const documentHashes = {}, links = [];
for (const name of (await readdir(directory)).filter(name => /\.(md|mjs|html)$/.test(name)).sort()) {
  const path = directory + name, bytes = await readFile(path); documentHashes[name] = sha(bytes);
  if (name.endsWith('.mjs')) execFileSync(process.execPath, ['--check', path], { stdio: 'inherit' });
  if (!name.endsWith('.md')) continue;
  for (const match of bytes.toString().matchAll(/\]\(([^)]+)\)/g)) {
    const target = match[1];
    if (/^(?:https?:|#)/.test(target)) continue;
    const file = resolve(dirname(path), target.split('#')[0]);
    await access(file); links.push({ document: name, target });
  }
}
assert.ok(documentHashes['final-review.md'], 'Final Astra review required');
execFileSync('git', ['diff', '--check'], { cwd: root, stdio: 'inherit' });
for (const [name, expected] of Object.entries(documentHashes)) assert.equal(sha(await readFile(directory + name)), expected);
const result = { ok: true, generatedAt: new Date().toISOString(), sourceAndTestFiles: current.length,
  artifactReferences: acquired.gpuArtifacts.length + acquired.exactGPUInputs.length + acquired.uiArtifacts.length + 1,
  ignoredRawFiles: 41, documentHashes, links,
  qualification: 'Final integrity, source inventory, local links, diff whitespace and new harness syntax only; no CPU/GPU replay.' };
await writeFile(directory + 'checkpoint-check-result.json', JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ ok: true, sourceAndTestFiles: current.length, artifactReferences: result.artifactReferences, links: links.length }));
