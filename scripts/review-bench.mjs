#!/usr/bin/env node
// O1 review bench: each image effect and each new layer, on its scene, frozen at a fixed simulated time and captured
// with its renderer switch on and off (same frame, same physics), plus short clips for what only reads in motion.
// Development server only (it reads `globalThis.__water2dDev`), under the GPU lock. Stills wait on simulated time, so
// a busy GPU only makes them slower; clips are taken frame by frame in slow motion.
//   node scripts/review-bench.mjs [--base=http://127.0.0.1:4186] [--out=output/o1-review] [--only=jets-colladon,…]
// Stills are JPEG; clips are H.264 at 30 i/s of simulated time, canvas only, 960 px wide (ffmpeg).
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const MISSION = `review-bench:${process.pid}`;
const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('=')));
const base = args.base ?? 'http://127.0.0.1:4186',
  out = path.resolve(args.out ?? 'output/o1-review');
const only = args.only ? new Set(args.only.split(',')) : null;

const drops = (points) => ({ kind: 'drops', points });
const impulse = (centerMetres, radiusMetres, deltaVelocityMPerSecond) => ({
  kind: 'command',
  command: { kind: 'impulse', centerMetres, radiusMetres, deltaVelocityMPerSecond },
});
/** A runtime method call, e.g. call('setView', { viz: 'pressure' }); a refused `Result` fails the shot. */
const call = (method, ...params) => ({ kind: 'call', method, params });
/** Holds a body (slot) at a point, tank frame, metres, as the grab tool does; null lets go. */
const grab = (slot, point) => ({ kind: 'sim', method: 'updateBody', params: [slot, { grabMetres: point }] });
/** The round jar's gesture: gravity leaning in the jar's frame (« Gravité libre »). */
const tilt = (degrees) => {
  const r = (degrees * Math.PI) / 180;
  return call('setGravity', [9.81 * Math.sin(r), -9.81 * Math.cos(r), 0]);
};
const SPLASH_VIEW = { yaw: 0.6, pitch: 0.28, distance: 0.62, target: [0, 0.2, 0] };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2 };
/** Low side view of the resting tank's front glass, where the graduations read against the water line. */
const BOULDER_VIEW = { yaw: 0.25, pitch: 0.08, distance: 0.95, target: [0, 0.16, 0] };
const BOULDER = {
  shape: 'sphere',
  sizeMetres: 0.08,
  densityKgPerM3: 2700,
  materialId: 'granite',
  label: { fr: 'Gros rocher', en: 'Boulder' },
  positionMetres: [0.05, 0.3, 0],
};

/**
 * `at`: simulated seconds, one capture time or several (the scene runs on between them); `actions`: [seconds, action];
 * `variants`: renderer switches, captured on the same frozen frame; `view`: camera while frozen (and through a clip); `query`: URL search;
 * `framed`: the product's camera framing (A1); `ui`: keep the interface in the picture (whole viewport); `clip`: { from, to } simulated seconds, recorded instead of
 * stills.
 */
