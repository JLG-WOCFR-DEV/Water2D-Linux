#!/usr/bin/env node
// A1 opening bench: every experience (and the free workshop) at 3 simulated seconds, without any gesture, on a wide
// screen and on a phone in portrait, interface visible. For each it records how much of the free area the tank's box
// fills (the panels taken out as the app does) and how much the picture still moves between 2.75 s and 3 s (mean
// absolute difference of the rendered canvas, 0–255). Development server only (`globalThis.__water2dDev`, Vite source
// imports), under the GPU lock. Waits on simulated time, so a busy GPU only makes it slower.
//   node scripts/opening-bench.mjs [--base=http://127.0.0.1:4186] [--out=output/a1-opening] [--only=vagues,encre]
//     [--formats=desktop,phone] [--query=opening=0]
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const MISSION = `opening-bench:${process.pid}`;
const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split(/=(.*)/s).slice(0, 2)),
);
const base = args.base ?? 'http://127.0.0.1:4186',
  out = path.resolve(args.out ?? 'output/a1-opening');
const only = args.only ? new Set(args.only.split(',')) : null,
  query = args.query ? `?${args.query}` : '';
const FORMATS = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
};
const formats = (args.formats ?? 'desktop,phone').split(',');
const catalog = JSON.parse(readFileSync('src/next/content/experiences.json', 'utf8'));
const routes = [
  { id: 'atelier', route: '#/atelier' },
  ...(catalog.experiences ?? catalog).map((e) => ({ id: e.id, route: `#/play/${e.id}` })),
].filter((item) => !only || only.has(item.id));
const AT = 3,
  BEFORE = 2.75;

const ready = () =>
  !!document.querySelector('canvas.liquid-workshop-canvas') &&
  !document.querySelector('.loading-view') &&
  !!document.querySelector('.liquid-workshop .time-bar-rate:not(:disabled)');

