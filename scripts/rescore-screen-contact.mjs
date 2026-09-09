#!/usr/bin/env node
// Offline replay of preserved water inputs + candidate images, no GPU/browser.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildScreenContactOracle, compareScreenContactOracle } from './screenContactOracle.mjs';

const directory = resolve(process.argv[2]);
const python = process.argv[3] || 'python3';
const files = readdirSync(directory)
  .filter((file) => /-screen-frame\d+\.json$/.test(file))
  .sort();
if (!files.length) throw new Error('no preserved screen oracle inputs');
const results = [];
for (const file of files) {
  const { input, compared: previous } = JSON.parse(readFileSync(resolve(directory, file), 'utf8'));
  const frame = Number(file.match(/-screen-frame(\d+)\.json$/)[1]);
  const png = file.replace(
    /-screen-frame\d+\.json$/,
    frame === 0 ? '.png' : `-frame${String(frame).padStart(3, '0')}.png`,
  );
  const pixels = execFileSync(
    python,
    [
      '-c',
      'from PIL import Image; import sys; im=Image.open(sys.argv[1]).convert("RGBA"); assert im.size==(int(sys.argv[2]),int(sys.argv[3])); sys.stdout.buffer.write(im.tobytes())',
      resolve(directory, png),
      String(input.width),
      String(input.height),
    ],
    { maxBuffer: 32 * 1024 * 1024 },
  );
  const oracle = await buildScreenContactOracle(input);
  const current = compareScreenContactOracle(oracle, pixels, input.width, input.height);
  results.push({
    file,
    version: oracle.version,
    passed: current.passed,
    visibleCoverage: current.visibleCoverage,
    precision: current.precision,
    unresolvedLength: current.unresolvedLength,
    delta: {
      visibleCoverage: current.visibleCoverage - previous.visibleCoverage,
      precision: current.precision - previous.precision,
      unresolvedLength: current.unresolvedLength - previous.unresolvedLength,
    },
  });
  if (!current.passed) console.error(file, current.reasons);
}
const report = {
  directory,
  generatedAt: new Date().toISOString(),
  count: results.length,
  passed: results.filter((r) => r.passed).length,
  results,
};
writeFileSync(resolve(directory, 'rescore-v1.1.json'), JSON.stringify(report, null, 2));
console.log(
  JSON.stringify({
    count: report.count,
    passed: report.passed,
    changed: results.filter((r) => Object.values(r.delta).some((n) => n !== 0)).length,
  }),
);
process.exitCode = report.passed === report.count ? 0 : 1;
