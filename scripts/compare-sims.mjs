#!/usr/bin/env node
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { accessSync, constants, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { acquire, defaultLockPath, readLock, release } from './gpu-lock.mjs';
import { detectRenderedImage } from './measureStartupCore.mjs';
import { capturePlan, COMPARE_READY_TIMEOUT_MS as READY_TIMEOUT_MS, CompareUsageError, comparisonJson, createComparisonHtml, createComparisonReport, gateSceneIdsFromSource, parseCompareArgs } from './compareSimsCore.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MISSION = 'V2-18';
function usage() {
  console.error('Usage: node scripts/compare-sims.mjs [--base http://127.0.0.1:4186] [--chromium <chemin>] [--settle-seconds 5] [--legacy-route /?mode=3d] [--out output/compare] [--only <id>]...');
}

async function canvasSample(page) {
  return page.evaluate(() => {
    const canvases = [...document.querySelectorAll('canvas')].map(canvas => {
      const rect = canvas.getBoundingClientRect(), style = getComputedStyle(canvas);
      const clip = { x: Math.max(0, rect.left), y: Math.max(0, rect.top), width: Math.min(innerWidth, rect.right) - Math.max(0, rect.left), height: Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top) };
      return { canvas, clip, area: style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0 ? Math.max(0, clip.width) * Math.max(0, clip.height) : 0 };
    }).filter(item => item.area > 0).sort((a, b) => b.area - a.area);
    const loading = !!document.querySelector('.loading-view') || [...document.querySelectorAll('body *')].some(element => {
      const direct = [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join(' ');
      const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
      return /Préparation du bassin|Preparing/i.test(direct) && rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
    });
    if (!canvases.length) return { loading };
    const { canvas, clip } = canvases[0];
    try {
      const sample = document.createElement('canvas'); sample.width = sample.height = 32;
      const context = sample.getContext('2d', { willReadFrequently: true });
      context.drawImage(canvas, 0, 0, 32, 32);
      return { loading, clip, pixels: [...context.getImageData(0, 0, 32, 32).data] };
    } catch { return { loading, clip }; }
  });
}

async function canvasScreenshot(page, clip, timeout, file) {
  const style = await page.addStyleTag({ content: 'html,body{background:#000!important}body *{visibility:hidden!important}canvas{visibility:visible!important}' });
  try { return await page.screenshot({ clip, timeout, ...(file ? { path: file } : {}) }); }
  finally { await style.evaluate(node => node.remove()); }
}

async function waitReady(page, start) {
  while (performance.now() - start < READY_TIMEOUT_MS) {
    const sample = await canvasSample(page);
    let image = detectRenderedImage(sample.pixels, null);
    if (!image && sample.clip) {
      const png = await canvasScreenshot(page, sample.clip, Math.max(1, READY_TIMEOUT_MS - (performance.now() - start)));
      const pixels = await page.evaluate(async source => {
        const image = new Image(); image.src = `data:image/png;base64,${source}`; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32;
        const context = canvas.getContext('2d', { willReadFrequently: true }); context.drawImage(image, 0, 0, 32, 32);
        return [...context.getImageData(0, 0, 32, 32).data];
      }, png.toString('base64'));
      image = detectRenderedImage(null, pixels);
    }
    if (performance.now() - start >= READY_TIMEOUT_MS) break;
    if (image && !sample.loading) return;
    await page.waitForTimeout(Math.min(50, Math.max(1, READY_TIMEOUT_MS - (performance.now() - start))));
  }
  throw new Error('État prêt non atteint en 30 s.');
}

async function capture(browser, options, target, directory) {
  const result = { ...target, file: null, ready: false, errors: [] };
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, locale: 'fr-FR' });
  const page = await context.newPage();
  page.on('pageerror', error => result.errors.push(`page: ${error.message}`));
  page.on('console', message => { if (message.type() === 'error') result.errors.push(`console: ${message.text()}`); });
  try {
    await page.bringToFront();
    const start = performance.now();
    await page.goto(new URL(target.route, `${options.base}/`).href, { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT_MS });
    await waitReady(page, start);
    result.ready = true; result.readyMs = performance.now() - start;
    result.visibilityBefore = await page.evaluate(() => document.visibilityState);
    if (result.visibilityBefore !== 'visible') throw new Error('Page masquée avant le délai de stabilisation.');
    const settleStart = performance.now();
    await page.waitForTimeout(options.settleSeconds * 1000);
    result.settleActualMs = performance.now() - settleStart;
    result.visibility = await page.evaluate(() => document.visibilityState);
    if (result.visibility !== 'visible') throw new Error('Page masquée au moment de la capture.');
    const sample = await canvasSample(page);
    if (!sample.clip || sample.loading) throw new Error('Canevas indisponible ou chargement réapparu.');
    result.clip = sample.clip;
    await canvasScreenshot(page, sample.clip, READY_TIMEOUT_MS, path.join(directory, target.file));
    result.file = target.file; result.capturedAt = new Date().toISOString();
  } catch (error) { result.error = error.message; }
  finally { await context.close(); }
  console.error(`${target.id}: ${result.file && !result.error && !result.errors.length ? 'capturé' : 'échec'}`);
  return result;
}

export async function main(args = process.argv.slice(2)) {
  let options;
  try {
    options = parseCompareArgs(args);
    if (options.help) { usage(); return 0; }
    accessSync(options.chromium, constants.X_OK);
  } catch (error) { console.error(error.message); usage(); return 2; }
  const ids = gateSceneIdsFromSource(readFileSync(path.join(ROOT, 'src/next/content/scenes/index.ts'), 'utf8'));
  const experiences = JSON.parse(readFileSync(path.join(ROOT, 'src/next/content/experiences.json'), 'utf8')).experiences;
  let plan;
  try { plan = capturePlan(options, ids, experiences); }
  catch (error) { if (error instanceof CompareUsageError) { console.error(error.message); return 2; } throw error; }
  const response = await fetch(options.base, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Serveur indisponible : HTTP ${response.status}`);
  const startedAt = new Date().toISOString();
  const directory = path.resolve(options.out, startedAt.replace(/[:.]/g, '-'));
  mkdirSync(directory, { recursive: true });
  const metadata = { base: options.base, settleSeconds: options.settleSeconds, startedAt,
    commandCommit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim() };
  const lockPath = defaultLockPath();
  mkdirSync(path.dirname(lockPath), { recursive: true });
  if (readLock(lockPath)) { console.error('Verrou GPU occupé ; aucune capture lancée.'); return 3; }
  const locked = acquire(lockPath, MISSION);
  if (!locked.ok) { console.error(`Verrou GPU détenu par ${locked.record?.mission}.`); return 3; }
  let browser;
  const captures = [];
  try {
    browser = await chromium.launch({ executablePath: options.chromium, headless: false, args: ['--enable-unsafe-webgpu'] });
    metadata.browserVersion = browser.version();
    for (const target of plan) captures.push(await capture(browser, options, target, directory));
  } finally {
    try { await browser?.close(); } finally {
      if (!release(lockPath, MISSION).ok) throw new Error('Impossible de rendre le verrou GPU V2-18.');
    }
  }
  const report = createComparisonReport({ ...metadata, finishedAt: new Date().toISOString() }, plan, captures);
  writeFileSync(path.join(directory, 'report.json'), comparisonJson(report));
  writeFileSync(path.join(directory, 'index.html'), createComparisonHtml(report));
  console.log(`Page : ${path.join(directory, 'index.html')}`);
  return report.exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(code => { process.exitCode = code; }, error => { console.error(error.stack ?? error.message); process.exitCode = 1; });
}
