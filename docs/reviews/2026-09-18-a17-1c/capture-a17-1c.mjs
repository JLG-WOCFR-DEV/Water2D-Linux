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

try {
  await page.addInitScript(() => {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('water2d.')) localStorage.removeItem(key);
      }
    } catch { /* ignore */ }
  });
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#boot3d');
  const boot = await page.evaluate(() => ({
    flex: document.querySelector('#bootflex .boot-copy')?.textContent ?? '',
    basin: document.querySelector('#boot3d .boot-copy')?.textContent ?? '',
    compare: document.getElementById('boot-compare')?.textContent ?? '',
  }));
  await page.screenshot({ path: join(out, 'captures', '01-accueil.png'), animations: 'disabled' });

  await page.goto(base + '/?mode=3d&renderer=heightfield', { waitUntil: 'domcontentloaded' });
  const started = await page.waitForFunction(() => {
    const phase = window.__bootState?.phase;
    const h = window.__gpuHealth?.();
    if (phase === 'error' || h?.fatalGpuError) return { ok: false, error: window.__bootState?.error || h?.fatalGpuError };
    if (h && h.completedFrameCount > 0) return { ok: true };
    return false;
  }, null, { timeout: 90_000 });
  const first = await started.jsonValue();
  if (!first.ok) throw new Error('boot3d ' + JSON.stringify(first));
  const pause = page.locator('#o_pause');
  if ((await pause.innerText()) === 'Pause') await pause.click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);
  const insp = page.locator('#insp');
  if (await insp.evaluate(el => el.classList.contains('closed'))) {
    await page.locator('#inspToggle').click();
  }
  await page.waitForFunction(() => {
    const el = document.getElementById('insp_pick');
    return el && [...el.options].some(o => o.value === 'body:0');
  });
  await page.locator('#insp_pick').selectOption('body:0');
  const hud = await page.evaluate(() => document.getElementById('hud')?.textContent ?? '');
  const adapter = await page.evaluate(() => {
    const info = window.__gpuAdapter?.info;
    return info ? { vendor: info.vendor, architecture: info.architecture } : null;
  });
  await page.screenshot({ path: join(out, 'captures', '02-selection.png'), animations: 'disabled' });

  const report = {
    date: '2026-09-18',
    lot: 'A17-1c',
    url: base,
    viewport: { width: 1280, height: 720, dpr: 1 },
    browser: 'Chromium headed (Playwright channel=chrome)',
    adapter,
    boot,
    hud,
    verdict: {
      noFalseAddPromise: !boot.flex.includes('Ici vous les ajoutez'),
      flexMentionsPush: /pousse/i.test(boot.flex),
      hudHasNoOpenInspector: !/ouvrez l’inspecteur/i.test(hud),
      hudMentionsMove: /bac/i.test(hud),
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
