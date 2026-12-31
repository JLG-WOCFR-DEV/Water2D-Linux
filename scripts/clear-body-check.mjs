#!/usr/bin/env node
// Clear objects that float (GPU, headless, under a minute): an ice cube and a glass prism are dropped in the water and
// looked at from close by. From one image to the next, few of their pixels may jump: a ray that takes water for air as it
// leaves the ice is turned back, and brown patches come and go with every ripple (31 December).
//   node scripts/clear-body-check.mjs --base=http://127.0.0.1:4534 [--scene=vagues] [--shots=folder] [--most=300]
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  scene = option('scene', 'vagues'),
  shots = option('shots', ''),
  most = Number(option('most', '300'));
const lock = defaultLockPath(),
  mission = `clear-body-check:${process.pid}`,
  giveUp = Date.now() + 15 * 60_000;
while (!acquire(lock, mission, { ttlMinutes: 10 }).ok) {
  if (Date.now() > giveUp) {
    console.error('GPU busy');
    process.exit(1);
  }
  await new Promise((done) => setTimeout(done, 500));
}
const browser = await launchHeadless(),
  errors = [];
let failed = false;

async function measure(id, pitch) {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
  await page.goto(`${base}/?paused=1&opening=0&calm=0&dynamicScale=0#/play/${scene}`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 90000,
  });
  const seen = await page.evaluate(
    async ([id, pitch]) => {
      const { runtime } = globalThis.__water2dDev,
        { sim } = runtime,
        { TRAY_OBJECTS } = await import('/src/next/ui/objectTray.ts'),
        o = TRAY_OBJECTS.find((x) => x.id === id);
      const step = async () => {
        runtime.benchFrame(Math.round(1 / 60 / sim.quantumSeconds));
        await sim.device.queue.onSubmittedWorkDone();
      };
      for (let i = 0; i < 30; i++) await step();
      const added = runtime.addBody({
        shape: 'sphere',
        sizeMetres: o.sizeMetres,
        densityKgPerM3: o.densityKgPerM3,
        materialId: o.materialId,
        drawnAs: o.drawnAs,
        label: o.label,
        colourLinear: o.colourLinear,
        positionMetres: [-0.1, 0.22, 0.08],
      });
      if (!added.ok) throw new Error(added.detail);
      while (sim.completedTicks * sim.quantumSeconds < 3) await step();
      const body = new Float32Array((await sim.snapshot()).bodies),
        target = [0, 1, 2].map((a) => sim.layout.originMetres[a] + body[a] * sim.layout.dxMetres);
      runtime.setViewpoint({
        ...runtime.camera.save(),
        nearest: 0.1,
        target,
        distance: 0.24,
        yaw: 0.4,
        pitch,
      });
      const side = 320,
        context = new OffscreenCanvas(side, side).getContext('2d', { willReadFrequently: true }),
        pictures = [];
      let last = null,
        jumps = 0;
      for (let f = 0; f < 10; f++) {
        await step();
        const { value } = await runtime.captureImage(),
          image = await createImageBitmap(value);
        context.drawImage(image, (side - image.width) / 2, (side - image.height) / 2);
        const { data } = context.getImageData(0, 0, side, side);
        if (last)
          for (let k = 0; k < data.length; k += 4)
            if (Math.max(...[0, 1, 2].map((c) => Math.abs(data[k + c] - last[k + c]))) > 40) jumps++;
        last = data;
        if (f === 4 || f === 5) {
          const reader = new FileReader();
          reader.readAsDataURL(value);
          await new Promise((done) => (reader.onload = done));
          pictures.push(reader.result);
        }
      }
      return { jumps: Math.round(jumps / 9), pictures };
    },
    [id, pitch],
  );
  if (shots) {
    mkdirSync(path.resolve(shots), { recursive: true });
    seen.pictures.forEach((url, n) =>
      writeFileSync(
        path.join(path.resolve(shots), `${id}-${n}.png`),
        Buffer.from(url.split(',')[1], 'base64'),
      ),
    );
  }
  await page.close();
  return seen.jumps;
}
try {
  const cases = [
      ['ice-cube', 0.85],
      ['glass-prism', 0.5],
    ],
    seen = await Promise.all(cases.map(([id, pitch]) => measure(id, pitch)));
  seen.forEach((jumps, i) => {
    failed ||= jumps > most;
    console.log(
      `${jumps > most ? 'FAIL' : 'ok  '} ${cases[i][0]}: ${jumps} pixels jump from one image to the next`,
    );
  });
} finally {
  await browser.close();
  release(lock, mission);
}
if (errors.length) console.log('errors', [...new Set(errors)]);
process.exit(failed || errors.length ? 1 : 0);
