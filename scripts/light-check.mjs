// The light in the water (`?light=1`), frame by frame on the development server: the same frozen water under several URL
// queries, with the picture of each, the GPU time of each renderer pass and the state of the light volume.
//   node scripts/light-check.mjs --base=http://127.0.0.1:4534 --out=output/light --cases=calme,encre --modes='avant:;apres:light=1'
import { launchHeadless } from './headless-gpu.mjs';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...value] = arg.replace(/^--/, '').split('=');
    return [key, value.join('=')];
  }),
);
const base = args.base ?? 'http://127.0.0.1:4534',
  out = path.resolve(args.out ?? 'output/light');
const [width, height] = (args.viewport ?? '960x600').split('x').map(Number);

const impulse = (centerMetres, radiusMetres, deltaVelocityMPerSecond) => ({
  method: 'command',
  params: [{ kind: 'impulse', centerMetres, radiusMetres, deltaVelocityMPerSecond }],
});
const call = (method, ...params) => ({ method, params });
const sun = (azimuthDeg, elevationDeg, intensity = 1, rest = {}) =>
  call('setLight', { sun: { azimuthDeg, elevationDeg, colorTemperatureK: 5600, intensity }, ...rest });
const TICK = 1 / 120;
const during = (from, seconds, action) =>
  Array.from({ length: Math.round(seconds / TICK) }, (_, i) => [from + i * TICK, action(i * TICK)]);
const ball = (x, y, z, sizeMetres = 0.045, materialId = 'granite') =>
  call('addBody', {
    shape: 'sphere',
    sizeMetres,
    densityKgPerM3: 2700,
    materialId,
    label: { fr: 'Galet', en: 'Pebble' },
    positionMetres: [x, y, z],
  });
const TANK = { target: [0, 0.1, 0], distance: 1.05, yaw: 0.5, pitch: 0.42 };
const LOW = { target: [0, 0.09, 0], distance: 0.85, yaw: 0.25, pitch: 0.12 };
const CASES = {
  calme: { route: 'calme', at: 1, view: LOW },
  vagues: { route: 'calme', at: 2.4, view: LOW, actions: during(1, 0.4, () => impulse([-0.12, 0.13, 0], 0.05, [0.05, -0.1, 0])) },
  houle: {
    route: 'calme',
    at: 2.2,
    view: LOW,
    actions: during(1, 0.5, (t) => impulse([0.14 * Math.sin(9 * t), 0.14, 0.07 * Math.cos(9 * t)], 0.05, [0, -0.16, 0])),
  },
  rocher: { route: 'calme', at: 2.2, view: LOW, actions: [[0.5, ball(0.05, 0.25, 0, 0.05)]] },
  splash: { route: 'grand-splash', at: 0.8 },
  eclat: { route: 'grand-splash', at: 0.4, until: 3.4 },
  encre: { route: 'encre', at: 4 },
  piscine: { route: 'piscine-nuit', at: 2 },
  vases: { route: 'vases-communicants', at: 2 },
  canard: { route: 'canard', at: 2 },
  // A pebble let go over water already stirred, for the clips.
  galet: { route: 'calme', at: 0.4, view: LOW, until: 4, actions: [[0.5, ball(0.02, 0.3, 0, 0.04)]] },
  braise: {
    route: 'calme',
    at: 1.3,
    view: LOW,
    until: 4.5,
    actions: [[0.5, ball(0.05, 0.3, 0.02, 0.045)], ...during(2.2, 0.6, (t) => impulse([-0.15 + 0.5 * t, 0.12, 0], 0.035, [0.16, 0, 0]))],
  },
  sillage: { route: 'calme', at: 1.5, view: TANK, actions: during(1, 0.6, (t) => impulse([-0.15 + 0.5 * t, 0.14, 0], 0.035, [0.16, 0, 0])) },
  jet: { route: 'calme', at: 1.4, view: TANK, actions: during(1, 0.5, () => impulse([0, 0.06, 0], 0.03, [0, 0.22, 0])) },
  tourbillon: {
    route: 'calme',
    at: 2.8,
    view: TANK,
    actions: during(1, 2, (t) => t).flatMap(([at, t]) => {
      const x = Math.cos(7 * t),
        z = Math.sin(7 * t);
      return [1, -1].map((s) => [at, impulse([s * 0.06 * x, 0.1, s * 0.06 * z], 0.03, [-s * 0.08 * z, 0, s * 0.08 * x])]);
    }),
  },
};
const lamp = (positionMetres, targetMetres, coneDeg, intensity) =>
  call('setLight', {
    sun: { azimuthDeg: 35, elevationDeg: 55, colorTemperatureK: 5600, intensity: 0 },
    spot: { positionMetres, targetMetres, coneDeg, intensity },
    ambiance: 'night',
    roomLamp: false,
  });
