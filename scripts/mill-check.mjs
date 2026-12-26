#!/usr/bin/env node
// « Le moulin à eau » (GPU, headless, ~35 s) on the live product:
// - Both oak paddlewheels spin under the two-tier cascade at the default sluice opening.
// - Closing the sluice gate slows both wheels and traps no water inside fixed solids.
// - Rewinding across sluice moves returns the exact same particle bits regardless of batch size.
// - Optional `--shot=<png>` and `--thumb=<jpg>` capture a 1280x800 frame and 320x200 JPEG thumbnail.
//   node scripts/mill-check.mjs --base=http://127.0.0.1:4398 [--shot=path.png] [--thumb=path.jpg]
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  shotPath = option('shot', ''),
  thumbPath = option('thumb', '');

const lock = defaultLockPath();
if (!acquire(lock, 'mill-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}

const browser = await launchHeadless();
const errors = [],
  results = [];
const expect = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });

async function open(viewport = { width: 1280, height: 800 }) {
  const page = await (await browser.newContext({ viewport, locale: 'fr-FR' })).newPage();
  const logs = [];
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => {
    logs.push(`${message.type()}: ${message.text().slice(0, 200)}`);
    if (message.type() === 'error') errors.push(message.text().slice(0, 300));
  });
  page.on('requestfailed', (req) => logs.push(`reqfail: ${req.url()} ${req.failure()?.errorText}`));
  await page.goto(`${base}/?paused=1&opening=0#/play/moulin`);
  try {
    await page.waitForFunction(
      () =>
        globalThis.__water2dDev?.runtime?.status?.().phase === 'ready' ||
        document.body?.innerText?.includes("La simulation s'est arrêtée"),
      null,
      { timeout: 60000 },
    );
    const ready = await page.evaluate(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready');
    if (!ready) throw new Error('Runtime faulted on load');
  } catch (err) {
    const diag = await page.evaluate(() => ({
      hash: location.hash,
      status: globalThis.__water2dDev?.runtime?.status?.() ?? null,
      text: document.body?.innerText ?? '',
    }));
    console.error('open failed:', diag, 'logs:', logs);
    throw err;
  }
  await page.evaluate(() => {
    const { runtime } = globalThis.__water2dDev,
      sim = runtime.sim,
      { originMetres, dxMetres: dx } = sim.layout;
    const boxes = () =>
      runtime.renderer.obstacles.map((b) =>
        b.centreMetres.map((c, a) => [c - b.halfExtentMetres[a], c + b.halfExtentMetres[a]]),
      );
    globalThis.run = async (seconds, batch = 2) => {
      const end = sim.completedTicks + Math.round(seconds / sim.quantumSeconds);
      while (sim.completedTicks < end) {
        runtime.benchFrame(Math.min(batch, end - sim.completedTicks));
        if (sim.completedTicks % 32 < batch) await sim.device.queue.onSubmittedWorkDone();
      }
      await sim.device.queue.onSubmittedWorkDone();
    };
    globalThis.look = async () => {
      const [snap, poses] = await Promise.all([sim.snapshot(), sim.readPoses()]);
      const p = new Float32Array(snap.particles),
        words = new Uint32Array(p.buffer),
        solids = boxes();
      let digest = 0x811c9dc5,
        inside = 0,
        upperCount = 0;
      const litres = (dx ** 3 / 8) * 1000;
      for (let i = 0; i < sim.count; i++) {
        const o = i * 20;
        if (p[o + 3] < 0) continue;
        for (let k = 0; k < 7; k++) digest = Math.imul(digest ^ words[o + k], 0x01000193);
        const x = [0, 1, 2].map((a) => originMetres[a] + p[o + a] * dx);
        if (solids.some((b) => b.every(([lo, hi], a) => x[a] > lo + 1e-3 && x[a] < hi - 1e-3))) inside++;
        // Headpond water: upstream of the gate (x < -0.077 m) and above the upper sill (y > 0.245 m).
        if (x[0] < -0.077 && x[1] > 0.244) upperCount++;
      }
      const upper = 0.245 + (upperCount * litres) / 1000 / (0.154 * 0.098);
      return {
        digest: digest >>> 0,
        inside,
        upper: Math.round(upper * 1e4) / 1e4,
        omega: poses.map((pose) => Math.round(pose.angularRadPerSecond[2] * 100) / 100),
        shapes: poses.map((pose) => pose.shape),
        gate: sim.valveNow(),
      };
    };
  });
  return page;
}

