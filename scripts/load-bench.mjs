#!/usr/bin/env node
// A4: what the production build loads before the first image, and how long each loading stage lasts.
// Serves a built `dist/` itself (Vite preview, or a plain static server under a sub-folder), so run it under Portly:
//   portly temp 'node scripts/load-bench.mjs --dist dist --routes atelier,miel' --path <worktree> --timeout 30m
// Bytes do not depend on the machine's load; durations are measurements only with --gpu-idle (scripts/gpu-idle.mjs).
// --capture freezes the animation loop and saves each run's first frame (tick 0), for scripts/next-image-compare.mjs.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
import { waitForIdleGpu } from './gpu-idle.mjs';
import {
  barSteps,
  bytesBefore,
  markdownTable,
  parseLoadBenchArgs,
  routeHash,
  stageDurations,
} from './loadBenchCore.mjs';

const MISSION = `load-bench:${process.pid}`;
const usage =
  'node scripts/load-bench.mjs [--dist dist] [--routes atelier,miel] [--caches cold,warm] [--repeat 1] [--gpu-idle] [--server vite|static] [--prefix /a/b/] [--capture] [--out output/load-bench/<time>]';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
};

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

/** A host that knows nothing of the app: files under `prefix`, no compression, no rewrite. */
async function staticServer(dist, prefix) {
  const port = await freePort();
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://local');
    if (!url.pathname.startsWith(prefix)) {
      response.writeHead(404).end();
      return;
    }
    const root = path.resolve(dist);
    let file = path.resolve(
      root,
      `.${path.posix.sep}${decodeURIComponent(url.pathname.slice(prefix.length))}`,
    );
    if (file !== root && !file.startsWith(root + path.sep)) {
      response.writeHead(403).end();
      return;
    }
    if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream',
      'Content-Length': statSync(file).size,
      'Cache-Control': 'no-cache',
    });
    createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${port}${prefix}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function viteServer(dist) {
  const { preview } = await import('vite');
  const port = await freePort();
  const server = await preview({
    configFile: false,
    root: process.cwd(),
    logLevel: 'warn',
    build: { outDir: path.resolve(dist) },
    preview: { host: '127.0.0.1', port, strictPort: true, open: false },
  });
  return { url: `http://127.0.0.1:${port}/`, close: () => server.close() };
}

/**
 * Installed before the app: stage texts and percentages of the loading screen, pipelines created and resolved. With
 * `freeze`, animation frames never run, so the canvas keeps the runtime's first frame (tick 0) for --capture.
 */
function instrument({ freeze }) {
  const state = {
    transitions: [],
    pipelines: { created: 0, resolved: 0, lastResolvedAt: 0 },
    shaderModules: 0,
    gpuErrors: [],
    readyAt: null,
  };
  window.__loadBench = state;
  const watch = () => {
    const stage = document.querySelector('.loading-stage')?.textContent ?? null;
    const percent = Number(document.querySelector('.loading-progress')?.getAttribute('aria-valuenow') ?? NaN);
    const last = state.transitions[state.transitions.length - 1];
    if (stage !== null && (!last || last.stage !== stage || last.percent !== percent))
      state.transitions.push({ at: performance.now(), stage, percent });
  };
  new MutationObserver(watch).observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['aria-valuenow'],
  });
  const ready = () =>
    !!document.querySelector('canvas.liquid-workshop-canvas') &&
    !document.querySelector('.loading-view') &&
    !!document.querySelector('.liquid-workshop .time-bar-rate:not(:disabled)');
  if (freeze) {
    window.requestAnimationFrame = () => 0;
    window.cancelAnimationFrame = () => {};
  }
  const timer = setInterval(() => {
    if (ready()) {
      state.readyAt = performance.now();
      clearInterval(timer);
    }
  }, 4);
  if (!globalThis.GPUDevice) return;
  for (const name of ['createComputePipelineAsync', 'createRenderPipelineAsync']) {
    const original = GPUDevice.prototype[name];
    GPUDevice.prototype[name] = function (...args) {
      state.pipelines.created++;
      return original.apply(this, args).then((pipeline) => {
        state.pipelines.resolved++;
        state.pipelines.lastResolvedAt = performance.now();
        return pipeline;
      });
    };
  }
  const createShaderModule = GPUDevice.prototype.createShaderModule;
  GPUDevice.prototype.createShaderModule = function (...args) {
    state.shaderModules++;
    return createShaderModule.apply(this, args);
  };
  const requestDevice = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (...args) {
    const device = await requestDevice.apply(this, args);
    device.addEventListener('uncapturederror', (event) => state.gpuErrors.push(event.error.message));
    return device;
  };
}

