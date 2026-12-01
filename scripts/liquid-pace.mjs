#!/usr/bin/env node
// Product pace: opens an experience per capacity tier, stirs the water with the mouse, and measures display frames and
// simulated time against wall time. Uses the shared GPU lock. Usage:
// --gpu-profile: development solver dispatch timings (?gpuProfile=1), summed by label over the measured seconds.
// node scripts/liquid-pace.mjs [--base http://127.0.0.1:4186] [--route vagues] [--tiers low,default,high] [--seconds 10] [--out output/liquid-pace.json] [--capture <dir>] [--query splashes=0] [--warm 3] [--still] [--dpr 1] [--gesture tank|screen]
// Native trace: --metal output/p12/trace --gpu-idle output/p12/gpu.jsonl [--metal-template 'Game Performance'].
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
import { waitForIdleGpu } from './gpu-idle.mjs';
import { installLiquidTrace } from './liquid-trace-browser.mjs';

const args = process.argv.slice(2),
  option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const base = option('--base', 'http://127.0.0.1:4186'),
  route = option('--route', 'vagues'),
  seconds = Number(option('--seconds', '10'));
const tiers = option('--tiers', 'low,default,high').split(','),
  out = option('--out', 'output/liquid-pace.json'),
  captureDir = option('--capture', null);
const warm = Number(option('--warm', '3')),
  still = args.includes('--still'),
  gesture = option('--gesture', 'tank');
// Device pixel ratio of the page: 2 is a Retina display, where the canvas has four times the pixels of DPR 1.
const dpr = Number(option('--dpr', '1'));
if (!(dpr >= 1 && dpr <= 3)) throw new Error('--dpr must be between 1 and 3');
// Native tracing is opt-in: retain the normal product workload and one encoder per image.
const metalDir = option('--metal', null),
  metalTemplate = option('--metal-template', 'Metal System Trace');
if (metalDir && !args.includes('--gpu-idle')) throw new Error('--metal requires --gpu-idle <JSONL>');
const gpuProfile = args.includes('--gpu-profile'); // O2: development solver timings in the product (?gpuProfile=1)
const extra =
  (option('--query', '') ? `&${option('--query', '')}` : '') +
  (metalDir ? '&trace=1' : '') +
  (gpuProfile ? '&gpuProfile=1' : '');
const clockSeconds = (text) =>
  Number(
    String(text)
      .replace(/[^\d,.-]/g, '')
      .replace(',', '.'),
  );

const lockPath = defaultLockPath(),
  mission = `liquid-pace:${process.pid}`,
  lock = acquire(lockPath, mission, { ttlMinutes: 210 });
