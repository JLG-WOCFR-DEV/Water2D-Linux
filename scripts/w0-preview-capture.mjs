#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.argv[2];
if (!base || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)) throw new Error('Supply an existing local Portly preview URL');
const out = 'docs/refonte-2026-10/preview';
mkdirSync(out, { recursive: true });
const scenes = [
  ['2d-repos', 'mode=2d&pcount=3200'], ['2d-objets', 'mode=2d&pcount=3200&duck&ball'],
  ['3d-repos', 'mode=3d&pcount=6000&renderer=ssfr&cameraangle=oblique'],
  ['3d-nage', 'mode=3d&pcount=6000&renderer=ssfr&cameraangle=underwater'],
  ['3d-nuit', 'mode=3d&pcount=6000&renderer=ssfr&ambiance=nuit'],
  ['flex-ballon', 'mode=flex&pcount=6000&renderer=ssfr&ball']
];
const results = [];
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
try {
  for (const [id, query] of scenes) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    try {
      await page.goto(`${base}/?${query}`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__gpuHealth?.().ready, null, { timeout: 60_000 });
      await page.evaluate(() => {
        if (window.__benchmark2D) window.__benchmark2D.setPaused(true);
        else if (!window.__gpuHealth().paused) document.getElementById('o_pause').click();
      });
      await page.waitForFunction(() => !window.__gpuHealth().queuePending);
      await page.evaluate(async () => {
        if (window.__benchmark2D) await window.__benchmark2D.renderCurrent();
        else await window.__ink3D.capture();
      });
      const health = await page.evaluate(() => window.__gpuHealth());
      errors.push(...[health.fatalGpuError, health.rendererError, health.simulationError].filter(Boolean));
      await page.screenshot({ path: `${out}/${id}.png` });
      results.push({ id, query, health, errors });
      console.log(JSON.stringify({ id, errors }));
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
writeFileSync(`${out}/captures.json`, JSON.stringify({ build: 'npm run verify / vite build', base, measuredPerformance: false,
  humanAccepted: false, note: 'Six vues de l’application legacy construite, sans nouvelle fonctionnalité W0. Pause après readiness ; aucun N simulé commun revendiqué.', results }, null, 2) + '\n');
if (results.some(scene => scene.errors.length) || results.length !== 6) process.exitCode = 1;
