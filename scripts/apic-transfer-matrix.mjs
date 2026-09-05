#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createApicTransferMatrixReport } from './apicTransferMatrixCore.mjs';

const [apicPath, picPath, flipPath, outputPath] = process.argv.slice(2);
if (!apicPath || !picPath || !flipPath || !outputPath) {
  console.error('Usage: npm run bench:apic-matrix -- APIC.json PIC.json FLIP.json OUTPUT.json');
  process.exitCode = 2;
} else {
  try {
    const [apic, pic, flip] = await Promise.all(
      [apicPath, picPath, flipPath].map(async path => JSON.parse(await readFile(resolve(path), 'utf8'))),
    );
    const report = createApicTransferMatrixReport({ reports: { apic, pic, flip } });
    const output = resolve(outputPath);
    await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({ output, gates: report.gates, decision: report.decision }, null, 2));
    if (!report.decision.passed) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.stack || error.message : String(error));
    process.exitCode = 2;
  }
}
