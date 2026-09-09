#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const captures = join(here, 'captures');
mkdirSync(captures, { recursive: true });

const base = (process.argv[2] || 'http://127.0.0.1:5195').replace(/\/$/, '');
const executablePath = process.argv[3]
  || '/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

const report = {
  ticket: 'G4',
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
  check('scene-ready', true, `${health.rendererKind} · n=${health.particleCount}`);

  const chrome = await page.evaluate(() => {
    const parse = (c) => {
      const m = String(c).match(/rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/);
      if (!m) return null;
      return { r: +m[1] / 255, g: +m[2] / 255, b: +m[3] / 255, a: m[4] == null ? 1 : Number(m[4]) };
    };
    const lum = ({ r, g, b }) => {
      const f = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const over = (fg, bg) => ({
      r: fg.r * fg.a + bg.r * (1 - fg.a),
      g: fg.g * fg.a + bg.g * (1 - fg.a),
      b: fg.b * fg.a + bg.b * (1 - fg.a),
    });
    const ratio = (fg, bg) => {
      const L1 = lum(fg);
      const L2 = lum(bg);
      const hi = Math.max(L1, L2);
      const lo = Math.min(L1, L2);
      return (hi + 0.05) / (lo + 0.05);
    };
    const sample = (el, colorProp, bgEl) => {
      const cs = getComputedStyle(el);
      const bgCs = getComputedStyle(bgEl || el);
      const fg = parse(cs[colorProp]);
      const bg = parse(bgCs.backgroundColor);
      return {
        color: cs[colorProp],
        background: bgCs.backgroundColor,
        fontSize: cs.fontSize,
        ratio: fg && bg ? Number(ratio(over(fg, bg), bg).toFixed(2)) : null,
      };
    };
    const panel = document.getElementById('panel');
    const title = document.getElementById('panelTitle');
    const status = document.getElementById('qualityStatus');
    const pause = document.getElementById('o_pause');
    const card = document.querySelector('.quality-card');
    const compose = document.querySelector('#pbody details:not([data-expert])');
    const lab = document.querySelector('#pbody details[data-expert]');
    const root = getComputedStyle(document.documentElement);
    const pauseOff = getComputedStyle(pause);
    pause.disabled = true;
    const pauseDisabled = getComputedStyle(pause).opacity;
    pause.disabled = false;
    return {
      tokens: {
        panel: root.getPropertyValue('--ui-panel').trim(),
        surface: root.getPropertyValue('--ui-surface').trim(),
        text: root.getPropertyValue('--ui-text').trim(),
        accent: root.getPropertyValue('--ui-accent').trim(),
      },
      panelBg: getComputedStyle(panel).backgroundColor,
      panelW: Math.round(panel.getBoundingClientRect().width),
      title: sample(title, 'color', panel),
      status: sample(status, 'color', card || panel),
      pause: { bg: pauseOff.backgroundColor, color: pauseOff.color },
      pauseDisabledOpacity: Number(pauseDisabled),
      cardBg: card ? getComputedStyle(card).backgroundColor : null,
      composeBg: compose ? getComputedStyle(compose).backgroundColor : null,
      labBg: lab ? getComputedStyle(lab).backgroundColor : null,
      n: window.__gpuHealth?.()?.particleCount,
    };
  });

  check('tokens', chrome.tokens.panel === '#14242e' && chrome.tokens.surface === '#1c3340' && chrome.tokens.text === '#e8f4f8' && chrome.tokens.accent === '#67d7f3', chrome.tokens);
  check('panel-opaque', chrome.panelBg === 'rgb(20, 36, 46)', chrome.panelBg);
  check('panel-width', chrome.panelW >= 280 && chrome.panelW <= 320, chrome.panelW);
  check('title-contrast', (chrome.title.ratio || 0) >= 4.5 && chrome.title.fontSize === '16px', chrome.title);
  check('status-contrast', (chrome.status.ratio || 0) >= 4.5, chrome.status);
  check('quality-card-distinct', chrome.cardBg === 'rgb(28, 51, 64)' && chrome.labBg === 'rgb(20, 36, 46)', { card: chrome.cardBg, lab: chrome.labBg, compose: chrome.composeBg });
  check('disabled-opacity', chrome.pauseDisabledOpacity > 0 && chrome.pauseDisabledOpacity < 1, chrome.pauseDisabledOpacity);
  check('count-unchanged', chrome.n === 6000, chrome.n);

  await page.locator('#o_pause').hover();
  const hover = await page.evaluate(() => getComputedStyle(document.getElementById('o_pause')).color);
  check('hover-distinct', hover !== chrome.pause.color, { rest: chrome.pause.color, hover });

  await page.screenshot({ path: join(captures, 'g4-1280.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForFunction(() => window.innerWidth === 1440);
  await page.screenshot({ path: join(captures, 'g4-1440.png') });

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
