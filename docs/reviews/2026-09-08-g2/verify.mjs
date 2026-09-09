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
  ticket: 'G2',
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

function visible(el) {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  const s = getComputedStyle(el);
  return r.width > 8 && r.height > 8 && s.display !== 'none' && s.visibility !== 'hidden' && !el.hidden;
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
  check('scene-ready', true, `${health.rendererKind} · ${health.completedFrameCount} frames · n=${health.particleCount}`);

  const chrome = await page.evaluate(() => {
    const vis = (id) => {
      const el = document.getElementById(id);
      if (!el) return { id, present: false, visible: false, text: null };
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return {
        id,
        present: true,
        visible: r.width > 8 && r.height > 8 && s.display !== 'none' && s.visibility !== 'hidden' && !el.hidden,
        text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
      };
    };
    const pcount = document.getElementById('o_pcount');
    const pcountBox = pcount?.closest('details');
    const pcountCss = pcount ? getComputedStyle(pcount.closest('label') || pcount) : null;
    return {
      agiter: vis('unused') && null,
      buttons: {
        interact: document.querySelector('[data-tool="interact"]')?.textContent?.replace(/\s+/g, ' ').trim(),
        add: document.getElementById('addBtn')?.textContent?.replace(/\s+/g, ' ').trim(),
        pause: document.getElementById('o_pause')?.textContent,
        recenter: document.getElementById('camRecenter')?.textContent,
        tap: document.querySelector('.tap-bar')?.textContent?.replace(/\s+/g, ' ').trim(),
        mode3d: document.getElementById('mode3d')?.textContent,
        lab: document.getElementById('uiExpert')?.textContent,
        simple: document.getElementById('uiSimple')?.textContent,
      },
      visible: {
        interact: !!(document.querySelector('[data-tool="interact"]')?.getBoundingClientRect().width),
        add: vis('addBtn').visible,
        pause: vis('o_pause').visible,
        recenter: vis('camRecenter').visible,
        tap: vis('o_tapOn').visible,
        swim: vis('camSwim').visible,
        lab: vis('uiExpert').visible,
      },
      hud: document.getElementById('hud')?.textContent,
      toolStatus: document.getElementById('toolStatus')?.textContent,
      particlesVisible: pcountCss ? pcountCss.display !== 'none' && pcountBox && getComputedStyle(pcountBox).display !== 'none' : false,
      particleCount: window.__gpuHealth?.()?.particleCount,
      pcountValue: pcount?.value,
      preset: document.getElementById('o_preset')?.previousElementSibling?.textContent
        || document.querySelector('label:has(#o_preset) span')?.childNodes[0]?.textContent,
      ambiance: vis('o_ambiance3').visible,
      addOpen: document.getElementById('addBtn')?.getAttribute('aria-expanded'),
    };
  });
  check('label-agiter', chrome.buttons.interact?.includes('Agiter') && chrome.visible.interact, chrome.buttons.interact);
  check('label-ajouter', chrome.buttons.add?.includes('Ajouter') && chrome.visible.add, chrome.buttons.add);
  check('label-pause', chrome.buttons.pause === 'Pause' && chrome.visible.pause, chrome.buttons.pause);
  check('label-recenter', chrome.buttons.recenter === 'Recentrer' && chrome.visible.recenter, chrome.buttons.recenter);
  check('label-robinet', chrome.buttons.tap?.includes('Robinet') && chrome.visible.tap, chrome.buttons.tap);
  check('label-mode-3d', chrome.buttons.mode3d === 'Bassin 3D', chrome.buttons.mode3d);
  check('label-lab', chrome.buttons.lab === 'Laboratoire', chrome.buttons.lab);
  check('hud-short', chrome.hud === "Glissez sur l'eau pour l'agiter.", chrome.hud);
  check('hud-no-jargon', !/PBF|SSFR|Yu|ellipsoïde/i.test(chrome.hud || ''), chrome.hud);
  check('tool-status-agiter', chrome.toolStatus === 'Outil : Agiter', chrome.toolStatus);
  check('particles-hidden-simple', chrome.particlesVisible === false, chrome);
  check('nager-visible', chrome.visible.swim === true, chrome.visible);

  await page.screenshot({ path: join(captures, 'g2-simple-1280.png') });

  const beforeDepth = await page.evaluate(() => ({
    n: window.__gpuHealth?.()?.particleCount,
    pcount: document.getElementById('o_pcount')?.value,
    grav: document.getElementById('o_grav')?.value,
    elapsed: window.__gpuHealth?.()?.simulationElapsedTime,
  }));
  await page.locator('#uiExpert').click();
  await page.waitForTimeout(150);
  const expert = await page.evaluate(() => ({
    n: window.__gpuHealth?.()?.particleCount,
    pcount: document.getElementById('o_pcount')?.value,
    grav: document.getElementById('o_grav')?.value,
    particlesDisplay: getComputedStyle(document.getElementById('sec_perf')).display,
    elapsed: window.__gpuHealth?.()?.simulationElapsedTime,
  }));
  check('lab-reveals-particles', expert.particlesDisplay !== 'none', expert);
  await page.locator('#uiSimple').click();
  await page.waitForTimeout(150);
  const afterDepth = await page.evaluate(() => ({
    n: window.__gpuHealth?.()?.particleCount,
    pcount: document.getElementById('o_pcount')?.value,
    grav: document.getElementById('o_grav')?.value,
    elapsed: window.__gpuHealth?.()?.simulationElapsedTime,
  }));
  check('depth-keeps-population', beforeDepth.n === afterDepth.n && beforeDepth.pcount === afterDepth.pcount && expert.n === beforeDepth.n, { beforeDepth, expert, afterDepth });
  check('depth-keeps-gravity', beforeDepth.grav === afterDepth.grav, { before: beforeDepth.grav, after: afterDepth.grav });

  await page.locator('#addBtn').click();
  const menu = await page.evaluate(() => ({
    expanded: document.getElementById('addBtn')?.getAttribute('aria-expanded'),
    hidden: document.getElementById('addMenu')?.hidden,
    ball: document.querySelector('#addMenu [data-tool="ball"]')?.textContent?.replace(/\s+/g, ' ').trim(),
  }));
  check('add-opens', menu.expanded === 'true' && menu.hidden === false && menu.ball?.includes('Balle'), menu);
  await page.screenshot({ path: join(captures, 'g2-add-menu.png') });
  await page.locator('#addMenu [data-tool="ball"]').click();
  const placed = await page.evaluate(() => ({
    status: document.getElementById('toolStatus')?.textContent,
    hud: document.getElementById('hud')?.textContent,
    active: document.querySelector('#tools [data-tool="ball"]')?.classList.contains('active'),
    addPressed: document.getElementById('addBtn')?.getAttribute('aria-pressed'),
    menuHidden: document.getElementById('addMenu')?.hidden,
    focus: document.activeElement?.id,
  }));
  check('ball-tool', placed.status === 'Outil : Balle' && placed.active === true && placed.hud?.includes('balle'), placed);
  check('add-closes-after-choice', placed.menuHidden === true, placed);

  await page.locator('#o_pause').click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);
  const paused = await page.evaluate(() => ({
    paused: window.__gpuHealth?.()?.paused,
    label: document.getElementById('o_pause')?.textContent,
  }));
  check('pause-accessible', paused.paused === true && !!paused.label, paused);
  await page.locator('#o_pause').click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === false);

  await page.locator('#camSwim').click();
  const swim = await page.evaluate(() => ({
    pressed: document.getElementById('camSwim')?.getAttribute('aria-pressed'),
    hud: document.getElementById('hud')?.textContent,
  }));
  check('nager-without-lab', swim.pressed === 'true', swim);
  await page.locator('#camRecenter').click();
  await page.screenshot({ path: join(captures, 'g2-after-recenter.png') });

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