const SHOTS = [
  {
    id: 'ripples-calme',
    route: 'calme',
    at: 1.6,
    actions: [
      [
        1.2,
        drops([
          [0, 0],
          [-0.12, 0.05],
          [0.12, -0.05],
        ]),
      ],
    ],
    variants: [{ ripples: true }, { ripples: false }],
  },
  { id: 'ripples-canard', route: 'canard', at: 4, variants: [{ ripples: true }, { ripples: false }] },
  {
    id: 'caustics-piscine',
    route: 'piscine',
    at: 3,
    actions: [
      [1, impulse([0.1, 0.17, 0], 0.06, [0, -0.5, 0])],
      [
        1,
        drops([
          [-0.1, 0.05],
          [0.05, -0.08],
        ]),
      ],
    ],
    variants: [{ caustics: true }, { caustics: false }],
  },
  {
    id: 'jets-colladon',
    route: 'fontaine-colladon',
    at: 4,
    variants: [{ screenJets: true }, { screenJets: false }],
  },
  {
    id: 'jets-croisees',
    route: 'fontaines-croisees',
    at: 4,
    variants: [{ screenJets: true }, { screenJets: false }],
  },
  {
    id: 'foam-colladon',
    route: 'fontaine-colladon',
    at: 4,
    view: { yaw: 0.5, pitch: 0.95, distance: 0.42, target: [0, 0.02, 0] },
    variants: [{ foamLayer: true }, { foamLayer: false }],
  },
  {
    id: 'foam-storm',
    route: 'calme',
    at: 8,
    wave: { amplitudeMetres: 0.02, frequencyHz: 0.9788 },
    variants: [
      { foamLayer: true, bubbleCloud: true, splashes: true },
      { foamLayer: false, bubbleCloud: true, splashes: true },
      { foamLayer: true, bubbleCloud: false, splashes: true },
      { foamLayer: true, bubbleCloud: true, splashes: false },
    ],
  },
  // HydroFX lot 2: spray, mist and vortex bubbles around the granite ball's impact; `splashes` hides the whole ring.
  {
    id: 'splash-granite',
    route: 'grand-splash',
    at: [0.35, 0.6],
    view: SPLASH_VIEW,
    variants: [{ splashes: true }, { splashes: false }],
  },
  { id: 'splash-granite-clip', route: 'grand-splash', view: SPLASH_VIEW, clip: { from: 0, to: 6 } },
  // HydroFX lot 3: a body lifted out of the water, then drying (9 s of simulated time).
  {
    id: 'wet-pin',
    route: 'bois-pierre',
    at: [2.9, 4, 7, 14],
    actions: [[3, grab(0, [-0.1, 0.3, 0])]],
    view: { yaw: 0.5, pitch: 0.3, distance: 0.45, target: [-0.1, 0.24, 0] },
    variants: [{}],
  },
  {
    id: 'wet-canard',
    route: 'canard',
    at: [2.9, 4, 14],
    actions: [[3, grab(0, [0, 0.3, 0])]],
    view: { yaw: 0.5, pitch: 0.3, distance: 0.45, target: [0, 0.25, 0] },
    variants: [{}],
  },
  // Temporal anti-aliasing (`?taa=0`), on a close view of the duck where edges and glints show.
  {
    id: 'taa-canard',
    route: 'canard',
    at: 4,
    view: { yaw: 0.5, pitch: 0.3, distance: 0.45, target: [0, 0.2, 0] },
    variants: [{ taa: true }, { taa: false }],
  },
  { id: 'side-canard', route: 'canard', at: 4, variants: [{}] },
  {
    id: 'side-canard-low',
    route: 'canard',
    at: 4,
    view: { yaw: 0.25, pitch: 0.05, distance: 0.8, target: [0, 0.14, 0] },
    variants: [{}],
  },
  {
    id: 'waterline-bois-pierre',
    route: 'bois-pierre',
    at: 5,
    view: { yaw: 0.6, pitch: 0.35, distance: 0.42, target: [0, 0.17, 0] },
    variants: [{}],
  },
  // Faraday: the low side view adopted in A1 (10 November).
  { id: 'faraday', route: 'ondes-faraday', framed: true, at: [2, 6], variants: [{}] },
  // B6 fixed (12 November): the fountains recirculate through a drain and keep flowing.
  { id: 'colladon-20s', route: 'fontaine-colladon', framed: true, at: 20, variants: [{}] },
  { id: 'vasques', route: 'fontaine-vasques', framed: true, at: 8, variants: [{}] },
  // New experiences and layers since 11 November.
  { id: 'bocal', route: 'bocal-rond', framed: true, at: [3, 4], actions: [[3.2, tilt(30)]], variants: [{}] },
  {
    id: 'bocal-clip',
    route: 'bocal-rond',
    framed: true,
    clip: { from: 0.5, to: 10 },
    actions: [
      [1.5, tilt(30)],
      [3, tilt(0)],
    ],
  },
  { id: 'canard-jet', route: 'canard-jet', framed: true, at: 6, variants: [{}] },
  { id: 'canard-jet-clip', route: 'canard-jet', framed: true, clip: { from: 1, to: 9 } },
  {
    id: 'canard-jet-noclip',
    route: 'canard-jet',
    framed: true,
    at: 6,
    actions: [[5.9, call('setView', { noclip: true })]],
    view: { yaw: 0.35, pitch: 0.05, distance: 0.12, target: [0, 0.045, 0.02] },
    variants: [{}],
  },
  // Squeezed past the water's volume: 18 cm of water would need 47 cm of height in 55 % × 70 % of the floor.
  {
    id: 'box',
    route: 'calme',
    framed: true,
    query: 'tier=high',
    at: [0.9, 6],
    actions: [
      [0.5, call('setPressureProbe', [-0.1, 0.01, 0])],
      [1, call('setBox', { widthFraction: 0.55, depthFraction: 0.7 })],
    ],
    variants: [{}],
  },
  // Within the water's volume: 18 cm of water need 28 cm of height in 75 % × 85 % of the floor.
  {
    id: 'box-fit',
    route: 'calme',
    framed: true,
    query: 'tier=high',
    at: [6, 15, 25],
    actions: [
      [0.5, call('setPressureProbe', [-0.1, 0.01, 0])],
      [1, call('setBox', { widthFraction: 0.75, depthFraction: 0.85 })],
    ],
    variants: [{}],
  },
  {
    id: 'box-clip',
    route: 'calme',
    framed: true,
    query: 'tier=high',
    clip: { from: 0.5, to: 8 },
    actions: [[1, call('setBox', { widthFraction: 0.75, depthFraction: 0.85 })]],
  },
  {
    id: 'pressure-calme',
    route: 'calme',
    framed: true,
    at: 3,
    actions: [
      [0.5, call('setView', { viz: 'pressure' })],
      [0.5, call('setPressureProbe', [0, 0.095, 0])],
    ],
    ui: true,
    variants: [{}],
  },
  {
    id: 'pressure-splash',
    route: 'grand-splash',
    framed: true,
    at: 1.1,
    actions: [[0.2, call('setView', { viz: 'pressure' })]],
    variants: [{}],
  },
  {
    id: 'overflow-clip',
    route: 'calme',
    framed: true,
    clip: { from: 0.5, to: 10 },
    wave: { amplitudeMetres: 0.03, frequencyHz: 0.9788 },
    actions: [[0.2, call('setOverflow', true)]],
  },
  { id: 'vases', route: 'vases-communicants', framed: true, at: [0.5, 5, 16], variants: [{}] },
  { id: 'vases-clip', route: 'vases-communicants', framed: true, clip: { from: 0, to: 16 } },
  { id: 'torricelli', route: 'jets-torricelli', framed: true, at: 6, variants: [{}] },
  { id: 'torricelli-clip', route: 'jets-torricelli', framed: true, clip: { from: 1, to: 9 } },
  // O3: the « Gros rocher » of the Add menu (granite, 8 cm, 2.1 L) dropped in the resting tank, graduations on. The level
  // settles during the first seconds (initial packing): « before » is taken at 20 s, the boulder dropped at 21 s.
  ...['default', 'high'].map((tier) => ({
    id: `boulder-${tier}`,
    route: 'calme',
    query: `tier=${tier}`,
    at: [20, 50],
    view: BOULDER_VIEW,
    actions: [
      [0.2, call('setView', { levelMarks: true })],
      [21, call('addBody', BOULDER)],
    ],
    variants: [{}],
  })),
  // Close on its base, where it rests on the floor: no air may show between the stone and the tiles.
  {
    id: 'boulder-base',
    route: 'calme',
    at: 35,
    view: { yaw: 0.25, pitch: 0.12, distance: 0.32, target: [0.05, 0.04, 0] },
    actions: [[21, call('addBody', BOULDER)]],
    variants: [{}],
  },
  {
    id: 'boulder-clip',
    route: 'calme',
    view: BOULDER_VIEW,
    clip: { from: 20, to: 30 },
    actions: [
      [0.2, call('setView', { levelMarks: true })],
      [21, call('addBody', BOULDER)],
    ],
  },
  // Interface: the « Libre | Défi » tabs (11 November), desktop and phone.
  { id: 'ui-libre', route: 'canard-jet', framed: true, at: 3, ui: true, variants: [{}] },
  { id: 'ui-defi', route: 'canard-jet', framed: true, query: 'mode=defi', at: 3, ui: true, variants: [{}] },
  {
    id: 'ui-libre-phone',
    route: 'canard-jet',
    framed: true,
    at: 3,
    ui: true,
    viewport: PHONE,
    variants: [{}],
  },
  {
    id: 'ui-defi-phone',
    route: 'canard-jet',
    framed: true,
    query: 'mode=defi',
    at: 3,
    ui: true,
    viewport: PHONE,
    variants: [{}],
  },
];

