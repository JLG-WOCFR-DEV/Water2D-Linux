#!/usr/bin/env node
import { chromium } from 'playwright';
const base = (process.argv[2] || 'http://127.0.0.1:4186').replace(/\/$/, '');
const executablePath = process.argv[3] || chromium.executablePath();
const url = `${base}/?mode=2d&fps=60&homologated&prof&iterations=2&pingpongjacobi`;
const browser = await chromium.launch({
  executablePath, headless: false, args: ['--enable-unsafe-webgpu', '--no-sandbox'],
});
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('crash', () => errors.push('page crash'));
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
await page.waitForFunction(() => (
  typeof window.__simRef === 'function' && window.__simIsGpu === true && Boolean(window.__benchmark2D)
), null, { timeout: 60_000 });
const snap = await page.evaluate(() => ({
  n: window.__simRef()?.N,
  gpu: window.__simIsGpu,
  bench: !!window.__benchmark2D,
  boot: !!document.getElementById('boot'),
}));
console.log(JSON.stringify({ url, snap, errors }, null, 2));
await browser.close();
if (errors.length) process.exit(1);
