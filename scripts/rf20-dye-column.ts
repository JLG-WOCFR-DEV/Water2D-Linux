import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { runRf20DyeColumnProbe } from './rf20-dye-column-core';

const args = process.argv.slice(2);
if ((args.length !== 2 && args.length !== 4) || args[0] !== '--output'
  || (args.length === 4 && (args[2] !== '--diffusion' || args[3] !== '0'))) {
  throw Error('Usage: vite-node scripts/rf20-dye-column.ts --output path [--diffusion 0]');
}
const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');
const result = await runRf20DyeColumnProbe({ seed: 0x20_2026, initialParticles: 256,
  steps: 7200, diffusionPerSecond: args.length === 4 ? 0 : 20 });
const sources = ['../src/sim.ts', '../src/fluidMaterial.ts', '../src/inkDiffusion2d.ts',
  './rf20-dye-column-core.ts', './rf20-dye-column.ts'].map(path => ({
  path: path.replace(/^\.\.\//, '').replace(/^\.\//, 'scripts/'),
  sha256: sha256(readFileSync(new URL(path, import.meta.url))),
}));
const output = { ...result, provenance: {
  runtime: { node: process.version, platform: process.platform, architecture: process.arch },
  fixtureSha256: sha256(JSON.stringify(result.fixture)), sources,
} };
writeFileSync(args[1], `${JSON.stringify(output, null, 2)}\n`, { flag: 'wx' });
