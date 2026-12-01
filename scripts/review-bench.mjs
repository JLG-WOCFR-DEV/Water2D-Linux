#!/usr/bin/env node
// O1 review bench: each image effect delivered since 26 October, on its scene, frozen at a fixed simulated time and
// captured with its renderer switch on and off (same frame, same physics). Development server only (it reads
// `globalThis.__water2dDev`), under the GPU lock. Waits on simulated time, so a busy GPU only makes it slower.
//   node scripts/review-bench.mjs [--base=http://127.0.0.1:4186] [--out=output/o1-review] [--only=jets,foam]
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const MISSION = `review-bench:${process.pid}`;
const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('=')));
const base = args.base ?? 'http://127.0.0.1:4186',
  out = path.resolve(args.out ?? 'output/o1-review');
const only = args.only ? new Set(args.only.split(',')) : null;

const drops = (points) => ({ kind: 'drops', points });
const impulse = (centerMetres, radiusMetres, deltaVelocityMPerSecond) => ({
  kind: 'impulse',
  centerMetres,
  radiusMetres,
  deltaVelocityMPerSecond,
});
/** `at`: simulated seconds; `actions`: [seconds, action]; `variants`: renderer switches, captured on the same frozen frame. */
const SHOTS = [
  {
    id: 'ripples-calme',
    route: 'calme',
    at: 1.6,
    actions: [
      [
        1.2,
        drops([
          [0, 0],
          [-0.12, 0.05],
          [0.12, -0.05],
        ]),
      ],
    ],
    variants: [{ ripples: true }, { ripples: false }],
  },
  { id: 'ripples-canard', route: 'canard', at: 4, variants: [{ ripples: true }, { ripples: false }] },
  {
    id: 'caustics-piscine',
    route: 'piscine',
    at: 3,
    actions: [
      [1, impulse([0.1, 0.17, 0], 0.06, [0, -0.5, 0])],
      [
        1,
        drops([
          [-0.1, 0.05],
          [0.05, -0.08],
        ]),
      ],
    ],
    variants: [{ caustics: true }, { caustics: false }],
  },
  {
    id: 'jets-colladon',
    route: 'fontaine-colladon',
    at: 4,
    variants: [{ screenJets: true }, { screenJets: false }],
  },
  {
    id: 'jets-croisees',
    route: 'fontaines-croisees',
    at: 4,
    variants: [{ screenJets: true }, { screenJets: false }],
  },
  {
    id: 'foam-colladon',
    route: 'fontaine-colladon',
    at: 4,
    view: { yaw: 0.5, pitch: 0.95, distance: 0.42, target: [0, 0.02, 0] },
    variants: [{ foamLayer: true }, { foamLayer: false }],
  },
  {
    id: 'foam-storm',
    route: 'calme',
    at: 8,
    wave: { amplitudeMetres: 0.02, frequencyHz: 0.9788 },
    variants: [
      { foamLayer: true, bubbleCloud: true },
      { foamLayer: false, bubbleCloud: true },
      { foamLayer: true, bubbleCloud: false },
    ],
  },
  { id: 'side-canard', route: 'canard', at: 4, variants: [{}] },
  {
    id: 'side-canard-low',
    route: 'canard',
    at: 4,
    view: { yaw: 0.25, pitch: 0.05, distance: 0.8, target: [0, 0.14, 0] },
    variants: [{}],
  },
  {
    id: 'waterline-bois-pierre',
    route: 'bois-pierre',
    at: 5,
    view: { yaw: 0.6, pitch: 0.35, distance: 0.42, target: [0, 0.17, 0] },
    variants: [{}],
  },
  { id: 'faraday-2s', route: 'ondes-faraday', at: 2, variants: [{}] },
  { id: 'faraday-6s', route: 'ondes-faraday', at: 6, variants: [{}] },
  {
    id: 'faraday-6s-low',
    route: 'ondes-faraday',
    at: 6,
    view: { yaw: 0.3, pitch: 0.18, distance: 0.75, target: [0, 0.05, 0] },
    variants: [{}],
  },
];

