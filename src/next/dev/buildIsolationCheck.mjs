import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const folder = 'dist';
const read = file => readFileSync(path.join(folder, file), 'utf8');
const resolve = (from, to) => to.startsWith('assets/') ? to : path.posix.join(path.posix.dirname(from), to);
const bootstrap = read('index.html').match(/src="\/([^"']+\.js)"/)[1];
const entry = resolve(bootstrap, read(bootstrap).match(/["'`]([^"'`]*entry-[^"'`]+\.js)["'`]/)[1]);
const app = resolve(entry, read(entry).match(/["'`]([^"'`]*App-[^"'`]+\.js)["'`]/)[1]);
function collect(file, files) {
  if (files.has(file)) return; files.add(file);
  for (const match of read(file).matchAll(/(?:^|;)\s*import(?:[^;]*?from)?["'`]([^"'`]+\.js)["'`]/g)) collect(resolve(file, match[1]), files);
}
const next = new Set(); collect(bootstrap, next); collect(entry, next); collect(app, next);
const chunks = [...next].map(file => ({ file, gzipBytes: gzipSync(readFileSync(path.join(folder, file))).length }));
const gzipBytes = chunks.reduce((sum, chunk) => sum + chunk.gzipBytes, 0);
assert(gzipBytes <= 60000, 'CPU workshop exceeds its 60 kB gzip JS budget');
assert(![...next].some(file => /WaterWorkshop|fluidRenderer3d/.test(file)), 'Water must stay lazy');
const legacy = new Set();
const roots = readdirSync(path.join(folder, 'assets')).filter(file => /^(boot|main|main3d)-.*\.js$/.test(file));
assert.equal(roots.length, 3);
for (const file of roots) collect('assets/' + file, legacy);
assert(![...legacy].some(file => /\/(?:App|entry|WaterWorkshop)-/.test(file)), 'Historical runtime imports a next UI entry');
const result = { passed: true, budget: { scope: 'bootstrap + next loader + CPU app and static imports', gzipBytes, chunks },
  legacyStaticChunks: [...legacy], legacyImportsNextUi: false };
mkdirSync('output/refonte-w1/water-preview', { recursive: true });
writeFileSync('output/refonte-w1/water-preview/build-isolation.json', JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
