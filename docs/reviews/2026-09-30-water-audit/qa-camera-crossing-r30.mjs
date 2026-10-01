import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const directory = dirname(new URL(import.meta.url).pathname);
const label = process.argv[2] || 'after';
const captures = join(directory, `camera-r30-${label}-captures`);
mkdirSync(captures, { recursive: true });
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
const report = { label, cases: [], errors: [], startedAt: new Date().toISOString() };
const health = page => page.evaluate(() => window.__gpuHealth?.());
const sameDirection = (a, b) => Math.max(...a.cameraFwd.map((v, i) => Math.abs(v-b.cameraFwd[i]))) < 1e-7;
try {
  for (const mode of ['3d', 'flex']) for (const renderer of ['ssfr', 'hybrid']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', error => report.errors.push(`${mode}-${renderer}: ${error.message}`));
    page.on('console', message => { if (message.type() === 'error' && !/favicon/i.test(message.text())) report.errors.push(`${mode}-${renderer}: ${message.text()}`); });
    await page.route('**/@vite/client', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.goto(`http://127.0.0.1:4186/?mode=${mode}&renderer=${renderer}&cameraangle=underwater&ambiance=nuit`);
    await page.waitForFunction(() => window.__gpuHealth?.()?.ready, null, { timeout: 90000 });
    await page.waitForTimeout(1500);
    await page.locator('#o_pause').click();
    await page.waitForFunction(() => window.__gpuHealth?.()?.paused && !window.__gpuHealth?.()?.queuePending);
    const paused = await health(page);
    await page.locator('#c').focus();
    // Actual movement input raises the eye before the descending-forward test.
    await page.keyboard.down('q');
    try { await page.waitForFunction(() => window.__gpuHealth?.()?.cameraEye[1] > 175, null, { timeout: 5000 }); }
    finally { await page.keyboard.up('q'); }
    await page.waitForTimeout(600);
    const look = async pitch => {
      const state = await health(page);
      const dy = (state.cameraPitch-pitch)/.006;
      const startY = dy < 0 ? 650 : 150;
      await page.mouse.move(600,startY);await page.mouse.down({button:'right'});
      await page.mouse.move(700,startY+dy,{steps:8});await page.mouse.up({button:'right'});
      await page.waitForTimeout(100);
    };
    await look(-1.1);
    const before = await health(page), trace = [];
    await page.keyboard.down('w');
    try { for (let sample=0;sample<30;sample++) { await page.waitForTimeout(50);trace.push(await health(page)); } }
    finally { await page.keyboard.up('w'); }
    await page.waitForTimeout(600);
    const after = await health(page);
    const orientationKept = trace.every(state => sameDirection(before,state));
    const descending = trace.every((state,i) => state.cameraEye[1] <= (i?trace[i-1]:before).cameraEye[1]+1e-7);
    const below = after.cameraEye[1] < 80;
    await page.keyboard.press('f');
    const orbit = await health(page);
    await page.keyboard.press('f');
    const swim = await health(page);
    const modesKept = sameDirection(after,orbit) && sameDirection(orbit,swim)
      && Math.max(...after.cameraEye.map((v,i)=>Math.abs(v-swim.cameraEye[i])))<1e-7;
    // Approach captures use the actual wheel path with a deliberate upward look.
    // Height is measured, not assumed to be the local wave height.
    await look(1.2);
    const mean = await page.evaluate(() => window.__simRef?.()?.measuredWaterLevel);
    const level = Number.isFinite(mean) ? mean : 150;
    const approach = [];
    await page.mouse.move(600,400);
    for (const offset of [-10,-1,-.1,0,.1,1,10]) {
      const current = await health(page), target = level+offset;
      await page.mouse.wheel(0,(current.cameraEye[1]-target)/(.28*current.cameraFwd[1]));
      await page.waitForTimeout(150);
      const state = await health(page);
      await page.locator('#c').screenshot({path:join(captures,`${mode}-${renderer}-${offset}.png`)});
      approach.push({offset,estimatedMean:level,state});
    }
    const end = await health(page);
    const pausedKept = end.physicsTicks === paused.physicsTicks && end.simulationElapsedTime === paused.simulationElapsedTime;
    const healthy = end.ready && ![end.fatalGpuError,end.rendererError,end.simulationError,end.rendererSwitchError].some(Boolean);
    report.cases.push({mode,renderer,before,trace,after,orbit,swim,approach,
      orientationKept,descending,below,modesKept,pausedKept,healthy,
      passed:orientationKept&&descending&&below&&modesKept&&pausedKept&&healthy});
    await context.close();
  }
} catch (error) { report.errors.push(error.stack || String(error)); }
finally {
  await browser.close();report.finishedAt=new Date().toISOString();
  report.ok=report.errors.length===0&&report.cases.length===4&&report.cases.every(value=>value.passed);
  writeFileSync(join(directory,`qa-camera-r30-${label}.json`),JSON.stringify(report,null,2));
  if(!report.ok)process.exitCode=1;
}
