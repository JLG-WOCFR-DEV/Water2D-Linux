#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { reportPerformanceBudget } from './next-performance-budget-core.mjs';

const args = process.argv.slice(2);
function option(name) {
  const index = args.indexOf(name);
  if (index < 0 || !args[index + 1] || args[index + 1].startsWith('--')) {
    throw new Error(`Missing ${name} value`);
  }
  return args[index + 1];
}

try {
  if (args.includes('--help')) {
    process.stdout.write(
      'Usage: node scripts/next-performance-budget.mjs --profile profile.json --budgets budgets.json [--output report.json] [--gate]\n',
    );
    process.exit(0);
  }
  const profile = JSON.parse(await readFile(option('--profile'), 'utf8'));
  const budgets = JSON.parse(await readFile(option('--budgets'), 'utf8'));
  const report = reportPerformanceBudget(profile, budgets, { gate: args.includes('--gate') });
  const json = `${JSON.stringify(report, null, 2)}\n`;
  if (args.includes('--output')) await writeFile(option('--output'), json);
  process.stdout.write(json);
  if (report.passed === false) process.exitCode = 1;
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
}
