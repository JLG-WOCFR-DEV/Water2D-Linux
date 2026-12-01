#!/usr/bin/env node
// O2 cadence budget. Runs liquid-pace.mjs (which takes the shared GPU lock) once per case, each after the GPU idle gate,
// and writes one table. Two modes:
//   scenes  : every experience at 65 k, DPR 1 and 2, product conditions (dynamic render scale), stirred.
//   effects : reference scenes at DPR 2 and a fixed render scale of 1/DPR; each renderer switch off in turn, the
//             difference of median frame length is the switch's cost. A frame that fits the display interval hides
//             costs below the vsync slack (8 November: every switch under 0.3 ms, see journal/O2.md).
// --compare <table.json> fails (exit 1) when a scene loses more than --tolerance (default 0.05) of its frame rate.
//   node scripts/pace-table.mjs --mode scenes [--routes a,b] [--dpr 1,2] [--seconds 10] [--query frame=0] [--out output/o2/scenes.json]
//   node scripts/pace-table.mjs --mode effects [--routes vagues,fontaine-colladon] [--out output/o2/effects.json]
//   node scripts/pace-table.mjs --compare docs/refonte-2026-10/journal/O2/scenes.json --table output/o2/scenes.json
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2),
  option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const mode = option('--mode', 'scenes'),
  seconds = option('--seconds', '10'),
  tolerance = Number(option('--tolerance', '0.05'));
const experiences = JSON.parse(
  readFileSync(new URL('../src/next/content/experiences.json', import.meta.url), 'utf8'),
);
const allRoutes = (experiences.experiences ?? experiences).map((item) => item.id);
/** Renderer switches of runtime.ts, each with the query that turns it off. */
const EFFECTS = {
  ripples: 'ripples=0',
  caustics: 'caustics=0',
  jets: 'jets=0',
  foam: 'foam=0',
  cloud: 'cloud=0',
  splashes: 'splashes=0',
};

function pace(route, dpr, query, out) {
  const log = `${out}.idle.jsonl`;
  execFileSync(
    'node',
    [
      'scripts/liquid-pace.mjs',
      '--route',
      route,
      '--tiers',
      'default',
      '--dpr',
      String(dpr),
      '--seconds',
      seconds,
      '--gpu-idle',
      log,
      '--out',
      out,
      ...(query ? ['--query', query] : []),
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  const result = JSON.parse(readFileSync(out, 'utf8')).results[0];
  if (result.error || result.errors?.length)
    throw new Error(`${route} DPR ${dpr} ${query}: ${result.error ?? result.errors.join('; ')}`);
  return {
    fps: result.fps,
    frameMsP50: result.frameMsP50,
    frameMsP95: result.frameMsP95,
    realTimeRatio: result.realTimeRatio,
    renderScale: result.renderScale?.mean ?? null,
  };
}

function compare(baselinePath, tablePath) {
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8')),
    table = JSON.parse(readFileSync(tablePath, 'utf8'));
  const failures = [];
  for (const row of table.rows) {
    const before = baseline.rows.find((item) => item.route === row.route && item.dpr === row.dpr);
    if (!before) continue;
    const loss = 1 - row.fps / before.fps;
    if (loss > tolerance)
      failures.push(
        `${row.route} DPR ${row.dpr}: ${before.fps.toFixed(1)} → ${row.fps.toFixed(1)} i/s (−${(loss * 100).toFixed(1)} %)`,
      );
  }
  for (const failure of failures) console.error(failure);
  console.log(
    failures.length
      ? `${failures.length} régression(s) au-delà de ${tolerance * 100} %`
      : `aucune régression au-delà de ${tolerance * 100} %`,
  );
  return failures.length ? 1 : 0;
}

if (args.includes('--compare'))
  process.exit(compare(option('--compare', null), option('--table', 'output/o2/scenes.json')));

const out = path.resolve(option('--out', `output/o2/${mode}.json`)),
  work = path.join(path.dirname(out), `${path.basename(out, '.json')}-runs`);
mkdirSync(work, { recursive: true });
const table = {
  mode,
  startedAt: new Date().toISOString(),
  commit: execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(),
  trackedChanges: execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {
    encoding: 'utf8',
  }).trim(),
  seconds: Number(seconds),
  rows: [],
  failures: [],
};
const save = () => writeFileSync(out, `${JSON.stringify(table, null, 2)}\n`);
if (mode === 'scenes') {
  const routes = option('--routes', null)?.split(',') ?? allRoutes,
    dprs = option('--dpr', '1,2').split(',').map(Number);
  for (const route of routes)
    for (const dpr of dprs) {
      try {
        table.rows.push({
          route,
          dpr,
          ...pace(route, dpr, option('--query', null), path.join(work, `${route}-dpr${dpr}.json`)),
        });
      } catch (error) {
        table.failures.push(error.message);
      }
      console.log(JSON.stringify(table.rows.at(-1)));
      save();
    }
} else if (mode === 'effects') {
  const routes = option('--routes', 'vagues,fontaine-colladon,piscine,canard').split(','),
    fixed = 'renderScale=0.5&dynamicScale=0';
  for (const route of routes) {
    try {
      const base = pace(route, 2, fixed, path.join(work, `${route}-base.json`)),
        row = { route, dpr: 2, baseMs: base.frameMsP50, base, effects: {} };
      for (const [effect, query] of Object.entries(EFFECTS)) {
        const off = pace(route, 2, `${fixed}&${query}`, path.join(work, `${route}-${effect}-off.json`));
        row.effects[effect] = {
          offMs: off.frameMsP50,
          costMs: Math.round((base.frameMsP50 - off.frameMsP50) * 100) / 100,
        };
      }
      table.rows.push(row);
    } catch (error) {
      table.failures.push(error.message);
    }
    console.log(JSON.stringify(table.rows.at(-1)));
    save();
  }
} else throw new Error(`Unknown mode ${mode}`);
table.finishedAt = new Date().toISOString();
save();
