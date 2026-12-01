#!/usr/bin/env node
// A1–A3 review bench: the first view of a few experiences before (no opening, authored distance: `?opening=0&frame=0`)
// and after, on a wide screen and a phone, interface visible, at a fixed simulated instant; plus the catalogue and the
// drawer. Development server only (`globalThis.__water2dDev`), under the GPU lock; waits on simulated time.
//   node scripts/review-a13.mjs [--base=http://127.0.0.1:4186] [--out=docs/refonte-2026-10/revue/2026-11-10]
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split(/=(.*)/s).slice(0, 2)),
);
const base = args.base ?? 'http://127.0.0.1:4186',
  out = path.resolve(args.out ?? 'docs/refonte-2026-10/revue/2026-11-10');
const FORMATS = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
};
const SCENES = [
  { id: 'atelier', route: '#/atelier', at: 1.4 },
  { id: 'vagues', route: '#/play/vagues', at: 1.4 },
  { id: 'encre', route: '#/play/encre', at: 3 },
  { id: 'ondes-faraday', route: '#/play/ondes-faraday', at: 3 },
  { id: 'eureka', route: '#/play/eureka', at: 3 },
  { id: 'vague-solitaire', route: '#/play/vague-solitaire', at: 3 },
  { id: 'fontaines-croisees', route: '#/play/fontaines-croisees', at: 2 },
];
const ready = () =>
  !!document.querySelector('canvas.liquid-workshop-canvas') &&
  !document.querySelector('.loading-view') &&
  !!document.querySelector('.liquid-workshop .time-bar-rate:not(:disabled)');
const noReload = (route) =>
  route.fulfill({
    contentType: 'application/javascript',
    body: `export function createHotContext() { return { data: {}, accept(){}, dispose(){}, prune(){}, invalidate(){}, on(){}, off(){}, send(){} }; }
  export function updateStyle(id, css) { const s = document.createElement('style'); s.textContent = css; document.head.append(s); } export function removeStyle() {} export function injectQuery(url, query) { return url + (url.includes('?') ? '&' : '?') + query; }`,
  });

async function page(browser, format, { seenHint = true } = {}) {
  const context = await browser.newContext(FORMATS[format]);
  await context.addInitScript((seen) => {
    try {
      localStorage.setItem('water2d.tour', 'done');
      if (seen) localStorage.setItem('water2d.gestureHintSeen', '1');
    } catch {
      /* none */
    }
  }, seenHint);
  const tab = await context.newPage();
  await tab.route('**/@vite/client', noReload);
  return { context, tab };
}
async function scene(browser, item, format, before) {
  const { context, tab } = await page(browser, format);
  await tab.goto(`${base}/${before ? '?opening=0&frame=0' : ''}${item.route}`, {
    waitUntil: 'domcontentloaded',
    timeout: 180_000,
  });
  await tab.waitForFunction(ready, undefined, { timeout: 300_000 });
  await tab.waitForFunction((at) => globalThis.__water2dDev.runtime.status().simSeconds >= at, item.at, {
    timeout: 600_000,
    polling: 40,
  });
  await tab.evaluate(() => globalThis.__water2dDev.runtime.setTime({ paused: true }));
  await tab.waitForTimeout(800);
  const file = `${item.id}--${format}--${before ? 'avant' : 'apres'}.jpg`;
  await tab.screenshot({ path: path.join(out, file), type: 'jpeg', quality: 70 });
  await context.close();
  return file;
}
async function still(browser, name, format, hash, act) {
  const { context, tab } = await page(browser, format);
  await tab.goto(`${base}/${hash}`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await tab.waitForTimeout(1500);
  if (act) await act(tab);
  const file = `${name}--${format}.jpg`;
  await tab.screenshot({ path: path.join(out, file), type: 'jpeg', quality: 70 });
  await context.close();
  return file;
}

mkdirSync(out, { recursive: true });
const mission = `review-a13:${process.pid}`;
let lock = acquire(defaultLockPath(), mission, { ttlMinutes: 120 });
while (!lock.ok) {
  await new Promise((resolve) => setTimeout(resolve, 20_000));
  lock = acquire(defaultLockPath(), mission, { ttlMinutes: 120 });
}
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
const report = { base, startedAt: new Date().toISOString(), scenes: [], stills: [] };
try {
  for (const format of ['desktop', 'phone'])
    for (const item of SCENES) {
      try {
        report.scenes.push({
          id: item.id,
          format,
          at: item.at,
          avant: await scene(browser, item, format, true),
          apres: await scene(browser, item, format, false),
        });
      } catch (error) {
        report.scenes.push({ id: item.id, format, error: error.message });
        process.exitCode = 1;
      }
      console.log(JSON.stringify(report.scenes.at(-1)));
    }
  for (const format of ['desktop', 'phone']) {
    report.stills.push(await still(browser, 'catalogue', format, '#/play'));
    report.stills.push(
      await still(browser, 'tiroir', format, '#/play/vagues', (tab) =>
        tab
          .locator('.play-drawer-trigger')
          .click()
          .then(() => tab.waitForTimeout(800)),
      ),
    );
  }
  report.stills.push(
    await still(browser, 'defi-deplie', 'phone', '?mode=defi#/play/vague-solitaire', async (tab) => {
      await tab.waitForFunction(ready, undefined, { timeout: 300_000 });
      await tab.locator('.liquid-challenge-unfold').click();
      await tab.waitForTimeout(500);
    }),
  );
} finally {
  await browser.close();
  release(defaultLockPath(), mission);
  report.finishedAt = new Date().toISOString();
  writeFileSync(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
}
