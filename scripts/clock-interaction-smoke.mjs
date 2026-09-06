#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const base = process.argv[2] || 'http://127.0.0.1:4200', output = process.argv[3] || '/tmp/water-clock-interaction';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: false, args: ['--enable-unsafe-webgpu', '--no-sandbox'] });
const report = { browser: browser.version(), base, cases: [], resources: [], errors: [], passed: false };
const assert = (value, message) => { if (!value) throw new Error(message); };
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const responses = [];
page.on('response', response => {
  if (response.url().startsWith(base)) responses.push((async () => {
    const bytes = await response.body();
    report.resources.push({ path: new URL(response.url()).pathname, status: response.status(), sha256: createHash('sha256').update(bytes).digest('hex') });
  })());
});
page.on('pageerror', e => report.errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); });
const health = () => page.evaluate(() => window.__gpuHealth());
const idle = () => page.waitForFunction(() => window.__gpuHealth()?.paused && !window.__gpuHealth()?.queuePending);
const equalTime = (a, b) => assert(a.simulationElapsedTime === b.simulationElapsedTime && a.guideElapsedTime === b.guideElapsedTime, 'simulation avancée à l’arrêt');
function healthy(h) {
  assert(h.ready && !h.fatalGpuError && !h.simulationError && !h.rendererError, 'GPU error');
  assert(Math.abs(h.simulationElapsedTime - h.guideElapsedTime) < 1e-6, 'horloges divergentes');
  const c = h.clock;
  assert(Math.abs(c.activeSeconds - c.scheduledSeconds - c.pendingSeconds - c.droppedSeconds) < 1e-6, 'bilan mural');
  assert(c.pendingSeconds <= 4 / 60 + 1e-9, 'réserve non bornée');
}
try {
  await page.goto(`${base}/?mode=3d&renderer=heightfield&preset=med&pcount=4000&duck=1&cameraangle=outside`);
  await page.waitForFunction(() => window.__gpuHealth?.().ready && window.__gpuHealth().completedFrameCount > 10);
  await page.locator('#o_pause').click(); await idle();
  const paused = await health(); healthy(paused);
  await page.mouse.move(620, 360); await page.mouse.down({ button: 'right' });
  await page.mouse.move(730, 405, { steps: 10 }); await page.mouse.up({ button: 'right' });
  await page.waitForFunction(n => window.__gpuHealth().completedFrameCount > n && !window.__gpuHealth().queuePending, paused.completedFrameCount);
  const camera = await health(); equalTime(paused, camera); healthy(camera);
  assert(camera.cameraYaw !== paused.cameraYaw, 'caméra inchangée');
  report.cases.push({ name: 'pause-camera', before: paused, after: camera });
  await page.evaluate(() => {
    const sim = window.__simRef(), step = sim.step.bind(sim);
    window.__clockSteps = [];
    sim.step = (...args) => { window.__clockSteps.push({ dt: args[0], frame: window.__gpuHealth().frameCount }); return step(...args); };
  });
  await page.locator('#o_pause').click();
  await page.waitForFunction(n => window.__gpuHealth().physicsTicks > n + 15, camera.physicsTicks);
  const resumed = await health(); healthy(resumed);
  report.cases.push({ name: 'resume', before: camera, after: resumed });
  // Chromium's automation backend does not emit visibilitychange on tab activation
  // or Page.setWebLifecycleState. Exercise the real app listener with a controlled
  // visibility signal; this is not a qualification of the OS/tab notification.
  await page.evaluate(() => {
    window.__visibilityEvents = [];
    document.addEventListener('visibilitychange', () => window.__visibilityEvents.push({ hidden: document.hidden, health: window.__gpuHealth() }));
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(() => !window.__gpuHealth().queuePending);
  const hidden = await health();
  await page.waitForTimeout(500);
  const stillHidden = await health(); equalTime(hidden, stillHidden);
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const events = await page.evaluate(() => window.__visibilityEvents);
  const hiddenEvent = events.find(e => e.hidden), visibleEvent = events.find(e => !e.hidden);
  assert(hiddenEvent && visibleEvent, 'notifications de masquage contrôlé absentes');
  assert(visibleEvent.health.clock.activeSeconds - hiddenEvent.health.clock.activeSeconds < 0.1, 'temps masqué rattrapé');
  report.cases.push({ name: 'hidden-resume-controlled-signal', nativeTabNotificationQualified: false, events, hidden, stillHidden });
  const beforeLong = await health();
  await page.evaluate(() => { const until = performance.now() + 1000; while (performance.now() < until) { /* injected long frame */ } });
  await page.waitForFunction(dropped => window.__gpuHealth().clock.overloadSeconds > dropped + 0.8, beforeLong.clock.overloadSeconds);
  const afterLong = await health(); healthy(afterLong);
  report.cases.push({ name: 'long-frame', before: beforeLong, after: afterLong });
  await page.locator('#o_pause').click(); await idle();
  const beforeBusy = await health();
  await page.evaluate(() => {
    const queue = window.__simRef().device.queue, original = queue.onSubmittedWorkDone.bind(queue);
    let remaining = 3;
    queue.onSubmittedWorkDone = async () => { await original(); if (remaining-- > 0) await new Promise(resolve => setTimeout(resolve, 250)); };
  });
  await page.locator('#o_pause').click();
  await page.waitForFunction(dropped => window.__gpuHealth().clock.overloadSeconds > dropped + 0.15, beforeBusy.clock.overloadSeconds);
  await page.locator('#o_pause').click(); await idle();
  const afterBusy = await health(); healthy(afterBusy);
  const steps = await page.evaluate(() => window.__clockSteps);
  assert(steps.length > 30 && steps.every(s => Math.abs(s.dt - 1 / 120) < 1e-12), 'pas PBF variable');
  const groups = new Map(); for (const s of steps) groups.set(s.frame, (groups.get(s.frame) || 0) + 1);
  assert(Math.max(...groups.values()) <= 8, 'plus de quatre ticks par image');
  report.cases.push({ name: 'gpu-busy', before: beforeBusy, after: afterBusy, stepCount: steps.length, maxSubstepsPerImage: Math.max(...groups.values()) });
  assert(!report.errors.length, 'erreurs navigateur');
  await Promise.all(responses);
  assert(report.resources.every(r => r.status === 200 && !/^\/(src|@vite|@id)\//.test(r.path)), 'ressources production');
  await page.screenshot({ path: `${output}/paused-final.png` }); report.passed = true;
} catch (error) { report.error = String(error); try { report.failedHealth = await health(); } catch {} }
finally { await Promise.allSettled(responses); await browser.close(); }
await writeFile(`${output}/REPORT.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ passed: report.passed, cases: report.cases.length, error: report.error }));
process.exitCode = report.passed ? 0 : 1;
