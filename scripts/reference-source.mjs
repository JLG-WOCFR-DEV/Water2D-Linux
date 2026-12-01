#!/usr/bin/env node
// Extracts `git archive <revision> src` into <dir>/reference-source/, where the paired solver checks of apicCheck
// (`fixed-equivalence`, `fixed-cost`, `forces-equivalence`) load the old ApicSim3d next to the current one through
// Vite. `output/` is not versioned: recreate the archive before such a check instead of copying another worktree.
// Usage: node scripts/reference-source.mjs <revision> <dir under output/>   e.g. 367012d output/p18
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [revision, dir] = process.argv.slice(2);
if (!revision || !dir || !path.normalize(dir).startsWith(`output${path.sep}`)) {
  console.error('Usage: node scripts/reference-source.mjs <revision> output/<dir>');
  process.exit(2);
}
const commit = execFileSync('git', ['rev-parse', '--verify', `${revision}^{commit}`], {
  encoding: 'utf8',
}).trim();
const target = path.join(dir, 'reference-source');
if (existsSync(target)) rmSync(target, { recursive: true });
mkdirSync(target, { recursive: true });
const archive = execFileSync('git', ['archive', '--format=tar', commit, 'src'], { maxBuffer: 1 << 30 });
execFileSync('tar', ['-x', '-C', target], { input: archive });
writeFileSync(path.join(target, 'REVISION'), `${commit}\n`);
console.log(
  JSON.stringify({
    revision: commit,
    referenceModule: `/${target.split(path.sep).join('/')}/src/next/liquid/apic/ApicSim3d.ts`,
  }),
);
