#!/usr/bin/env node
// Real runtime + renderer, with no product interface. Development throttle is a calibrated per-frame GPU wait.
// node scripts/liquid-governor.mjs --base http://127.0.0.1:4198 --throttle 40 --tiers default,low --seconds 12 --out output/p15/governor.json --gpu-idle output/p15/gpu.jsonl
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
import { waitForIdleGpu } from './gpu-idle.mjs';

const args = process.argv.slice(2),
  option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const base = option('--base', 'http://127.0.0.1:4198'),
  throttle = Number(option('--throttle', '40'));
const tiers = option('--tiers', 'default,low').split(','),
  seconds = Number(option('--seconds', '12'));
const out = option('--out', 'output/p15/governor.json'),
  idle = option('--gpu-idle', null);
const mission = `liquid-governor:${process.pid}`,
  lockPath = defaultLockPath();
if (!acquire(lockPath, mission, { ttlMinutes: 210 }).ok) {
  console.error('GPU lock held');
  process.exit(3);
}
let browser;
const results = [];
try {
  browser = await chromium.launch({
    headless: false,
    args: ['--enable-unsafe-webgpu', '--enable-webgpu-developer-features'],
  });
  for (const tier of tiers) {
    if (!acquire(lockPath, mission, { ttlMinutes: 210 }).ok) throw new Error('GPU lock renewal refused');
    if (idle) await waitForIdleGpu(idle, `${out}:${tier}:throttle=${throttle}`);
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage(),
      errors = [],
      calibrations = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
      if (message.text().startsWith('P15 GPU wait '))
        calibrations.push(JSON.parse(message.text().slice('P15 GPU wait '.length)));
    });
    await page.route('**/p15-runtime.html?**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<html><body style="margin:0"><canvas id="water"></canvas></body></html>',
      }),
    );
    await page.goto(`${base}/p15-runtime.html?tier=${tier}&throttle=${throttle}`);
    await page.bringToFront();
    const result = await page.evaluate(
      async ({ seconds }) => {
        const { LiquidRuntime } = await import('/src/next/liquid/runtime.ts');
        const { QUANTUM_SECONDS } = await import('/src/next/liquid/apic/ApicSim3d.ts');
        const { saveTierPreference } = await import('/src/next/liquid/api.ts');
        const { readTierPreference } = await import('/src/next/liquid/tier.ts');
        const { default: scene } = await import('/src/next/content/scenes/vagues.json?import');
        const canvas = document.getElementById('water');
        let runtime = new LiquidRuntime({ canvas, scene });
        runtime.resize(1280, 800, 1);
        const history = [];
        let last = 0;
        const detach = runtime.subscribe((status) => {
          const now = performance.now();
          if (now - last >= 250 && status.phase === 'ready') {
            history.push({
              wallSeconds: now / 1000,
              tick: status.tick,
              pace: status.pace,
              visible: document.visibilityState,
            });
            last = now;
          }
        });
        await runtime.start();
        if (runtime.status().phase !== 'ready') throw new Error(JSON.stringify(runtime.status()));
        let hiddenDuringRun = document.visibilityState !== 'visible';
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState !== 'visible') hiddenDuringRun = true;
        });
        const start = performance.now(),
          tick = runtime.status().tick;
        runtime.makeWave(1);
        await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
        const wallSeconds = (performance.now() - start) / 1000;
        const final = runtime.status(),
          suggested = final.pace.suggestedTier;
        const storageBefore = readTierPreference();
        let accepted = null;
        if (suggested) {
          const persisted = saveTierPreference(suggested);
          detach();
          runtime.dispose();
          // Remove the explicit tier: preference is read at the next load, while throttle remains identical.
          const url = new URL(location.href);
          url.searchParams.delete('tier');
          window.history.replaceState(null, '', url);
          runtime = new LiquidRuntime({ canvas, scene });
          runtime.resize(1280, 800, 1);
          await runtime.start();
          const restarted = runtime.status();
          accepted = {
            persisted,
            stored: readTierPreference(),
            phase: restarted.phase,
            pace: restarted.pace,
            particles: restarted.particles,
          };
        }
        detach();
        runtime.dispose();
        return {
          wallSeconds,
          simSeconds: (final.tick - tick) * QUANTUM_SECONDS,
          realTimeRatio: ((final.tick - tick) * QUANTUM_SECONDS) / wallSeconds,
          final,
          history,
          storageBefore,
          accepted,
          visible: document.visibilityState,
          hiddenDuringRun,
        };
      },
      { seconds },
    );
    results.push({ tier, throttleMs: throttle, ...result, calibrations, errors });
    await context.close();
    writeFileSync(out, JSON.stringify({ base, browserVersion: browser.version(), results }, null, 2) + '\n');
    console.log(
      JSON.stringify({
        tier,
        ratio: result.realTimeRatio,
        pace: result.final.pace,
        accepted: result.accepted,
        errors,
      }),
    );
  }
} finally {
  try {
    await browser?.close();
  } finally {
    release(lockPath, mission);
  }
}
const healthy = results.every(
  (r) =>
    !r.errors.length &&
    !r.hiddenDuringRun &&
    r.visible === 'visible' &&
    r.final.phase === 'ready' &&
    r.storageBefore === null,
);
const offered = results.find((r) => r.tier === 'default'),
  low = results.find((r) => r.tier === 'low');
const demonstrated =
  offered?.final.pace.suggestedTier === 'low' &&
  offered.accepted?.persisted &&
  offered.accepted.stored === 'low' &&
  offered.accepted.phase === 'ready' &&
  offered.accepted.pace.tier === 'low' &&
  low?.final.pace.realTimeRatio >= 0.8 &&
  low.final.pace.framesPerSecond >= 29.5;
process.exitCode = healthy && (!args.includes('--check') || demonstrated) ? 0 : 1;
