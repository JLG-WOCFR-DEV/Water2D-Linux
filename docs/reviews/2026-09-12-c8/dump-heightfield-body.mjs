#!/usr/bin/env node
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const base = (process.argv[2] || 'http://127.0.0.1:4186').replace(/\/$/, '');
const executablePath = process.argv[3] || chromium.executablePath();
const url = `${base}/?mode=3d&selftest=120&pcount=6000&fast&renderer=heightfield&heightfieldimpact&heightfieldlatebody&seed=935630995`;
const browser = await chromium.launch({
  executablePath, headless: false, args: ['--enable-unsafe-webgpu', '--no-sandbox'],
});
const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
await page.waitForFunction(() => window.__done === true, null, { timeout: 90_000 });
const dump = await page.evaluate(() => {
  const r = window.__result || null;
  const bodies = r?.bodyStates?.map((b, i) => ({
    i,
    type: b.type,
    position: b.position,
    velocity: b.velocity,
    angularVelocity: b.angularVelocity,
    quaternion: b.quaternion,
    quaternionNorm: b.quaternionNorm,
    floorClearance: b.floorClearance,
    finite: {
      position: Array.isArray(b.position) && b.position.every(Number.isFinite),
      velocity: Array.isArray(b.velocity) && b.velocity.every(Number.isFinite),
      angular: Array.isArray(b.angularVelocity) && b.angularVelocity.every(Number.isFinite),
      quaternion: Array.isArray(b.quaternion) && b.quaternion.every(Number.isFinite),
      floor: Number.isFinite(b.floorClearance),
      qn: Number.isFinite(b.quaternionNorm),
    },
  }));
  return { ok: r?.ok, error: r?.error, nBodies: r?.bodyStates?.length ?? 0, bodies, N: r?.N };
});
writeFileSync('docs/reviews/2026-09-12-c8/heightfield-body-dump.json', JSON.stringify(dump, null, 2));
console.log(JSON.stringify(dump, null, 2));
await browser.close();
if (dump.ok) process.exit(0);
process.exit(1);
