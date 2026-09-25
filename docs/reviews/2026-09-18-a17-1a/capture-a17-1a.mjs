import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(out, 'captures'), { recursive: true });
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4186';
const url = `${base}/?mode=3d&renderer=heightfield`;

const readRatio = () => {
  const range = document.getElementById('insp_ratio');
  const label = document.getElementById('v_inspRatio');
  const size = document.getElementById('insp_size');
  const sizeLabel = document.getElementById('v_inspSize');
  const hint = document.getElementById('insp_ratioHint');
  const doc = window.__sceneDocument?.();
  const body = doc?.objects?.find(o => o.kind === 'duck' || o.kind === 'ball');
  const gpu = window.__gpuHealth?.();
  const history = window.__editHistory?.() ?? null;
  return {
    modelRatio: body?.ratio ?? null,
    modelRadius: body?.radius ?? null,
    bodyId: body?.id ?? null,
    objectCount: doc?.objects?.filter(o => o.kind === 'duck' || o.kind === 'ball').length ?? 0,
    label: label?.textContent ?? null,
    rangeValue: range?.value ?? null,
    rangeValueAsNumber: range?.valueAsNumber ?? null,
    rangeMin: range?.min ?? null,
    rangeMax: range?.max ?? null,
    rangeStep: range?.step ?? null,
    preserved: range?.classList.contains('ratio-preserved') ?? false,
    ariaInvalid: range?.getAttribute('aria-invalid'),
    ariaValueText: range?.getAttribute('aria-valuetext'),
    hint: hint?.textContent ?? null,
    sizeValue: size?.value ?? null,
    sizeLabel: sizeLabel?.textContent ?? null,
    adapter: gpu?.adapter ?? gpu?.adapterName ?? null,
    renderer: gpu?.rendererKind ?? null,
    paused: gpu?.paused ?? null,
    history,
  };
};

