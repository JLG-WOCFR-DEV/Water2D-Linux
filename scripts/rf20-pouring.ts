import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { runRf20PouringProbe } from './rf20-pouring-core';

const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--output') {
  throw Error('Usage: vite-node scripts/rf20-pouring.ts --output path');
}
const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');
const result = runRf20PouringProbe();
const sources = ['../src/sim.ts', '../tests/oracles/particleAreaProxy2d.ts',
  './rf20-pouring-core.ts', './rf20-pouring.ts'].map(path => ({
  path: path.replace(/^\.\.\//, '').replace(/^\.\//, 'scripts/'),
  sha256: sha256(readFileSync(new URL(path, import.meta.url))),
}));
const output = { ...result, provenance: {
  runtime: { node: process.version, platform: process.platform, architecture: process.arch },
  fixtureSha256: sha256(JSON.stringify(result.fixture)), sources,
} };
writeFileSync(args[1], `${JSON.stringify(output, null, 2)}\n`, { flag: 'wx' });
