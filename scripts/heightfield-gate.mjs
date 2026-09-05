#!/usr/bin/env node
import { constants } from 'node:fs';
import { access, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { evaluateHeightfieldGate } from './heightfieldGateCore.mjs';

const args = process.argv.slice(2);
const value = flag => {
  const index = args.indexOf(flag);
  if (index < 0 || !args[index + 1]) throw new Error(`valeur manquante pour ${flag}`);
  return args[index + 1];
};

async function main(){
  const input = resolve(value('--input'));
  const capture = resolve(value('--capture'));
  const outputIndex = args.indexOf('--output');
  const output = outputIndex >= 0 ? resolve(value('--output')) : null;
  const visual = args.includes('--visual')
    ? JSON.parse(await readFile(resolve(value('--visual')), 'utf8'))
    : null;
  const report = JSON.parse(await readFile(input, 'utf8'));
  let capturePresent = false;
  try { await access(capture, constants.R_OK); capturePresent = true; } catch {}
  const decision = evaluateHeightfieldGate(report, { capturePath: capture, capturePresent, visualReport: visual });
  const json = JSON.stringify(decision, null, 2) + '\n';
  if (output) await writeFile(output, json, 'utf8');
  else process.stdout.write(json);
  if (!decision.passed) process.exitCode = 1;
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
