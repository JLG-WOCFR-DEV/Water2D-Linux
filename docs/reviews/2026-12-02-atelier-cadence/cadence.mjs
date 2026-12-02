import { createRequire } from 'node:module';
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
const local = createRequire(process.cwd() + '/package.json');
const { chromium } = local('playwright');
const { webgpuLaunchOptions } = await import(process.cwd() + '/scripts/webgpuLaunch.mjs');
const legacy = await readFile('docs/reviews/2026-12-02-profil-ssfr/intersections/before.wgsl', 'utf8');
const builds = process.argv[2];
const browser = await chromium.launch(webgpuLaunchOptions({}));
const results = [];
try {
  for (const mode of ['avant', 'après', 'après', 'avant']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const failures = [];
    page.on('pageerror', (error) => failures.push(error.message));
    await page.addInitScript(
      (previous) => {
        let seed = 3275483;
        Math.random = () => {
          seed ^= seed << 13;
          seed ^= seed >>> 17;
          seed ^= seed << 5;
          return (seed >>> 0) / 4294967296;
        };
        if (!previous) return;
        const source = GPUDevice.prototype.createShaderModule;
        GPUDevice.prototype.createShaderModule = function (descriptor) {
          if (descriptor.label === 'ssfr.shade') {
            const a = descriptor.code.indexOf('fn tapBoxHit');
            const b = descriptor.code.indexOf('fn tapSurface(', a);
            if (a < 0 || b < 0) throw Error('Shader introuvable');
            descriptor = {
              ...descriptor,
              code: descriptor.code.slice(0, a) + previous + descriptor.code.slice(b),
            };
          }
          return source.call(this, descriptor);
        };
      },
      mode === 'avant' ? legacy : null,
    );
    await page.route('http://127.0.0.1:9411/**', async (route) => {
      const file = new URL(route.request().url()).pathname.slice(1) || 'index.html';
      const mime = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.webp': 'image/webp',
        '.glb': 'model/gltf-binary',
      };
      try {
        await route.fulfill({
          body: await readFile(path.join(builds, file)),
          contentType: mime[path.extname(file)] || 'application/octet-stream',
        });
      } catch {
        await route.fulfill({ status: 404 });
      }
    });
    await page.goto(
      'http://127.0.0.1:9411/?mode=3d&renderer=ssfr&pcount=4000&debug&fps=' + (process.argv[4] || 30),
    );
    await page.waitForFunction(() => window.__gpuHealth?.()?.frameCount >= 12, null, { timeout: 60000 });
    if (await page.locator('#o_auto').isChecked())
      await page.locator('#o_auto').evaluate((node) => node.click());
    await page.locator('#o_pause').click();
    await page.waitForFunction(() => __gpuHealth().paused && !__gpuHealth().queuePending);
    await page.evaluate(async () => {
      const sim = __simRef();
      sim.tap.on = false;
      sim.pour = null;
      sim.bodies.length = 0;
      sim._bodyDirty = true;
      sim.clearRocks();
      await __ink3D.reset(1);
      await __ink3D.advance(24);
      await sim.syncTelemetry();
      const body = sim.dropBody(2, 0, sim.measuredWaterLevel + 37, -19);
      Object.assign(body, {
        vy: -160,
        vz: 138,
        qz: Math.sin((25 * Math.PI) / 360),
        qw: Math.cos((25 * Math.PI) / 360),
      });
      window.auditStart = {
        lastId: __frameMetrics().lastId,
        ticks: __gpuHealth().physicsTicks,
        level: sim.measuredWaterLevel,
      };
    });
    await page.locator('#o_pause').click();
    await page.waitForFunction(
      () => {
        const f = __frameMetrics(auditStart.lastId).frames;
        return f.reduce((n, x) => n + x.ticks, 0) >= 36;
      },
      null,
      { timeout: 30000 },
    );
    const data = await page.evaluate(() => {
      const health = __gpuHealth();
      const frames = __frameMetrics(auditStart.lastId).frames.filter((frame) => frame.ticks > 0);
      let count = 0;
      const drop = frames.filter((frame) => {
        const keep = count < 36;
        count += frame.ticks;
        return keep;
      });
      return {
        drop,
        start: auditStart,
        health,
        quality: window.__quality?.(),
        adapter: __gpuAdapter?.info?.vendor,
        size: [document.querySelector('canvas').width, document.querySelector('canvas').height],
      };
    });
    if (
      failures.length ||
      data.health.fatalGpuError ||
      data.health.rendererError ||
      data.health.simulationError
    )
      throw Error(JSON.stringify({ failures, health: data.health }));
    results.push({ mode, ...data });
    await page.close();
  }
  await writeFile(process.argv[3], JSON.stringify(results, null, 2) + '\n');
} finally {
  await browser.close();
}
