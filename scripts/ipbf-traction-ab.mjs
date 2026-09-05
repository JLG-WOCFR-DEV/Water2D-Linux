#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { evaluateIpbfTractionCandidate } from './ipbfTractionCore.mjs';

const [, , pbfPath, clampedPath, interiorPath, outputPath] = process.argv;
if (!pbfPath || !clampedPath || !interiorPath || !outputPath) {
  console.error('usage: npm run bench:traction -- <pbf.json> <ipbf-clamped.json> <ipbf-interior.json> <output.json>');
  process.exitCode = 2;
} else {
  const paths = [pbfPath, clampedPath, interiorPath].map(path => resolve(path));
  const reports = await Promise.all(paths.map(async path => JSON.parse(await readFile(path, 'utf8'))));
  const evaluation = evaluateIpbfTractionCandidate({
    pbfReport: reports[0],
    clampedReport: reports[1],
    interiorReport: reports[2],
  });
  const output = {
    ...evaluation,
    generatedAt: new Date().toISOString(),
    sources: { pbf: paths[0], clamped: paths[1], interior: paths[2] },
  };
  await writeFile(resolve(outputPath), `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ output: resolve(outputPath), decision: output.decision, gates: output.gates }, null, 2));
  if (!output.decision.passed) process.exitCode = 1;
}
