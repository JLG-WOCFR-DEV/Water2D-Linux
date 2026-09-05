#!/usr/bin/env node
import { chromium } from 'playwright';

const base = (process.argv[2] || 'http://127.0.0.1:8000').replace(/\/$/, '');
const executablePath = process.argv[3] || '/usr/bin/chromium';
const outputPrefix = process.argv[4] || '/tmp/water-browser-smoke';

const browser = await chromium.launch({
  executablePath,
  headless: false,
  args: ['--enable-unsafe-webgpu', '--no-sandbox'],
});

try {
  const context = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto(`${base}/?mode=3d&pcount=6000&cameraangle=oblique`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__gpuHealth?.().ready && (window.__gpuHealth?.().frameCount ?? 0) >= 8);
  const cameraBefore = await page.evaluate(() => window.__gpuHealth?.());
  const canvas = page.locator('#c');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('canvas 3D introuvable');
  const x = box.x + box.width * 0.52;
  const y = box.y + box.height * 0.48;
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(x + 105, y - 45, { steps: 8 });
  await page.mouse.up({ button: 'right' });
  await page.waitForTimeout(150);
  const cameraAfter = await page.evaluate(() => window.__gpuHealth?.());
  const yawDelta = (cameraAfter?.cameraYaw ?? 0) - (cameraBefore?.cameraYaw ?? 0);
  const pitchDelta = (cameraAfter?.cameraPitch ?? 0) - (cameraBefore?.cameraPitch ?? 0);
  if (Math.abs(yawDelta) < 0.1 && Math.abs(pitchDelta) < 0.05) {
    throw new Error(`clic droit sans orbite: Δyaw=${yawDelta}, Δpitch=${pitchDelta}`);
  }
  await page.screenshot({ path: `${outputPrefix}-3d.png` });

  await page.close();
  const page2d = await context.newPage();
  page2d.on('pageerror', error => pageErrors.push(error.message));
  await page2d.goto(`${base}/?mode=2d&pcount=3200`, { waitUntil: 'domcontentloaded' });
  await page2d.waitForSelector('#o_liquidSurface', { state: 'attached' });
  await page2d.locator('#o_liquidSurface').evaluate(element => {
    const details = element.closest('details');
    if (details) details.open = true;
  });
  await page2d.waitForTimeout(3000);
  const liquidControls = await page2d.evaluate(() => {
    const toggle = document.querySelector('#o_liquidSurface');
    const blur = document.querySelector('#o_blur');
    return {
      checked: toggle instanceof HTMLInputElement && toggle.checked,
      blurMax: blur instanceof HTMLInputElement ? Number(blur.max) : 0,
    };
  });
  if (!liquidControls.checked || liquidControls.blurMax < 6) {
    throw new Error(`contrôles liquide 2D invalides: ${JSON.stringify(liquidControls)}`);
  }
  await page2d.screenshot({ path: `${outputPrefix}-2d-liquid.png` });
  await page2d.locator('#o_liquidSurface').evaluate(element => {
    if (!(element instanceof HTMLInputElement)) return;
    element.checked = false;
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page2d.waitForTimeout(1000);
  await page2d.screenshot({ path: `${outputPrefix}-2d-particles.png` });

  const skyControls = await page2d.evaluate(() => {
    const skyI = document.querySelector('#o_skyI');
    const skyDay = document.querySelector('#o_skyDay');
    const skyWarm = document.querySelector('#o_skyWarm');
    return {
      intensityMax: skyI instanceof HTMLInputElement ? Number(skyI.max) : 0,
      dayMin: skyDay instanceof HTMLInputElement ? Number(skyDay.min) : 1,
      dayMax: skyDay instanceof HTMLInputElement ? Number(skyDay.max) : 0,
      warmthMin: skyWarm instanceof HTMLInputElement ? Number(skyWarm.min) : 0,
      warmthMax: skyWarm instanceof HTMLInputElement ? Number(skyWarm.max) : 0,
    };
  });
  if (skyControls.intensityMax < 2
      || skyControls.dayMin !== 0 || skyControls.dayMax !== 1
      || skyControls.warmthMin >= 0 || skyControls.warmthMax <= 0) {
    throw new Error(`contrôles ciel 2D invalides: ${JSON.stringify(skyControls)}`);
  }
  await page2d.evaluate(() => {
    const setInput = (selector, value) => {
      const element = document.querySelector(selector);
      if (!(element instanceof HTMLInputElement)) throw new Error(`${selector} introuvable`);
      element.value = String(value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const liquid = document.querySelector('#o_liquidSurface');
    if (liquid instanceof HTMLInputElement) {
      liquid.checked = true;
      liquid.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const model = document.querySelector('#o_lightModel');
    if (model instanceof HTMLSelectElement) {
      model.value = 'gi';
      model.dispatchEvent(new Event('change', { bubbles: true }));
    }
    setInput('#o_skyI', 1.25);
    setInput('#o_skyDay', 0);
    setInput('#o_skyWarm', -0.2);
  });
  await page2d.waitForTimeout(1200);
  await page2d.screenshot({ path: `${outputPrefix}-2d-night.png` });
  await page2d.evaluate(() => {
    const setInput = (selector, value) => {
      const element = document.querySelector(selector);
      if (!(element instanceof HTMLInputElement)) throw new Error(`${selector} introuvable`);
      element.value = String(value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    };
    setInput('#o_skyI', 1);
    setInput('#o_skyDay', 1);
    setInput('#o_skyWarm', 0.1);
  });
  await page2d.waitForTimeout(1200);
  await page2d.screenshot({ path: `${outputPrefix}-2d-day.png` });

  if (pageErrors.length) throw new Error(`erreurs page: ${pageErrors.join(' | ')}`);
  console.log(JSON.stringify({
    ok: true,
    chromium: executablePath,
    camera: { yawDelta, pitchDelta },
    liquidControls,
    skyControls,
    screenshots: [
      `${outputPrefix}-3d.png`,
      `${outputPrefix}-2d-liquid.png`,
      `${outputPrefix}-2d-particles.png`,
      `${outputPrefix}-2d-night.png`,
      `${outputPrefix}-2d-day.png`,
    ],
  }, null, 2));
} finally {
  await browser.close();
}
