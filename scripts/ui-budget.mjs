import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname } from 'node:path';

const manifest = JSON.parse(readFileSync('dist/.vite/manifest.json', 'utf8'));
const visited = new Set();
function visit(key) {
  if (visited.has(key)) return;
  const item = manifest[key]; if (!item) throw new Error(`Missing manifest entry: ${key}`);
  visited.add(key); for (const dependency of item.imports ?? []) visit(dependency);
}
// Bootstrap and next's static closure. Legacy dynamic imports are never requested by this route.
visit('index.html'); visit('src/next/entry.ts');
const files = [...new Set([...visited].map(key => manifest[key].file))].filter(file => file.endsWith('.js'));
const chunks = files.map(file => { const bytes = readFileSync(`dist/${file}`); return { file, bytes: bytes.length, gzipBytes: gzipSync(bytes).length }; });
const gzipBytes = chunks.reduce((sum, chunk) => sum + chunk.gzipBytes, 0);
if (Object.values(manifest).some(item => item.src === 'src/next/dev/uiAudit.ts')) throw new Error('Dev audit leaked into production');
const report = { scope: 'bootstrap + static next shell imports; JS only', maxGzipBytes: 60000, gzipBytes, chunks, pass: gzipBytes <= 60000 };
const outIndex = process.argv.indexOf('--out');
const output = outIndex < 0 ? 'output/refonte-w1/rf40/budget.json' : process.argv[outIndex + 1];
if (!output || output.startsWith('--')) throw new Error('Expected a file after --out');
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report)); if (!report.pass) process.exitCode = 1;