async function shoot(browser, item, format) {
  const context = await browser.newContext(FORMATS[format]);
  // The bench judges the first view: the first-launch tour and the gesture hint are dismissed, as on a second visit.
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
  // Keep the loaded build stable while a worktree edits watched files (as liquid-pace.mjs does): no hot reload.
  await page.route('**/@vite/client', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
    const styles = new Map();
    export function createHotContext() { return { data: {}, accept(){}, dispose(){}, prune(){}, invalidate(){}, on(){}, off(){}, send(){} }; }
    export function updateStyle(id, css) { let style = styles.get(id); if (!style) { style = document.createElement('style'); styles.set(id, style); document.head.append(style); } style.textContent = css; }
    export function removeStyle(id) { styles.get(id)?.remove(); styles.delete(id); }
    export function injectQuery(url, query) { return url + (url.includes('?') ? '&' : '?') + query; }
  `,
    }),
  );
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.bringToFront();
  await page.goto(`${base}/${query}${item.route}`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForFunction(ready, undefined, { timeout: 180_000 });
  const simSeconds = () => page.evaluate(() => globalThis.__water2dDev.runtime.status().simSeconds);
  const until = async (seconds) => {
    while ((await simSeconds()) < seconds) await page.waitForTimeout(40);
  };
  // The rendered canvas as grey levels, downsampled, for the motion measure.
  const grab = () =>
    page.evaluate(async () => {
      const result = await globalThis.__water2dDev.runtime.captureImage();
      if (!result.ok) throw new Error(result.detail);
      const bitmap = await createImageBitmap(result.value),
        w = 160,
        h = Math.round((160 * bitmap.height) / bitmap.width);
      const canvas = new OffscreenCanvas(w, h),
        context = canvas.getContext('2d');
      context.drawImage(bitmap, 0, 0, w, h);
      const data = context.getImageData(0, 0, w, h).data,
        grey = [];
      for (let i = 0; i < data.length; i += 4) grey.push((data[i] + data[i + 1] + data[i + 2]) / 3);
      return grey;
    });
  // Paused for each capture (pausing is not an action: the opening goes on when time does).
  const pauseAt = async (seconds) => {
    await until(seconds);
    return page.evaluate(() => {
      const { runtime } = globalThis.__water2dDev;
      runtime.setTime({ paused: true });
      return runtime.status().simSeconds;
    });
  };
  await pauseAt(BEFORE);
  const before = await grab();
  await page.evaluate(() => globalThis.__water2dDev.runtime.setTime({ paused: false }));
  const frozenAt = await pauseAt(AT);
  const after = await grab();
  const motion = before.reduce((sum, value, i) => sum + Math.abs(value - after[i]), 0) / before.length;
  // The fill, measured as the app frames: the tank box projected by the current camera, against the free area.
  const fill = await page.evaluate(async () => {
    const { freeArea, projectedBox } = await import('/src/next/render/core/scene/framing.ts');
    const { frameBounds } = await import('/src/next/render/core/scene/geometry.ts');
    const { runtime } = globalThis.__water2dDev,
      canvas = document.querySelector('canvas.liquid-workshop-canvas'),
      box = canvas.getBoundingClientRect();
    const overlays = [
      ...document.querySelectorAll('.play-experience-banner, .liquid-challenge, .liquid-workshop-dock'),
    ]
      .map((o) => o.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({
        left: r.left - box.left,
        top: r.top - box.top,
        right: r.right - box.left,
        bottom: r.bottom - box.top,
      }));
    const free = freeArea(box.width, box.height, overlays),
      tank = runtime.options.scene.tank,
      glass = frameBounds(tank.bounds, tank.wallThicknessMetres);
    const tap = runtime.tapOutlet(),
      framed = {
        min: glass.min,
        max: [glass.max[0], Math.max(glass.max[1], tap ? tap[1] + 0.04 : -Infinity), glass.max[2]],
      };
    const seen = projectedBox(runtime.camera, framed, box.width, box.height);
    if (!seen) return null;
    const width =
      (Math.min(seen.right, free.right) - Math.max(seen.left, free.left)) / (free.right - free.left);
    const height =
      (Math.min(seen.bottom, free.bottom) - Math.max(seen.top, free.top)) / (free.bottom - free.top);
    return {
      free,
      seen,
      width,
      height,
      limiting: Math.max(width, height),
      clipped: seen.left < -1 || seen.top < -1 || seen.right > box.width + 1 || seen.bottom > box.height + 1,
    };
  });
  await page.waitForTimeout(800); // the paused frame keeps rendering: TAA settles on it
  const file = `${item.id}--${format}.jpg`;
  await page.screenshot({ path: path.join(out, file), type: 'jpeg', quality: 72 });
  await context.close();
  return { id: item.id, format, frozenAt, motion: Number(motion.toFixed(2)), fill, file, errors };
}

/** One contact sheet per format: every capture, its name, fill and motion. */
async function sheet(browser, rows, format) {
  const page = await browser.newPage({ viewport: { width: format === 'phone' ? 1800 : 2000, height: 600 } });
  const cell = format === 'phone' ? 180 : 400;
  const html =
    `<style>body{margin:0;font:13px system-ui;background:#222;color:#eee;display:flex;flex-wrap:wrap}
    figure{margin:2px;width:${cell}px}img{width:100%;display:block}figcaption{padding:2px 4px}</style>` +
    rows
      .map(
        (r) =>
          `<figure><img src="file://${path.join(out, r.file)}"><figcaption>${r.id} · ${r.fill ? Math.round(r.fill.limiting * 100) : '?'} % · ${r.motion}</figcaption></figure>`,
      )
      .join('');
  writeFileSync(path.join(out, `sheet-${format}.html`), html);
  await page.goto(`file://${path.join(out, `sheet-${format}.html`)}`);
  await page.waitForTimeout(500);
  await page.screenshot({
    path: path.join(out, `sheet-${format}.jpg`),
    type: 'jpeg',
    quality: 70,
    fullPage: true,
  });
  await page.close();
}

mkdirSync(out, { recursive: true });
const lock = acquire(defaultLockPath(), MISSION, { ttlMinutes: 120 });
if (!lock.ok) {
  console.error(`GPU lock held by ${lock.record?.mission}`);
  process.exit(3);
}
let browser;
const report = { base, query, at: AT, startedAt: new Date().toISOString(), shots: [] };
try {
  browser = await chromium.launch({
    headless: false,
    args: ['--enable-unsafe-webgpu', '--allow-file-access-from-files'],
  });
  report.browser = browser.version();
  for (const format of formats)
    for (const item of routes) {
      let row;
      try {
        row = await shoot(browser, item, format);
      } catch (error) {
        row = { id: item.id, format, error: error.message };
        process.exitCode = 1;
      }
      report.shots.push(row);
      console.log(
        `${item.id}/${format}: ${row.error ?? `fill ${Math.round((row.fill?.limiting ?? 0) * 100)} %, motion ${row.motion}, at ${row.frozenAt.toFixed(2)} s`}`,
      );
      writeFileSync(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
    }
  for (const format of formats)
    await sheet(
      browser,
      report.shots.filter((r) => r.format === format && !r.error),
      format,
    );
} finally {
  await browser?.close();
  release(defaultLockPath(), MISSION);
  report.finishedAt = new Date().toISOString();
  writeFileSync(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
}
