#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const captures = join(here, 'captures');
mkdirSync(captures, { recursive: true });

const base = (process.argv[2] || 'http://127.0.0.1:5298').replace(/\/$/, '');
const executablePath = process.argv[3]
  || '/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

const report = {
  ticket: 'G14-parcours',
  contract: 'docs/contracts/ui-settings-v1.md',
  commit: 'cabb1ad6a078c2e20a0c44ad0506b7e6ce1977c4',
  ok: false,
  startedAt: new Date().toISOString(),
  base,
  chromium: executablePath,
  viewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
  seed: '0x20260904',
  checks: [],
  errors: [],
};

function check(name, ok, detail) {
  report.checks.push({ name, ok, detail: detail ?? null });
  if (!ok) report.errors.push(`${name}: ${typeof detail === 'string' ? detail : JSON.stringify(detail) || 'échec'}`);
}

function visibleChrome(page) {
  return page.evaluate(() => {
    const vis = id => {
      const el = document.getElementById(id);
      if (!el) return { present: false };
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return {
        present: true,
        hidden: el.hidden,
        display: style.display,
        visible: style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
      };
    };
    return {
      stir: document.querySelector('#tools [data-tool="interact"]')?.getAttribute('aria-pressed') ?? null,
      add: vis('addBtn'),
      tap: vis('o_tapOn') || { present: false },
      tapBar: (() => {
        const el = document.querySelector('.tap-bar');
        if (!el) return { present: false, visible: false };
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return {
          present: true,
          visible: style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
        };
      })(),
      pause: vis('o_pause'),
      recenter: vis('camRecenter'),
      panelRequired: false,
    };
  });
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

  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  check('home-bassin-3d', await page.locator('#boot3d').isVisible(), null);
  await page.screenshot({ path: join(captures, 'g14-home.png') });

  await page.locator('#boot3d').click();
  await waitReady(page);
  const first = await visibleChrome(page);
  check('chrome-agiter', first.stir === 'true' || first.stir === 'false', first);
  check('chrome-ajouter', first.add.visible === true, first.add);
  check('chrome-robinet', first.tapBar?.visible === true || first.tap.visible === true, { tap: first.tap, tapBar: first.tapBar });
  check('chrome-pause', first.pause.visible === true, first.pause);
  check('chrome-recentrer', first.recenter.visible === true, first.recenter);
  await page.screenshot({ path: join(captures, 'g14-bassin.png') });

  const box = await page.locator('#c').boundingBox();
  if (!box) throw new Error('canvas absent');
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.42);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.48, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(captures, 'g14-agiter.png') });

  await page.locator('#addBtn').click();
  await page.locator('#addMenu button[data-tool="ball"]').click();
  await page.locator('#c').click({ position: { x: Math.round(box.width * 0.62), y: Math.round(box.height * 0.55) } });
  await page.waitForFunction(() => (window.__sceneDocument?.()?.objects ?? []).some(o => o.kind === 'ball'));
  const placed = await page.evaluate(() => {
    const doc = window.__sceneDocument?.();
    const ball = (doc?.objects ?? []).find(o => o.kind === 'ball');
    const hud = document.getElementById('hud')?.textContent ?? '';
    const insp = document.getElementById('insp');
    return {
      ballId: ball?.id ?? null,
      objectCount: doc?.objects?.length ?? 0,
      hud,
      inspHidden: insp?.hidden ?? null,
      inspClosed: insp?.classList.contains('closed') ?? null,
    };
  });
  check('balle-placee', typeof placed.ballId === 'string', placed);
  if (placed.ballId) {
    const screen = await page.evaluate(id => window.__objectScreen?.(id), placed.ballId);
    if (screen) await page.mouse.click(screen.x, screen.y);
  }
  await page.waitForTimeout(200);
  const selected = await page.evaluate(() => {
    const hud = document.getElementById('hud')?.textContent ?? '';
    const list = [...document.querySelectorAll('#insp [aria-selected="true"], #sceneSelect option:checked')].map(el => el.textContent?.trim());
    return { hud, list, health: window.__gpuHealth?.() };
  });
  check('selection-texte', /balle|ball/i.test(selected.hud) || selected.list.some(t => /balle|ball/i.test(t || '')), selected);
  await page.screenshot({ path: join(captures, 'g14-balle.png') });

  if (!(await page.evaluate(() => window.__gpuHealth?.()?.paused))) {
    await page.locator('#o_pause').click();
  }
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);
  await page.locator('#camSwim').click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.cameraMode === 'swim');
  await page.screenshot({ path: join(captures, 'g14-nager.png') });

  await page.locator('#camRecenter').click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.cameraMode === 'orbit');
  await page.locator('#o_pause').click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === false);
  const end = await page.evaluate(() => ({
    paused: window.__gpuHealth?.()?.paused,
    camera: window.__gpuHealth?.()?.cameraMode,
    hud: document.getElementById('hud')?.textContent ?? '',
  }));
  check('recentrer-orbite', end.camera === 'orbit', end);
  check('reprendre', end.paused === false, end);
  await page.screenshot({ path: join(captures, 'g14-reprendre.png') });

  await page.setViewportSize({ width: 360, height: 800 });
  await page.waitForTimeout(250);
  const compact = await visibleChrome(page);
  check('compact-recentrer', compact.recenter.visible === true, compact);
  await page.screenshot({ path: join(captures, 'g14-360.png') });

  report.ok = report.errors.length === 0;
} catch (error) {
  report.errors.push(error instanceof Error ? error.message : String(error));
  report.ok = false;
} finally {
  report.finishedAt = new Date().toISOString();
  report.passed = report.checks.filter(c => c.ok).length;
  report.total = report.checks.length;
  writeFileSync(join(here, 'report.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  if (!report.ok) {
    console.error(JSON.stringify(report, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, passed: report.passed, total: report.total }, null, 2));
}
