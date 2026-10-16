#!/usr/bin/env node
// V2-04/V2-10 runner: opens src/next/dev/mpmSpike.html on the Portly dev server under the shared GPU lock.
// Usage: node scripts/liquid-spike.mjs '<query>' [timeoutSeconds] [output.json]
//   --base <url> overrides the shared Portly dev server (default http://127.0.0.1:4186).
//   query example: variants=ap-2-40-1.6-0,pb5&counts=16384,65536&rest=10&scenes=rest,slosh,dam
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const pageName = process.argv.includes('--suite') ? 'apicCheck' : 'mpmSpike';
const global = pageName === 'apicCheck' ? '__apicCheck' : '__mpmSpike';
const args = process.argv.slice(2);
const baseIndex = args.indexOf('--base');
const base = baseIndex === -1 ? 'http://127.0.0.1:4186' : args[baseIndex + 1];
if (!base || !/^https?:\/\//.test(base)) { console.error('--base requires an HTTP(S) URL'); process.exit(2); }
const [query = 'variants=ap-2-40-1.6-0&counts=16384&rest=10', timeout = '1200', output = 'output/liquid-spike.json'] = args.filter((arg, index) => arg !== '--suite' && (baseIndex === -1 || (index !== baseIndex && index !== baseIndex + 1)));
const lockPath = defaultLockPath();
const mission = pageName === 'apicCheck' ? 'V2-10' : 'V2-04';
const lock = acquire(lockPath, mission, { ttlMinutes: 30 });
if (!lock.ok) { console.error(`GPU lock held by ${lock.record?.mission}`); process.exit(3); }
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(`${base.replace(/\/$/, '')}/src/next/dev/${pageName}.html?${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(name => !!window[name], global, { timeout: Number(timeout) * 1000 });
  const result = await page.evaluate(name => window[name], global);
  writeFileSync(output, JSON.stringify({ query, result, errors }));
  console.log(`${result.status} · ${result.results?.length ?? 0} runs · ${errors.length} page errors → ${output}`);
  process.exitCode = result.status === 'done' && !errors.length ? 0 : 1;
} finally {
  await browser.close();
  release(lockPath, mission);
}