const browser = await chromium.launch({
  channel: 'chrome',
  headless: false,
  args: ['--enable-unsafe-webgpu'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.setDefaultTimeout(90_000);

const shots = {};
const cases = [];

try {
  await page.addInitScript(() => {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('water2d.')) localStorage.removeItem(key);
      }
    } catch { /* ignore */ }
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const boot = await page.waitForFunction(() => {
    const phase = window.__bootState?.phase;
    const h = window.__gpuHealth?.();
    if (phase === 'error' || h?.fatalGpuError) {
      return { ok: false, phase, error: window.__bootState?.error || h?.fatalGpuError };
    }
    if (h && h.completedFrameCount > 0 && h.rendererKind === 'heightfield') {
      return { ok: true, frames: h.completedFrameCount, adapter: h.adapter || h.adapterName || null };
    }
    return false;
  }, null, { timeout: 90_000 });
  const first = await boot.jsonValue();
  if (!first.ok) throw new Error('boot: ' + JSON.stringify(first));

  const pause = page.locator('#o_pause');
  if ((await pause.innerText()) === 'Pause') await pause.click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);

  await page.waitForFunction(() => {
    const el = document.getElementById('insp_pick');
    return el && [...el.options].some(o => o.value === 'body:0');
  });
  const insp = page.locator('#insp');
  if (await insp.evaluate(el => el.classList.contains('closed'))) {
    await page.locator('#inspToggle').click();
  }
  await page.waitForFunction(() => {
    const el = document.getElementById('insp');
    const pick = document.getElementById('insp_pick');
    if (!el || !pick) return false;
    const cs = getComputedStyle(pick);
    return !el.classList.contains('closed') && cs.display !== 'none' && pick.getClientRects().length > 0;
  });
  await page.locator('#insp_pick').selectOption('body:0');
  await page.waitForFunction(() => {
    const lab = document.getElementById('insp_ratioLab');
    return lab && getComputedStyle(lab).display !== 'none';
  });

  const afterOpen = await page.evaluate(readRatio);
  cases.push({ id: 'open-duck', expect: 'ratio 0.34 model=text=range', observed: afterOpen });
  await page.screenshot({ path: join(out, 'captures', '01-open-duck.png'), animations: 'disabled' });
  shots.open = 'captures/01-open-duck.png';

  const size = page.locator('#insp_size');
  await size.evaluate(el => {
    el.value = '35';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  });
  const afterSize = await page.evaluate(readRatio);
  cases.push({ id: 'size-30-to-35', expect: 'radius 35, ratio still 0.34', observed: afterSize });
  await page.screenshot({ path: join(out, 'captures', '02-size-35.png'), animations: 'disabled' });
  shots.size = 'captures/02-size-35.png';

  await page.locator('#o_undo').evaluate(el => el.click());
  const afterUndo = await page.evaluate(readRatio);
  cases.push({ id: 'undo-size', expect: 'radius 30, ratio 0.34', observed: afterUndo });

  await page.locator('#o_redo').evaluate(el => el.click());
  const afterRedo = await page.evaluate(readRatio);
  cases.push({ id: 'redo-size', expect: 'radius 35, ratio 0.34', observed: afterRedo });

  const ratio = page.locator('#insp_ratio');
  await ratio.evaluate(el => {
    el.value = '0.50';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  });
  const afterRatio = await page.evaluate(readRatio);
  cases.push({ id: 'edit-ratio', expect: 'ratio 0.50, radius still 35', observed: afterRatio });
  await page.screenshot({ path: join(out, 'captures', '03-ratio-050.png'), animations: 'disabled' });
  shots.ratio = 'captures/03-ratio-050.png';

  await page.locator('#o_undo').evaluate(el => el.click());
  const afterUndoRatio = await page.evaluate(readRatio);
  cases.push({ id: 'undo-ratio', expect: 'ratio 0.34, radius 35', observed: afterUndoRatio });

  await page.locator('#mode2d').click();
  const mode2dBoot = await page.waitForFunction(() => {
    const h = window.__gpuHealth?.();
    const phase = window.__bootState?.phase;
    if (phase === 'error' || h?.fatalGpuError) {
      return { ok: false, error: window.__bootState?.error || h?.fatalGpuError };
    }
    if (h && h.completedFrameCount > 0 && h.mode === '2d') return { ok: true };
    return false;
  }, null, { timeout: 90_000 });
  const mode2dReady = await mode2dBoot.jsonValue();
  if (!mode2dReady.ok) throw new Error('2d boot: ' + JSON.stringify(mode2dReady));
  const mode2d = await page.evaluate(() => {
    const range = document.getElementById('insp_ratio');
    const doc = window.__sceneDocument?.();
    return {
      mode: doc?.mode ?? hMode(),
      rangeMin: range?.min ?? null,
      rangeMax: range?.max ?? null,
      rangeStep: range?.step ?? null,
    };
    function hMode() { return window.__gpuHealth?.()?.mode ?? null; }
  });
  cases.push({ id: '3d-to-2d-range', expect: 'min 0.35 after 2D boot', observed: mode2d });

  const adapterInfo = await page.evaluate(() => {
    const a = window.__gpuAdapter;
    const info = a?.info;
    return info ? {
      vendor: info.vendor,
      architecture: info.architecture,
      device: info.device,
      description: info.description,
    } : null;
  });
  const userAgent = await page.evaluate(() => navigator.userAgent);
  const adapter = adapterInfo || afterOpen.adapter || first.adapter || null;
  const report = {
    date: '2026-09-18',
    lot: 'A17-1a',
    url,
    viewport: { width: 1280, height: 720, dpr: 1 },
    browser: 'Chromium headed (Playwright channel=chrome)',
    userAgent,
    adapter,
    renderer: afterOpen.renderer,
    shots,
    cases,
    verdict: {
      openConcordant: afterOpen.modelRatio === 0.34 && afterOpen.label === '0.34' && afterOpen.rangeValueAsNumber === 0.34 && afterOpen.rangeMin === '0.34',
      sizeKeepsRatio: afterSize.modelRatio === 0.34 && afterSize.modelRadius === 35,
      undoSize: afterUndo.modelRadius === 30 && afterUndo.modelRatio === 0.34,
      redoSize: afterRedo.modelRadius === 35 && afterRedo.modelRatio === 0.34,
      ratioEdit: afterRatio.modelRatio === 0.5 && afterRatio.modelRadius === 35,
      undoRatio: afterUndoRatio.modelRatio === 0.34 && afterUndoRatio.modelRadius === 35,
      mode2dMin: mode2d.rangeMin === '0.35',
    },
  };
  const failed = Object.entries(report.verdict).filter(([, v]) => !v).map(([k]) => k);
  writeFileSync(join(out, 'ui.json'), JSON.stringify(report, null, 2) + '\n');
  if (failed.length) {
    console.error('FAILED', failed.join(', '));
    console.error(JSON.stringify(report.verdict, null, 2));
    process.exitCode = 1;
  } else {
    console.log('OK', JSON.stringify(report.verdict));
  }
} finally {
  await browser.close();
}
