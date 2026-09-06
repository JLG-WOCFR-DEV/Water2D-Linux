import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = process.argv[2] ?? 'http://127.0.0.1:4196';
const out = process.argv[3] ?? 'benchmarks/tap-asset';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  headless: false,
  args: ['--enable-unsafe-webgpu', '--no-sandbox'],
});
const reports = [],
  errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  for (const renderer of ['ssfr', 'hybrid', 'heightfield', 'billboard']) {
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`${renderer}: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`${renderer}: ${m.text()}`);
    });
    await page.goto(
      `${base}/?mode=3d&renderer=${renderer}&pcount=4000&preset=med&cameraangle=outside&tap&debug`,
      { waitUntil: 'domcontentloaded' },
    );
    try {
      await page.waitForFunction(
        () => {
          const h = window.__gpuHealth?.();
          return h?.rendererError || h?.fatalGpuError || (h?.ready && h.frameCount >= 15);
        },
        null,
        { timeout: 45000 },
      );
      await page.waitForTimeout(900);
      const health = await page.evaluate(() => window.__gpuHealth?.());
      await page.screenshot({ path: `${out}/${renderer}.png` });
      reports.push({ renderer, health });
      console.log(
        JSON.stringify({
          renderer,
          ready: health?.ready,
          error: health?.rendererError || health?.fatalGpuError,
          frames: health?.frameCount,
        }),
      );
    } catch (e) {
      errors.push(`${renderer}: ${e.message}`);
      console.log(await page.locator('body').innerText());
    }
    await page.close();
    if (errors.length) break;
  }
  if (!errors.length) {
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`interaction: ${e.message}`));
    await page.goto(`${base}/?mode=3d&renderer=ssfr&pcount=4000&cameraangle=far`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => window.__gpuHealth?.().frameCount > 20, null, { timeout: 45000 });
    await page.locator('[data-tool="select"]').click();
    const target = await page.evaluate(async () => {
      const { tapModelOrigin, TAP_MODEL_SCALE } = await import('/src/tapAsset3d.ts');
      const sim = window.__simRef(),
        h = window.__gpuHealth(),
        origin = tapModelOrigin(sim.holeCenter3());
      const world = [origin[0], origin[1] + 0.05 * TAP_MODEL_SCALE, origin[2]];
      const cross = (a, b) => [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ];
      const f = h.cameraFwd,
        raw = cross(f, [0, 1, 0]),
        length = Math.hypot(...raw),
        right = raw.map((v) => v / length),
        up = cross(right, f);
      const d = world.map((v, k) => v - h.cameraEye[k]),
        dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0),
        depth = dot(d, f),
        tan = Math.tan((50 * Math.PI) / 360);
      return { x: 640 + (dot(d, right) / depth / tan) * 450, y: 450 - (dot(d, up) / depth / tan) * 450 };
    });
    await page.mouse.click(target.x, target.y);
    const selected = await page.locator('#insp_pick').inputValue();
    if (!selected.startsWith('tap')) throw new Error(`Mesh click selected ${selected}`);
    await page.locator('#insp_tapOn').check();
    const on = await page.evaluate(() => window.__simRef().tap.on);
    if (!on) throw new Error('Tap did not open');
    await page.locator('#insp_tapOn').uncheck();
    if (await page.evaluate(() => window.__simRef().tap.on)) throw new Error('Tap did not close');
    const before = await page.evaluate(() => Array.from(window.__simRef().emitCenter3()));
    await page.locator('#o_tapX').evaluate((el) => {
      el.value = '70';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForTimeout(200);
    const moved = await page.evaluate(() => Array.from(window.__simRef().emitCenter3()));
    if (moved[0] === before[0] || moved[1] !== before[1] || moved[2] !== before[2])
      throw new Error('Emitter movement mismatch');
    await page.screenshot({ path: `${out}/selected-moved.png` });
    // Exercise resource cleanup and re-creation on renderer switching in the same session.
    for (const kind of ['heightfield', 'hybrid', 'ssfr']) {
      await page.locator('#o_renderer3d').selectOption(kind, { force: true });
      await page.waitForTimeout(800);
      const health = await page.evaluate(() => window.__gpuHealth());
      if (health.rendererError || health.fatalGpuError)
        throw new Error(`Switch ${kind}: ${health.rendererError || health.fatalGpuError}`);
    }
    reports.push({
      renderer: 'interaction',
      health: await page.evaluate(() => window.__gpuHealth()),
      selected,
      on,
      before,
      moved,
    });
    await page.close();
    for (const renderer of ['ssfr', 'heightfield']) {
      const underwater = await context.newPage();
      underwater.on('pageerror', (e) => errors.push(`underwater-${renderer}: ${e.message}`));
      await underwater.goto(`${base}/?mode=3d&renderer=${renderer}&pcount=4000&cameraangle=underwater`, {
        waitUntil: 'domcontentloaded',
      });
      await underwater.waitForFunction(() => window.__gpuHealth?.().frameCount > 20, null, {
        timeout: 45000,
      });
      const health = await underwater.evaluate(() => window.__gpuHealth());
      reports.push({ renderer: `underwater-${renderer}`, health });
      await underwater.screenshot({ path: `${out}/underwater-${renderer}.png` });
      await underwater.close();
    }
  }
} catch (e) {
  errors.push(e.message);
} finally {
  await browser.close();
}
writeFileSync(`${out}/REPORT.json`, JSON.stringify({ reports, errors }, null, 2));
if (
  errors.length ||
  reports.some((r) => r.health?.rendererError || r.health?.fatalGpuError || !r.health?.ready)
) {
  console.error(errors);
  process.exitCode = 1;
}
