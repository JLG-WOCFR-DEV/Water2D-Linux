import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const dir = dirname(new URL(import.meta.url).pathname);
const label = process.argv[2] || 'after';
const mode = process.argv[3] === 'flex' ? 'flex' : '3d';
const output = join(dir, `surface-r30-${label}-captures`);
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
const report = { label, mode, cases: [], errors: [], startedAt: new Date().toISOString() };
const ids = ['modebar','panel','insp','hud','pfps','loadStatus','boot','gizmo','swimPad','lightpreview','lampgizmo'];
const state = page => page.evaluate(() => ({ health: window.__gpuHealth?.(), quality: window.__quality?.(), preset: document.getElementById('o_preset')?.value }));
try {
  for (const angle of ['oblique', 'grazing', 'underwater', 'tap', 'night-grazing']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', error => report.errors.push(`${angle}: ${error.message}`));
    page.on('console', message => { if (message.type() === 'error' && !/favicon/i.test(message.text())) report.errors.push(`${angle}: ${message.text()}`); });
    const cameraAngle = angle === 'tap' ? 'outside' : angle === 'night-grazing' ? 'grazing' : angle;
    const ambiance = angle === 'night-grazing' ? 'nuit' : 'midi';
    await page.goto(`http://127.0.0.1:4186/?mode=${mode}&renderer=ssfr&cameraangle=${cameraAngle}&ambiance=${ambiance}${angle === 'tap' ? '&tap' : ''}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__gpuHealth?.()?.ready, null, { timeout: 90000 });
    await page.waitForTimeout(3500);
    await page.locator('#o_pause').click();
    await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true && !window.__gpuHealth?.()?.queuePending);
    if (await page.locator('#panelToggle').getAttribute('aria-expanded') !== 'true') await page.locator('#panelToggle').click();
    await page.locator('#o_preset').selectOption('high');
    await page.waitForFunction(() => {
      const h = window.__gpuHealth?.(), q = window.__quality?.();
      return h?.ready && !h.queuePending && q && !q.pending;
    }, null, { timeout: 30000 });
    if (await page.locator('#uiExpert').getAttribute('aria-pressed') !== 'true') await page.locator('#uiExpert').click();
    await page.locator('#o_view').evaluate(el => { for (let p = el.parentElement; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true; });
    const before = await state(page);
    for (const renderer of ['ssfr', 'hybrid']) {
      if (renderer === 'hybrid') {
        await page.locator('#o_renderer3d').evaluate(el => { for (let p = el.parentElement; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true; });
        await page.locator('#o_renderer3d').selectOption(renderer);
        await page.waitForFunction(() => {
          const h = window.__gpuHealth?.();
          return h?.rendererKind === 'hybrid' && h.ready && !h.queuePending;
        }, null, { timeout: 90000 });
      }
      const views = ['final', 'waterMask', 'normals'];
      if (angle === 'grazing' && renderer === 'ssfr') views.push('foamEdge', 'foamCrest', 'refraction', 'ssr');
      for (const view of views) {
        await page.locator('#o_view').selectOption(view);
        await page.waitForTimeout(250);
        await page.evaluate(ids => { for (const id of ids) { const el = document.getElementById(id); if (el) { el.dataset.auditVisibility = el.style.visibility; el.style.visibility = 'hidden'; } } }, ids);
        await page.locator('#c').screenshot({ path: join(output, `${angle}-${renderer}-${view}.png`) });
        await page.evaluate(ids => { for (const id of ids) { const el = document.getElementById(id); if (el) { el.style.visibility = el.dataset.auditVisibility || ''; delete el.dataset.auditVisibility; } } }, ids);
      }
      const after = await state(page);
      const h = after.health;
      if (!h?.ready || [h?.fatalGpuError,h?.simulationError,h?.rendererError,h?.rendererSwitchError].some(Boolean)) throw new Error(`${angle}-${renderer}: GPU health failed`);
      if (h.mode !== (mode === 'flex' ? '3d-flex' : '3d-pbf')) throw new Error(`${angle}-${renderer}: wrong simulation mode`);
      if (h.simulationElapsedTime !== before.health.simulationElapsedTime || h.physicsTicks !== before.health.physicsTicks) throw new Error(`${angle}-${renderer}: paused physics changed`);
      if (JSON.stringify(h.cameraEye) !== JSON.stringify(before.health.cameraEye)) throw new Error(`${angle}-${renderer}: camera changed`);
      report.cases.push({ angle, renderer, before, after });
    }
    await context.close();
  }
} catch (error) {
  report.errors.push(error.stack || String(error));
} finally {
  await browser.close();
  report.finishedAt = new Date().toISOString();
  report.ok = report.errors.length === 0 && report.cases.length === 10;
  writeFileSync(join(dir, `qa-surface-r30-${label}.json`), JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}