const leds = (ambiance) =>
  call('setLight', {
    sun: { azimuthDeg: 35, elevationDeg: 55, colorTemperatureK: 5600, intensity: ambiance === 'day' ? 1 : 0 },
    ambiance,
    roomLamp: false,
    waterLights: [
      { id: 'a', kind: 'led', positionMetres: [-0.15, 0.03, 0.08], sizeMetres: 0.015, colorLinear: [0.98, 0.06, 0.68], intensity: 1.85 },
      { id: 'b', kind: 'neon', positionMetres: [0.12, 0.06, -0.05], axisMetres: [1, 0, 0], sizeMetres: 0.09, colorLinear: [0.04, 0.88, 1], intensity: 1.95 },
    ],
  });
const laser = (positionMetres, targetMetres, fanDeg, milk) =>
  call('setLight', {
    sun: { azimuthDeg: 35, elevationDeg: 55, colorTemperatureK: 5600, intensity: 0 },
    laser: { positionMetres, targetMetres, fanDeg, intensity: 1 },
    ambiance: 'night',
    roomLamp: false,
    milk,
  });
const LIGHTS = {
  laser: laser([-0.18, 0.45, 0], [0.07, 0, 0], 0, 0.5),
  laserlait: laser([-0.18, 0.45, 0], [0.07, 0, 0], 0, 3),
  laserclair: laser([-0.18, 0.45, 0], [0.07, 0, 0], 0, 0),
  lasercote: laser([-0.5, 0.02, 0.03], [-0.1, 0.14, 0.0], 0, 0.5), // from beside the tank: mirrored under the surface
  nappe: laser([0, 0.5, 0], [0, 0, 0], 40, 0.5),
  led: leds('night'), ledjour: leds('day'),
  lampe: lamp([-0.32, 0.5, 0.05], [0, 0.08, 0], 14, 2),
  bain: lamp([-0.25, 0.62, 0.1], [0, 0, 0], 30, 0.7),
  plafond: lamp([0.02, 0.75, 0], [0.02, 0, 0], 34, 2), nuit: sun(35, 55, 1.5, { ambiance: 'night', roomLamp: false }), nuitbas: sun(20, 32, 1.5, { ambiance: 'night', roomLamp: false }), bas: sun(35, 30), rasant: sun(90, 18), haut: sun(35, 75), fort: sun(35, 55, 2) };

const wanted = (args.cases ?? 'calme').split(',').map((name) => {
  const [id, light] = name.split('@');
  if (!CASES[id]) throw new Error(`Unknown case ${id}`);
  return { name, ...CASES[id], light: light ? LIGHTS[light] : null };
});
const modes = (args.modes ?? 'avant:;apres:light=1').split(';').map((mode) => {
  const at = mode.indexOf(':');
  return { name: mode.slice(0, at), query: mode.slice(at + 1) };
});

