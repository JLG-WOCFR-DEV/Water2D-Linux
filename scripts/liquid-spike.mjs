#!/usr/bin/env node
// Reference liquid suite: opens src/next/dev/apicCheck.html on the Portly dev server under the shared GPU lock.
// Usage: node scripts/liquid-spike.mjs [--suite] '<query>' [timeoutSeconds] [output.json]
//   --base <url> overrides the shared Portly dev server (default http://127.0.0.1:4186).
//   query example: counts=65536&rest=10&densities=300,600,900,2700
import { writeFileSync } from 'node:fs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
import { waitForIdleGpu } from './gpu-idle.mjs';

const pageName = 'apicCheck';
const global = '__apicCheck';
const args = process.argv.slice(2);
const idleIndex = args.indexOf('--gpu-idle');
const idleLog = idleIndex < 0 ? null : args[idleIndex + 1];
if (idleIndex >= 0) {
  if (!idleLog || idleLog.startsWith('--')) throw new Error('--gpu-idle requires a JSONL path');
  args.splice(idleIndex, 2);
}
const captureIndex = args.indexOf('--capture');
const capture = captureIndex === -1 ? null : args[captureIndex + 1];
if (captureIndex !== -1 && !capture) {
  console.error('--capture requires a PNG path');
  process.exit(2);
}
if (captureIndex !== -1) args.splice(captureIndex, 2);
const baseIndex = args.indexOf('--base');
const base = baseIndex === -1 ? 'http://127.0.0.1:4186' : args[baseIndex + 1];
if (!base || !/^https?:\/\//.test(base)) {
  console.error('--base requires an HTTP(S) URL');
  process.exit(2);
}
const [query = 'counts=65536&rest=10', timeout = '1200', output = 'output/liquid-spike.json'] = args.filter(
  (arg, index) => arg !== '--suite' && (baseIndex === -1 || (index !== baseIndex && index !== baseIndex + 1)),
);
const lockPath = defaultLockPath();
// gpu-lock permits same-mission renewal: identify the process so concurrent worktrees cannot renew each other.
const mission = `liquid-suite:${process.pid}`;
const lock = acquire(lockPath, mission, { ttlMinutes: idleLog ? 210 : 30 });
if (!lock.ok) {
  console.error(`GPU lock held by ${lock.record?.mission}`);
  process.exit(3);
}
let browser;
// Portly bounds the entire process group. Close this campaign's browser before releasing only its own lock.
let stopping = false;
async function stop(signalCode) {
  if (stopping) return;
  stopping = true;
  try {
    await browser?.close();
  } finally {
    release(lockPath, mission);
    process.exit(signalCode);
  }
}
process.once('SIGTERM', () => {
  void stop(143);
});
process.once('SIGINT', () => {
  void stop(130);
});
try {
  if (idleLog) await waitForIdleGpu(idleLog, query);
  const { chromium } = await import('playwright');
  browser = await chromium.launch({
    headless: false,
    args: ['--enable-unsafe-webgpu', '--enable-webgpu-developer-features'],
  });
  const page = await browser.newPage();
  // A bench can request another idle gate after compiling/warming its resident pipelines, immediately before timing.
  if (idleLog)
    await page.exposeFunction('__liquidWaitForIdleGpu', (label) => waitForIdleGpu(idleLog, String(label)));
  // A measurement must keep its loaded build even while another worktree edits watched dependencies.
  await page.route('**/@vite/client', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
    export function injectQuery(url, query) {
      if (url[0] !== '.' && url[0] !== '/') return url;
      const pathname = url.replace(/[?#].*$/, ''), { search, hash } = new URL(url, 'http://vite.dev');
      return pathname + '?' + query + (search ? '&' + search.slice(1) : '') + hash;
    }
  `,
    }),
  );
  const errors = [];
  let failLoad;
  const failed = new Promise((resolve) => {
    failLoad = (error) => resolve({ status: 'fail', error });
  });
  page.on('pageerror', (error) => {
    errors.push(error.message);
    failLoad(error.message);
  });
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text());
      failLoad(message.text());
    }
  });
  await page.goto(`${base.replace(/\/$/, '')}/src/next/dev/${pageName}.html?${query}`, {
    waitUntil: 'domcontentloaded',
  });
  const completed = page
    .waitForFunction((name) => !!window[name], global, { timeout: Number(timeout) * 1000 })
    .then(() => page.evaluate((name) => window[name], global))
    .catch((error) => ({ status: 'fail', error: error.message }));
  const result = await Promise.race([completed, failed]);
  if (capture) await page.screenshot({ path: capture, fullPage: true });
  writeFileSync(output, JSON.stringify({ query, result, errors }));
  console.log(
    `${result.status} · ${result.results?.length ?? 0} runs · ${errors.length} page errors → ${output}`,
  );
  process.exitCode = result.status === 'done' && !errors.length ? 0 : 1;
} catch (error) {
  writeFileSync(
    output,
    JSON.stringify({
      query,
      result: { status: 'fail', error: error instanceof Error ? error.message : String(error) },
      errors: [],
    }),
  );
  console.error(`fail → ${output}: ${error.message}`);
  process.exitCode = 1;
} finally {
  try {
    await browser?.close();
  } finally {
    release(lockPath, mission);
  }
}