async function measure(context, base, route, cache, captureDir, repeat) {
  const page = await context.newPage();
  const run = { route, cache, pageErrors: [], consoleErrors: [] };
  page.on('pageerror', (error) => run.pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') run.consoleErrors.push(message.text());
  });
  try {
    await page.bringToFront();
    const response = await page.goto(`${base}${routeHash(route)}`, {
      waitUntil: 'domcontentloaded',
      timeout: 120_000,
    });
    if (!response?.ok()) throw new Error(`HTTP ${response?.status() ?? 'unavailable'}`);
    await page.waitForFunction(() => window.__loadBench?.readyAt !== null, undefined, {
      timeout: 180_000,
      polling: 100,
    });
    await page.waitForTimeout(1500); // late requests (deferred menus, idle prefetch) land after ready, counted apart
    if (captureDir) {
      // A compositor screenshot reads WebGPU pixels (scripts/liquid-smoke.mjs); the frozen loop leaves the first frame.
      const canvas = page.locator('canvas.liquid-workshop-canvas'),
        clip = await canvas.boundingBox();
      if (!clip || clip.width <= 0 || clip.height <= 0) throw new Error('Canvas has no visible rectangle');
      await page.addStyleTag({
        content:
          'body * { visibility: hidden !important; } canvas.liquid-workshop-canvas { visibility: visible !important; }',
      });
      run.capture = path.join(captureDir, `${route}-${cache}${repeat ? `-${repeat}` : ''}.png`);
      await page.screenshot({ path: run.capture, clip });
    }
    const probe = await page.evaluate(() => ({
      state: window.__loadBench,
      entries: [
        ...performance.getEntriesByType('navigation'),
        ...performance.getEntriesByType('resource'),
      ].map((e) => ({
        name: e.name,
        entryType: e.entryType,
        transferSize: e.transferSize,
        decodedBodySize: e.decodedBodySize,
        encodedBodySize: e.encodedBodySize,
        responseEnd: e.responseEnd,
        startTime: e.startTime,
      })),
    }));
    Object.assign(run, {
      readyAt: probe.state.readyAt,
      transitions: probe.state.transitions,
      pipelines: probe.state.pipelines,
      shaderModules: probe.state.shaderModules,
      gpuErrors: probe.state.gpuErrors,
      bytes: bytesBefore(probe.entries, probe.state.readyAt),
      stages: stageDurations(probe.state.transitions, probe.state.readyAt),
      barSteps: barSteps(probe.state.transitions),
      resources: probe.entries.map((e) => ({
        path: new URL(e.name).pathname,
        transfer: e.transferSize,
        decoded: e.decodedBodySize,
        startMs: Math.round(e.startTime),
        endMs: Math.round(e.responseEnd),
      })),
    });
  } catch (error) {
    run.error = error instanceof Error ? error.message : String(error);
  } finally {
    await page.close();
  }
  return run;
}

async function bench(options) {
  mkdirSync(options.out, { recursive: true });
  const report = {
    schemaVersion: 1,
    startedAt: new Date().toISOString(),
    options,
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    trackedChanges: execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {
      encoding: 'utf8',
    }).trim(),
    qualified: options.gpuIdle,
    runs: [],
  };
  const server =
    options.server === 'vite'
      ? await viteServer(options.dist)
      : await staticServer(options.dist, options.prefix);
  report.base = server.url;
  const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
  report.browserVersion = browser.version();
  try {
    for (let repeat = 0; repeat < options.repeat; repeat++)
      for (const route of options.routes) {
        // A fresh context has an empty HTTP cache; the warm run reopens the page in the same context.
        const context = await browser.newContext({
          viewport: { width: 1280, height: 800 },
          deviceScaleFactor: 1,
        });
        await context.addInitScript(instrument, { freeze: options.capture });
        try {
          for (const cache of options.caches) {
            if (options.gpuIdle)
              await waitForIdleGpu(path.join(options.out, 'gpu-idle.jsonl'), `${route}:${cache}`);
            const run = await measure(
              context,
              server.url,
              route,
              cache,
              options.capture ? path.resolve(options.out) : null,
              repeat,
            );
            report.runs.push({ ...run, repeat });
            console.log(
              `${route} ${cache}: ${run.error ?? `${(run.bytes.total.transfer / 1e6).toFixed(2)} MB before ready, ${(run.readyAt / 1000).toFixed(1)} s, ${run.pipelines.created} pipelines`}`,
            );
          }
        } finally {
          await context.close();
        }
      }
  } finally {
    await browser.close();
    await server.close();
  }
  report.finishedAt = new Date().toISOString();
  report.valid =
    report.runs.length > 0 &&
    report.runs.every(
      (run) => !run.error && !run.pageErrors.length && !run.consoleErrors.length && !run.gpuErrors.length,
    );
  writeFileSync(path.join(options.out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  const table = markdownTable(
    report.runs.filter((run) => !run.error),
    { qualified: options.gpuIdle },
  );
  writeFileSync(path.join(options.out, 'table.md'), `${table}\n`);
  console.log(table);
  console.log(`JSON: ${path.join(options.out, 'report.json')}`);
  return report.valid ? 0 : 1;
}

let options;
try {
  options = parseLoadBenchArgs(process.argv.slice(2));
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
      process.exitCode = await bench(options);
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
