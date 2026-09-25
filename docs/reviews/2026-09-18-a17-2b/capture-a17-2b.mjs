import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(out, 'captures'), { recursive: true });
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4190';

const browser = await chromium.launch({
  channel: 'chrome',
  headless: false,
  args: ['--enable-unsafe-webgpu'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.setDefaultTimeout(90_000);

const boot3d = async () => {
  await page.addInitScript(() => {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('water2d.')) localStorage.removeItem(key);
      }
    } catch { /* ignore */ }
  });
  await page.goto(`${base}/?mode=3d&renderer=heightfield`, { waitUntil: 'domcontentloaded' });
  const boot = await page.waitForFunction(() => {
    const phase = window.__bootState?.phase;
    const h = window.__gpuHealth?.();
    if (phase === 'error' || h?.fatalGpuError) return { ok: false, error: window.__bootState?.error || h?.fatalGpuError };
    if (h && h.completedFrameCount > 0) return { ok: true };
    return false;
  }, null, { timeout: 90_000 });
  const first = await boot.jsonValue();
  if (!first.ok) throw new Error('boot ' + JSON.stringify(first));
};

try {
  await boot3d();

  const names = await page.evaluate(() => {
    const nameOf = (el) => el?.getAttribute('aria-label') || el?.title || el?.textContent?.trim() || null;
    return {
      select: nameOf(document.querySelector('[data-tool="select"]')),
      add: nameOf(document.getElementById('addBtn')),
      recenter: nameOf(document.getElementById('camRecenter')),
      library: nameOf(document.getElementById('o_library')),
      capture: nameOf(document.getElementById('o_capturePng')),
      water: nameOf(document.getElementById('fluidWater')),
      particles: nameOf(document.getElementById('fluidParticles')),
      splash: nameOf(document.getElementById('fluidSplash')),
    };
  });

  await page.locator('#addBtn').focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.getElementById('addBtn')?.getAttribute('aria-expanded') === 'true');
  const addMenu = await page.evaluate(() => {
    const items = [...document.querySelectorAll('#addMenu button.tool')].map(btn => {
      const lab = btn.querySelector('.tool-lab');
      const r = lab?.getBoundingClientRect();
      return {
        aria: btn.getAttribute('aria-label'),
        label: lab?.textContent ?? null,
        labelWidth: r?.width ?? 0,
        srOnly: lab?.classList.contains('sr-only') ?? false,
      };
    });
    return {
      items,
      focus: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.id,
    };
  });
  await page.screenshot({ path: join(out, 'captures', '01-add-menu.png'), animations: 'disabled' });

  await page.keyboard.press('Escape');
  const afterEscape = await page.evaluate(() => ({
    expanded: document.getElementById('addBtn')?.getAttribute('aria-expanded'),
    focus: document.activeElement?.id,
  }));

  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.getElementById('addBtn')?.getAttribute('aria-expanded') === 'true');
  await page.keyboard.press('Tab');
  const afterTab = await page.evaluate(() => ({
    expanded: document.getElementById('addBtn')?.getAttribute('aria-expanded'),
    focus: document.activeElement?.id,
  }));

  await page.locator('#o_library').evaluate(el => { el.focus(); el.click(); });
  await page.waitForFunction(() => document.getElementById('libraryDialog')?.open === true);
  const libraryOpenFocus = await page.evaluate(() => document.activeElement?.id);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('libraryDialog')?.open !== true);
  const libraryCloseFocus = await page.evaluate(() => document.activeElement?.id);

  await page.locator('#camRecenter').focus();
  await page.keyboard.press('Enter');

  const contrast = await page.evaluate(() => {
    const lum = (c) => {
      const f = (v) => {
        const x = v / 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      };
      const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (!m) return 0;
      return 0.2126 * f(+m[1]) + 0.7152 * f(+m[2]) + 0.0722 * f(+m[3]);
    };
    const ratio = (a, b) => {
      const L1 = lum(a), L2 = lum(b);
      const hi = Math.max(L1, L2), lo = Math.min(L1, L2);
      return (hi + 0.05) / (lo + 0.05);
    };
    const hud = document.getElementById('hud');
    const bar = document.getElementById('modebar');
    const lead = document.getElementById('libraryLead');
    const cs = (el) => el ? getComputedStyle(el) : null;
    const h = cs(hud), b = cs(bar);
    return {
      hud: h ? ratio(h.color, h.backgroundColor) : null,
      modebar: b ? ratio(b.color, b.backgroundColor) : null,
      lead: lead ? ratio(getComputedStyle(lead).color, getComputedStyle(document.getElementById('libraryDialog')).backgroundColor) : null,
    };
  });

  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  await page.locator('#addBtn').click();
  await page.waitForFunction(() => document.getElementById('addBtn')?.getAttribute('aria-expanded') === 'true');
  const zoomed = await page.evaluate(() => {
    const menu = document.getElementById('addMenu');
    const r = menu?.getBoundingClientRect();
    const lab = menu?.querySelector('.tool-lab');
    return {
      zoom: document.documentElement.style.zoom,
      menuWidth: r?.width ?? 0,
      menuVisible: !!(menu && !menu.hidden),
      firstLabel: lab?.textContent ?? null,
      fluidOrder: ['fluidWater', 'fluidParticles', 'fluidSplash'].map(id => {
        const el = document.getElementById(id);
        return { id, parent: el?.closest('#fluidBar') ? 'fluidBar' : el?.parentElement?.id ?? null };
      }),
    };
  });
  await page.screenshot({ path: join(out, 'captures', '02-zoom-200.png'), animations: 'disabled' });

  const adapter = await page.evaluate(() => {
    const info = window.__gpuAdapter?.info;
    return info ? { vendor: info.vendor, architecture: info.architecture } : null;
  });

  const report = {
    date: '2026-09-18',
    lot: 'A17-2b',
    url: base,
    viewport: { width: 1280, height: 720, dpr: 1 },
    browser: 'Chromium headed (Playwright channel=chrome)',
    adapter,
    names,
    addMenu,
    afterEscape,
    afterTab,
    libraryOpenFocus,
    libraryCloseFocus,
    contrast,
    zoomed,
    verdict: {
      namedActions: !!(names.select && names.add && names.recenter && names.library && names.capture),
      addMenuLabelsVisible: addMenu.items.every(it => it.label && !it.srOnly && it.labelWidth > 8),
      escapeReturnsToAdd: afterEscape.expanded === 'false' && afterEscape.focus === 'addBtn',
      tabReturnsToAdd: afterTab.expanded === 'false' && afterTab.focus === 'addBtn',
      libraryFocusBack: libraryCloseFocus === 'o_library' || libraryCloseFocus === 'modebarMore' || libraryCloseFocus === 'c',
      contrastHud: (contrast.hud ?? 0) >= 4.5,
      contrastBar: (contrast.modebar ?? 0) >= 4.5,
      zoomShowsLabels: zoomed.firstLabel === 'Canard',
      fluidDiagnosticsUnmoved: zoomed.fluidOrder.every(x => x.parent === 'fluidBar'),
    },
  };
  const failed = Object.entries(report.verdict).filter(([, v]) => !v).map(([k]) => k);
  writeFileSync(join(out, 'ui.json'), JSON.stringify(report, null, 2) + '\n');
  if (failed.length) {
    console.error('FAILED', failed.join(', '));
    process.exitCode = 1;
  } else console.log('OK', JSON.stringify(report.verdict));
} finally {
  await browser.close();
}
