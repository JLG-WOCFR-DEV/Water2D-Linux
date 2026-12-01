#!/usr/bin/env node
// Re-score measured samples against the final catalogue. Never reuse a result from a different objective or tier.
// node scripts/challenge-report.mjs --default output/p16b/baseline,output/p16b/calibration --low output/p16b/light --out output/p16b/report.json
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

export function scoreRun(goal, raw, { counts, mode }) {
  const query = new URLSearchParams(raw.query),
    run = raw.result?.challenges?.results?.find((row) => row.id === goal.id);
  if (
    !['done', 'fail'].includes(raw.result?.status) ||
    raw.errors?.length ||
    raw.result?.errors?.length ||
    !run ||
    Number(query.get('counts')) !== counts ||
    query.get('challengeMode') !== mode ||
    run.mode !== mode ||
    run.scene !== goal.scene ||
    JSON.stringify(run.objective) !== JSON.stringify(goal.objective)
  )
    throw new Error(`${goal.id}/${mode}: incompatible measurement`);
  const samples = run.samples,
    ticks = run.protocol.ticks;
  if (
    !Number.isInteger(ticks) ||
    ticks <= 0 ||
    (mode !== 'full' && ticks < 2400) ||
    run.sampleIntervalSeconds !== 0.05 ||
    samples?.length !== ticks / 6 + 1 ||
    samples.some((s, i) => s.tick !== i * 6 || (s.value !== null && !Number.isFinite(s.value)))
  ) {
    throw new Error(`${goal.id}/${mode}: incomplete timeline`);
  }
  let best = { tick: 0, value: null };
  for (const sample of samples)
    if (
      sample.value !== null &&
      (best.value === null ||
        (goal.comparison === 'at-least' ? sample.value > best.value : sample.value < best.value))
    )
      best = sample;
  const stars = (value) =>
    value === null
      ? 0
      : goal.objective.kind === 'body-in-region'
        ? value >= 1
          ? 3
          : 0
        : goal.stars.filter((t) => (goal.comparison === 'at-least' ? value >= t : value <= t)).length;
  const reachedAtTick = goal.stars.map((_, i) => samples.find((s) => stars(s.value) > i)?.tick ?? null);
  const earned = stars(best.value);
  return {
    best,
    stars: earned,
    reachedAtTick,
    passed: mode === 'full' ? earned === 3 : mode === 'minimal' ? earned <= 1 : earned === 0,
    thresholdsRescored: JSON.stringify(goal.stars) !== JSON.stringify(run.thresholds),
    measuredThresholds: run.thresholds,
    protocol: run.protocol,
  };
}

function findRun(roots, goal, counts, mode) {
  const rejected = [];
  for (const root of [...roots].reverse()) {
    const file = path.join(root, `${goal.scene}-${mode}.json`);
    if (!existsSync(file)) continue;
    try {
      return { ...scoreRun(goal, JSON.parse(readFileSync(file, 'utf8')), { counts, mode }), source: file };
    } catch (error) {
      rejected.push(error.message);
    }
  }
  throw new Error(`${goal.id}/${counts}/${mode}: no compatible result (${rejected.join('; ')})`);
}

export function report(catalog, roots, lightRoots, lightScenes) {
  const rows = catalog.challenges.map((goal) => ({
    id: goal.id,
    scene: goal.scene,
    title: goal.title.fr,
    objective: goal.objective,
    thresholds: goal.stars,
    default: Object.fromEntries(
      ['rest', 'natural', 'minimal', 'full'].map((mode) => [mode, findRun(roots, goal, 65536, mode)]),
    ),
    ...(lightScenes.has(goal.scene)
      ? {
          low: Object.fromEntries(
            ['rest', 'natural', 'minimal', 'full'].map((mode) => [
              mode,
              findRun(lightRoots, goal, 32768, mode),
            ]),
          ),
        }
      : {}),
  }));
  return {
    passed: rows.every((row) =>
      [...Object.values(row.default), ...Object.values(row.low ?? {})].every((run) => run.passed),
    ),
    rows,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2),
    option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const catalog = JSON.parse(readFileSync('src/next/content/challenges.json', 'utf8'));
  // A content tranche can be qualified on its own without inventing results for the rest of the catalogue.
  const selectionArgument = option('--scenes', null);
  if (args.includes('--scenes') && !selectionArgument)
    throw new Error('--scenes requires a comma-separated scene list');
  const selection = selectionArgument?.split(',');
  if (selection) {
    const known = new Set(catalog.challenges.map((goal) => goal.scene));
    if (new Set(selection).size !== selection.length || selection.some((scene) => !known.has(scene)))
      throw new Error('Unknown or repeated challenge scene');
    catalog.challenges = catalog.challenges.filter((goal) => selection.includes(goal.scene));
  }
  // Read the actual policy, so an unqualified scene cannot silently disappear from the light campaign.
  const quality = readFileSync('src/next/play/quality.ts', 'utf8').split('new Set([')[1].split(']);')[0];
  const fullOnly = new Set([...quality.matchAll(/'([^']+)'/g)].map((match) => match[1]));
  const lightScenes = new Set(catalog.challenges.map((c) => c.scene).filter((id) => !fullOnly.has(id)));
  const result = report(
    catalog,
    option('--default', 'output/p16b/baseline,output/p16b/calibration').split(','),
    option('--low', 'output/p16b/light').split(','),
    lightScenes,
  );
  writeFileSync(option('--out', 'output/p16b/report.json'), JSON.stringify(result, null, 2) + '\n');
  for (const row of result.rows)
    console.log(
      JSON.stringify({
        id: row.id,
        thresholds: row.thresholds,
        default: Object.fromEntries(
          Object.entries(row.default).map(([mode, run]) => [
            mode,
            { peak: run.best.value, stars: run.stars },
          ]),
        ),
        low:
          row.low &&
          Object.fromEntries(
            Object.entries(row.low).map(([mode, run]) => [mode, { peak: run.best.value, stars: run.stars }]),
          ),
      }),
    );
  process.exitCode = result.passed ? 0 : 1;
}