const ready = () =>
  !!document.querySelector('canvas.liquid-workshop-canvas') &&
  !document.querySelector('.loading-view') &&
  !!document.querySelector('.liquid-workshop .time-bar-rate:not(:disabled)');
const label = (variant) =>
  Object.entries(variant)
    .map(([key, value]) => `${key}-${value ? 'on' : 'off'}`)
    .join('_') || 'actuel';
const HIDE_UI =
  'body * { visibility: hidden !important; } canvas.liquid-workshop-canvas { visibility: visible !important; }';

async function act(page, action) {
  await page.evaluate((action) => {
    const { runtime, renderer } = globalThis.__water2dDev;
    let result;
    if (action.kind === 'drops')
      renderer.addRippleDrops(
        action.points.map(([x, z]) => ({ xMetres: x, zMetres: z, radiusMetres: 0.012, depthMm: -3 })),
      );
    else if (action.kind === 'command') result = runtime.command(action.command);
    else if (action.kind === 'sim') void runtime.sim[action.method](...action.params);
    else result = runtime[action.method](...action.params);
    if (result && result.ok === false) throw new Error(`${action.method ?? action.kind}: ${result.detail}`);
  }, action);
}

/** Encodes frames stamped with simulated time into a real-time clip (30 i/s), each frame held until the next. */
function encodeClip(dir, frames, file) {
  const list = frames.map((frame, i) => {
    const next = frames[i + 1]?.sim ?? frame.sim + 1 / 30;
    return `file '${frame.file}'\nduration ${Math.max(1e-3, next - frame.sim).toFixed(4)}`;
  });
  list.push(`file '${frames.at(-1).file}'`); // the concat demuxer drops the last duration otherwise
  writeFileSync(path.join(dir, 'frames.txt'), `ffconcat version 1.0\n${list.join('\n')}\n`);
  execFileSync('ffmpeg', [
    ...['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'frames.txt')],
    ...['-vf', 'scale=960:-2,fps=30', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '30'],
    ...['-preset', 'slow', '-movflags', '+faststart', path.join(out, file)],
  ]);
}

async function shoot(browser, shot) {
  const viewport = shot.viewport ?? { width: 1280, height: 800, deviceScaleFactor: 1 };
  const size = { width: viewport.width, height: viewport.height };
  const context = await browser.newContext({
    viewport: size,
    deviceScaleFactor: viewport.deviceScaleFactor,
  });
  await context.addInitScript(() => {
    try {
      localStorage.setItem('water2d.tour', 'done');
      localStorage.setItem('water2d.gestureHintSeen', '1');
    } catch {
      /* no storage */
    }
  });
  const page = await context.newPage(),
    errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  // A1: no opening and, unless `framed`, the authored distance, so that the frozen frames stay comparable from review
  // to review; `framed` keeps the product's framing (new scenes, interface).
  const query = ['opening=0', !shot.framed && 'frame=0', shot.query].filter(Boolean).join('&');
  await page.goto(`${base}/?${query}#/play/${shot.route}`, {
    waitUntil: 'domcontentloaded',
    timeout: 180_000,
  });
  await page.waitForFunction(ready, undefined, { timeout: 180_000 });
  if (!shot.ui) await page.addStyleTag({ content: HIDE_UI });
  const simSeconds = () => page.evaluate(() => globalThis.__water2dDev.runtime.status().simSeconds);
  const until = async (seconds) => {
    while ((await simSeconds()) < seconds) await page.waitForTimeout(20);
  };
  const pause = (paused) =>
    page.evaluate((paused) => {
      const { runtime } = globalThis.__water2dDev;
      runtime.setTime({ paused });
      return runtime.status().simSeconds;
    }, paused);
  if (shot.wave)
    await page.evaluate((wave) => {
      const r = globalThis.__water2dDev.runtime.setWaveMaker(wave);
      if (!r.ok) throw new Error(r.detail);
    }, shot.wave);
  const pending = [...(shot.actions ?? [])].sort((a, b) => a[0] - b[0]);
  const runActionsUntil = async (seconds) => {
    while (pending.length && pending[0][0] <= seconds) {
      const [at, action] = pending.shift();
      await until(at);
      await act(page, action);
    }
  };
  const canvas = page.locator('canvas.liquid-workshop-canvas');

  if (shot.clip) {
    // Slow motion (same physics), frames stamped with simulated time: the clip plays in real time whatever the GPU.
    await page.evaluate(() => globalThis.__water2dDev.runtime.setTime({ rate: 0.25 }));
    if (shot.view)
      await page.evaluate((view) => Object.assign(globalThis.__water2dDev.runtime.camera, view), shot.view);
    await runActionsUntil(shot.clip.from);
    await until(shot.clip.from);
    const dir = path.join(out, `.frames-${shot.id}`),
      box = await canvas.boundingBox(),
      frames = [];
    mkdirSync(dir, { recursive: true });
    for (let sim = await simSeconds(); sim < shot.clip.to; sim = await simSeconds()) {
      await runActionsUntil(sim);
      const file = `${String(frames.length).padStart(5, '0')}.jpg`;
      await page.screenshot({ path: path.join(dir, file), type: 'jpeg', quality: 90, clip: box });
      frames.push({ file, sim: (sim + (await simSeconds())) / 2 });
    }
    await context.close();
    const file = `${shot.id}.mp4`;
    encodeClip(dir, frames, file);
    rmSync(dir, { recursive: true, force: true });
    const clip = { file, fromSim: frames[0].sim, toSim: frames.at(-1).sim, frames: frames.length };
    return { id: shot.id, route: shot.route, clip, errors };
  }

  const times = Array.isArray(shot.at) ? shot.at : [shot.at];
  const orbit = await page.evaluate(() => {
    const { yaw, pitch, distance, target } = globalThis.__water2dDev.runtime.camera;
    return { yaw, pitch, distance, target: [...target] };
  });
  const captures = [];
  for (const at of times) {
    await runActionsUntil(at);
    await until(at);
    const frozenAt = await pause(true),
      { probe, particles, levelMetres } = await page.evaluate(() => {
        const { runtime } = globalThis.__water2dDev,
          status = runtime.status(),
          heights = [...(runtime.surfaceSnapshot?.heights ?? [])].filter((h) => h >= 0).sort((a, b) => a - b);
        // Median height of the solver's wet columns: the water level the graduations read.
        const levelMetres = heights.length ? heights[heights.length >> 1] : null;
        return { probe: status.probe ?? null, particles: status.particles, levelMetres };
      });
    if (shot.view)
      await page.evaluate((view) => Object.assign(globalThis.__water2dDev.runtime.camera, view), shot.view);
    const box = shot.ui ? null : await canvas.boundingBox();
    for (const variant of shot.variants) {
      await page.evaluate((variant) => Object.assign(globalThis.__water2dDev.renderer, variant), variant);
      await page.waitForTimeout(1200); // the paused frame keeps rendering: TAA settles on it
      const suffix = times.length > 1 ? `--${String(at).replace('.', ',')}s` : '';
      const file = `${shot.id}${suffix}--${label(variant)}.jpg`;
      await page.screenshot({
        path: path.join(out, file),
        type: 'jpeg',
        quality: 86,
        ...(box && { clip: box }),
      });
      captures.push({ at, frozenAt, particles, levelMetres, variant, file, ...(probe && { probe }) });
    }
    // Back to the first variant and the scene's own camera before the scene runs on.
    await page.evaluate(
      (variant) => Object.assign(globalThis.__water2dDev.renderer, variant),
      shot.variants[0],
    );
    if (shot.view)
      await page.evaluate((view) => Object.assign(globalThis.__water2dDev.runtime.camera, view), orbit);
    await pause(false);
  }
  await context.close();
  return { id: shot.id, route: shot.route, view: shot.view ?? null, captures, errors };
}

mkdirSync(out, { recursive: true });
const lock = acquire(defaultLockPath(), MISSION, { ttlMinutes: 120 });
if (!lock.ok) {
  console.error(`GPU lock held by ${lock.record?.mission}`);
  process.exit(3);
}
let browser;
const report = { base, startedAt: new Date().toISOString(), shots: [] };
try {
  // Headless; on Linux the real GPU needs ANGLE on Vulkan (SwiftShader otherwise).
  const linuxGpu = [
    '--ignore-gpu-blocklist',
    '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan',
    '--use-angle=vulkan',
  ];
  browser = await chromium.launch({
    headless: true,
    args: ['--enable-unsafe-webgpu', ...(process.platform === 'linux' ? linuxGpu : [])],
  });
  report.browser = browser.version();
  for (const shot of SHOTS.filter((shot) => !only || only.has(shot.id))) {
    try {
      report.shots.push(await shoot(browser, shot));
    } catch (error) {
      report.shots.push({ id: shot.id, error: error.message });
      process.exitCode = 1;
    }
    const last = report.shots.at(-1);
    const done = last.clip
      ? `clip ${last.clip.fromSim.toFixed(1)}–${last.clip.toSim.toFixed(1)} s, ${last.clip.frames} frames`
      : `${last.captures?.length} capture(s)`;
    console.log(
      `${shot.id}: ${last.error ?? done}${last.errors?.length ? `, ${last.errors.length} page error(s)` : ''}`,
    );
  }
} finally {
  await browser?.close();
  release(defaultLockPath(), MISSION);
  report.finishedAt = new Date().toISOString();
  writeFileSync(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
}
