import { cpuOracleReport } from './cpu-oracle.mjs';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const report = cpuOracleReport();
const hashes = {};
for (const file of ['oracle.mjs', 'oracle-cases.mjs', 'cpu-oracle.mjs', 'run-cpu-oracle.mjs']) {
  hashes[file] = createHash('sha256').update(await readFile(new URL(file, import.meta.url))).digest('hex');
}
const result = { ...report, sourceHashes: hashes, generatedAt: new Date().toISOString() };
await writeFile(new URL('cpu-oracle-results.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ ok: result.ok, caseCount: result.cases.length,
  failed: result.cases.filter(test => !test.passed).map(test => test.name), scope: result.scope }));
process.exitCode = result.ok ? 0 : 1;