if (!lock.ok) {
  console.error(`GPU lock held by ${lock.record?.mission}`);
  process.exit(3);
}
const results = [];
let browser, recorder, recording;
try {
  browser = await chromium.launch({
    headless: false,
    args: [
      '--enable-unsafe-webgpu',
      ...(metalDir ? ['--enable-dawn-features=use_user_defined_labels_in_backend'] : []),
    ],
  });
  for (const tier of tiers) {
    if (!acquire(lockPath, mission, { ttlMinutes: 210 }).ok) throw new Error('GPU lock renewal refused');
    if (args.includes('--gpu-idle'))
      await waitForIdleGpu(option('--gpu-idle', null), `${out}:${tier}:${still ? 'still' : 'stir'}`);
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: dpr,
    });
    if (metalDir) await context.addInitScript(installLiquidTrace);
    const page = await context.newPage(),
      errors = [];
    // Keep the loaded build stable while another worktree edits watched dependencies.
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
    let metal = null;
    try {
      await page.bringToFront();
      // A1: the opening is left out, so that the table stays comparable with the O2 reference (the stir is the load).
      await page.goto(`${base}/?tier=${tier}&opening=0${extra}#/play/${route}`, {
        waitUntil: 'domcontentloaded',
        timeout: 90_000,
      });
      await page.waitForFunction(
        () =>
          !!document.querySelector('canvas.liquid-workshop-canvas') &&
          !document.querySelector('.loading-view') &&
          !!document.querySelector('.time-bar-clock'),
        undefined,
        { timeout: 120_000 },
      );
      const box = await page.locator('canvas.liquid-workshop-canvas').boundingBox();
      // A1: the gesture is defined in the tank (a stroke across 36 % of its length at the resting water level, through its
      // centre), projected to the screen once the view is set, so that a change of camera framing does not change the
      // water it stirs. `--gesture screen` keeps the O2 stroke (screen centre, 55 % down, ±18 % of the canvas width).
      const tankStroke =
        gesture === 'screen'
          ? null
          : await page.evaluate(() => {
              const runtime = globalThis.__water2dDev?.runtime,
                scene = runtime?.options.scene;
              if (!scene?.tank) return null;
              const { min, max } = scene.tank.bounds,
                level = scene.initialFluidRegions?.[0]?.bounds.max[1] ?? (min[1] + max[1]) / 2;
              const cx = (min[0] + max[0]) / 2,
                cz = (min[2] + max[2]) / 2,
                half = 0.18 * (max[0] - min[0]);
              const a = runtime.screenPoint([cx - half, level, cz]),
                b = runtime.screenPoint([cx + half, level, cz]);
              return a && b ? [a, b] : null;
            });
      const [from, to] = tankStroke
        ? tankStroke.map(([x, y]) => [box.x + x, box.y + y])
        : [
            [box.x + box.width * 0.32, box.y + box.height * 0.55],
            [box.x + box.width * 0.68, box.y + box.height * 0.55],
          ];
      const stir = async (duration) => {
        const end = Date.now() + duration * 1000;
        while (Date.now() < end) {
          await page.mouse.move(from[0], from[1]);
          await page.mouse.down();
          await page.mouse.move(to[0], to[1], { steps: 12 });
          await page.mouse.move(from[0], from[1], { steps: 12 });
          await page.mouse.up();
        }
      };
      if (still) await page.waitForTimeout(warm * 1000);
      else await stir(warm);
      let recorded = null;
      if (metalDir) {
        mkdirSync(metalDir, { recursive: true });
        const trace = path.resolve(metalDir, `${route}-${tier}.trace`);
        const cdp = await browser.newBrowserCDPSession();
        const processes = await cdp.send('SystemInfo.getProcessInfo');
        await cdp.detach();
        metal = {
          template: metalTemplate,
          trace,
          processes,
          stdout: '',
          stderr: '',
          started: false,
          exitCode: null,
        };
        recorder = spawn('xcrun', [
          'xctrace',
          'record',
          '--template',
          metalTemplate,
          '--all-processes',
          '--time-limit',
          `${seconds}s`,
          '--output',
          trace,
          '--no-prompt',
        ]);
        let ready;
        const started = new Promise((resolve) => {
          ready = resolve;
        });
        recorder.stdout.on('data', (bytes) => {
          metal.stdout += bytes;
          if (/Ctrl-C to stop the recording/.test(metal.stdout)) {
            metal.started = true;
            ready();
          }
        });
        recorder.stderr.on('data', (bytes) => {
          metal.stderr += bytes;
        });
        recorded = new Promise((resolve) => {
          recorder.on('error', (error) => {
            metal.error = error.message;
            ready();
            resolve();
          });
          recorder.on('close', (code, signal) => {
            metal.exitCode = code;
            metal.signal = signal;
            ready();
            resolve();
          });
        });
        recording = recorded;
        await Promise.race([started, new Promise((resolve) => setTimeout(resolve, 15000))]);
        if (!metal.started || metal.exitCode !== null)
          throw new Error('Native recording did not start; see Metal recorder metadata');
      }
      await page.evaluate(() => {
        if (window.__liquidTrace) {
          window.__liquidTrace.frames = [];
          window.__liquidTrace.reads = [];
          window.__liquidTrace.readCpu = [];
          window.__liquidTrace.watching = true;
        }
        const frames = [];
        window.__pace = frames;
        window.__paceVisibility = {
          start: document.visibilityState,
          hidden: document.visibilityState !== 'visible',
        };
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState !== 'visible') window.__paceVisibility.hidden = true;
        });
        // F1b: the render scale the runtime publishes on the canvas, one reading per display frame.
        const canvas = document.querySelector('canvas.liquid-workshop-canvas'),
          scales = [];
        window.__paceScales = scales;
        const tick = (time) => {
          frames.push(time);
          scales.push(Number(canvas?.dataset.renderScale ?? NaN));
          if (frames.length < 100000) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      const simStart = clockSeconds(await page.locator('.time-bar-clock').textContent()),
        wallStart = Date.now();
      if (gpuProfile) await page.evaluate(() => globalThis.__water2dDev?.runtime.takeGpuProfile());
      if (still) await page.waitForTimeout(seconds * 1000);
      else await stir(seconds);
      const kernels = gpuProfile
        ? await page.evaluate(() => globalThis.__water2dDev?.runtime.takeGpuProfile() ?? null)
        : undefined;
      const simEnd = clockSeconds(await page.locator('.time-bar-clock').textContent()),
        wall = (Date.now() - wallStart) / 1000;
      const frames = await page.evaluate(() => window.__pace);
      const scales = (await page.evaluate(() => window.__paceScales)).filter(Number.isFinite);
      const renderScale = scales.length
        ? {
            min: Math.min(...scales),
            max: Math.max(...scales),
            mean: scales.reduce((a, b) => a + b, 0) / scales.length,
            last: scales.at(-1),
            changes: scales.filter((scale, i) => i > 0 && scale !== scales[i - 1]).length,
          }
        : null;
      const visibility = await page.evaluate(() => ({
        ...window.__paceVisibility,
        end: document.visibilityState,
      }));
      if (metal) {
        metal.cpu = await page.evaluate(() => {
          const state = window.__liquidTrace;
          if (state) state.watching = false;
          return state;
        });
        if (!metal.cpu?.frames.length) errors.push('No CPU frame trace collected');
        if (metal.cpu?.gpuErrors.length) errors.push(...metal.cpu.gpuErrors);
        writeFileSync(
          path.resolve(metalDir, `${route}-${tier}-cpu.json`),
          JSON.stringify(metal.cpu ?? null, null, 2) + '\n',
        );
        delete metal.cpu;
      }
      if (recorded) {
        await recorded;
        recorder = null;
        recording = null;
        writeFileSync(
          path.resolve(metalDir, `${route}-${tier}-record.json`),
          JSON.stringify(metal, null, 2) + '\n',
        );
      }
      if (visibility.hidden || visibility.end !== 'visible')
        errors.push('Pace tab was hidden during measurement');
      let capture = null;
      if (captureDir) {
        // Right after the stir: the same gesture history at every tier. Compositor screenshot of the WebGPU canvas only.
        mkdirSync(captureDir, { recursive: true });
        await page.addStyleTag({
          content:
            'body * { visibility: hidden !important; } canvas.liquid-workshop-canvas { visibility: visible !important; }',
        });
        capture = path.join(path.resolve(captureDir), `${route}-${tier}.png`);
        await page.screenshot({ path: capture, clip: box });
      }
      const intervals = frames
        .slice(1)
        .map((t, i) => t - frames[i])
        .sort((a, b) => a - b);
      const pick = (q) => intervals[Math.min(intervals.length - 1, Math.floor(q * intervals.length))];
      results.push({
        tier,
        route,
        dpr,
        wallSeconds: wall,
        simSeconds: simEnd - simStart,
        realTimeRatio: (simEnd - simStart) / wall,
        frames: intervals.length,
        fps: intervals.length / wall,
        frameMsP50: pick(0.5),
        frameMsP95: pick(0.95),
        renderScale,
        visibility,
        capture,
        errors,
        ...(metal ? { metal } : {}),
        ...(kernels !== undefined ? { kernels } : {}),
      });
    } catch (error) {
      if (recorder) {
        recorder.kill('SIGINT');
        await recording;
        recorder = null;
        recording = null;
      }
      if (metal)
        writeFileSync(
          path.resolve(metalDir, `${route}-${tier}-record.json`),
          JSON.stringify(metal, null, 2) + '\n',
        );
      results.push({
        tier,
        route,
        error: error instanceof Error ? error.message : String(error),
        errors,
        ...(metal ? { metal } : {}),
      });
    } finally {
      await context.close();
    }
    console.log(JSON.stringify(results[results.length - 1]));
  }
} finally {
  recorder?.kill('SIGINT');
  await recording;
  await browser?.close();
  release(lockPath, mission);
}
writeFileSync(
  out,
  JSON.stringify({ base, route, seconds, dpr, browserVersion: browser.version(), results }, null, 2) + '\n',
);
process.exitCode = results.every(
  (row) => !row.error && row.errors.length === 0 && (!row.metal || row.metal.exitCode === 0),
)
  ? 0
  : 1;