const ready = () =>
  !!document.querySelector('canvas.liquid-workshop-canvas') &&
  !document.querySelector('.loading-view') &&
  !!document.querySelector('.liquid-workshop .time-bar-rate:not(:disabled)');
const label = (variant) =>
  Object.entries(variant)
    .map(([key, value]) => `${key}-${value ? 'on' : 'off'}`)
    .join('_') || 'actuel';

async function shoot(browser, shot) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    try {
      localStorage.setItem('water2d.tour', 'done');
      localStorage.setItem('water2d.gestureHintSeen', '1');
    } catch {
      /* no storage */
    }
  });
  const page = await context.newPage(),
    errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.bringToFront();
  // A1: no opening and the authored distance, so that the frozen frames stay those of the 1 November review.
  await page.goto(`${base}/?opening=0&frame=0#/play/${shot.route}`, {
    waitUntil: 'domcontentloaded',
    timeout: 180_000,
  });
  await page.waitForFunction(ready, undefined, { timeout: 180_000 });
  const simSeconds = () => page.evaluate(() => globalThis.__water2dDev.runtime.status().simSeconds);
  const until = async (seconds) => {
    while ((await simSeconds()) < seconds) await page.waitForTimeout(50);
  };
  if (shot.wave)
    await page.evaluate((wave) => {
      const r = globalThis.__water2dDev.runtime.setWaveMaker(wave);
      if (!r.ok) throw new Error(r.detail);
    }, shot.wave);
  for (const [seconds, action] of shot.actions ?? []) {
    await until(seconds);
    await page.evaluate((action) => {
      const { runtime, renderer } = globalThis.__water2dDev;
      if (action.kind === 'drops')
        renderer.addRippleDrops(
          action.points.map(([x, z]) => ({ xMetres: x, zMetres: z, radiusMetres: 0.012, depthMm: -3 })),
        );
      else {
        const r = runtime.command(action);
        if (!r.ok) throw new Error(r.detail);
      }
    }, action);
  }
  await until(shot.at);
  const frozenAt = await page.evaluate(() => {
    const { runtime } = globalThis.__water2dDev;
    runtime.setTime({ paused: true });
    return runtime.status().simSeconds;
  });
  if (shot.view)
    await page.evaluate((view) => Object.assign(globalThis.__water2dDev.runtime.camera, view), shot.view);
  await page.addStyleTag({
    content:
      'body * { visibility: hidden !important; } canvas.liquid-workshop-canvas { visibility: visible !important; }',
  });
  const box = await page.locator('canvas.liquid-workshop-canvas').boundingBox(),
    captures = [];
  for (const variant of shot.variants) {
    await page.evaluate((variant) => Object.assign(globalThis.__water2dDev.renderer, variant), variant);
    await page.waitForTimeout(1200); // the paused frame keeps rendering: TAA settles on it
    const file = `${shot.id}--${label(variant)}.png`;
    await page.screenshot({ path: path.join(out, file), clip: box });
    captures.push({ variant, file });
  }
  await context.close();
  return { id: shot.id, route: shot.route, at: shot.at, frozenAt, view: shot.view ?? null, captures, errors };
}

mkdirSync(out, { recursive: true });
const lock = acquire(defaultLockPath(), MISSION, { ttlMinutes: 90 });
if (!lock.ok) {
  console.error(`GPU lock held by ${lock.record?.mission}`);
  process.exit(3);
}
let browser;
const report = { base, startedAt: new Date().toISOString(), shots: [] };
try {
  browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
  report.browser = browser.version();
  for (const shot of SHOTS.filter((shot) => !only || only.has(shot.id))) {
    try {
      report.shots.push(await shoot(browser, shot));
    } catch (error) {
      report.shots.push({ id: shot.id, error: error.message });
      process.exitCode = 1;
    }
    console.log(
      `${shot.id}: ${report.shots.at(-1).error ?? `${report.shots.at(-1).captures.length} capture(s) at ${report.shots.at(-1).frozenAt.toFixed(2)} s`}`,
    );
  }
} finally {
  await browser?.close();
  release(defaultLockPath(), MISSION);
  report.finishedAt = new Date().toISOString();
  writeFileSync(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
}
