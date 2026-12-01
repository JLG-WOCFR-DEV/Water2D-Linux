#!/usr/bin/env node
// M5 material bench: the twelve catalogue solids as balls in the calm tank, six at a time, under two lights (noon and
// evening), captured once they have settled (floaters at the surface, the rest on the floor). Development server only
// (it reads `globalThis.__water2dDev`), under the GPU lock.
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const MISSION = `material-bench:${process.pid}`;
const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('=')));
const base = args.base ?? 'http://127.0.0.1:4186',
  route = args.route ?? 'calme',
  out = path.resolve(args.out ?? 'output/m5/bench');
const settle = Number(args.settle ?? 5),
  query = args.query ?? '';
const solids = JSON.parse(
  readFileSync(new URL('../src/next/content/solids.json', import.meta.url), 'utf8'),
).solids;
// Each ball: [material, drawn shape, density (kg/m³, default the catalogue's)]; the third lot is the tray's objects.
const BATCHES = [
  ['balsa', 'liege', 'pin', 'chene', 'glace', 'caoutchouc'],
  ['polyethylene', 'pvc', 'verre', 'granite', 'aluminium', 'acier'],
]
  .map((ids) => ids.map((id) => [id, 'ball']))
  .concat([
    [
      ['canard', 'duck', 350],
      ['chene', 'cube'],
      ['granite', 'pebble'],
      ['acier', 'cylinder'],
      ['aluminium', 'cube'],
      ['verre', 'ball'],
    ],
  ]);
const LIGHTS = {
  midi: { azimuthDeg: 35, elevationDeg: 55, colorTemperatureK: 5600, intensity: 1 },
  soir: { azimuthDeg: 250, elevationDeg: 14, colorTemperatureK: 3200, intensity: 1 },
};
const linear = (hex) =>
  [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });

const ready = () =>
  !!document.querySelector('canvas.liquid-workshop-canvas') &&
  !document.querySelector('.loading-view') &&
  !!document.querySelector('.liquid-workshop .time-bar-rate:not(:disabled)');

async function batch(browser, ids, index) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    try {
      localStorage.setItem('water2d.tour', 'done');
    } catch {
      /* no storage */
    }
  });
  const page = await context.newPage(),
    errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' || /WGSL|Invalid/.test(message.text())) errors.push(message.text());
  });
  await page.bringToFront();
  await page.goto(`${base}/?${query}#/play/${route}`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.waitForFunction(ready, undefined, { timeout: 90_000 });
  const balls = ids.map(([id, drawnAs, density]) => {
    const solid = solids.find((item) => item.id === id) ?? solids.find((item) => item.id === 'caoutchouc');
    return {
      id,
      drawnAs,
      density: density ?? solid.densityKgPerM3.value,
      colour: id === 'canard' ? [0.888, 0.584, 0.072] : linear(solid.colorSrgb),
    };
  });
  const added = await page.evaluate((balls) => {
    const { runtime } = globalThis.__water2dDev,
      scene = runtime.options.scene,
      tank = scene.tank.bounds;
    const level = scene.initialFluidRegions?.[0]?.bounds.max[1] ?? tank.min[1] + 0.15,
      z = (tank.min[2] + tank.max[2]) / 2;
    return balls.map((ball, i) => {
      const x = tank.min[0] + 0.07 + (i * (tank.max[0] - tank.min[0] - 0.14)) / (balls.length - 1);
      const result = runtime.addBody({
        shape: 'sphere',
        sizeMetres: 0.025,
        densityKgPerM3: ball.density,
        materialId: ball.id,
        drawnAs: ball.drawnAs,
        colourLinear: ball.colour,
        positionMetres: [x, level + 0.01, z + (i % 2 ? 0.04 : -0.04)],
      });
      return result.ok ? result.value : result.detail;
    });
  }, balls);
  await page.waitForTimeout(settle * 1000);
  await page.addStyleTag({
    content:
      'body * { visibility: hidden !important; } canvas.liquid-workshop-canvas { visibility: visible !important; }',
  });
  await page.evaluate(() => globalThis.__water2dDev.runtime.setTime({ paused: true }));
  const box = await page.locator('canvas.liquid-workshop-canvas').boundingBox(),
    captures = [];
  for (const [name, sun] of Object.entries(LIGHTS)) {
    await page.evaluate((sun) => globalThis.__water2dDev.runtime.setLight({ sun, spot: null }), sun);
    await page.waitForTimeout(600);
    const capture = path.join(out, `lot${index + 1}-${name}.png`);
    await page.screenshot({ path: capture, clip: box });
    captures.push(capture);
    // Close-ups: the camera over each half of the row, a little above the water.
    for (const [side, fraction] of [
      ['gauche', 0.27],
      ['droite', 0.73],
    ]) {
      const view = await page.evaluate((fraction) => {
        const { runtime } = globalThis.__water2dDev,
          tank = runtime.options.scene.tank.bounds,
          camera = runtime.camera;
        const saved = {
          target: camera.target,
          distance: camera.distance,
          yaw: camera.yaw,
          pitch: camera.pitch,
        };
        const level = runtime.options.scene.initialFluidRegions?.[0]?.bounds.max[1] ?? tank.min[1] + 0.15;
        camera.target = [
          tank.min[0] + (tank.max[0] - tank.min[0]) * fraction,
          level - 0.03,
          (tank.min[2] + tank.max[2]) / 2,
        ];
        camera.distance = 0.34;
        camera.pitch = 0.3;
        return saved;
      }, fraction);
      await page.waitForTimeout(500);
      const close = path.join(out, `lot${index + 1}-${name}-${side}.png`);
      await page.screenshot({ path: close, clip: box });
      captures.push(close);
      await page.evaluate((view) => Object.assign(globalThis.__water2dDev.runtime.camera, view), view);
    }
  }
  await context.close();
  return { ids, added, captures, errors };
}

mkdirSync(out, { recursive: true });
const lock = acquire(defaultLockPath(), MISSION);
if (!lock.ok) {
  console.error(`GPU lock held by ${lock.record?.mission}`);
  process.exit(3);
}
let browser;
try {
  browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
  const report = { route, base, batches: [] };
  for (const [index, ids] of BATCHES.entries()) report.batches.push(await batch(browser, ids, index));
  writeFileSync(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    JSON.stringify(
      report.batches.map((b) => ({
        ids: b.ids.map((i) => i.join(':')).join(','),
        added: b.added.filter((a) => !String(a).startsWith('body')).length ? b.added : 'ok',
        errors: b.errors,
      })),
      null,
      1,
    ),
  );
} finally {
  await browser?.close();
  release(defaultLockPath(), MISSION);
}
