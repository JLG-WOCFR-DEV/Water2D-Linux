#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { qualifyBaselineRuns, RF03_SCENES } from './baselineQualificationCore.mjs';

const usage = 'Usage: node scripts/baseline-qualify.mjs --run1 PATH/run.json --run2 PATH/run.json --output NEW_DIRECTORY';
try {
  const args = process.argv.slice(2), options = {};
  if (args.length === 1 && args[0] === '--help') { console.log(usage); process.exit(0); }
  for (let index = 0; index < args.length; index += 2) {
    if (!['--run1', '--run2', '--output'].includes(args[index]) || options[args[index]]
      || !args[index + 1] || args[index + 1].startsWith('--')) throw Error(usage);
    options[args[index]] = args[index + 1];
  }
  if (Object.keys(options).length !== 3) throw Error(usage);
  const output = path.resolve(options['--output']);
  if (existsSync(output)) throw Error('Output directory already exists; historical evidence will not be overwritten');
  const inputPaths = [options['--run1'], options['--run2']].map(file => realpathSync(file));
  if (inputPaths[0] === inputPaths[1]) throw Error('Two distinct run manifests required');
  const artifacts = [], loadFailures = [];
  const read = file => {
    const bytes = readFileSync(file);
    artifacts.push({ path: file, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length });
    return bytes;
  };
  const runs = inputPaths.map(file => JSON.parse(read(file).toString('utf8')));
  const rawByRun = inputPaths.map((manifest, index) => {
    const directory = path.dirname(manifest), raw = Object.create(null);
    for (const id of RF03_SCENES) {
      for (const name of [`${id}-raw.json`, `${id}.png`, `${id}-ui.png`]) {
        try {
          const file = realpathSync(path.join(directory, name));
          if (path.dirname(file) !== directory) throw Error('Artifact resolves outside run directory');
          const bytes = read(file);
          if (name.endsWith('.json')) raw[id] = JSON.parse(bytes.toString('utf8'));
          else if (bytes.length < 24 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
            || bytes.toString('ascii', 12, 16) !== 'IHDR' || !bytes.readUInt32BE(16) || !bytes.readUInt32BE(20)) throw Error('Invalid PNG header');
        } catch (error) { loadFailures.push(`run-${index + 1}/${name}: ${error.message}`); }
      }
    }
    return raw;
  });
  const report = qualifyBaselineRuns(runs[0], runs[1], rawByRun);
  report.failures.push(...loadFailures);
  if (report.failures.length) report.status = 'fail';
  Object.assign(report, { generatedAt: new Date().toISOString(), inputs: inputPaths, artifacts });
  // Atomic creation refuses existing paths, including a concurrent creator. Parent directory must exist.
  mkdirSync(output);
  writeFileSync(path.join(output, 'qualification.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  writeFileSync(path.join(output, 'README.md'), `# RF-03 recorded-evidence check — ${report.status}\n\n`
    + `Two input runs, 12 required scenes, 600 frames, tolerance ±10%. ${report.failures.length} refusal(s).\n\n`
    + 'See qualification.json for every criterion, input SHA-256 and raw artifact. This report does not close RF-03 or G0.\n\n'
    + report.remainingReview.map(item => `- ${item}`).join('\n') + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: report.status, failures: report.failures.length, output }));
  process.exitCode = report.status === 'pass' ? 0 : 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
