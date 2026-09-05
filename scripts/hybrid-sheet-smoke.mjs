#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = (process.argv[2] || 'http://127.0.0.1:4188').replace(/\/$/, '');
const executablePath = process.argv[3] || '/usr/bin/chromium';
const outDir = process.argv[4] || 'benchmarks/grok-r4-sheet-001';

const common = 'mode=3d&pcount=4000&preset=med';
const scenes = [
  { id: 'default-outside', path: `/?${common}&cameraangle=outside` },
  { id: 'ssfr-outside', path: `/?${common}&cameraangle=outside&renderer=ssfr` },
  { id: 'hybrid-outside', path: `/?${common}&cameraangle=outside&renderer=hybrid` },
  { id: 'hybrid-mask', path: `/?${common}&cameraangle=outside&renderer=hybrid&ssfrview=hybridMask&debug` },
  { id: 'hybrid-foamMeniscus', path: `/?${common}&cameraangle=outside&renderer=hybrid&ssfrview=foamMeniscus&debug` },
  { id: 'ssfr-front', path: `/?${common}&cameraangle=front&renderer=ssfr` },
  { id: 'hybrid-front', path: `/?${common}&cameraangle=front&renderer=hybrid` },
  { id: 'ssfr-close', path: `/?${common}&cameraangle=close&renderer=ssfr` },
  { id: 'hybrid-close', path: `/?${common}&cameraangle=close&renderer=hybrid` },
  { id: 'ssfr-far', path: `/?${common}&cameraangle=far&renderer=ssfr` },
  { id: 'hybrid-far', path: `/?${common}&cameraangle=far&renderer=hybrid` },
  { id: 'ssfr-duck', path: `/?${common}&cameraangle=oblique&duck&renderer=ssfr` },
  { id: 'hybrid-duck', path: `/?${common}&cameraangle=oblique&duck&renderer=hybrid` },
  { id: 'heightfield-outside', path: `/?${common}&cameraangle=outside&renderer=heightfield` },
  { id: 'hybrid-tap', path: `/?${common}&cameraangle=outside&renderer=hybrid&tap` },
];

mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  executablePath,
  headless: false,
  args: ['--enable-unsafe-webgpu', '--no-sandbox'],
});

const reports = [];
const pageErrors = [];

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  for (const scene of scenes) {
    const page = await context.newPage();
    page.on('pageerror', error => pageErrors.push(`${scene.id}: ${error.message}`));
    await page.goto(`${base}${scene.path}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => window.__gpuHealth?.().ready && (window.__gpuHealth?.().frameCount ?? 0) >= 12,
      null,
      { timeout: 90_000 },
    );
    await page.waitForTimeout(900);
    const health = await page.evaluate(() => window.__gpuHealth?.());
    if (health?.fatalGpuError || health?.rendererError) {
      throw new Error(`${scene.id}: GPU ${health.fatalGpuError || health.rendererError}`);
    }
    if (scene.id === 'default-outside') {
      const label = await page.locator('#renderer3d_summary').textContent();
      if (!/hybride/i.test(label || '')) {
        throw new Error(`défaut produit n’est pas hybride (${label})`);
      }
    }
    const canvas = page.locator('#c');
    const shot = `${outDir}/${scene.id}.png`;
    await canvas.screenshot({ path: shot });
    let temporal = null;
    if (scene.id === 'hybrid-outside') {
      await page.waitForTimeout(350);
      const health2 = await page.evaluate(() => window.__gpuHealth?.());
      const shot2 = `${outDir}/hybrid-outside-t1.png`;
      await canvas.screenshot({ path: shot2 });
      temporal = {
        frameCount: [health?.frameCount, health2?.frameCount],
        simTime: [health?.simulationElapsedTime, health2?.simulationElapsedTime],
        shot2,
      };
    }
    reports.push({
      id: scene.id,
      path: scene.path,
      shot,
      ready: health?.ready === true,
      rendererError: health?.rendererError ?? null,
      fatalGpuError: health?.fatalGpuError ?? null,
      frameCount: health?.frameCount ?? 0,
      particleCount: health?.particleCount ?? 0,
      temporal,
    });
    await page.close();
  }
} finally {
  await browser.close();
}

const failed = reports.filter(r => !r.ready || r.fatalGpuError || r.rendererError);
writeFileSync(`${outDir}/REPORT.json`, JSON.stringify({
  base,
  pageErrors,
  reports,
  ok: failed.length === 0 && pageErrors.length === 0,
}, null, 2));

if (failed.length || pageErrors.length) {
  console.error(JSON.stringify({ failed, pageErrors }, null, 2));
  process.exit(1);
}
console.log(`OK ${reports.length} scènes → ${outDir}`);
