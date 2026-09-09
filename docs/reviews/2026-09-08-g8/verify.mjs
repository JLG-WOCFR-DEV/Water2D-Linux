#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const captures = join(here, 'captures');
const examples = join(here, '../../contracts/examples/c6');
mkdirSync(captures, { recursive: true });

const base = (process.argv[2] || 'http://127.0.0.1:5198').replace(/\/$/, '');
const executablePath = process.argv[3]
  || '/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

const report = {
  ticket: 'G8',
  ok: false,
  startedAt: new Date().toISOString(),
  base,
  chromium: executablePath,
  checks: [],
  errors: [],
};

function check(name, ok, detail) {
  report.checks.push({ name, ok, detail: detail ?? null });
  if (!ok) report.errors.push(`${name}: ${detail || 'échec'}`);
}

async function waitReady(page, timeout = 60_000) {
  await page.waitForFunction(() => {
    const h = window.__gpuHealth?.();
    return h?.fatalGpuError || h?.rendererError || h?.simulationError || (h?.ready && h.completedFrameCount >= 4);
  }, null, { timeout });
  const health = await page.evaluate(() => window.__gpuHealth?.());
  if (health?.fatalGpuError || health?.rendererError || health?.simulationError) {
    throw new Error(`GPU: ${health.fatalGpuError || health.rendererError || health.simulationError}`);
  }
  return health;
}

async function sceneDoc(page) {
  return page.evaluate(() => {
    const sim = window.__simRef?.();
    const doc = window.__sceneDocument?.();
    const h = window.__gpuHealth?.();
    const bodies = sim?.bodies ?? [];
    const last = bodies.at(-1);
    return {
      n: bodies.length,
      lastType: last?.type ?? null,
      lastAng: last?.ang ?? null,
      qx: last?.qx ?? null,
      qy: last?.qy ?? null,
      qz: last?.qz ?? null,
      qw: last?.qw ?? null,
      id: last?.id ?? null,
      schema: doc?.schema ?? null,
      paused: !!h?.paused,
      particles: h?.particleCount ?? null,
      status: document.getElementById('sceneFileStatus')?.textContent ?? '',
      exportBtn: !!document.getElementById('o_exportScene'),
      objects: (doc?.objects ?? []).map(o => ({ id: o.id, kind: o.kind, q: o.quaternion ?? null, angle: o.angle ?? null })),
    };
  });
}

async function storedScene(page, mode) {
  return page.evaluate(m => {
    const key = m === '2d' ? 'water2d.settings.scene' : m === 'flex' ? 'water2d.settingsFlex.scene' : 'water2d.settings3d.scene';
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return { parseError: true, raw: raw.slice(0, 80) }; }
  }, mode);
}

async function pauseSim(page) {
  const paused = await page.evaluate(() => window.__gpuHealth?.()?.paused === true);
  if (!paused) await page.locator('#o_pause').click();
}

