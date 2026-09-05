#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { evaluateJacobiPingPongCandidate } from './jacobiPingPongCore.mjs';

const [, , baselineCrossPath, candidateCrossPath, baselineLongrunPath, candidateLongrunPath, outputPath] = process.argv;
if (!baselineCrossPath || !candidateCrossPath || !baselineLongrunPath || !candidateLongrunPath || !outputPath) {
  console.error('usage: npm run bench:jacobi -- <cross-legacy.json> <cross-pingpong.json> <longrun-legacy.json> <longrun-pingpong.json> <output.json>');
  process.exitCode = 2;
} else {
  const paths = [baselineCrossPath, candidateCrossPath, baselineLongrunPath, candidateLongrunPath]
    .map(path => resolve(path));
  const reports = await Promise.all(paths.map(async path => JSON.parse(await readFile(path, 'utf8'))));
  const evaluation = evaluateJacobiPingPongCandidate({
    baselineCross: reports[0],
    candidateCross: reports[1],
    baselineLongrun: reports[2],
    candidateLongrun: reports[3],
  });
  const output = {
    ...evaluation,
    generatedAt: new Date().toISOString(),
    sources: {
      baselineCross: paths[0],
      candidateCross: paths[1],
      baselineLongrun: paths[2],
      candidateLongrun: paths[3],
    },
  };
  await writeFile(resolve(outputPath), `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ output: resolve(outputPath), decision: output.decision, gates: output.gates }, null, 2));
  if (!output.decision.passed) process.exitCode = 1;
}
