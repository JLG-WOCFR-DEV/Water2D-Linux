// P18: complete, resumable correctness references. Cost fields are incidental and never qualified here.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const mode = process.argv[2],
  root = 'output/p18',
  base = 'http://127.0.0.1:4199';
const cases = [
  'suite',
  'slosh',
  'compaction',
  'p2g-equivalence',
  'shapes',
  'planet',
  'bucket',
  'faraday',
  'dye',
  'rayleigh',
  'eureka',
  'honey',
  'vinaigrette',
  'rewind',
  'drop',
  'fountain',
  'resonance-bac',
  'fontaines-croisees',
  'satellite',
  'vague-solitaire',
  'rupture-barrage',
  'courant-densite',
  'feuilles-the',
  'marees',
];
const clean = (value) =>
  Array.isArray(value)
    ? value.map(clean)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .filter(([k]) => !['msPerQuantum', 'agitatedMsPerQuantum', 'costRuns'].includes(k))
            .map(([k, v]) => [k, clean(v)]),
        )
      : value;
const complete = (r) =>
  ['done', 'fail'].includes(r.result?.status) &&
  !r.result?.error &&
  !r.errors?.length &&
  !r.result?.errors?.length;
if (mode === 'compare') {
  const rows = cases.map((name) => {
    const read = (dir) => clean(JSON.parse(readFileSync(`${root}/${dir}/${name}.json`, 'utf8')));
    const a = read('before'),
      b = read('after'),
      hash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
    return {
      name,
      before: hash(a),
      after: hash(b),
      equal: JSON.stringify(a) === JSON.stringify(b),
      complete: complete(a) && complete(b),
      errors: [a.errors, b.errors, a.result.errors, b.result.errors],
    };
  });
  writeFileSync(`${root}/comparison.json`, JSON.stringify(rows, null, 2));
  console.log(rows);
  process.exitCode = rows.every((r) => r.equal && r.complete) ? 0 : 1;
} else {
  if (!['before', 'after'].includes(mode)) throw new Error('before|after|compare required');
  mkdirSync(`${root}/${mode}`, { recursive: true });
  for (const name of cases) {
    const out = `${root}/${mode}/${name}.json`;
    if (existsSync(out) && complete(JSON.parse(readFileSync(out, 'utf8')))) continue;
    if (existsSync(out)) renameSync(out, `${root}/${mode}/${name}-rejected-${Date.now()}.json`);
    const query =
      name === 'suite'
        ? 'counts=65536&rest=10&densities=300,600,900,2700&radii=0.03,0.015'
        : `scenario=${name}&counts=65536${name === 'compaction' ? '&kick=0.9' : ''}`;
    for (;;) {
      const r = spawnSync(
        process.execPath,
        [
          'scripts/liquid-spike.mjs',
          '--base',
          mode === 'before' ? `${base}/${root}/reference-source` : base,
          '--suite',
          query,
          '1500',
          out,
        ],
        { stdio: 'inherit' },
      );
      if (r.status === 3) {
        await new Promise((resolve) => setTimeout(resolve, 30000));
        continue;
      }
      if (r.status !== 0 && !existsSync(out)) throw new Error(`${name}: ${r.status}`);
      break;
    }
  }
}
