#!/usr/bin/env node
// R1 check: a stroke of the pointer across the water, then the ripple field read back and the image captured, with the
// ripples on and off (`?ripples=0`). Development server only (it reads `globalThis.__water2dDev`), under the GPU lock.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const MISSION = `ripple-check:${process.pid}`;
const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('=')));
const base = args.base ?? 'http://127.0.0.1:4186',
  route = args.route ?? 'calme',
  out = path.resolve(args.out ?? `output/r1/${route}-${args.gesture ?? 'stroke'}${args.light ? '-sun' : ''}`);
const gesture = args.gesture ?? 'stroke',
  settle = Number(args.settle ?? 4),
  after = (args.after ?? '0.25,0.6,1.2').split(',').map(Number);

const ready = () =>
  !!document.querySelector('canvas.liquid-workshop-canvas') &&
  !document.querySelector('.loading-view') &&
  !!document.querySelector('.liquid-workshop .time-bar-rate:not(:disabled)');

/** Max and mean |height| (mm) of the ripple field, texels where water stands free. */
const stats = async () => {
  const { renderer } = globalThis.__water2dDev;
  const field = renderer.ripple,
    device = renderer.device,
    [w, h] = field.grid.dims,
    bytesPerRow = Math.ceil((w * 8) / 256) * 256;
  const buffer = device.createBuffer({
    size: bytesPerRow * h,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer({ texture: field.fields[field.current] }, { buffer, bytesPerRow }, [w, h]);
  device.queue.submit([encoder.finish()]);
  await buffer.mapAsync(GPUMapMode.READ);
  const halves = new Uint16Array(buffer.getMappedRange().slice(0));
  buffer.unmap();
  buffer.destroy();
  const half = (x) => {
    const s = x & 0x8000 ? -1 : 1,
      e = (x >> 10) & 31,
      f = x & 1023;
    return e === 0 ? s * f * 2 ** -24 : e === 31 ? NaN : s * (1 + f / 1024) * 2 ** (e - 15);
  };
  let max = 0,
    sum = 0,
    free = 0,
    nonFinite = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * bytesPerRow) / 2 + x * 4,
        height = half(halves[i]);
      if (!Number.isFinite(height)) {
        nonFinite++;
        continue;
      }
      max = Math.max(max, Math.abs(height));
      sum += Math.abs(height);
      if (half(halves[i + 2]) > 0.5) free++;
    }
  return { dims: [w, h], maxMm: max, meanMm: sum / (w * h), freeTexels: free, nonFinite };
};

async function run(browser, ripples) {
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
  await page.goto(`${base}/?${ripples ? '' : 'ripples=0'}#/play/${route}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90_000,
  });
  await page.waitForFunction(ready, undefined, { timeout: 90_000 });
  if (args.light) {
    // `--light=azimuth,elevation,intensity`: the movable sun (P6) instead of the panorama's light alone.
    const [azimuthDeg, elevationDeg, intensity] = args.light.split(',').map(Number);
    await page.evaluate(
      (sun) =>
        globalThis.__water2dDev.runtime.setLight({ sun: { ...sun, colorTemperatureK: 5600 }, spot: null }),
      { azimuthDeg, elevationDeg, intensity },
    );
  }
  await page.waitForTimeout(settle * 1000);
  const result = { ripples, rest: await page.evaluate(stats), errors, frames: [] };
  const box = await page.locator('canvas.liquid-workshop-canvas').boundingBox();
  if (gesture === 'none') {
    // The scene's own sources: objects, jets, the tap.
  } else if (gesture === 'drops') {
    // Calibration: dents placed directly (no pointer), at the centre and on either side.
    await page.evaluate(() =>
      globalThis.__water2dDev.renderer.addRippleDrops(
        [
          [0, 0],
          [-0.12, 0.05],
          [0.12, -0.05],
        ].map(([x, z]) => ({ xMetres: x, zMetres: z, radiusMetres: 0.012, depthMm: -3 })),
      ),
    );
  } else if (gesture === 'tap') {
    // Three taps on calm water: the finger dips in without stirring.
    for (const [x, y] of [
      [0.42, 0.5],
      [0.55, 0.47],
      [0.5, 0.55],
    ]) {
      await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
      await page.waitForTimeout(60);
    }
  } else {
    // A stroke across the middle of the water, left to right, in 20 moves (about 0.3 s).
    const from = [box.x + box.width * 0.38, box.y + box.height * 0.5],
      to = [box.x + box.width * 0.6, box.y + box.height * 0.47];
    await page.mouse.move(...from);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(from[0] + ((to[0] - from[0]) * i) / 20, from[1] + ((to[1] - from[1]) * i) / 20);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
  }
  // Only the canvas in the captures (as liquid-smoke), so that hints and cards do not cover the water.
  await page.addStyleTag({
    content:
      'body * { visibility: hidden !important; } canvas.liquid-workshop-canvas { visibility: visible !important; }',
  });
  if (args.toggle) {
    // `--toggle=spriteOcclusion` (any boolean renderer switch): the same frozen frame with the switch on and off.
    await page.waitForTimeout(after[0] * 1000);
    await page.evaluate(() => globalThis.__water2dDev.runtime.setTime({ paused: true }));
    for (const value of [true, false]) {
      await page.evaluate(
        ([key, v]) => {
          globalThis.__water2dDev.renderer[key] = v;
        },
        [args.toggle, value],
      );
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(out, `${args.toggle}-${value}.png`), clip: box });
    }
    await context.close();
    return result;
  }
  let waited = 0;
  for (const seconds of after) {
    await page.waitForTimeout((seconds - waited) * 1000);
    waited = seconds;
    const capture = path.join(out, `${ripples ? 'on' : 'off'}-${seconds}s.png`);
    await page.screenshot({ path: capture, clip: box });
    result.frames.push({ seconds, capture, field: await page.evaluate(stats) });
  }
  await context.close();
  return result;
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
  const report = { route, base, runs: [await run(browser, true), await run(browser, false)] };
  writeFileSync(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    JSON.stringify(
      report.runs.map((r) => ({
        ripples: r.ripples,
        rest: r.rest.maxMm,
        after: r.frames.map((f) => f.field.maxMm),
        errors: r.errors.length,
      })),
      null,
      1,
    ),
  );
} finally {
  await browser?.close();
  release(defaultLockPath(), MISSION);
}
