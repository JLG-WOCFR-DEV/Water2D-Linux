#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createApicSceneSuiteReport } from './apicSceneSuiteCore.mjs';

const args = process.argv.slice(2);
if (args.length !== 5) {
  console.error('Usage: npm run bench:apic-suite -- REST.json DAM.json ROTATION.json IMPACT.json OUTPUT.json');
  process.exitCode = 2;
} else {
  try {
    const outputPath = resolve(args[4]);
    const matrices = await Promise.all(args.slice(0, 4).map(async path => (
      JSON.parse(await readFile(resolve(path), 'utf8'))
    )));
    const report = createApicSceneSuiteReport({ matrices });
    await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({ output: outputPath, coverage: report.coverage, gates: report.gates,
      decision: report.decision }, null, 2));
    if (!report.decision.passed) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.stack || error.message : String(error));
    process.exitCode = 2;
  }
}