/** Runs the water to `goal` seconds, one quantum per frame, each action on its quantum. */
async function advance({ goal, actions }) {
  const { runtime, renderer } = globalThis.__water2dDev,
    quantum = runtime.sim.quantumSeconds;
  const todo = actions.map(([at, action]) => [Math.round(at / quantum), action]);
  while (runtime.sim.completedTicks < Math.round(goal / quantum)) {
    const tick = runtime.sim.completedTicks;
    if (tick === Math.round((goal - 0.35) / quantum)) runtime.takeGpuProfile(); // the passes are timed from here on
    for (const [at, action] of todo)
      if (at === tick) {
        const result = runtime[action.method](...action.params);
        if (result && result.ok === false) throw new Error(`${action.method}: ${result.detail}`);
      }
    runtime.benchFrame(1);
    if (tick % 2 === 0) await renderer.device.queue.onSubmittedWorkDone();
  }
  await renderer.device.queue.onSubmittedWorkDone();
}

/**
 * The gathered light against a slow gathering of the same frozen instant (256 thin cones, steps of a quarter cell):
 * mean ratio and RMS error of the fluence and of the floor's light, over the mean of the reference.
 */
async function compareToReference() {
  const { runtime, renderer } = globalThis.__water2dDev;
  const { device, lightVolume: volume } = renderer;
  if (!volume) return null;
  const [nx, ny, nz] = volume.dims,
    [cx, cy, cz] = [nx / 2, ny / 2, nz / 2];
  const half = (x) => {
    const s = x & 0x8000 ? -1 : 1,
      e = (x >> 10) & 31,
      f = x & 1023;
    return e === 0 ? s * f * 2 ** -24 : e === 31 ? NaN : s * (1 + f / 1024) * 2 ** (e - 15);
  };
  const read = async () => {
    const bytesPerRow = Math.ceil((nx * 8) / 256) * 256;
    const buffer = device.createBuffer({ size: bytesPerRow * ny * cz, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer(
      { texture: volume.atlases[volume.current], origin: [0, 0, nz] },
      { buffer, bytesPerRow, rowsPerImage: ny },
      [nx, ny, cz],
    );
    device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const words = new Uint16Array(buffer.getMappedRange().slice(0));
    buffer.destroy();
    const at = (column, x, y, z, channel) => half(words[((z * ny + y) * bytesPerRow) / 2 + (column * cx + x) * 4 + channel]);
    const fluence = [],
      floor = [];
    for (let z = 0; z < cz; z++)
      for (let y = 0; y < cy; y++)
        for (let x = 0; x < cx; x++) {
          const f = at(0, x, y, z, 2),
            flux = [0, 1, 2].map((c) => at(1, x, y, z, c));
          fluence.push(f);
          if (y === 0) floor.push(f / 4 + flux[1] / 2);
        }
    return { fluence, floor };
  };
  const frames = async (count) => {
    for (let i = 0; i < count; i++) {
      runtime.benchFrame(0);
      await device.queue.onSubmittedWorkDone();
    }
  };
  const quick = await read(),
    spec = renderer.light;
  renderer.light = { ...spec, cones: 256, coneSteps: 260, coneStride: 0.25, blend: 1 };
  await frames(8);
  const slow = await read();
  const compare = (a, b) => {
    const mean = b.reduce((s, v) => s + v, 0) / b.length;
    return {
      mean: +mean.toPrecision(3),
      ratio: +(a.reduce((s, v) => s + v, 0) / a.length / mean).toFixed(3),
      rms: +(Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / a.length) / mean).toFixed(3),
    };
  };
  return { fluence: compare(quick.fluence, slow.fluence), floor: compare(quick.floor, slow.floor) };
}

/** The water's state (every particle record) in one number, and the sun's light half way down the middle of the tank
 * against what a level surface lets through: Fresnel, the wider beam, the water's absorption (green). */
async function readState() {
  const { runtime, renderer } = globalThis.__water2dDev;
  const { device, lightVolume: volume } = renderer;
  const fetch = async (encode, size) => {
    const buffer = device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = device.createCommandEncoder();
    encode(encoder, buffer);
    device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const bytes = buffer.getMappedRange().slice(0);
    buffer.destroy();
    return bytes;
  };
  const source = runtime.sim.particles;
  const words = new Uint32Array(await fetch((e, b) => e.copyBufferToBuffer(source, 0, b, 0, source.size), source.size));
  let hash = 2166136261;
  for (let i = 0; i < words.length; i++) hash = Math.imul(hash ^ words[i], 16777619) >>> 0;
  if (!volume || !renderer.sunLight) return { hash: hash.toString(16) };
  const [nx, ny, nz] = volume.dims,
    bytesPerRow = Math.ceil((nx * 8) / 256) * 256;
  const halves = new Uint16Array(
    await fetch(
      (e, buffer) =>
        e.copyTextureToBuffer({ texture: volume.atlases[volume.current] }, { buffer, bytesPerRow, rowsPerImage: ny }, [nx, ny, nz]),
      bytesPerRow * ny * nz,
    ),
  );
  const half = (x) => ((x >> 10) & 31 ? (1 + (x & 1023) / 1024) * 2 ** (((x >> 10) & 31) - 15) : (x & 1023) * 2 ** -24);
  const { min, max } = renderer.boxBounds ?? runtime.sim.bounds ?? { min: null, max: null };
  const at = Math.floor(ny * 0.16); // half way down the resting tank's water
  let sum = 0,
    count = 0;
  for (let z = Math.floor(nz * 0.35); z < nz * 0.65; z++)
    for (let x = Math.floor(nx * 0.35); x < nx * 0.65; x++, count++)
      sum += half(halves[((z * ny + at) * bytesPerRow) / 2 + x * 4 + 1]);
  const up = renderer.sun[1] / Math.hypot(...renderer.sun);
  return {
    hash: hash.toString(16),
    sunMidDepth: +(sum / count / (renderer.sunLight[1] * 0.9 * Math.PI)).toFixed(4),
    height: +(at + 0.5).toFixed(1) / ny,
    sunSine: +up.toFixed(4),
    tank: min && [min, max],
  };
}

const browser = await launchHeadless();
mkdirSync(out, { recursive: true });
const rows = [];
let failed = false;
try {
  for (const shot of wanted)
    for (const mode of modes) {
      const page = await browser.newPage({ viewport: { width, height } });
      const errors = new Set();
      page.on('pageerror', (e) => errors.add(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error' || (m.type() === 'warning' && /invalid|validation|binding/i.test(m.text())))
          errors.add(m.text().slice(0, 700));
      });
      const query = `?gpuProfile=1&calm=0&paused=1&dynamicScale=0${mode.query ? `&${mode.query}` : ''}${args.query ? `&${args.query}` : ''}`;
      await page.goto(`${base}/${query}#/play/${shot.route}`, { waitUntil: 'commit' });
      try {
        await page.waitForFunction(
          () => {
            const runtime = globalThis.__water2dDev?.runtime;
            const status = runtime?.status?.();
            if (status?.phase === 'fault') throw new Error(JSON.stringify(status).slice(0, 1500));
            return runtime?.status?.().phase === 'ready' && runtime.timeControl?.paused;
          },
          null,
          { timeout: 180_000 }, // D3D12 with an empty shader cache takes a minute and a half
        );
        await page.addStyleTag({
          content:
            'body * { visibility: hidden !important; } canvas.liquid-workshop-canvas { visibility: visible !important; }',
        });
        if (!shot.view) await page.waitForTimeout(1200);
        await page.evaluate(
          ({ view, light }) => {
            const { runtime } = globalThis.__water2dDev;
            if (view) {
              Object.assign(runtime.camera, view);
              runtime.zoom(1); // the framing no longer follows the layout
            }
            if (light) {
              const result = runtime.setLight({ ...runtime.light(), ...light.params[0] });
              if (!result.ok) throw new Error(`setLight: ${result.detail}`);
            }
          },
          { view: shot.view ?? null, light: shot.light },
        );
        // The programs this light asks for, before the water moves.
        const compileMs = await page.evaluate(async () => {
          const { runtime, renderer } = globalThis.__water2dDev;
          const begin = performance.now();
          for (let i = 0; i < 3; i++) {
            runtime.benchFrame(0);
            await renderer.lightCompilation;
            await renderer.pictureMissing();
          }
          return Math.round(performance.now() - begin);
        });
        await page.evaluate(advance, { goal: shot.at, actions: shot.actions ?? [] });
        const read = await page.evaluate(async () => {
          const { runtime, renderer } = globalThis.__water2dDev;
          await new Promise((done) => setTimeout(done, 60));
          const profile = runtime.takeGpuProfile()?.kernels ?? [];
          const kernels = profile.filter((k) => k.label.startsWith('render.'));
          const frames = Math.max(...kernels.map((k) => (k.label === 'render.water composite' ? k.count : 0)), 1);
          // The TAA and the light settle on the frozen instant.
          for (let i = 0; i < 24; i++) runtime.benchFrame(0);
          await renderer.device.queue.onSubmittedWorkDone();
          return {
            frames,
            glowMs: +(profile.filter((k) => k.label.startsWith('glow.')).reduce((sum, k) => sum + k.ms, 0) / frames).toFixed(3),
            dims: renderer.lightVolume?.dims ?? null,
            passes: Object.fromEntries(kernels.map((k) => [k.label.slice(7), +(k.ms / frames).toFixed(3)])),
          };
        });
        const total = Object.values(read.passes).reduce((a, b) => a + b, 0);
        const light = Object.entries(read.passes).filter(([k]) => k.startsWith('light ')).reduce((a, [, v]) => a + v, 0);
        read.compileMs = compileMs;
        read.state = await page.evaluate(readState);
        const file = path.join(out, `${shot.name}--${mode.name}.png`);
        await page.locator('canvas.liquid-workshop-canvas').screenshot({ path: file });
        if (args.clip !== undefined && shot.until) {
          // The water lives on, one picture every 1/30 s of it.
          const folder = path.join(out, `${shot.name}--${mode.name}`);
          mkdirSync(folder, { recursive: true });
          for (let i = 0, at = shot.at; at < shot.until; i++, at += 1 / 30) {
            await page.evaluate(advance, { goal: at, actions: shot.actions ?? [] });
            await page.locator('canvas.liquid-workshop-canvas').screenshot({ path: path.join(folder, `${String(i).padStart(3, '0')}.jpg`), type: 'jpeg', quality: 92 });
          }
          execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', path.join(folder, '%03d.jpg'), '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', `${folder}.mp4`]);
        }
        if (args.flicker !== undefined)
          // Twelve pictures one step apart, for the difference between neighbours in time.
          for (let i = 0; i < 12; i++) {
            await page.evaluate(advance, { goal: shot.at + (i + 1) / 60, actions: shot.actions ?? [] });
            await page.locator('canvas.liquid-workshop-canvas').screenshot({ path: file.replace('.png', `--f${String(i).padStart(2, '0')}.png`) });
          }
        if (args.reference !== undefined) {
          read.reference = await page.evaluate(compareToReference);
          if (read.reference) await page.locator('canvas.liquid-workshop-canvas').screenshot({ path: file.replace('.png', '--reference.png') });
        }
        rows.push({ case: shot.name, mode: mode.name, renderMs: +total.toFixed(2), lightMs: +light.toFixed(2), ...read, errors: [...errors] });
      } catch (error) {
        rows.push({ case: shot.name, mode: mode.name, errors: [String(error).slice(0, 500), ...errors] });
      }
      const row = rows.at(-1);
      failed ||= row.errors.length > 0;
      const shown = args.passes === undefined ? { ...row, passes: { all: undefined, composite: row.passes?.['water composite'], ...Object.fromEntries(Object.entries(row.passes ?? {}).filter(([k]) => k.startsWith('light '))) } } : row;
      console.log(JSON.stringify(shown));
      await page.close();
    }
} finally {
  await browser.close();
  writeFileSync(path.join(out, 'results.json'), JSON.stringify(rows, null, 2));
}
process.exitCode = failed ? 1 : 0;
