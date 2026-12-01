#!/usr/bin/env node
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
import { liquidSmokeVerdict, parseLiquidSmokeArgs } from './liquidSmokeCore.mjs';

const MISSION = `liquid-smoke:${process.pid}`;
const usage =
  'node scripts/liquid-smoke.mjs [--base http://127.0.0.1:4186] [--routes calme,lacher-balle,vagues] [--seconds 8] [--out output/liquid-smoke/<timestamp>]';

async function smokeRoute(browser, options, route) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  // Install before application code so runtime fault handling cannot hide uncaptured GPU errors.
  await context.addInitScript(() => {
    const state = { gpuErrors: [], deviceCount: 0, hiddenDuringRun: false, watching: false, adapter: null };
    window.__liquidSmoke = state;
    document.addEventListener('visibilitychange', () => {
      if (state.watching && document.visibilityState !== 'visible') state.hiddenDuringRun = true;
    });
    if (!globalThis.GPUAdapter) return;
    const requestDevice = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
      const device = await requestDevice.apply(this, args);
      state.deviceCount++;
      const info = this.info;
      if (info)
        state.adapter = {
          vendor: info.vendor,
          architecture: info.architecture,
          device: info.device,
          description: info.description,
        };
      device.addEventListener('uncapturederror', (event) => state.gpuErrors.push(event.error.message));
      void device.lost.then((info) => {
        if (info.reason !== 'destroyed') state.gpuErrors.push(`Device lost: ${info.message}`);
      });
      return device;
    };
  });
  const page = await context.newPage();
  const run = {
    route,
    ready: false,
    readyAtEnd: false,
    capture: null,
    visibilityStart: '',
    visibilityEnd: '',
    hiddenDuringRun: false,
    deviceCount: 0,
    pageErrors: [],
    consoleErrors: [],
    gpuErrors: [],
  };
  page.on('pageerror', (error) => run.pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') run.consoleErrors.push(message.text());
  });
  const ready = () =>
    !!document.querySelector('canvas.liquid-workshop-canvas') &&
    !document.querySelector('.loading-view') &&
    // The Challenge button exists before a runtime: it cannot prove that water has finished compiling.
    // TimeBar enables its rate control only for runtime.status().phase === 'ready'.
    !!document.querySelector('.liquid-workshop .time-bar-rate:not(:disabled)');
  try {
    await page.bringToFront();
    // P10: `atelier-boule` and the like are the drawer's workshop vignettes, `#/atelier/boule`.
    run.url = route.startsWith('atelier-')
      ? `${options.base}/#/atelier/${route.slice('atelier-'.length)}`
      : `${options.base}/#/play/${route}`;
    const response = await page.goto(run.url, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    if (!response?.ok()) throw new Error(`HTTP ${response?.status() ?? 'unavailable'}`);
    await page.waitForFunction(ready, undefined, { timeout: 90_000 });
    run.ready = true;
    run.visibilityStart = await page.evaluate(() => {
      window.__liquidSmoke.watching = true;
      return document.visibilityState;
    });
    await page.waitForTimeout(options.seconds * 1000);
    run.readyAtEnd = await page.evaluate(ready);
    run.visibilityEnd = await page.evaluate(() => document.visibilityState);
    const canvas = page.locator('canvas.liquid-workshop-canvas');
    const clip = await canvas.boundingBox();
    if (!clip || clip.width <= 0 || clip.height <= 0) throw new Error('Canvas has no visible rectangle');
    // A compositor screenshot reads WebGPU pixels; drawImage(canvas) can return a uniform image.
    await page.addStyleTag({
      content:
        'body * { visibility: hidden !important; } canvas.liquid-workshop-canvas { visibility: visible !important; }',
    });
    const capture = path.join(path.resolve(options.out), `${route}.png`);
    await page.screenshot({ path: capture, clip });
    run.capture = capture;
  } catch (error) {
    run.error = error instanceof Error ? error.message : String(error);
  } finally {
    try {
      const state = await page.evaluate(() => window.__liquidSmoke);
      Object.assign(run, {
        gpuErrors: state.gpuErrors,
        deviceCount: state.deviceCount,
        hiddenDuringRun: state.hiddenDuringRun,
        adapter: state.adapter,
      });
    } catch (error) {
      run.error ??= `Diagnostics unavailable: ${error.message}`;
    }
    await context.close();
  }
  return run;
}

async function runSmoke(options) {
  mkdirSync(options.out, { recursive: true });
  const report = {
    schemaVersion: 1,
    startedAt: new Date().toISOString(),
    base: options.base,
    seconds: options.seconds,
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    worktree: process.cwd(),
    trackedChanges: execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {
      encoding: 'utf8',
    }).trim(),
    routes: [],
    valid: false,
  };
  let browser;
  try {
    browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
    report.browserVersion = browser.version();
    for (const route of options.routes) {
      const result = await smokeRoute(browser, options, route);
      report.routes.push(result);
      console.log(`${route}: ${liquidSmokeVerdict([result], [route]) ? 'OK' : 'FAIL'}`);
    }
    report.valid = liquidSmokeVerdict(report.routes, options.routes);
  } catch (error) {
    report.error = error instanceof Error ? error.message : String(error);
  } finally {
    await browser?.close();
    report.finishedAt = new Date().toISOString();
    const destination = path.join(options.out, 'report.json');
    writeFileSync(destination, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`JSON: ${destination}`);
  }
  return report.valid ? 0 : 1;
}

let options;
try {
  options = parseLiquidSmokeArgs(process.argv.slice(2));
} catch (error) {
  console.error(`${error.message}\nUsage: ${usage}`);
  process.exitCode = 2;
}
if (options?.help) console.log(`Usage: ${usage}`);
else if (options) {
  let locked = false;
  try {
    const lock = acquire(defaultLockPath(), MISSION);
    if (!lock.ok) {
      console.error(`GPU lock held by ${lock.record?.mission}`);
      process.exitCode = 3;
    } else {
      locked = true;
      process.exitCode = await runSmoke(options);
    }
  } catch (error) {
    console.error(error.stack ?? error.message);
    process.exitCode = 1;
  } finally {
    if (locked && !release(defaultLockPath(), MISSION).ok) {
      console.error('GPU lock release refused');
      process.exitCode = 3;
    }
  }
}
