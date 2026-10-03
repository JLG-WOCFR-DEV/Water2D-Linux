import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const directory = fileURLToPath(new URL('.', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const software = JSON.parse(await readFile(directory + 'green-software-result.json', 'utf8'));
if (!software.ok || !software.sourcesUnchanged) throw Error('Missing successful RT3 software');
async function checkProduct() {
  for (const [file, expected] of Object.entries(software.sourceHashesAfter))
    if (sha(await readFile(root + file)) !== expected) throw Error('Qualified source changed: ' + file);
}
await checkProduct();
const names = (await readdir(directory)).filter(name => name.endsWith('.mjs')).sort();
const hashes = {};
for (const name of names) {
  hashes[name] = sha(await readFile(directory + name));
  execFileSync(process.execPath, ['--check', directory + name], { stdio: 'inherit' });
}
await checkProduct();
for (const [name, expected] of Object.entries(hashes))
  if (sha(await readFile(directory + name)) !== expected) throw Error('Harness changed: ' + name);
const result = { ok: true, generatedAt: new Date().toISOString(), files: names.length, hashes,
  productAndTestsUnchanged: true, sourceAndTestFiles: software.sourceAndTestFiles,
  qualification: 'Node syntax only on new RT3 harnesses; no CPU numerical oracle or GPU execution.' };
await writeFile(directory + 'harness-check-result.json', JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ ok: true, files: names.length, sourceAndTestFiles: software.sourceAndTestFiles }));
