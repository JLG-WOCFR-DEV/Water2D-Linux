#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { repositoryFiles } from './docLinksCore.mjs';

const args = process.argv.slice(2);
const option = (key, fallback) => args.includes(key) ? args[args.indexOf(key) + 1] : fallback;
const base = option('--base', 'http://127.0.0.1:4186');
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(base)) throw new Error('Existing local Portly server required');
const managed = JSON.parse(execFileSync('portly', ['status', '--json'], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }));
const port = Number(new URL(base).port);
if (!managed.projects.some(project => project.root === process.cwd() && project.servers.some(server => server.port === port && server.state === 'running' && server.healthy))) throw new Error('Healthy managed project server required');
const out = path.resolve(option('--output', 'output/refonte-w1/rf10'));
mkdirSync(out, { recursive: true });
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const inputs = repositoryFiles().filter(file => /^(src|tests|scripts)\//.test(file) || /^(package(-lock)?\.json|vite\.config\.ts|tsconfig\.json|eslint\.config\.js)$/.test(file));
const before = Object.fromEntries(inputs.map(file => [file, hash(file)]));
const report = { task: 'RF-10', level: 'L1', status: 'incomplete', startedAt: new Date().toISOString(),
  sources: before, errors: [], limits: ['Single correctness fixture; no FPS/p95 measurement; other GPUs unqualified.'] };
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
try {
  const session = await browser.newBrowserCDPSession();
  const hardware = (await session.send('SystemInfo.getInfo')).gpu;
  report.chromium = browser.version(); report.hardware = hardware;
  if (!/Metal/i.test(hardware.auxAttributes?.glRenderer ?? '') || !/Apple/i.test(JSON.stringify(hardware.devices))) throw new Error('Apple Metal hardware adapter not confirmed');
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) report.errors.push(`HTTP ${response.status()}: ${response.url()}`); });
  await page.goto(`${base.replace(/\/$/, '')}/src/next/dev/shaderCheck.html?engine=next`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.__rf10, null, { timeout: 10_000 });
  report.result = await page.evaluate(() => window.__rf10);
  report.errors.push(...report.result.errors);
  await page.screenshot({ path: path.join(out, 'capture.png') });
  report.sourceChanges = inputs.filter(file => hash(file) !== before[file]);
  const historical = JSON.parse(readFileSync('output/refonte-w0/protected-files.json', 'utf8'));
  report.historicalChanges = Object.entries(historical.sha256).filter(([file, expected]) => hash(file) !== expected).map(([file]) => file);
  report.protectedFiles = historical.files;
  if (report.result.status !== 'pass' || report.errors.length || report.sourceChanges.length || report.historicalChanges.length) throw new Error('RF-10 correctness or source integrity failed');
  report.status = 'pass';
} catch (error) {
  report.status = 'fail'; report.errors.push(error.message); process.exitCode = 1;
} finally {
  await browser.close(); report.finishedAt = new Date().toISOString();
  writeFileSync(path.join(out, 'result.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ task: report.task, status: report.status, compiled: report.result?.compiled.length,
    cases: report.result?.cases.length, prefixes: report.result?.comparedPrefixes, uniformWords: report.result?.uniformWords,
    protectedFiles: report.protectedFiles, errors: report.errors }));
}