let browser;
try {
  browser = await chromium.launch({
    executablePath,
    headless: false,
    args: ['--enable-unsafe-webgpu', '--no-sandbox'],
  });
  report.browserVersion = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', error => report.errors.push(error.message));

  await page.goto(`${base}/?mode=pbf`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  const health3d = await waitReady(page);
  check('3d-ready', true, `${health3d.rendererKind} · n=${health3d.particleCount}`);
  const before = await sceneDoc(page);
  check('export-ui', before.exportBtn, 'boutons scène');
  check('3d-seed-duck', before.n >= 1 && before.lastType === 1, { n: before.n, type: before.lastType });
  const particles0 = before.particles;

  await pauseSim(page);
  await page.locator('#c').focus();
  await page.keyboard.press('d');
  await page.waitForTimeout(200);
  await page.keyboard.press('Shift+ArrowRight');
  await page.waitForTimeout(80);
  const rotated = await sceneDoc(page);
  check('3d-rotate', typeof rotated.qy === 'number' && Math.abs(rotated.qy) > 0.05, { qy: rotated.qy, qw: rotated.qw, id: rotated.id, paused: rotated.paused });
  check('schema-v1-live', rotated.schema === 'water2d.scene', rotated.schema);

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#o_exportScene').click();
  const download = await downloadPromise;
  const exportPath = join(captures, 'g8-export-3d.json');
  await download.saveAs(exportPath);
  const exported = JSON.parse(readFileSync(exportPath, 'utf8'));
  check('export-schema', exported.schema === 'water2d.scene' && exported.version === 1, { schema: exported.schema, version: exported.version });
  check('export-not-snapshot', exported.pause === undefined && exported.particles === undefined && exported.aliveN === undefined, Object.keys(exported));
  const duck = exported.objects?.find(o => o.kind === 'duck');
  check('export-quat-ids', Array.isArray(duck?.quaternion) && typeof duck?.id === 'string', { id: duck?.id, q: duck?.quaternion });
  const afterExport = await sceneDoc(page);
  check('export-status', /Scène exportée/.test(afterExport.status), afterExport.status);
  const storedAfterExport = await storedScene(page, '3d');
  const exportedLiveDuck = (storedAfterExport?.objects ?? []).find(o => o.id === rotated.id);

  await page.waitForTimeout(50);
  await page.reload({ waitUntil: 'domcontentloaded' });
  const afterReloadHealth = await waitReady(page);
  const storedReload = await storedScene(page, '3d');
  const savedDuck = (storedReload?.objects ?? []).find(o => o.id === rotated.id);
  check('reload-quat', JSON.stringify(savedDuck?.quaternion) === JSON.stringify(exportedLiveDuck?.quaternion) && Array.isArray(savedDuck?.quaternion), {
    exported: exportedLiveDuck?.quaternion, stored: savedDuck?.quaternion, id: rotated.id,
  });
  check('reload-ids', (storedReload?.objects ?? []).some(o => o.id === rotated.id), storedReload?.objects?.map(o => o.id));
  check('reload-not-water', afterReloadHealth.paused === false && afterReloadHealth.particleCount === particles0, {
    paused: afterReloadHealth.paused, particles: afterReloadHealth.particleCount,
  });

  await pauseSim(page);
  await page.locator('#sceneFile').setInputFiles(join(examples, 'valid-3d-duck.json'));
  await page.waitForTimeout(120);
  const imported = await sceneDoc(page);
  const storedImport = await storedScene(page, '3d');
  const importedDuck = (storedImport?.objects ?? []).find(o => o.id === 'body-1');
  check('import-example', importedDuck?.kind === 'duck' && Array.isArray(importedDuck.quaternion), importedDuck);
  check('import-quat', importedDuck && Math.abs((importedDuck.quaternion?.[1] ?? 0) - 0.3826834323650898) < 1e-9, importedDuck?.quaternion);
  check('import-no-water-reset', imported.particles === particles0 || imported.particles === afterReloadHealth.particleCount, {
    before: particles0, after: imported.particles,
  });
  check('import-status', /Scène importée/.test(imported.status), imported.status);

  const nImport = imported.n;
  const qImport = importedDuck?.quaternion?.slice() ?? null;
  await page.locator('#sceneFile').setInputFiles(join(examples, 'truncated.json'));
  await page.waitForTimeout(120);
  const truncated = await sceneDoc(page);
  const storedTrunc = await storedScene(page, '3d');
  const still = (storedTrunc?.objects ?? []).find(o => o.id === 'body-1');
  check('truncated-kept', truncated.n === nImport && JSON.stringify(still?.quaternion) === JSON.stringify(qImport), {
    n: truncated.n, status: truncated.status, q: still?.quaternion,
  });
  check('truncated-status', /incomplet|pas changé/i.test(truncated.status), truncated.status);

  await page.locator('#sceneFile').setInputFiles(join(examples, 'valid-2d-ball.json'));
  await page.waitForTimeout(150);
  const mismatch = await sceneDoc(page);
  check('mode-mismatch-kept', mismatch.n === nImport, { n: mismatch.n, status: mismatch.status });
  check('mode-mismatch-status', /autre expérience/i.test(mismatch.status), mismatch.status);

  await page.screenshot({ path: join(captures, 'g8-3d-import.png') });

  await page.goto(`${base}/?mode=2d`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.removeItem('water2d.settings.scene');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const health2d = await waitReady(page);
  check('2d-ready', true, `${health2d.rendererKind} · n=${health2d.particleCount}`);
  await pauseSim(page);
  await page.locator('#c').focus();
  await page.keyboard.press('d');
  await page.waitForTimeout(200);
  await page.keyboard.press('Shift+ArrowRight');
  await page.waitForTimeout(80);
  const rot2 = await sceneDoc(page);
  check('2d-rotate', typeof rot2.lastAng === 'number' && Math.abs(rot2.lastAng) > 0.05, { ang: rot2.lastAng, id: rot2.id, paused: rot2.paused });
  await page.locator('#o_exportScene').click();
  await page.waitForTimeout(50);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitReady(page);
  const stored2 = await storedScene(page, '2d');
  const ball = (stored2?.objects ?? []).find(o => o.id === rot2.id) || stored2?.objects?.[0];
  check('2d-reload-angle', typeof ball?.angle === 'number' && Math.abs((ball.angle ?? 0) - (rot2.lastAng ?? 0)) < 1e-5, {
    liveBefore: rot2.lastAng, stored: ball?.angle, id: rot2.id,
  });
  await page.screenshot({ path: join(captures, 'g8-2d-reload.png') });

  const requiredFailed = report.checks.filter(c => !c.ok);
  if (requiredFailed.length) throw new Error(requiredFailed.map(c => `${c.name}: ${JSON.stringify(c.detail)}`).join(' | '));
  report.ok = true;
} catch (error) {
  report.errors.push(error instanceof Error ? error.message : String(error));
  report.ok = false;
  process.exitCode = 1;
} finally {
  await browser?.close();
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(here, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
