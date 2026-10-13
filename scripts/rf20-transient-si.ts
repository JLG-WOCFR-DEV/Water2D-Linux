import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { RF20_MANIFEST } from '../src/next/rf20/manifest';
import { runRf20LegacyTransient2d, type Rf20TransientScene } from '../src/next/rf20/legacyTransient2d';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--scene' || args[2] !== '--output'
  || !['dam-break', 'droplet-impact'].includes(args[1])) {
  throw Error('Usage: vite-node scripts/rf20-transient-si.ts --scene dam-break|droplet-impact --output path');
}
const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');
const result = runRf20LegacyTransient2d({ scene: args[1] as Rf20TransientScene,
  seed: 0x20_2026, steps: 1200 });
const sources = ['../src/sim.ts', '../src/next/dev/particleSurface2d.ts',
  '../src/next/rf20/manifest.ts', '../src/next/rf20/legacyRest2d.ts',
  '../src/next/rf20/legacyTransient2d.ts', './rf20-transient-si.ts'].map(path => ({
  path: path.replace(/^\.\.\//, '').replace(/^\.\//, 'scripts/'),
  sha256: sha256(readFileSync(new URL(path, import.meta.url))),
}));
const output = { ...result, provenance: {
  runtime: { node: process.version, platform: process.platform, architecture: process.arch },
  manifestSha256: sha256(JSON.stringify(RF20_MANIFEST)),
  fixtureSha256: sha256(JSON.stringify(result.fixture)), sources,
} };
writeFileSync(args[3], `${JSON.stringify(output, null, 2)}\n`, { flag: 'wx' });
