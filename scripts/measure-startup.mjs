#!/usr/bin/env node
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
import {
  StartupUsageError,
  createStartupMarkdown,
  detectRenderedImage,
  parseStartupArgs,
  summarizeNumbers,
  summarizeRouteRuns,
} from './measureStartupCore.mjs';

const MISSION = 'V2-03';
const IMAGE_THRESHOLD = 4;
const POLL_INTERVAL_MS = 50;
const READY_TIMEOUT_MS = 90_000;

function usage(message) {
  if (message) console.error(message);
  console.error('Usage: node scripts/measure-startup.mjs [--base http://127.0.0.1:4186] [--chromium <chemin>] [--route <id>=<chemin>]... [--repeat 3] [--frames 600] [--out output/measure-startup]');
}

function timestampName(now = new Date()) {
  const pad = value => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function gitCommit() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

async function assertServerResponds(base) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(base, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } catch (error) {
    throw new StartupUsageError(`Serveur indisponible à ${base} : ${error.message}`);
  } finally {
    clearTimeout(timer);
  }
}

async function sampleLargestCanvas(page) {
  return page.evaluate(() => {
    const candidates = Array.from(document.querySelectorAll('canvas')).map(canvas => {
      const rect = canvas.getBoundingClientRect(), style = getComputedStyle(canvas);
      const visibleWidth = Math.max(0, Math.min(rect.right, innerWidth) - Math.max(rect.left, 0));
      const visibleHeight = Math.max(0, Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0));
      const visible = style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0
        && visibleWidth > 0 && visibleHeight > 0;
      return { canvas, rect, area: visible ? visibleWidth * visibleHeight : 0 };
    }).filter(candidate => candidate.area > 0).sort((left, right) => right.area - left.area);
    if (!candidates.length) return { found: false };
    const { canvas, rect } = candidates[0];
    const clip = {
      x: Math.max(0, rect.left),
      y: Math.max(0, rect.top),
      width: Math.max(1, Math.min(rect.right, innerWidth) - Math.max(rect.left, 0)),
      height: Math.max(1, Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0)),
    };
    try {
      const sample = document.createElement('canvas');
      sample.width = 32; sample.height = 32;
      const context = sample.getContext('2d', { willReadFrequently: true });
      context.drawImage(canvas, 0, 0, 32, 32);
      return { found: true, pixels: Array.from(context.getImageData(0, 0, 32, 32).data), clip };
    } catch (error) {
      return { found: true, blocked: error instanceof Error ? error.message : String(error), clip };
    }
  });
}

// Capture only the canvases: every other element is hidden and the page background is forced to black
// for the duration of the screenshot, so UI overlays above an empty WebGPU canvas never count as a frame.
async function screenshotPixels(page, clip) {
  await page.evaluate(() => {
    const style = document.createElement('style');
    style.id = '__measureStartupCanvasOnly';
    style.textContent = 'html, body { background: #000 !important; } body * { visibility: hidden !important; } canvas { visibility: visible !important; }';
    document.head.append(style);
  });
  let png;
  try { png = await page.screenshot({ clip }); }
  finally { await page.evaluate(() => document.getElementById('__measureStartupCanvasOnly')?.remove()); }
  return page.evaluate(async source => {
    const image = new Image();
    image.src = `data:image/png;base64,${source}`;
    await image.decode();
    const sample = document.createElement('canvas');
    sample.width = 32; sample.height = 32;
    const context = sample.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, 32, 32);
    return Array.from(context.getImageData(0, 0, 32, 32).data);
  }, png.toString('base64'));
}

async function visibleLoadingText(page) {
  return page.evaluate(() => {
    const loading = /Préparation du bassin|Preparing/i;
    for (const element of document.querySelectorAll('body *')) {
      const directText = Array.from(element.childNodes)
        .filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent ?? '').join(' ');
      if (!loading.test(directText)) continue;
      const style = getComputedStyle(element), rect = element.getBoundingClientRect();
      if (style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0
        && rect.width > 0 && rect.height > 0) return true;
    }
    return false;
  });
}

async function waitUntilReady(page) {
  let firstImageMs = null, detection = null, usedScreenshotFallback = false;
  while (true) {
    const elapsedMs = await page.evaluate(() => performance.now());
    if (elapsedMs > READY_TIMEOUT_MS) return { timeout: true, firstImageMs, detection, usedScreenshotFallback };
    if (firstImageMs === null) {
      const sample = await sampleLargestCanvas(page);
      if (sample.found) {
        let screenshotSample = null;
        detection = detectRenderedImage(sample.pixels, screenshotSample, IMAGE_THRESHOLD);
        if (!detection && sample.clip) {
          usedScreenshotFallback = true;
          screenshotSample = await screenshotPixels(page, sample.clip);
          detection = detectRenderedImage(sample.pixels, screenshotSample, IMAGE_THRESHOLD);
        }
        if (detection) firstImageMs = elapsedMs;
      }
    }
    if (firstImageMs !== null && !(await visibleLoadingText(page))) {
      return {
        timeout: false,
        firstImageMs,
        readyMs: await page.evaluate(() => performance.now()),
        detection,
        usedScreenshotFallback,
      };
    }
    await page.waitForTimeout(POLL_INTERVAL_MS);
  }
}