try {
// 1. Cascade flow, wheel angular speeds, pace and optional captures
{
  const page = await open({ width: 1280, height: 800 });
  const openRun = await page.evaluate(async () => {
    const t0 = performance.now();
    await run(3.0, 2);
    const t1 = performance.now();
    const samples = [];
    for (let i = 0; i < 6; i++) {
      await run(0.25, 2);
      samples.push(await look());
    }
    const mean = (idx) =>
      Math.round((samples.reduce((sum, s) => sum + s.omega[idx], 0) / samples.length) * 100) / 100;
    const meanUpper =
      Math.round((samples.reduce((sum, s) => sum + s.upper, 0) / samples.length) * 1e4) / 1e4;
    return {
      fps: Math.round((180 / ((t1 - t0) / 1000)) * 10) / 10,
      omega: [mean(0), mean(1)],
      upper: meanUpper,
      inside: Math.max(...samples.map((s) => s.inside)),
      shapes: samples[0].shapes,
    };
  });

  const rawThumb = thumbPath ? path.resolve('output/thumbnails/moulin-raw.png') : '';
  if (shotPath) {
    const dismiss = page.getByRole('button', { name: 'Compris' });
    if (await dismiss.isVisible().catch(() => false)) await dismiss.click();
    await page.waitForTimeout(250);
    mkdirSync(path.dirname(path.resolve(shotPath)), { recursive: true });
    await page.screenshot({ path: shotPath });
  }
  if (rawThumb) {
    // Capture clean canvas-only PNG now, then convert into src/ AFTER browser closes so Vite HMR never reloads mid-test.
    await page.addStyleTag({
      content:
        'body * { visibility: hidden !important; } canvas.liquid-workshop-canvas { visibility: visible !important; }',
    });
    mkdirSync(path.dirname(rawThumb), { recursive: true });
    await page.screenshot({
      path: rawThumb,
      clip: await page.locator('canvas.liquid-workshop-canvas').boundingBox(),
    });
  }

  const gateRun = await page.evaluate(async () => {
    const sampleStop = async (stop, settle) => {
      globalThis.__water2dDev.runtime.setValve(stop);
      await run(1.5, 6);
      const insideAfterMove = (await look()).inside;
      await run(settle, 6);
      const samples = [];
      for (let i = 0; i < 4; i++) {
        await run(0.25, 4);
        samples.push(await look());
      }
      const mean = (idx) =>
        Math.round((samples.reduce((sum, s) => sum + s.omega[idx], 0) / samples.length) * 100) / 100;
      const meanUpper =
        Math.round((samples.reduce((sum, s) => sum + s.upper, 0) / samples.length) * 1e4) / 1e4;
      return {
        stop,
        upper: meanUpper,
        omega: [mean(0), mean(1)],
        insideAfterMove,
        inside: Math.max(...samples.map((s) => s.inside)),
      };
    };
    const wide = await sampleStop(5, 3.0);
    const shut = await sampleStop(0, 3.0);
    return { wide, shut };
  });

  expect(
    'both pinned paddlewheels spin in the two-tier cascade',
    openRun.shapes.length === 2 &&
      openRun.shapes.every((s) => s === 7) &&
      Math.abs(openRun.omega[0]) > 3.0 &&
      Math.abs(openRun.omega[1]) > 2.0,
    openRun,
  );
  expect(
    'sluice gate controls the headpond level cleanly with zero water trapped in solids',
    gateRun.wide.upper < openRun.upper - 0.015 &&
      gateRun.shut.upper > openRun.upper + 0.008 &&
      openRun.inside < 5 &&
      gateRun.wide.insideAfterMove < 5 &&
      gateRun.wide.inside < 5 &&
      gateRun.shut.insideAfterMove < 5 &&
      gateRun.shut.inside < 5,
    { defaultStop2: { upper: openRun.upper, omega: openRun.omega }, ...gateRun },
  );
  await page.close();
}

// 2. Bit-exact rewind across gate moves
{
  const page = await open({ width: 640, height: 480 });
  const seen = await page.evaluate(async () => {
    const { runtime } = globalThis.__water2dDev;
    await run(0.5, 2);
    runtime.setValve(5);
    await run(1.8, 2);
    runtime.setValve(0);
    await run(1.2, 5);
    const first = await look();
    const back = runtime.rewind(1.4).ok,
      mid = runtime.sim.valveNow();
    await run(1.4, 7);
    const again = await look();
    return { first, back, mid, again };
  });
  expect(
    'bit-exact rewind across sluice moves regardless of batch size',
    seen.back && seen.mid.target === 5 && seen.first.digest === seen.again.digest,
    seen,
  );
  await page.close();
}
} finally {
  await browser.close();
  release(lock, 'mill-check');
}
if (thumbPath) {
  const rawThumb = path.resolve('output/thumbnails/moulin-raw.png');
  mkdirSync(path.dirname(path.resolve(thumbPath)), { recursive: true });
  execFileSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-i', rawThumb, '-vf', 'scale=320:200:flags=lanczos', '-q:v', '5', thumbPath],
    { stdio: 'inherit' },
  );
}
for (const { name, ok, detail } of results)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}\n     ${JSON.stringify(detail)}`);
if (errors.length) console.log('errors', [...new Set(errors)]);
process.exit(errors.length || results.some((r) => !r.ok) ? 1 : 0);
