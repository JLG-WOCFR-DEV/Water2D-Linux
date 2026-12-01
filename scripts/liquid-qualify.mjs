#!/usr/bin/env node
// Full, sequential correctness campaign. A failed physical criterion is saved and does not hide later cases.
// Usage: node scripts/liquid-qualify.mjs --base http://127.0.0.1:4198 --counts 32768 --out output/p15/low
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const args = process.argv.slice(2),
  option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const base = option('--base', 'http://127.0.0.1:4198'),
  count = Number(option('--counts', '32768'));
const out = option('--out', 'output/p15/low');
const radii = option('--radii', '0.03,0.015');
const cases = option(
  '--cases',
  'suite,slosh,compaction,p2g-equivalence,shapes,planet,bucket,faraday,dye,rayleigh,eureka,honey,vinaigrette,rewind,drop,fountain,resonance-bac,fontaines-croisees,satellite,solitary,wavemaker,jets,challenges',
).split(',');
mkdirSync(out, { recursive: true });
const runs = [];
for (const scenario of cases) {
  const query =
    `counts=${count}&bodyCount=${count}&rest=10&densities=300,600,900,2700&radii=${radii}` +
    (scenario === 'suite' ? '' : `&scenario=${scenario}`) +
    (scenario === 'compaction' ? '&kick=0.9' : '');
  const output = path.join(out, `${scenario}.json`),
    start = Date.now();
  let job;
  do {
    job = spawnSync(process.execPath, ['scripts/liquid-spike.mjs', '--base', base, query, '1500', output], {
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
    });
    if (job.status === 3) {
      console.log(`${scenario}: ${job.stderr.trim()}; retry in 30 seconds`);
      await new Promise((resolve) => setTimeout(resolve, 30_000));
    }
  } while (job.status === 3 && Date.now() - start < 3 * 60 * 60_000);
  let result;
  try {
    result = JSON.parse(readFileSync(output, 'utf8'));
  } catch {
    /* failed before writing */
  }
  const row = {
    scenario,
    query,
    output,
    exitCode: job.status,
    status: result?.result?.status ?? 'missing',
    seconds: (Date.now() - start) / 1000,
    stdout: job.stdout,
    stderr: job.stderr,
  };
  runs.push(row);
  console.log(JSON.stringify(row));
  writeFileSync(path.join(out, 'campaign.json'), JSON.stringify({ count, base, runs }, null, 2) + '\n');
}
process.exitCode = runs.every((row) => row.exitCode === 0) ? 0 : 1;
