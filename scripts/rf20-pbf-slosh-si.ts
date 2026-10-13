import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { RF20_MANIFEST } from '../src/next/rf20/manifest';
import { runRf20LegacySloshing2d } from '../src/next/rf20/legacySloshing2d';

const args = process.argv.slice(2);
if ((args.length !== 2 && args.length !== 4) || args[0] !== '--output'
  || !args[1] || args[1].startsWith('--')
  || args.length === 4 && (args[2] !== '--iterations' || !['1', '2', '3', '4'].includes(args[3]))) {
  throw Error('Usage: vite-node scripts/rf20-pbf-slosh-si.ts --output path [--iterations 1|2|3|4]');
}
const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');
const result = runRf20LegacySloshing2d({ seed: 0x20_2026, steps: 600, settleSteps: 240,
  iterations: (args[3] ? Number(args[3]) : 3) as 1 | 2 | 3 | 4,
  kicksMetresPerSecond: [0.05, 0.35] });
const sources = ['../src/sim.ts', '../src/next/dev/particleSurface2d.ts',
  '../src/next/rf20/manifest.ts', '../src/next/rf20/legacyRest2d.ts',
  '../src/next/rf20/legacySloshing2d.ts', './rf20-pbf-slosh-si.ts'].map(path => ({
  path: path.replace(/^\.\.\//, '').replace(/^\.\//, 'scripts/'),
  sha256: sha256(readFileSync(new URL(path, import.meta.url))),
}));
const output = { ...result, provenance: {
  runtime: { node: process.version, platform: process.platform, architecture: process.arch },
  manifestSha256: sha256(JSON.stringify(RF20_MANIFEST)), sources,
} };
mkdirSync(dirname(args[1]), { recursive: true });
writeFileSync(args[1], `${JSON.stringify(output, null, 2)}\n`, { flag: 'wx' });
if (output.measurementStatus === 'invalid') throw Error(`Invalid PBF sloshing measurement: ${args[1]}`);
console.log(JSON.stringify({ output: args[1], cases: output.cases.map(item => ({
  kick: item.kickMetresPerSecond, period: item.medianPeriodSeconds,
  theoretical: item.theoreticalLinearPeriodSeconds, crossings: item.periodsSeconds.length,
  areaFresh: item.reconstructedAreaCandidateSquareMetres.fresh,
  areaSettled: item.reconstructedAreaCandidateSquareMetres.settled,
  areaFinal: item.reconstructedAreaCandidateSquareMetres.final,
})) }));
