#!/usr/bin/env node
// U3, A2: experience thumbnails from real captures of the simulation, at a simulated instant that shows the
// experience (A1 openings and framing included), the whole 1280×800 canvas (16:10) shrunk to a 320×200 JPEG with macOS
// `sips` (ffmpeg elsewhere) into src/next/content/thumbnails/. Development server only (`globalThis.__water2dDev`), under the GPU lock;
// waits on simulated time, so a busy GPU only makes it slower.
//   node scripts/capture-thumbnails.mjs [--base http://127.0.0.1:4186] [--only vagues,canard]
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const args = process.argv.slice(2),
  option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const base = option('--base', 'http://127.0.0.1:4186'),
  only = option('--only', null)?.split(',');
// Simulated seconds: splashes caught in flight, openings while they move, calm scenes once settled.
const SHOTS = [
  ['atelier', 1.4],
  ['calme', 3],
  ['lacher-balle', 1.6],
  ['bois-pierre', 1.5],
  ['vagues', 1.4],
  ['grand-splash', 2.2],
  ['canard', 1.6],
  ['gravite-lunaire', 3],
  ['gravite-inversee', 3],
  ['planete-eau', 6],
  ['seau-newton', 6],
  ['ondes-faraday', 14],
  ['soleil-caustiques', 2.3],
  ['fenetre-snell', 2],
  ['encre', 3],
  ['doigts-rayleigh', 8],
  ['ecume-bulles', 1.2],
  ['miel', 10],
  ['vinaigrette', 1.2],
  ['tour-densite', 3],
  ['eureka', 3],
  ['goutte-apesanteur', 3],
  ['fontaine-colladon', 4],
  ['atelier-boule', 6],
  ['atelier-vagues', 8],
  ['atelier-jet', 4], // P10 workshop vignettes (#/atelier/…)
  ['resonance-bac', 10],
  ['fontaines-croisees', 3],
  ['satellite', 6],
  ['vague-solitaire', 1.8], // P11 T5 « Forces »
  ['rupture-barrage', 0.7],
  ['courant-densite', 5],
  ['feuilles-the', 3],
  ['marees', 4], // P17 T6 « Écoulements »
  ['plage', 2],
  ['ile', 1.4],
  ['piscine', 3],
  ['piscine-nuit', 3], // Piscine LED de nuit: night LEDs glowing through ripples
  ['aquarium-table', 0.6], // Le galet et l'aquarium: seconds after the pebble is let go, its wave over the glass
  ['debordement', 6], // L'aquarium qui déborde: water running over the glass onto the desk
  ['fontaine-vasques', 8], // Fontaine: both basins spilling, the pool stirred
  ['bocal-rond', 2], // Bocal rond: the bowl at rest, the table seen through the water
  ['mer-lumineuse', 0.8], // La mer qui s'allume: one second into a held spout, the water over the rim
  ['canard-jet', 1.6], // Le canard sous le jet: the jet on the duck's back
  ['vases-communicants', 2],
  ['vanne', 4], // La vanne: the elbow, the red gate and the jet under it
  ['moulin', 4], // Le moulin à eau: both oak paddlewheels turning under the two-tier cascade
  ['ecluse', 3], // L'écluse: the duck below, both gates and the two levels
  ['siphon', 5], // Le siphon: the vessel below the crest, the column still running
  ['souffleur', 3.2], // Le souffleur: the first high jet
  ['canal-essai', 1.22], // Le canal d'essai: the first wave thrown up by the bar
  ['verre-eau', 2.6], // Le verre d'eau: the glass half full, the bubbles under the stream
  ['crique', 5.5], // La crique: a wave falling back white in the gully
  ['jets-torricelli', 4], // Jets de Torricelli: the three jets out, the basin still shallow
];
const urlOf = (route) =>
  route === 'atelier'
    ? `${base}/#/atelier`
    : route.startsWith('atelier-')
      ? `${base}/#/atelier/${route.slice('atelier-'.length)}`
      : `${base}/#/play/${route}`;
const ready = () =>
  !!document.querySelector('canvas.liquid-workshop-canvas') &&
  !document.querySelector('.loading-view') &&
  !!document.querySelector('.liquid-workshop .time-bar-rate:not(:disabled)');
const out = path.resolve('src/next/content/thumbnails'),
  work = path.resolve('output/thumbnails');
