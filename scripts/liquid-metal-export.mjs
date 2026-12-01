#!/usr/bin/env node
// Run through Portly. Exports one schema per call: xctrace omits later schemas when a query selects several tables.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const [input, directory] = process.argv.slice(2);
if (!input?.endsWith('.trace') || !directory)
  throw new Error('Usage: liquid-metal-export.mjs INPUT.trace OUTPUT_DIRECTORY');
mkdirSync(directory, { recursive: true });
for (const schema of [
  'metal-gpu-intervals',
  'metal-application-encoders-list',
  'metal-application-intervals',
  'metal-application-command-buffer-submissions',
  'metal-application-event-interval',
  'metal-object-label',
  'metal-gpu-execution-points',
  'metal-command-buffer-completed',
  'metal-gpu-submission-to-command-buffer-id',
  'time-profile',
  'time-sample',
]) {
  console.log(`Exporting ${schema}`);
  execFileSync(
    'xcrun',
    [
      'xctrace',
      'export',
      '--input',
      path.resolve(input),
      '--xpath',
      `/trace-toc/run[@number="1"]/data/table[@schema="${schema}"]`,
      '--output',
      path.resolve(directory, `${schema}.xml`),
    ],
    { stdio: 'inherit' },
  );
}
