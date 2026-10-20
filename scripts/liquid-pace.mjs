#!/usr/bin/env node
// Product pace: opens an experience per capacity tier, stirs the water with the mouse, and measures display frames and
// simulated time against wall time. Uses the shared GPU lock. Usage:
// node scripts/liquid-pace.mjs [--base http://127.0.0.1:4186] [--route vagues] [--tiers low,default,high] [--seconds 10] [--out output/liquid-pace.json] [--capture <dir>] [--query splashes=0] [--warm 3] [--still]
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
import { waitForIdleGpu } from './gpu-idle.mjs';

const args = process.argv.slice(2), option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const base = option('--base', 'http://127.0.0.1:4186'), route = option('--route', 'vagues'), seconds = Number(option('--seconds', '10'));
const tiers = option('--tiers', 'low,default,high').split(','), out = option('--out', 'output/liquid-pace.json'), captureDir = option('--capture', null);
const warm = Number(option('--warm', '3')), still = args.includes('--still');
const extra = option('--query', '') ? `&${option('--query', '')}` : '';
const clockSeconds = text => Number(String(text).replace(/[^\d,.-]/g, '').replace(',', '.'));

const lockPath = defaultLockPath(), mission = `liquid-pace:${process.pid}`, lock = acquire(lockPath, mission, { ttlMinutes: 30 });
if (!lock.ok) { console.error(`GPU lock held by ${lock.record?.mission}`); process.exit(3); }
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
const results = [];
try {
  for (const tier of tiers) {
    if (args.includes('--gpu-idle')) await waitForIdleGpu(option('--gpu-idle', null), `${out}:${tier}:${still ? 'still' : 'stir'}`);
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await context.newPage(), errors = [];
    // Keep the loaded build stable while another worktree edits watched dependencies.
    await page.route('**/@vite/client', route => route.fulfill({ contentType: 'application/javascript', body: `
      const styles = new Map();
      export function createHotContext() { return { data: {}, accept(){}, dispose(){}, prune(){}, invalidate(){}, on(){}, off(){}, send(){} }; }
      export function updateStyle(id, css) { let style = styles.get(id); if (!style) { style = document.createElement('style'); styles.set(id, style); document.head.append(style); } style.textContent = css; }
      export function removeStyle(id) { styles.get(id)?.remove(); styles.delete(id); }
      export function injectQuery(url, query) { return url + (url.includes('?') ? '&' : '?') + query; }
    ` }));
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    try {
      await page.bringToFront();
      await page.goto(`${base}/?tier=${tier}${extra}#/play/${route}`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
      await page.waitForFunction(() => !!document.querySelector('canvas.liquid-workshop-canvas') && !document.querySelector('.loading-view')
        && !!document.querySelector('.time-bar-clock'), undefined, { timeout: 120_000 });
      const box = await page.locator('canvas.liquid-workshop-canvas').boundingBox();
      const cx = box.x + box.width / 2, cy = box.y + box.height * 0.55, reach = box.width * 0.18;
      const stir = async duration => {
        const end = Date.now() + duration * 1000;
        while (Date.now() < end) {
          await page.mouse.move(cx - reach, cy); await page.mouse.down();
          await page.mouse.move(cx + reach, cy, { steps: 12 }); await page.mouse.move(cx - reach, cy, { steps: 12 }); await page.mouse.up();
        }
      };
      if (still) await page.waitForTimeout(warm * 1000); else await stir(warm);
      await page.evaluate(() => {
        const frames = []; window.__pace = frames;
        window.__paceVisibility = { start: document.visibilityState, hidden: document.visibilityState !== 'visible' };
        document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') window.__paceVisibility.hidden = true; });
        const tick = time => { frames.push(time); if (frames.length < 100000) requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
      });
      const simStart = clockSeconds(await page.locator('.time-bar-clock').textContent()), wallStart = Date.now();
      if (still) await page.waitForTimeout(seconds * 1000); else await stir(seconds);
      const simEnd = clockSeconds(await page.locator('.time-bar-clock').textContent()), wall = (Date.now() - wallStart) / 1000;
      const frames = await page.evaluate(() => window.__pace);
      const visibility = await page.evaluate(() => ({ ...window.__paceVisibility, end: document.visibilityState }));
      if (visibility.hidden || visibility.end !== 'visible') errors.push('Pace tab was hidden during measurement');
      let capture = null;
      if (captureDir) {
        // Right after the stir: the same gesture history at every tier. Compositor screenshot of the WebGPU canvas only.
        mkdirSync(captureDir, { recursive: true });
        await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas.liquid-workshop-canvas { visibility: visible !important; }' });
        capture = path.join(path.resolve(captureDir), `${route}-${tier}.png`);
        await page.screenshot({ path: capture, clip: box });
      }
      const intervals = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
      const pick = q => intervals[Math.min(intervals.length - 1, Math.floor(q * intervals.length))];
      results.push({ tier, route, wallSeconds: wall, simSeconds: simEnd - simStart, realTimeRatio: (simEnd - simStart) / wall,
        frames: intervals.length, fps: intervals.length / wall, frameMsP50: pick(0.5), frameMsP95: pick(0.95), visibility, capture, errors });
    } catch (error) {
      results.push({ tier, route, error: error instanceof Error ? error.message : String(error), errors });
    } finally { await context.close(); }
    console.log(JSON.stringify(results[results.length - 1]));
  }
} finally {
  await browser.close();
  release(lockPath, mission);
}
writeFileSync(out, JSON.stringify({ base, route, seconds, results }, null, 2) + '\n');
process.exitCode = results.every(row => !row.error && row.errors.length === 0) ? 0 : 1;
