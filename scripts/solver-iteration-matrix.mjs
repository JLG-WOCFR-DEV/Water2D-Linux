#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createSolverIterationMatrix } from './solverIterationMatrixCore.mjs';

const KEYS = Object.freeze([
  'cross-2', 'cross-3', 'cross-4',
  'longrun-2', 'longrun-3', 'longrun-4',
  'traction-pbf-2', 'traction-pbf-3', 'traction-pbf-4',
  'traction-clamped-2', 'traction-clamped-3', 'traction-clamped-4',
  'scale-2', 'scale-3', 'scale-4',
]);

function usage() {
  return `Usage: npm run bench:solver-iterations -- [15 evidence flags] --output FILE

Flags requis: ${KEYS.map(key => `--${key} FILE`).join(', ')}
Le rapport compare les budgets fixes 2/3/4 et garde 3 par défaut si les candidats
échouent un gate densité, traction, répétabilité ou 100 k.`;
}

function parseArgs(argv) {
  const options = { files: {}, output: null, help: false };
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    if (flag === '--help' || flag === '-h') options.help = true;
    else if (flag === '--output') options.output = argv[++index];
    else if (flag.startsWith('--') && KEYS.includes(flag.slice(2))) options.files[flag.slice(2)] = argv[++index];
    else throw new Error(`option inconnue: ${flag}`);
  }
  if (!options.help) {
    const missing = KEYS.filter(key => !options.files[key]);
    if (missing.length > 0) throw new Error(`preuves manquantes: ${missing.join(', ')}`);
    if (!options.output) throw new Error('--output est requis');
  }
  return options;
}

try {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(usage());
  } else {
    const sources = Object.fromEntries(KEYS.map(key => [key, resolve(options.files[key])]));
    const reports = Object.fromEntries(await Promise.all(Object.entries(sources).map(async ([key, path]) => [
      key, JSON.parse(await readFile(path, 'utf8')),
    ])));
    const evidence = Object.fromEntries([2, 3, 4].map(budget => [budget, {
      cross: reports[`cross-${budget}`],
      longrun: reports[`longrun-${budget}`],
      tractionPbf: reports[`traction-pbf-${budget}`],
      tractionClamped: reports[`traction-clamped-${budget}`],
      scale: reports[`scale-${budget}`],
    }]));
    const output = createSolverIterationMatrix({ evidence, sources });
    const outputPath = resolve(options.output);
    await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
    console.log(JSON.stringify({ output: outputPath, decision: output.decision, candidates: output.candidates }, null, 2));
    if (!output.decision.passed) process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  console.error(usage());
  process.exitCode = 2;
}
