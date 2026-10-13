import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { runRf20LegacyBodyTransfer2d } from '../src/next/rf20/legacyBodyTransfer2d';

const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--output' || !args[1] || args[1].startsWith('--')) {
  throw Error('Usage: vite-node scripts/rf20-pbf-body-transfer-si.ts --output path');
}
const sources = ['../src/sim.ts', '../src/buoyancy.ts',
  '../src/next/rf20/legacyBodyTransfer2d.ts', './rf20-pbf-body-transfer-si.ts']
  .map(path => ({ path: path.replace(/^\.\.\//, '').replace(/^\.\//, 'scripts/'),
    sha256: createHash('sha256').update(readFileSync(new URL(path, import.meta.url))).digest('hex') }));
const result = { ...runRf20LegacyBodyTransfer2d(), provenance: {
  runtime: { node: process.version, platform: process.platform, architecture: process.arch }, sources,
} };
mkdirSync(dirname(args[1]), { recursive: true });
writeFileSync(args[1], `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx' });
if (result.measurementStatus === 'invalid') throw Error(`Invalid RF-20 body transfer measurement: ${args[1]}`);
console.log(JSON.stringify({ output: args[1], cases: result.cases.map(item => ({
  name: item.name, bodyImpulse: item.bodyImpulseKilogramMetresPerSecond,
  waterImpulse: item.waterImpulseKilogramMetresPerSecond,
  residual: item.internalMomentumResidualKilogramMetresPerSecond,
})) }));
