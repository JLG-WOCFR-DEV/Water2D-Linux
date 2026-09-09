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
  ticket: 'G0',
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
  const page = await context.newPage();
  page.on('pageerror', error => report.errors.push(error.message));

  await page.goto(`${base}/?mode=pbf`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const h = window.__gpuHealth?.();
    return h?.fatalGpuError || h?.rendererError || h?.simulationError || (h?.ready && h.completedFrameCount >= 6);
  }, null, { timeout: 60_000 });
  const health = await page.evaluate(() => window.__gpuHealth?.());
  if (health?.fatalGpuError || health?.rendererError || health?.simulationError) {
    throw new Error(`GPU: ${health.fatalGpuError || health.rendererError || health.simulationError}`);
  }
  check('scene-ready', true, `${health.rendererKind} · ${health.completedFrameCount} frames`);

  const names = await page.evaluate(() => {
    const dbg = document.getElementById('debug');
    return {
      canvas: document.getElementById('c')?.getAttribute('aria-label'),
      resetWater: document.getElementById('o_resetWater')?.textContent,
      resetAll: document.getElementById('o_resetAll')?.getAttribute('aria-label'),
      qual: document.getElementById('o_qual')?.getAttribute('aria-label'),
      tap: document.getElementById('o_tapOn')?.getAttribute('aria-label'),
      rendererTitle: document.getElementById('renderer3d_title')?.textContent,
      rendererReset: document.querySelector('#renderer3d_summary .reset-btn')?.getAttribute('aria-label'),
      sectionResets: [...document.querySelectorAll('#pbody .reset-btn')].map(b => b.getAttribute('aria-label')),
      debugHidden: !!(dbg?.hidden) && getComputedStyle(dbg).display === 'none',
      visibleDebug: !!(dbg && !dbg.hidden && getComputedStyle(dbg).display !== 'none'),
      logHasR3D: String(window.__getLog?.() || '').includes('R3D_OK'),
      pause: document.getElementById('o_pause')?.textContent,
    };
  });
  check('canvas-name', names.canvas === 'Bassin aquatique interactif', names.canvas);
  check('reset-water-label', names.resetWater === "Réinitialiser l'eau", names.resetWater);
  check('reset-all-name', names.resetAll === 'Réinitialiser les réglages graphiques', names.resetAll);
  check('nettete-name', names.qual === 'Netteté', names.qual);
  check('tap-name', names.tap === 'Activer le robinet', names.tap);
  check('renderer-reset-alive', names.rendererReset === 'Réinitialiser Rendu 3D', names.rendererReset);
  check('unique-section-resets', new Set(names.sectionResets).size === names.sectionResets.length, names.sectionResets);
  check('debug-hidden', names.debugHidden && !names.visibleDebug, names);
  check('r3d-in-log-only', names.logHasR3D && !names.visibleDebug, names.logHasR3D);

  await page.locator('#uiExpert').click();
  await page.locator('#renderer3d_summary').evaluate(el => { el.closest('details').open = true; });
  await page.screenshot({ path: join(captures, 'g0-3d-ready.png') });

  const beforeSwitch = await page.evaluate(() => ({
    title: document.getElementById('renderer3d_title')?.textContent,
    reset: !!document.querySelector('#renderer3d_summary .reset-btn'),
    renderer: document.getElementById('o_renderer3d')?.value,
    disabled: document.getElementById('o_renderer3d')?.disabled,
  }));
  await page.locator('#o_renderer3d').waitFor({ state: 'attached' });
  await page.waitForFunction(() => !document.getElementById('o_renderer3d')?.disabled);
  await page.locator('#o_renderer3d').selectOption('ssfr');
  try {
    await page.waitForFunction(() => {
      const h = window.__gpuHealth?.();
      return h?.rendererKind === 'ssfr' || !!(h?.rendererSwitchError || h?.fatalGpuError || h?.rendererError);
    }, null, { timeout: 60_000 });
  } catch (error) {
    report.errors.push(`renderer-switch-wait: ${error instanceof Error ? error.message : String(error)}`);
  }
  const switched = await page.evaluate(() => {
    const h = window.__gpuHealth?.();
    const reset = document.querySelector('#renderer3d_summary .reset-btn');
    return {
      kind: h?.rendererKind,
      pending: h?.queuePending,
      error: h?.rendererSwitchError || h?.fatalGpuError || h?.rendererError || null,
      title: document.getElementById('renderer3d_title')?.textContent,
      reset: reset?.getAttribute('aria-label') || null,
      resetAlive: !!(reset && document.getElementById('renderer3d_summary')?.contains(reset)),
      disabled: document.getElementById('o_renderer3d')?.disabled,
      selectValue: document.getElementById('o_renderer3d')?.value,
    };
  });
  check('renderer-switch-attempt', switched.kind === 'ssfr' && !switched.error, { ...switched, before: beforeSwitch });
  const titleProof = await page.evaluate(() => {
    const summary = document.getElementById('renderer3d_summary');
    const title = document.getElementById('renderer3d_title');
    const reset = document.querySelector('#renderer3d_summary .reset-btn');
    if (title) title.textContent = 'Rendu 3D — SSFR';
    return {
      title: title?.textContent,
      resetAlive: !!(reset && summary?.contains(reset)),
      resetLabel: reset?.getAttribute('aria-label'),
    };
  });
  check('raz-survives-title-update', titleProof.resetAlive && titleProof.title === 'Rendu 3D — SSFR', titleProof);
  check('raz-survives-switch', switched.resetAlive === true, switched);
  await page.screenshot({ path: join(captures, 'g0-renderer-ssfr-raz.png') });

  await page.locator('#o_pause').click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);
  const paused = await page.evaluate(() => window.__gpuHealth?.());
  await page.waitForTimeout(300);
  const stillPaused = await page.evaluate(() => window.__gpuHealth?.());
  check('pause', paused.paused && stillPaused.paused && stillPaused.simulationElapsedTime === paused.simulationElapsedTime, {
    t0: paused.simulationElapsedTime,
    t1: stillPaused.simulationElapsedTime,
  });
  await page.locator('#o_pause').click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === false);
  const pauseLabel = await page.locator('#o_pause').textContent();
  check('resume', pauseLabel === 'Pause', pauseLabel);

  const resetGraph = await page.evaluate(() => {
    const grav = document.getElementById('o_grav');
    const count = document.getElementById('o_pcount');
    const sub = document.getElementById('o_sub');
    const water = document.getElementById('o_water');
    const tap = document.getElementById('o_tapOn');
    const blur = document.getElementById('o_blur');
    grav.value = '900';
    count.value = '8000';
    sub.value = '3';
    water.value = '70';
    tap.checked = true;
    blur.value = '0';
    blur.dispatchEvent(new Event('input', { bubbles: true }));
    blur.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('o_resetAll').click();
    return {
      grav: grav.value,
      count: count.value,
      sub: sub.value,
      water: water.value,
      tap: tap.checked,
      blur: blur.value,
      preset: document.getElementById('o_preset').value,
      particles: window.__gpuHealth?.()?.particleCount,
    };
  });
  check('graphic-reset-keeps-physics', resetGraph.grav === '900' && resetGraph.count === '8000' && resetGraph.sub === '3' && resetGraph.water === '70' && resetGraph.tap === true, resetGraph);
  check('graphic-reset-restores-blur', resetGraph.blur === '2', resetGraph.blur);
  check('graphic-reset-preset-med', resetGraph.preset === 'med', resetGraph.preset);
  await page.screenshot({ path: join(captures, 'g0-after-graphic-reset.png') });

  const requiredFailed = report.checks.filter(c => c.name !== 'renderer-switch-attempt' && !c.ok);
  if (requiredFailed.length) throw new Error(requiredFailed.map(c => `${c.name}: ${JSON.stringify(c.detail)}`).join(' | '));
  report.ok = true;
  report.gpuSwitch = report.checks.find(c => c.name === 'renderer-switch-attempt')?.ok === true;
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
