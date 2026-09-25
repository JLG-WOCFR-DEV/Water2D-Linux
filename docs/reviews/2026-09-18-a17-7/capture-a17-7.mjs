import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(out, 'captures'), { recursive: true });
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4190';
const url = `${base}/?mode=3d`;

const snapshot = () => {
  const q = window.__quality?.();
  const h = window.__gpuHealth?.();
  const info = window.__gpuAdapter?.info;
  return {
    preset: q?.preset ?? null,
    automatic: q?.automatic ?? null,
    pending: q?.pending ?? null,
    limited: q?.limited ?? null,
    requested: q?.requested ?? null,
    effective: q?.effective ?? null,
    status: document.getElementById('qualityStatus')?.textContent ?? '',
    ambiance: document.getElementById('o_ambiance3')?.value ?? null,
    particles: h?.particleCount ?? null,
    renderer: h?.rendererKind ?? null,
    paused: h?.paused ?? null,
    cameraMode: h?.cameraMode ?? null,
    eye: h?.cameraEye ?? null,
    yaw: h?.cameraYaw ?? null,
    pitch: h?.cameraPitch ?? null,
    frames: h?.completedFrameCount ?? 0,
    adapter: info ? { vendor: info.vendor, architecture: info.architecture } : null,
  };
};

const eyeDist = (a, b) => {
  if (!a?.eye || !b?.eye) return null;
  return Math.hypot(a.eye[0] - b.eye[0], a.eye[1] - b.eye[1], a.eye[2] - b.eye[2]);
};

const browser = await chromium.launch({
  channel: 'chrome',
  headless: false,
  args: ['--enable-unsafe-webgpu'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.setDefaultTimeout(90_000);

async function waitIdle() {
  await page.waitForFunction(() => {
    const q = window.__quality?.();
    const h = window.__gpuHealth?.();
    return !!(h && h.completedFrameCount > 0 && q && q.pending === false);
  });
  await page.waitForTimeout(450);
}

async function setPreset(id) {
  await page.evaluate((preset) => {
    const el = document.getElementById('o_preset');
    if (!(el instanceof HTMLSelectElement)) throw new Error('no o_preset');
    el.value = preset;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, id);
  await waitIdle();
}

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
      return { ok: false, error: window.__bootState?.error || h?.fatalGpuError };
    }
    if (h && h.completedFrameCount > 2 && (h.mode === '3d-pbf' || window.__bootState?.mode === 'pbf')) {
      return { ok: true, frames: h.completedFrameCount, mode: h.mode };
    }
    return false;
  }, null, { timeout: 90_000 });
  const first = await boot.jsonValue();
  if (!first.ok) throw new Error('boot ' + JSON.stringify(first));

  const pause = page.locator('#o_pause');
  if ((await pause.innerText()) === 'Pause') await pause.click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);
  await page.locator('#camRecenter').evaluate((el) => el.click());
  await page.evaluate(() => {
    const auto = document.getElementById('o_auto');
    if (auto instanceof HTMLInputElement && auto.checked) {
      auto.checked = false;
      auto.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await waitIdle();

  await setPreset('low');
  const low = await page.evaluate(snapshot);
  await page.screenshot({ path: join(out, 'captures', '01-fluidite.png'), animations: 'disabled' });

  await setPreset('med');
  const med = await page.evaluate(snapshot);
  await page.screenshot({ path: join(out, 'captures', '02-equilibre.png'), animations: 'disabled' });

  await setPreset('high');
  const high = await page.evaluate(snapshot);
  await page.screenshot({ path: join(out, 'captures', '03-detail.png'), animations: 'disabled' });

  await page.evaluate(() => {
    const el = document.getElementById('o_ambiance3');
    if (!(el instanceof HTMLSelectElement)) throw new Error('no ambiance');
    el.value = 'nuit';
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await waitIdle();
  const night = await page.evaluate(snapshot);
  await page.screenshot({ path: join(out, 'captures', '04-nuit.png'), animations: 'disabled' });

  await page.evaluate(() => document.getElementById('camSwim')?.click());
  await page.waitForFunction(() => window.__gpuHealth?.()?.cameraMode === 'swim', null, { timeout: 15_000 });
  await waitIdle();
  const swim = await page.evaluate(snapshot);
  await page.screenshot({ path: join(out, 'captures', '05-nage.png'), animations: 'disabled' });

  const report = {
    date: '2026-09-18',
    lot: 'A17-7-visual',
    url,
    viewport: { width: 1280, height: 720, dpr: 1 },
    browser: 'Chromium headed (Playwright channel=chrome)',
    userAgent: await page.evaluate(() => navigator.userAgent),
    adapter: low.adapter,
    low,
    med,
    high,
    night,
    swim,
    verdict: {
      sameRenderer: low.renderer === med.renderer && med.renderer === high.renderer,
      sameParticles: low.particles === med.particles && med.particles === high.particles,
      sameEyeLowMed: eyeDist(low, med) < 2,
      sameEyeMedHigh: eyeDist(med, high) < 2,
      autoOff: low.automatic === false && med.automatic === false && high.automatic === false,
      paused: low.paused === true && high.paused === true,
      presets: low.preset === 'low' && med.preset === 'med' && high.preset === 'high',
      night: night.ambiance === 'nuit',
      swim: swim.cameraMode === 'swim',
    },
  };
  const failed = Object.entries(report.verdict).filter(([, v]) => !v).map(([k]) => k);
  writeFileSync(join(out, 'ui.json'), JSON.stringify(report, null, 2) + '\n');
  if (failed.length) {
    console.error('FAILED', failed.join(', '));
    process.exitCode = 1;
  } else {
    console.log('OK', JSON.stringify({
      verdict: report.verdict,
      renderer: low.renderer,
      particles: low.particles,
      adapter: report.adapter,
    }));
  }
} catch (error) {
  await page.screenshot({ path: join(out, 'captures', 'fail.png'), animations: 'disabled' }).catch(() => {});
  writeFileSync(join(out, 'ui.json'), JSON.stringify({ ok: false, error: String(error) }, null, 2) + '\n');
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