async function measureFrames(page, count) {
  return page.evaluate(frameCount => new Promise(resolve => {
    const visibilityStart = document.visibilityState;
    if (visibilityStart !== 'visible') {
      resolve({ visibilityStart, visibilityEnd: document.visibilityState, intervals: [] });
      return;
    }
    const intervals = [];
    let previous;
    const timeout = setTimeout(() => resolve({
      visibilityStart, visibilityEnd: document.visibilityState, intervals, timeout: true,
    }), 90_000);
    const frame = timestamp => {
      if (previous !== undefined) intervals.push(timestamp - previous);
      previous = timestamp;
      if (intervals.length >= frameCount) {
        clearTimeout(timeout);
        resolve({ visibilityStart, visibilityEnd: document.visibilityState, intervals });
      } else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }), count);
}

async function exposedAdapter(page) {
  return page.evaluate(async () => {
    let info = globalThis.__gpuAdapter?.info;
    if (!info && navigator.gpu) {
      try { info = (await navigator.gpu.requestAdapter())?.info; } catch { /* optional metadata */ }
    }
    if (!info) return null;
    return Object.fromEntries(['vendor', 'architecture', 'device', 'description']
      .map(key => [key, info[key]]).filter(([, value]) => typeof value === 'string' && value));
  });
}

async function measureRun(browser, options, route, repeat) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const pageErrors = [], consoleErrors = [], gpuMessages = [];
  page.on('pageerror', error => {
    const message = error.message;
    pageErrors.push(message);
    if (/GPU/i.test(message)) gpuMessages.push(`pageerror: ${message}`);
  });
  page.on('console', message => {
    const text = message.text();
    if (message.type() === 'error') consoleErrors.push(text);
    if (/GPU/i.test(text)) gpuMessages.push(`${message.type()}: ${text}`);
  });
  const result = {
    repeat,
    valid: false,
    navigationUrl: new URL(route.path, `${options.base}/`).href,
    navigationStartedAt: new Date().toISOString(),
  };
  try {
    await page.bringToFront();
    const t0 = Date.now();
    await page.goto(result.navigationUrl, { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT_MS });
    result.navigationWallTimeOrigin = t0;
    result.performanceTimeOrigin = await page.evaluate(() => performance.timeOrigin);
    const ready = await waitUntilReady(page);
    Object.assign(result, ready);
    if (ready.timeout) return result;
    await page.waitForTimeout(2_000);
    await page.bringToFront();
    const cadence = await measureFrames(page, options.frames);
    result.visibilityStart = cadence.visibilityStart;
    result.visibilityEnd = cadence.visibilityEnd;
    result.measuredFrames = cadence.intervals.length;
    result.frameTiming = summarizeNumbers(cadence.intervals);
    if (cadence.visibilityStart !== 'visible' || cadence.visibilityEnd !== 'visible') result.invalid = 'hidden';
    else if (cadence.timeout || cadence.intervals.length !== options.frames) result.timeout = true;
    else result.valid = true;
    result.adapter = await exposedAdapter(page);
    return result;
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    return result;
  } finally {
    result.pageErrors = pageErrors;
    result.consoleErrors = consoleErrors;
    result.gpuMessages = gpuMessages;
    result.pageErrorCount = pageErrors.length + consoleErrors.length;
    result.gpuMessageCount = gpuMessages.length;
    await context.close();
  }
}

async function run(options) {
  await assertServerResponds(options.base);
  const report = {
    schemaVersion: 1,
    startedAt: new Date().toISOString(),
    base: options.base,
    chromium: options.chromium,
    repeat: options.repeat,
    frames: options.frames,
    commit: gitCommit(),
    routes: [],
  };
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: options.chromium,
      headless: false,
      args: ['--enable-unsafe-webgpu'],
    });
    report.browserVersion = browser.version();
    for (const route of options.routes) {
      const routeReport = { ...route, runs: [] };
      report.routes.push(routeReport);
      for (let repeat = 1; repeat <= options.repeat; repeat += 1) {
        const measured = await measureRun(browser, options, route, repeat);
        routeReport.runs.push(measured);
        if (!report.adapter && measured.adapter) report.adapter = measured.adapter;
        console.error(`${route.id} ${repeat}/${options.repeat}: ${measured.valid ? 'valid' : measured.timeout ? 'timeout' : measured.invalid ? `invalid: ${measured.invalid}` : `error: ${measured.error}`}`);
      }
      routeReport.summary = summarizeRouteRuns(routeReport.runs);
    }
  } finally {
    await browser?.close();
  }
  report.finishedAt = new Date().toISOString();
  const outputDirectory = path.resolve(options.out);
  mkdirSync(outputDirectory, { recursive: true });
  const prefix = path.join(outputDirectory, timestampName());
  const jsonPath = `${prefix}.json`, markdownPath = `${prefix}.md`;
  writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(markdownPath, createStartupMarkdown(report));
  console.log(`JSON: ${jsonPath}`);
  console.log(`Markdown: ${markdownPath}`);
  return report.routes.every(route => route.summary.validRuns > 0) ? 0 : 1;
}

let options;
try {
  options = parseStartupArgs(process.argv.slice(2));
} catch (error) {
  usage(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}

if (options?.help) {
  usage();
} else if (options) {
  let locked = false;
  try {
    const result = acquire(defaultLockPath(), MISSION);
    if (!result.ok) {
      console.error(`Verrou GPU refusé : détenteur ${result.record?.mission ?? 'inconnu'}.`);
      process.exitCode = 3;
    } else {
      locked = true;
      console.error(`Verrou GPU ${result.action} pour ${MISSION}.`);
      process.exitCode = await run(options);
    }
  } catch (error) {
    if (error instanceof StartupUsageError) {
      console.error(error.message);
      process.exitCode = 2;
    } else {
      console.error(error instanceof Error ? error.stack ?? error.message : String(error));
      process.exitCode = 1;
    }
  } finally {
    if (locked) {
      const result = release(defaultLockPath(), MISSION);
      console.error(result.ok ? `Verrou GPU libéré pour ${MISSION}.` : `Impossible de libérer le verrou GPU détenu par ${result.record?.mission ?? 'inconnu'}.`);
      if (!result.ok && process.exitCode === 0) process.exitCode = 3;
    }
  }
}
