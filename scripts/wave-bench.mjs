#!/usr/bin/env node
// Wave machine bench: a scene, a piston motion, fixed simulated ticks. Reports the highest water (max-height over the
// tank) and the litres that went over the rim, and captures the frames asked for (no TAA). Run via Portly, under the
// shared GPU lock, against a dev server: node scripts/wave-bench.mjs --base http://127.0.0.1:4186 --wave 0.03,0.98
//   --scene calme  --ticks 960  --overflow (opens the rim at the start)  --gravity x,y,z (m/s², from the start)  --capture 480:yaw,pitch,distance,x,y,z (repeatable)
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const args = process.argv.slice(2),
  option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const all = (name) => args.flatMap((value, i) => (args[i - 1] === name ? [value] : []));
const base = option('--base', 'http://127.0.0.1:4186'),
  out = option('--out', 'output/wave-bench');
const scene = option('--scene', 'calme'),
  ticks = Number(option('--ticks', '960')),
  overflow = args.includes('--overflow');
const wave = option('--wave', null)?.split(',').map(Number) ?? null;
const pulse = option('--pulse', null)?.split(',').map(Number) ?? null;
const gravity = option('--gravity', null)?.split(',').map(Number) ?? null;
// Renderer switches, e.g. --renderer spriteOcclusion=false,foamLayer=false (values in JSON).
const rendererSettings = Object.fromEntries(
  option('--renderer', '')
    .split(',')
    .filter(Boolean)
    .map((pair) => {
      const [key, value] = pair.split('=');
      return [key, JSON.parse(value)];
    }),
);
const label = option(
  '--label',
  `${scene}${wave ? `-a${wave[0]}-f${wave[1]}` : ''}${overflow ? '-open' : ''}`,
);
const captures = all('--capture').map((text) => {
  const [tick, view] = text.split(':');
  return { tick: Number(tick), view: view.split(',').map(Number) };
});
if (!Number.isSafeInteger(ticks) || ticks <= 0 || ticks % 4 !== 0)
  throw new Error('--ticks must be a positive multiple of four');
const mission = `wave-bench:${process.pid}`,
  lockPath = defaultLockPath();
if (!acquire(lockPath, mission, { ttlMinutes: 30 }).ok) process.exit(3);
mkdirSync(out, { recursive: true });
let browser;
try {
  browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
  const page = await (
      await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    ).newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.route('**/wave-bench?*', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<!doctype html><canvas></canvas>' }),
  );
  await page.goto(`${base}/wave-bench?x=1`);
  const result = await page.evaluate(
    async ({ scene, ticks, overflow, wave, pulse, gravity, captures, rendererSettings }) => {
      const { LiquidRuntime } = await import('/src/next/liquid/runtime.ts');
      const { sceneById } = await import('/src/next/content/scenes/index.ts');
      const doc = structuredClone(sceneById(scene));
      const runtime = new LiquidRuntime({ canvas: document.querySelector('canvas'), scene: doc });
      const take = (r) => {
        if (!r.ok) throw new Error(`${r.code}: ${r.detail} ${runtime.status().error ?? ''}`);
        return r.value;
      };
      const encode = async (image) => {
        const bytes = new Uint8Array(await image.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 32768)
          binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
        return btoa(binary);
      };
      try {
        runtime.resize(1280, 800, 1);
        await runtime.start();
        take(runtime.setTime({ paused: true }));
        Object.assign(runtime.renderer, rendererSettings);
        const tank = doc.tank.bounds,
          region = { min: [...tank.min], max: [tank.max[0], tank.max[1] + 0.2, tank.max[2]] };
        if (gravity) take(runtime.setGravity(gravity));
        if (overflow) take(runtime.setOverflow(true)); // opened during the run, as the workshop's switch does
        if (wave) take(runtime.setWaveMaker({ amplitudeMetres: wave[0], frequencyHz: wave[1] }));
        if (pulse) take(runtime.pulseWaveMaker({ strokeMetres: pulse[0], durationSeconds: pulse[1] }));
        const heights = [],
          shots = [];
        let highest = 0;
        // Readings arrive from GPU read-backs, each with the tick it describes; the runtime polls them as it steps.
        const stop = runtime.subscribeObjective(
          { kind: 'max-height', parameters: { materialId: null, regionMetres: region } },
          (reading) => {
            if (reading.value === null) return;
            highest = Math.max(highest, reading.value);
            heights.push([reading.tick, Math.round(reading.value * 1e4) / 1e4]);
          },
        );
        for (let tick = 4; tick <= ticks; tick += 4) {
          runtime.renderer.frameIndex = (tick - 4) / 4;
          const done = new Promise((resolve) => {
            const off = runtime.subscribe((s) => {
              if (s.tick === tick) {
                off();
                resolve();
              }
            });
          });
          for (let q = 0; q < 4; q++) take(runtime.step());
          await done;
          for (const capture of captures.filter((c) => c.tick === tick)) {
            const [yaw, pitch, distance, x, y, z] = capture.view;
            Object.assign(runtime.camera, { yaw, pitch, distance, target: [x, y, z] });
            shots.push({ tick, png: await encode(take(await runtime.captureImage())) });
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
        stop();
        // The renderer's visual particles at the end: how many of each kind are alive, and their remaining life.
        const renderer = runtime.renderer,
          device = renderer.device,
          source = renderer.diffuse;
        const staging = device.createBuffer({
          size: source.size,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const copy = device.createCommandEncoder();
        copy.copyBufferToBuffer(source, 0, staging, 0, source.size);
        device.queue.submit([copy.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        const items = new Float32Array(staging.getMappedRange().slice(0));
        staging.unmap();
        staging.destroy();
        const diffuse = { spray: 0, foam: 0, bubble: 0, foamLife: 0 };
        for (let i = 0; i < items.length; i += 8) {
          if (items[i + 3] <= 0) continue;
          const kind = ['spray', 'foam', 'bubble'][Math.floor(items[i + 7])];
          if (!kind) continue;
          diffuse[kind]++;
          if (kind === 'foam') diffuse.foamLife += items[i + 3];
        }
        diffuse.foamLife = diffuse.foam ? Math.round((diffuse.foamLife / diffuse.foam) * 10) / 10 : 0;
        const status = runtime.status();
        return {
          highest,
          heights,
          shots,
          diffuse,
          simSeconds: status.simSeconds,
          overflowedLitres: status.overflowedLitres,
          particles: status.particles,
        };
      } finally {
        runtime.dispose();
      }
    },
    { scene, ticks, overflow, wave, pulse, gravity, captures, rendererSettings },
  );
  for (const shot of result.shots)
    writeFileSync(path.join(out, `${label}-t${shot.tick}.png`), Buffer.from(shot.png, 'base64'));
  const report = {
    scene,
    ticks,
    overflow,
    wave,
    pulse,
    ...result,
    shots: result.shots.map((s) => `${label}-t${s.tick}.png`),
    errors,
  };
  writeFileSync(path.join(out, `${label}.json`), JSON.stringify(report, null, 2));
  console.log(
    `${label}: highest ${(result.highest * 100).toFixed(1)} cm over ${result.simSeconds.toFixed(2)} s, overflowed ${JSON.stringify(result.overflowedLitres)}, particles ${JSON.stringify(result.diffuse)}, errors ${errors.length}`,
  );
} finally {
  await browser?.close();
  release(lockPath, mission);
}
