#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PRODUCT_PRESET_SCENE_IDS } from './benchmarkCore.mjs';

const benchmarkPath = fileURLToPath(new URL('./benchmark.mjs', import.meta.url));
const sceneArgs = PRODUCT_PRESET_SCENE_IDS.flatMap(id => ['--scene', id]);
const child = spawn(process.execPath, [benchmarkPath, ...sceneArgs, '--runs', '1', '--warmup', '0', ...process.argv.slice(2)], {
  stdio: 'inherit',
});

child.once('error', error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
});
child.once('exit', (code, signal) => {
  if (signal) console.error(`preset smoke interrompu par ${signal}`);
  process.exitCode = code ?? 1;
});
