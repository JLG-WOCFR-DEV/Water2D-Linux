import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
const dir = dirname(new URL(import.meta.url).pathname);
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
const report = { cases: [], errors: [] };
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', e => report.errors.push(e.message));
  await page.goto('http://127.0.0.1:4186/?mode=3d&renderer=ssfr&cameraangle=oblique&ambiance=midi', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__gpuHealth?.()?.ready, null, { timeout: 90000 });
  if (await page.locator('#panelToggle').getAttribute('aria-expanded') !== 'true') await page.locator('#panelToggle').click();
  await page.locator('#o_preset').selectOption('high');
  await page.waitForFunction(() => {
    const h = window.__gpuHealth?.(), q = window.__quality?.();
    return h?.ready && !h.queuePending && q && !q.pending;
  }, null, { timeout: 20000 });
  await page.waitForTimeout(4000);
  await page.locator('#o_pause').click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);
  if (await page.locator('#uiExpert').getAttribute('aria-pressed') !== 'true') await page.locator('#uiExpert').click();
  await page.locator('#o_view').evaluate(el => { for (let p = el.parentElement; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true; });
  for (const view of ['final', 'foamSilhouette', 'foamCrest', 'foamCutPlane', 'normals', 'specular', 'ssr', 'refraction']) {
    await page.locator('#o_view').selectOption(view);
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      for (const id of ['modebar','panel','insp','hud','pfps','loadStatus','boot','gizmo','swimPad','lightpreview','lampgizmo']) {
        const el = document.getElementById(id); if (el) el.style.visibility = 'hidden';
      }
    });
    await page.locator('#c').screenshot({ path: join(dir, 'captures', `ssfr-detail-${view}.png`) });
    await page.evaluate(() => { for (const el of document.querySelectorAll('[style]')) if (el.style.visibility === 'hidden') el.style.visibility = ''; });
    report.cases.push({ view, health: await page.evaluate(() => window.__gpuHealth?.()) });
  }
  await page.locator('#o_view').selectOption('final');
  await page.locator('#o_ssfrFoam').evaluate(el => { el.value = '0'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(300);
  await page.evaluate(() => { for (const id of ['modebar','panel','insp','hud','pfps','loadStatus','boot','gizmo','swimPad','lightpreview','lampgizmo']) { const el=document.getElementById(id); if(el) el.style.visibility='hidden'; } });
  await page.locator('#c').screenshot({ path: join(dir, 'captures', 'ssfr-detail-no-surface-foam.png') });
  report.foamOff = await page.evaluate(() => ({ value: document.getElementById('o_ssfrFoam').value, health: window.__gpuHealth?.() }));
  await page.locator('#o_ssfrF').evaluate(el => { el.value = '0'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(300);
  await page.locator('#c').screenshot({ path: join(dir, 'captures', 'ssfr-detail-no-fresnel.png') });
} catch (error) {
  report.errors.push(error.stack || String(error));
  process.exitCode = 1;
} finally {
  await browser.close();
  writeFileSync(join(dir, 'ssfr-isolation.json'), JSON.stringify(report, null, 2));
}
