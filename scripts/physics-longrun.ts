#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { createLongrunReport } from './physicsLongrunCore';

const args = process.argv.slice(2);
const option = (name: string, fallback: string): string => {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`valeur manquante pour ${name}`);
  return value;
};

const steps = Number(option('--steps', '10000'));
const particles = Number(option('--particles', '384'));
const seed = Number(option('--seed', '20260831'));
const output = option('--output', 'benchmarks/physics-longrun-2026-08-31.json');
if (!Number.isSafeInteger(steps) || steps < 1 || steps > 100_000) throw new Error('--steps doit être un entier entre 1 et 100000');
if (!Number.isSafeInteger(particles) || particles < 32 || particles > 3200) throw new Error('--particles doit être un entier entre 32 et 3200');
if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffff_ffff) throw new Error('--seed doit être un entier u32');

const report = createLongrunReport({ steps, particles, seed });
await writeFile(output, JSON.stringify(report, null, 2) + '\n', 'utf8');
for (const scene of report.scenes){
  console.log(`${scene.id}: ${scene.ok ? 'OK' : 'ÉCHEC'} — ${scene.steps} pas, ${scene.runtimeMs.toFixed(0)} ms`);
}
console.log(`${report.totals.succeeded}/${report.totals.scenes} scènes, ${report.totals.steps} pas`);
if (report.totals.failed > 0) process.exitCode = 1;