mkdirSync(out, { recursive: true });
mkdirSync(work, { recursive: true });

const mission = `capture-thumbnails:${process.pid}`;
let lock = acquire(defaultLockPath(), mission, { ttlMinutes: 120 });
while (!lock.ok) {
  await new Promise((resolve) => setTimeout(resolve, 20_000));
  lock = acquire(defaultLockPath(), mission, { ttlMinutes: 120 });
}
// Headless; on Linux the real GPU needs ANGLE on Vulkan (SwiftShader otherwise), as in review-bench.mjs.
const linuxGpu = [
  '--ignore-gpu-blocklist',
  '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan',
  '--use-angle=vulkan',
];
const browser = await chromium.launch({
  headless: true,
  args: ['--enable-unsafe-webgpu', ...(process.platform === 'linux' ? linuxGpu : [])],
});
try {
  for (let [route, seconds] of SHOTS) {
    if (only && !only.includes(route)) continue;
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
    });
    await context.addInitScript(() => {
      try {
        localStorage.setItem('water2d.tour', 'done');
        localStorage.setItem('water2d.gestureHintSeen', '1');
      } catch {
        /* no storage */
      }
    });
    const page = await context.newPage();
    // No hot reload while a worktree edits watched files (as liquid-pace.mjs does).
    await page.route('**/@vite/client', (r) =>
      r.fulfill({
        contentType: 'application/javascript',
        body: `export function createHotContext() { return { data: {}, accept(){}, dispose(){}, prune(){}, invalidate(){}, on(){}, off(){}, send(){} }; }
      export function updateStyle(id, css) { const s = document.createElement('style'); s.textContent = css; document.head.append(s); } export function removeStyle() {} export function injectQuery(url, query) { return url + (url.includes('?') ? '&' : '?') + query; }`,
      }),
    );
    try {
      await page.bringToFront();
      await page.goto(urlOf(route), { waitUntil: 'domcontentloaded', timeout: 180_000 });
      await page.waitForFunction(ready, undefined, { timeout: 300_000 });
      if (route === 'aquarium-table')
        seconds += await page.evaluate(() => {
          const { runtime } = globalThis.__water2dDev;
          runtime.releaseBody('body-0');
          return runtime.status().simSeconds;
        });
      if (route === 'mer-lumineuse') {
        // The gesture of the Gesture menu, at the middle of the water: without it the picture is black.
        const box = await page.locator('canvas.liquid-workshop-canvas').boundingBox();
        await page.evaluate(() =>
          globalThis.__water2dDev.runtime.setBrush({ shape: 'spout', radiusMetres: 0.03 }),
        );
        await page.mouse.move(box.x + box.width / 2, box.y + 0.28 * box.height);
        await page.mouse.down();
        seconds += await page.evaluate(() => globalThis.__water2dDev.runtime.status().simSeconds);
      }
      await page.waitForFunction((at) => globalThis.__water2dDev.runtime.status().simSeconds >= at, seconds, {
        timeout: 600_000,
        polling: 40,
      });
      await page.evaluate(() => globalThis.__water2dDev.runtime.setTime({ paused: true }));
      await page.waitForTimeout(800); // the paused frame keeps rendering: TAA settles on it
      await page.addStyleTag({
        content:
          'body * { visibility: hidden !important; } canvas.liquid-workshop-canvas { visibility: visible !important; }',
      });
      const png = path.join(work, `${route}.png`),
        jpg = path.join(out, `${route}.jpg`);
      await page.screenshot({
        path: png,
        clip: await page.locator('canvas.liquid-workshop-canvas').boundingBox(),
      });
      if (process.platform === 'darwin')
        execFileSync(
          'sips',
          ['-s', 'format', 'jpeg', '-s', 'formatOptions', '72', '-z', '200', '320', png, '--out', jpg],
          { stdio: 'ignore' },
        );
      else
        execFileSync(
          'ffmpeg',
          ['-y', '-v', 'error', '-i', png, '-vf', 'scale=320:200:flags=lanczos', '-q:v', '5', jpg],
          {
            stdio: 'ignore',
          },
        );
      console.log(`${route}: ${jpg} (${statSync(jpg).size} B)`);
    } catch (error) {
      console.error(`${route}: ${error.message}`);
      process.exitCode = 1;
    }
    await context.close();
  }
} finally {
  await browser.close();
  release(defaultLockPath(), mission);
}
