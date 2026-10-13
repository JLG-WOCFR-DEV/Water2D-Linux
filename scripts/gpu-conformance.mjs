#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const base = option('--base', 'http://127.0.0.1:4186');
const output = path.resolve(option('--output', 'output/refonte-w1/rf13-gpu-conformance.json'));
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+\/?$/.test(base)
  || args.some(arg => arg.startsWith('--') && !['--base', '--output'].includes(arg))) {
  throw Error('Usage: gpu-conformance.mjs --base http://127.0.0.1:PORT --output FILE');
}
const status = JSON.parse(execFileSync('portly', ['status', '--json'], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }));
const port = Number(new URL(base).port);
if (!status.projects?.some(project => project.root === process.cwd()
  && project.servers?.some(server => server.port === port && server.state === 'running' && server.healthy))) {
  throw Error('Healthy managed Water2D source server required');
}
const inputs = [
  'scripts/gpu-conformance.mjs',
  'src/next/dev/gpuConformance.html',
  'src/next/dev/gpuConformance.ts',
  'src/next/dev/gpuConformanceCases.ts',
  'src/next/dev/conformance/affine.wgsl',
  'src/next/dev/conformance/laplacian.wgsl',
  'src/next/dev/conformance/histogram.wgsl',
];
const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const sources = Object.fromEntries(inputs.map(file => [file, digest(file)]));
const report = { schema: 1, task: 'RF-13', level: 'L1', status: 'incomplete',
  startedAt: new Date().toISOString(), sources, errors: [], limits: [
    'Three trivial correctness cases only; no solver, FPS/p95, visual or other-GPU qualification.',
  ] };
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
try {
  const session = await browser.newBrowserCDPSession();
  report.hardware = (await session.send('SystemInfo.getInfo')).gpu;
  report.chromium = browser.version();
  if (!/Metal/i.test(report.hardware.auxAttributes?.glRenderer ?? '')
    || !/Apple/i.test(JSON.stringify(report.hardware.devices))) throw Error('Apple Metal hardware not confirmed');
  const page = await browser.newPage();
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) report.errors.push('HTTP ' + response.status() + ': ' + response.url()); });
  await page.goto(base.replace(/\/$/, '') + '/src/next/dev/gpuConformance.html?engine=next',
    { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.__rf13Result, null, { timeout: 30_000 });
  report.result = await page.evaluate(() => window.__rf13Result);
  report.errors.push(...(report.result.errors ?? []));
  report.sourceChanges = inputs.filter(file => digest(file) !== sources[file]);
  if (report.result.status !== 'pass' || report.errors.length || report.sourceChanges.length) {
    throw Error('RF-13 GPU conformance or source integrity failed');
  }
  report.status = 'pass';
} catch (error) {
  report.status = 'fail';
  report.errors.push(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  await browser.close();
  report.finishedAt = new Date().toISOString();
  mkdirSync(path.dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ task: report.task, status: report.status,
    cases: report.result?.cases?.length ?? 0, errors: report.errors, output }));
}
