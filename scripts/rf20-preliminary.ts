import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { runRf20Preliminary } from '../src/next/water/rf20Preliminary';

const args = process.argv.slice(2);
if (args.length > 2 || (args.length === 2 && args[0] !== '--output') || (args.length === 1 && args[0] !== '--help')) {
  throw Error('Usage: vite-node scripts/rf20-preliminary.ts [--output path]');
}
if (args[0] === '--help') {
  process.stdout.write('Usage: vite-node scripts/rf20-preliminary.ts [--output path]\n');
} else {
  const result = runRf20Preliminary();
  const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');
  const sources = ['../src/sim.ts', '../src/pbfConstraint.ts', '../src/flex.ts',
    '../src/next/water/waveBodyCoupling.ts', '../src/next/water/waveBodyCoupling.wgsl',
    '../src/next/water/rf20Preliminary.ts', './rf20-preliminary.ts'].map(path => ({
    path: path.replace(/^\.\.\//, '').replace(/^\.\//, 'scripts/'),
    sha256: sha256(readFileSync(new URL(path, import.meta.url))),
  }));
  const output = { ...result, provenance: {
    runtime: { node: process.version, platform: process.platform, architecture: process.arch },
    fixtureSha256: sha256(JSON.stringify(result.fixture)), sources,
  } };
  const json = `${JSON.stringify(output, null, 2)}\n`;
  if (args[0] === '--output') writeFileSync(args[1], json, { flag: 'wx' });
  else process.stdout.write(json);
}
