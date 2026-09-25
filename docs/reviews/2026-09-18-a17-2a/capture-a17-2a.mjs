import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(out, 'captures'), { recursive: true });
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4190';

const inspectSave = () => {
  const btn = document.getElementById('librarySave');
  if (!btn) return null;
  const r = btn.getBoundingClientRect();
  const label = btn.querySelector('.action-label');
  const sr = btn.querySelector('.sr-only');
  const cs = getComputedStyle(btn);
  const overflow = label ? (label.scrollWidth > label.clientWidth + 1) : null;
  return {
    text: label?.textContent ?? null,
    srOnly: sr?.textContent ?? null,
    aria: btn.getAttribute('aria-label'),
    width: r.width,
    height: r.height,
    overflow,
    display: cs.display,
    labeled: btn.classList.contains('icon-action-labeled'),
    otherOpenWidth: document.getElementById('libraryOpen')?.getBoundingClientRect().width ?? null,
  };
};

const browser = await chromium.launch({
  channel: 'chrome',
  headless: false,
  args: ['--enable-unsafe-webgpu'],
});

const runAt = async (width, height) => {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(90_000);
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
  const libraryBtn = page.locator('#o_library');
  if (!(await libraryBtn.isVisible())) {
    const more = page.locator('#modebarMore');
    if (await more.isVisible()) await more.click();
  }
  await page.evaluate(() => document.getElementById('o_library')?.click());
  await page.waitForSelector('#libraryDialog:not([hidden])');
  await page.waitForSelector('#librarySave .action-label');
  const measured = await page.evaluate(inspectSave);
  await page.screenshot({ path: join(out, 'captures', `${width}.png`), animations: 'disabled' });
  const adapter = await page.evaluate(() => {
    const info = window.__gpuAdapter?.info;
    return info ? { vendor: info.vendor, architecture: info.architecture } : null;
  });
  await page.close();
  return { width, height, measured, adapter };
};

try {
  const desktop = await runAt(1280, 720);
  const compact = await runAt(390, 844);
  const report = {
    date: '2026-09-18',
    lot: 'A17-2a',
    url: base,
    browser: 'Chromium headed (Playwright channel=chrome)',
    desktop,
    compact,
    verdict: {
      visibleLabel: desktop.measured?.text === 'Ajouter une copie',
      notSrOnly: desktop.measured?.srOnly == null,
      otherStillCompact: desktop.measured?.otherOpenWidth != null && desktop.measured.otherOpenWidth <= 48,
      compactNotTruncated: compact.measured?.overflow === false && compact.measured?.text === 'Ajouter une copie',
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
