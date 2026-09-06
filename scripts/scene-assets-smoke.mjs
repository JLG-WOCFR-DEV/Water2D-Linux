import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = process.argv[2] ?? 'http://127.0.0.1:4196';
const out = process.argv[3] ?? 'benchmarks/scene-assets';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  headless: false,
  args: ['--enable-unsafe-webgpu', '--no-sandbox'],
});
const errors = [],
  reports = [];
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  for (const renderer of ['ssfr', 'hybrid', 'heightfield']) {
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`${renderer}: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`${renderer}: ${m.text()}`);
    });
    await page.goto(`${base}/?mode=3d&renderer=${renderer}&pcount=4000&cameraangle=far&duck&debug`);
    await page.waitForFunction(
      () => {
        const h = window.__gpuHealth?.();
        return (
          h?.fatalGpuError ||
          h?.rendererError ||
          h?.frameCount > 25 ||
          document.body.innerText.includes('INIT3D_FAIL')
        );
      },
      null,
      { timeout: 60000 },
    );
    const health = await page.evaluate(() => window.__gpuHealth());
    if (!health?.ready || health.fatalGpuError || health.rendererError) throw Error(JSON.stringify(health));
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `${out}/${renderer}-overview.png` });
    // Top view: show the physical mounting and reflected mesh silhouettes.
    await page.mouse.move(780, 600);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(780, 675, { steps: 12 });
    await page.mouse.up({ button: 'right' });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${out}/${renderer}-top.png` });
    const placement = await page.evaluate(async () => {
      const sim = window.__simRef();
      const { tapModelOrigin } = await import('/src/tapPlacement3d.ts');
      return {
        base: tapModelOrigin(sim.holeCenter3()),
        outlet: sim.emitCenter3(),
        min: sim.boxMin,
        max: sim.boxMax,
        bodies: sim.bodies.map((b) => ({ type: b.type, x: b.x, y: b.y, z: b.z, r: b.r })),
      };
    });
    reports.push({ renderer, health: await page.evaluate(() => window.__gpuHealth()), placement });
    console.log(JSON.stringify(reports.at(-1)));
    await page.close();
  }
} catch (e) {
  errors.push(e.message);
} finally {
  await browser.close();
}
writeFileSync(`${out}/REPORT.json`, JSON.stringify({ reports, errors }, null, 2));
if (errors.length) {
  console.error(errors);
  process.exitCode = 1;
}
