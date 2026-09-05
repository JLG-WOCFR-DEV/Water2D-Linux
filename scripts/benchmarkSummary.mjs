#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { createBenchmarkSummary } from './benchmarkCore.mjs';

const [, , input, output, toleranceArg] = process.argv;
if (!input || !output){
  console.error('usage: npm run bench:summary -- <report.json> <summary.json> [tolerancePct]');
  process.exitCode = 2;
} else {
  const report = JSON.parse(await readFile(input, 'utf8'));
  const tolerance = toleranceArg === undefined ? 5 : Number(toleranceArg);
  const summary = createBenchmarkSummary(report, tolerance);
  await writeFile(output, JSON.stringify(summary, null, 2) + '\n', 'utf8');
  console.log(`${summary.totals.runs} runs, ${summary.totals.stableScenes}/${summary.totals.scenes} scènes stables`);
}
