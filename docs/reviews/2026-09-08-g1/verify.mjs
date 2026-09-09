#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const captures = join(here, 'captures');
mkdirSync(captures, { recursive: true });

const base = (process.argv[2] || 'http://127.0.0.1:5194').replace(/\/$/, '');
const executablePath = process.argv[3]
  || '/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

const report = {
  ticket: 'G1',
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

let browser;
try {
  browser = await chromium.launch({
    executablePath,
    headless: false,
    args: ['--enable-unsafe-webgpu', '--no-sandbox'],
  });
  report.browserVersion = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    const gpu = navigator.gpu;
    if (!gpu || gpu.__water2dWrapped) return;
    gpu.__water2dWrapped = true;
    const orig = gpu.requestAdapter.bind(gpu);
    gpu.requestAdapter = function requestAdapter(...args) {
      window.__gpuAdapterRequested = true;
      return orig(...args);
    };
  });
  const page = await context.newPage();
  page.on('pageerror', error => report.errors.push(error.message));

  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#boot3d', { timeout: 15_000 });
  await page.waitForTimeout(400);

  const home = await page.evaluate(() => {
    const boot = document.getElementById('boot');
    const cards = [...document.querySelectorAll('#boot-row button')].map(b => ({
      id: b.id,
      disabled: b.disabled,
      text: (b.textContent || '').replace(/\s+/g, ' ').trim(),
    }));
    const tech = document.getElementById('boot-tech');
    return {
      tag: boot?.tagName,
      role: boot?.getAttribute('role'),
      modal: boot?.getAttribute('aria-modal'),
      title: document.getElementById('boot-title')?.textContent,
      sub: document.getElementById('boot-sub')?.textContent,
      ids: cards.map(c => c.id),
      cards,
      techOpen: tech instanceof HTMLDetailsElement ? tech.open : null,
      techSummary: tech?.querySelector('summary')?.textContent,
      gpuRequested: !!window.__gpuAdapterRequested,
      bootState: window.__bootState ?? null,
      gpuHealth: typeof window.__gpuHealth,
      bodyMenu: document.body.classList.contains('menu'),
    };
  });
  check('home-is-page', home.tag === 'MAIN' && home.role !== 'dialog' && home.modal == null, home);
  check('c1-title', home.title === "Jouez avec l'eau", home.title);
  check('c1-sub', home.sub === 'Agitez la surface, ajoutez un objet et observez ce qui se passe.', home.sub);
  check('card-ids', home.ids.join(',') === 'boot3d,boot2d,bootflex', home.ids);
  check('card-3d', home.cards[0]?.text.includes('Bassin 3D') && home.cards[0]?.text.includes('Ouvrir le bassin'), home.cards[0]);
  check('card-2d', home.cards[1]?.text.includes('Eau 2D') && home.cards[1]?.text.includes('Ouvrir la 2D'), home.cards[1]);
  check('card-flex', home.cards[2]?.text.includes('Eau + objets') && home.cards[2]?.text.includes('Ouvrir Eau + objets'), home.cards[2]);
  check('tech-secondary', home.techOpen === false && home.techSummary === 'Détails techniques', home);
  check('no-gpu-before-choice', home.gpuRequested === false && home.bootState == null && home.gpuHealth === 'undefined', home);
  await page.screenshot({ path: join(captures, 'g1-home-1280.png') });

  const tabOrder = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    tabOrder.push(await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName));
  }
  check('keyboard-cards', tabOrder[0] === 'boot3d' && tabOrder[1] === 'boot2d' && tabOrder[2] === 'bootflex', tabOrder);
  check('keyboard-tech', tabOrder[3] === 'boot-tech-summary', tabOrder);

  await page.locator('#boot-tech-summary').click();
  const techOpen = await page.evaluate(() => document.getElementById('boot-tech')?.open === true);
  check('tech-opens', techOpen, techOpen);
  await page.screenshot({ path: join(captures, 'g1-home-tech.png') });
  await page.evaluate(() => {
    const tech = document.getElementById('boot-tech');
    if (tech instanceof HTMLDetailsElement) tech.open = false;
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.waitForTimeout(200);
  const mobile = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#boot-row button')].map(b => {
      const r = b.getBoundingClientRect();
      return { id: b.id, width: r.width, height: r.height, top: r.top, overflowX: r.right > window.innerWidth + 1 };
    });
    const stacked = cards.every((c, i) => i === 0 || c.top >= cards[i - 1].top + cards[i - 1].height - 1);
    const boot = document.getElementById('boot');
    return {
      stacked,
      usable: cards.every(c => c.width >= 280 && c.height >= 88 && !c.overflowX),
      firstVisible: cards[0]?.top >= 0,
      canScroll: (boot?.scrollHeight || 0) > (boot?.clientHeight || 0) + 4,
      cards,
      innerWidth: window.innerWidth,
    };
  });
  check('usable-360', mobile.stacked && mobile.usable, mobile);
  await page.screenshot({ path: join(captures, 'g1-home-360.png') });

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.screenshot({ path: join(captures, 'g1-home-1280-restore.png') });
  await page.setViewportSize({ width: 640, height: 360 });
  await page.waitForTimeout(200);
  const zoomLayout = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#boot-row button')].map(b => {
      const r = b.getBoundingClientRect();
      return { id: b.id, width: r.width, height: r.height, top: r.top, overflowX: r.right > window.innerWidth + 2 };
    });
    return {
      usable: cards.every(c => c.height >= 72 && !c.overflowX && c.width >= 200),
      stacked: cards.every((c, i) => i === 0 || c.top >= cards[i - 1].top + 8),
      firstVisible: cards[0]?.top >= 0,
      canScroll: (document.getElementById('boot')?.scrollHeight || 0) > (document.getElementById('boot')?.clientHeight || 0) + 4,
      cards,
      innerWidth: window.innerWidth,
    };
  });
  check('usable-zoom-200', zoomLayout.usable && zoomLayout.stacked && (zoomLayout.firstVisible || zoomLayout.canScroll), zoomLayout);
  await page.screenshot({ path: join(captures, 'g1-home-zoom200.png') });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  await page.waitForTimeout(150);
  await page.screenshot({ path: join(captures, 'g1-home-zoom200-visual.png') });
  await page.evaluate(() => { document.documentElement.style.zoom = ''; });

  const alias = await context.newPage();
  alias.on('pageerror', error => report.errors.push(`alias: ${error.message}`));
  await alias.goto(`${base}/?mode=3d`, { waitUntil: 'domcontentloaded' });
  await alias.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 15_000 });
  const skipped = await alias.evaluate(() => ({
    boot: !!document.getElementById('boot'),
    mode: window.__bootState?.mode ?? null,
  }));
  check('alias-mode-3d', skipped.boot === false, skipped);
  await alias.close();

  await page.locator('#boot3d').click();
  const afterClick = await page.evaluate(() => ({
    boot: !!document.getElementById('boot'),
    gpuRequested: !!window.__gpuAdapterRequested,
    loading: window.__bootState?.phase,
    focus: document.activeElement?.id,
    loadVisible: !document.getElementById('loadStatus')?.hidden,
  }));
  check('launch-removes-boot', afterClick.boot === false, afterClick);
  check('gpu-after-choice', afterClick.gpuRequested === true || afterClick.loading === 'loading', afterClick);
  check('focus-status-while-loading', afterClick.focus === 'loadMessage' || afterClick.loadVisible === true, afterClick);

  await page.waitForFunction(() => {
    const h = window.__gpuHealth?.();
    return h?.fatalGpuError || h?.rendererError || h?.simulationError || (h?.ready && h.completedFrameCount >= 6);
  }, null, { timeout: 60_000 });
  const health = await page.evaluate(() => window.__gpuHealth?.());
  if (health?.fatalGpuError || health?.rendererError || health?.simulationError) {
    throw new Error(`GPU: ${health.fatalGpuError || health.rendererError || health.simulationError}`);
  }
  check('scene-ready-after-choice', true, `${health.rendererKind} · ${health.completedFrameCount} frames`);
  const gpuAfter = await page.evaluate(() => !!window.__gpuAdapterRequested);
  check('gpu-requested-after-choice', gpuAfter === true, gpuAfter);

  const afterRun = await page.evaluate(() => ({
    focusId: document.activeElement?.id,
    canvasName: document.getElementById('c')?.getAttribute('aria-label'),
    boot: !!document.getElementById('boot'),
    pause: document.getElementById('o_pause')?.textContent,
    particleCount: window.__gpuHealth?.()?.particleCount,
  }));
  check('focus-canvas-after-run', afterRun.focusId === 'c', afterRun);
  check('canvas-name', afterRun.canvasName === 'Bassin aquatique interactif', afterRun.canvasName);
  await page.screenshot({ path: join(captures, 'g1-after-launch-3d.png') });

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
