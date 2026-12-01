#!/usr/bin/env node
// Sequential correctness only. Each scene/mode releases the shared GPU lock for the other worktree.
// node scripts/challenge-campaign.mjs --modes rest,natural,minimal,full --counts 65536 --out output/p16b/default
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { scoreRun } from './challenge-report.mjs';

const args = process.argv.slice(2),
  option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const base = option('--base', 'http://127.0.0.1:4197'),
  counts = Number(option('--counts', '65536'));
const out = option('--out', 'output/p16b/default'),
  modes = option('--modes', 'rest,natural,minimal,full').split(',');
const catalog = JSON.parse(readFileSync('src/next/content/challenges.json', 'utf8'));
const lightEligible = args.includes('--light-eligible'),
  runs = [];
let lastBusy = '';
const quality = readFileSync('src/next/play/quality.ts', 'utf8').split('new Set([')[1].split(']);')[0];
const fullOnly = new Set([...quality.matchAll(/'([^']+)'/g)].map((match) => match[1]));
const scenes = option('--scenes', [...new Set(catalog.challenges.map((c) => c.scene))].join(','))
  .split(',')
  .filter((id) => !lightEligible || !fullOnly.has(id));
mkdirSync(out, { recursive: true });
for (const scene of scenes)
  for (const mode of modes) {
    const query = `scenario=challenges&counts=${counts}&scene=${scene}&challengeMode=${mode}${lightEligible ? '&lightEligible=1' : ''}`;
    const output = path.join(out, `${scene}-${mode}.json`);
    // Reuse only complete, compatible measurements. Choose a new --out after changing a gesture protocol.
    if (args.includes('--resume') && existsSync(output)) {
      try {
        const raw = JSON.parse(readFileSync(output, 'utf8'));
        const results = catalog.challenges
          .filter((c) => c.scene === scene)
          .map((c) => ({ id: c.id, ...scoreRun(c, raw, { counts, mode }) }));
        const row = { scene, mode, output, resumed: true, results };
        runs.push(row);
        console.log(JSON.stringify(row));
        continue;
      } catch {
        /* Changed objective, incomplete result or GPU error: measure again. */
      }
    }
    let job;
    do {
      job = spawnSync(process.execPath, ['scripts/liquid-spike.mjs', '--base', base, query, '1500', output], {
        encoding: 'utf8',
        maxBuffer: 1024 * 1024,
      });
      if (job.status === 3) {
        if (job.stderr !== lastBusy)
          console.log(`${scene}/${mode}: ${job.stderr.trim()}; retry in 2 seconds`);
        lastBusy = job.stderr;
        await new Promise((resolve) => setTimeout(resolve, 2_000));
      }
    } while (job.status === 3);
    let result;
    try {
      result = JSON.parse(readFileSync(output, 'utf8'));
    } catch {
      /* Preserve a missing browser result as failure. */
    }
    const row = {
      scene,
      mode,
      query,
      output,
      exitCode: job.status,
      status: result?.result?.status ?? 'missing',
      results: result?.result?.challenges?.results.map(({ id, best, stars, passed }) => ({
        id,
        best,
        stars,
        passed,
      })),
      stderr: job.stderr,
    };
    runs.push(row);
    console.log(JSON.stringify(row));
    writeFileSync(path.join(out, 'campaign.json'), JSON.stringify({ counts, base, runs }, null, 2) + '\n');
  }
writeFileSync(path.join(out, 'campaign.json'), JSON.stringify({ counts, base, runs }, null, 2) + '\n');
process.exitCode = runs.every((row) =>
  row.resumed ? row.results.every((result) => result.passed) : row.exitCode === 0,
)
  ? 0
  : 1;
