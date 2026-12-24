#!/usr/bin/env node
// Water realism, wave 3 (docs/refonte-2026-10/roadmap-realisme-2026-12.md, R11–R13): one scene frozen at a fixed
// simulated time, rendered with renderer switches on or off (same physics: the switches are rendering only), then read
// back on the GPU. Development server only (`globalThis.__water2dDev`), headless, under the GPU lock.
//   node scripts/realism-bench.mjs --base=http://127.0.0.1:4394 --cases=rupture-barrage@0.45,calme@20 \
//     --modes=base:{},glass:{"wetGlass":true} [--out=output/realism-bench] [--shots]
//     [--camera={"target":[0,0.1,0.2],"distance":0.3,"yaw":0,"pitch":0.15}]   (OrbitCamera fields, for close-ups)
// Per case and mode:
//   density   wet voxels (ρ ≥ 0,5), interface band (0,15 ≤ ρ ≤ 0,85), 6-connected wet components and the largest one's
//             share, pinholes (dry voxels walled by water on both sides along two axes: holes torn in a sheet);
//   whitewater live diffuse particles by kind (spray, foam, bubble, mist), and bubbles in still water (speed < 5 cm/s);
//   cost      renderer GPU ms per frame over the last 1,5 s before the freeze (`?gpuProfile=1`, timestamp queries).
// R15 (docs/refonte-2026-10/roadmap-realisme-2-2026-12.md), a bench that gives the same result twice:
//   --exact      starts paused (`?paused=1`) and draws every frame itself, one quantum each (`runtime.benchFrame`): the
//                frame count, the TAA jitter, the post grain and the splash draws no longer depend on the machine's pace.
//                Gestures (`--preset`) land on their exact tick.
//   --repeat=N   N runs per case and mode; results.json holds every run (`rows`) and, per case and mode, the raw values
//                and their median (`summary`).
//   --flicker[=10]  after the freeze, that many further frames with the camera still (water alive), interface hidden:
//                per pixel, grey max − min; pixels above 10/255 counted by mask, from the scene depth of the first
//                frame: `eau` (water before the first opaque thing), `verre` (else seen through the glass box), `table`
//                (else anything opaque). Implies --exact.
//   --ghost      R16: the frozen frame with TAA against the same frame without, per mask as --flicker (pixels apart by
//                more than 10/255, and the mean gap): trails behind moving water or a turning camera. Implies --exact.
//   --orbit=0.6  the camera turns at that many radians per second over the last 0,5 s before the freeze. Implies --exact.
//   --query=tier=high&taa=0   appended to the page's URL (quality tier, comparison switches).
//   --viewport=390x844   size of the page (960x600).
//   --preset=glow  K0 (roadmap-cuve-lumineuse-2026-12.md): a wake, a jet and a vortex in the resting tank.
//   --preset=reference  the twelve sequences of R0 (roadmap-realisme-2026-12.md), gestures through the runtime.
//   --preset=environments  E1a (roadmap-environnements-2026-12.md): rest, a jump that falls back, a pebble, a corner and
//                the tap on `debordement`; with --shots, a general view and a close-up of each. In --exact, a scene
//                made of glass colliders also gets its water by region (`spill`: inside, over the rim, in a wall,
//                outside, on the table), with a hash of the particle positions (same hash, same water) and the bodies.
//                Gestures: `stopTaps`, `call` (runtime method), `hold` (frames without a quantum: a pause), `rewind`
//                (seconds back; then the actions marked `branch: 1` fall due again).
//   --preset=pilot  E1b: the pilot `aquarium-table` (and `-moyen`, `-etroit`, narrower trays), rest and its pebble,
//                held 20 cm up from the start and let go at 1 s (`releaseBody`), with --flux on; `flux.limits` counts particle-quanta within 1.5 cells of the domain's top and of its
//                walls above the tray (artificial limits), `limitsMost` the most in one quantum, `limitsLast` at the
//                end; `flux.peakMetres` the highest particle.
//   --preset=witness  lot 0 (roadmap-opus-eau-surfaces-2026-12.md): the wide pilot as the reference of the puddle's lots:
//                rest, the pebble's drop read at +1, +3 and +8 s of one run (`samples`), corners, an impulse that falls
//                back, a slow descent, a drop astride the rim, and two thinner margins filled by a tap. Each row also
//                gets `initial` (the state before the first quantum), `margin` under the rim, `events` (ticks of the
//                release, first contact, first exit, first water on the tray) and, with several runs, `divergence`: the
//                first quantum where a run's water or body differs from the first run's (null: the same bits).
//   --flux       E1b: every quantum, the water that crosses the sides of the glass container, by side, out and in, and
//                below the rim (a leak). One particle snapshot a quantum: slow. Cases can ask for it (`flux: true`).
// Compare counts, never positions: atomicAdd fills the splash ring in a different order on every run.
import { chromium } from 'playwright';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, '').split('=');
    return [key, rest.join('=')];
  }),
);
const base = args.base ?? 'http://127.0.0.1:4394',
  out = path.resolve(args.out ?? 'output/realism-bench');
const flickerFrames = args.flicker === undefined ? 0 : Number(args.flicker || 10);
const ghostCheck = args.ghost !== undefined,
  orbit = Number(args.orbit ?? 0);
let exact = args.exact !== undefined || flickerFrames > 0 || ghostCheck || orbit !== 0;
const repeat = Math.max(1, Math.floor(Number(args.repeat ?? 1)));
const flux = args.flux !== undefined;
const [viewWidth, viewHeight] = (args.viewport ?? '960x600').split('x').map(Number),
  viewport = { width: viewWidth, height: viewHeight };

// Gestures, as in review-bench.mjs: [seconds, action], applied on the quantum that starts at that time.
const impulse = (centerMetres, radiusMetres, deltaVelocityMPerSecond) => ({
  kind: 'command',
  command: { kind: 'impulse', centerMetres, radiusMetres, deltaVelocityMPerSecond },
});
const call = (method, ...params) => ({ kind: 'call', method, params });
/** Drags body `slot` along a straight line, at its own height, from `from` to `to` (x, z) over `seconds`. */
const tow = (slot, from, to, seconds) => ({ kind: 'tow', slot, from, to, seconds });
const BOULDER = {
  shape: 'sphere',
  sizeMetres: 0.08,
  densityKgPerM3: 2700,
  materialId: 'granite',
  label: { fr: 'Gros rocher', en: 'Boulder' },
  positionMetres: [0.05, 0.3, 0],
};
/** R0's twelve reference sequences (roadmap-realisme-2026-12.md), each one case. */
/** E1a (roadmap-environnements-2026-12.md): a pebble, dropped from rest at a fixed height (a sphere, radius 35 mm,
 * about 180 mL, granite). `debordement` is 21.6 cm high: a pebble whose shape envelope (1.8 radii, 63 mm) reaches its
 * closed top stays stuck there (centre at 16 cm: hangs; at 15 cm: falls), so it is dropped 1.6 cm above the water. */
const pebble = (x, z, y = 0.15) =>
  call('addBody', {
    shape: 'sphere',
    sizeMetres: 0.035,
    densityKgPerM3: 2700,
    materialId: 'granite',
    label: { fr: 'Galet', en: 'Pebble' },
    positionMetres: [x, y, z],
  });
/** Closes the scene's taps (their pours have generated ids). */
const closeTap = [0, { kind: 'stopTaps' }];
/** E1a's two views of `debordement`: the product's three-quarter framing, and a close-up holding the rim, the front pane
 * and the foot of the glass. */
const AQUARIUM_VIEWS = {
  general: null,
  'gros-plan': { target: [0.04, 0.06, 0.09], distance: 0.3, yaw: 0.45, pitch: 0.35 },
};
const DROP = 1; // the pebble's release, seconds
/** Back from 3 s after the drop to 0.95 s, before it (a new branch: see `advance`). */
const REWIND = { kind: 'rewind', seconds: 3.05 };
const environments = () => {
  const aquarium = (name, at, actions) => ({
    name,
    route: 'debordement',
    at,
    actions,
    views: AQUARIUM_VIEWS,
  });
  return [
    aquarium('A0-repos', 60, [closeTap]),
    aquarium('A1-retour', 3, [closeTap, [DROP, impulse([0, 0.06, 0], 0.03, [0, 0.4, 0])]]),
    aquarium('A2-avant', DROP - 0.1, [closeTap]),
    ...[0.15, 0.5, 1, 3, 8].map((after) =>
      aquarium(`A2-impact+${after}`, DROP + after, [closeTap, [DROP, pebble(0.05, 0.02)]]),
    ),
    // As close to a corner as the pebble's shape envelope (1.8 radii) allows above the walls.
    aquarium('A3-coin-droit', DROP + 3, [closeTap, [DROP, pebble(0.058, 0.022)]]),
    aquarium('A3-coin-gauche', DROP + 3, [closeTap, [DROP, pebble(-0.058, 0.022)]]),
    aquarium('A4-versement', 10, []),
    aquarium('A4-repos', 40, []),
    // A pause of ten seconds' worth of frames in the middle: the same water at 40 s as A4-repos.
    aquarium('A4-pause', 40, [[20, { kind: 'hold', frames: 600 }]]),
    // A5: the pebble, then back to before it (3 s after the drop, back to 0.95 s): a dry table, the water of A5-avant.
    aquarium('A5-retour', DROP - 0.05, [closeTap, [DROP, pebble(0.05, 0.02)], [DROP + 3, REWIND]]),
    // ... then played again: the journal replays the drop, the water of A2-impact+3 bit for bit.
    aquarium('A5-rejeu', DROP + 3, [closeTap, [DROP, pebble(0.05, 0.02)], [DROP + 3, REWIND]]),
    // ... or, still paused at 0.95 s, another drop on the other side, which cuts the recorded future: the water of
    // A5-gauche, without a drop of the abandoned branch. (A gesture at the very tick of a replayed one adds to it: the
    // replay has already applied the old one.)
    aquarium('A5-autre', DROP + 3, [
      closeTap,
      [DROP, pebble(0.05, 0.02)],
      [DROP + 3, REWIND],
      [DROP - 0.05, { ...pebble(-0.05, 0.02), branch: 1 }],
    ]),
    aquarium('A5-gauche', DROP + 3, [closeTap, [DROP - 0.05, pebble(-0.05, 0.02)]]),
    aquarium('A5-avant', DROP - 0.05, [closeTap]),
  ];
};
/**
 * E1b: the pilot (aquariumTableScene.ts), the same aquarium without its tap under 28.8 cm of domain, at three tray widths.
 * The pebble is let go 20 cm up (its envelope clears the top by 2.5 cm), its foot 6.6 cm above the water. With the
 * crossings tally on: the water out and in by side, and the particles near the domain's walls and top.
 */
const PILOT_HEIGHT = 0.2;
/** E1b point 4: the pilot's pebble (slot 0) starts held at (0.05, 0.20, 0.02); `body` awaits `sim.updateBody`; it is
 * let go as by « Lâcher le galet » (`runtime.releaseBody`, at once, no read-back). */
const holdAt = (x, z) => ({ kind: 'body', slot: 0, change: { grabMetres: [x, PILOT_HEIGHT, z] } });
const letGo = call('releaseBody', 'body-0');
const pilot = () =>
  Object.entries({
    large: 'aquarium-table',
    moyen: 'aquarium-table-moyen',
    etroit: 'aquarium-table-etroit',
  }).flatMap(([band, route]) => {
    const tank = (name, at, actions) => ({
      name: `P-${band}-${name}`,
      route,
      at,
      actions,
      views: AQUARIUM_VIEWS,
      flux: true,
    });
    return [
      tank('repos', 20, [[0, { kind: 'stopTaps' }]]),
      ...[1, 3, 8].map((after) => tank(`impact+${after}`, DROP + after, [[DROP, letGo]])),
      ...(band === 'large'
        ? [
            tank('coin-droit', DROP + 3, [
              [0, holdAt(0.058, 0.022)],
              [DROP, letGo],
            ]),
            tank('coin-gauche', DROP + 3, [
              [0, holdAt(-0.058, 0.022)],
              [DROP, letGo],
            ]),
          ]
        : []),
    ];
  });
/**
 * Lot 0: the witness of the puddle's lots, on the wide pilot only. The thinner margins keep the glass, the cell and the
 * particles of the pilot: a tap adds the missing water (30.96 mL per millimetre over the fluid's 21.56 x 14.36 cm),
 * then the water rests before the gesture. `margin` gives the margin really obtained.
 */
const FILL_LPS = 0.05,
  FILLED_DROP = 10;
const fill = (litres) => [
  [
    0,
    call('pour', { materialId: 'eau', positionMetres: [-0.05, 0.12, -0.03], rateLitresPerSecond: FILL_LPS }),
  ],
  [litres / FILL_LPS, { kind: 'stopTaps' }],
];
/** The held pebble taken down to 4 cm (2 cm/s: the water has time to give way), then let go. */
const SLOW_SECONDS = 8;
const lowered = (from) => [
  [from, { ...tow(0, [0.05, 0.02], [0.05, 0.02], SLOW_SECONDS), toY: 0.04 }],
  [from + SLOW_SECONDS + 0.1, letGo],
];
const witness = () => {
  const tank = (name, at, actions, options = {}) => ({
    name: `W-${name}`,
    route: 'aquarium-table',
    at,
    actions,
    views: AQUARIUM_VIEWS,
    flux: true,
    ...options,
  });
  const placed = (x, z) => [
    [0, holdAt(x, z)],
    [DROP, letGo],
  ];
  return [
    tank('repos', 60, [], { flux: false, samples: [1, 20] }),
    tank('impact', DROP + 8, [[DROP, letGo]], { samples: [DROP, DROP + 1, DROP + 3] }),
    tank('coin-droit', DROP + 3, placed(0.058, 0.022)),
    tank('coin-gauche', DROP + 3, placed(-0.058, 0.022)),
    tank('impulsion', DROP + 3, [[DROP, impulse([0, 0.085, 0], 0.035, [0, 1.2, 0])]]),
    tank('lent', DROP + SLOW_SECONDS + 4, lowered(DROP), { samples: [DROP] }),
    // Astride the right pane: the pebble's axis over the glass.
    tank('bord', DROP + 3, placed(0.115, 0.02)),
    ...[
      ['marge5', 0.1375],
      ['marge2', 0.221],
    ].flatMap(([margin, litres]) => [
      tank(`${margin}-impact`, FILLED_DROP + 3, [...fill(litres), [FILLED_DROP, letGo]], {
        samples: [FILLED_DROP],
        fluxFrom: FILLED_DROP - 0.5,
      }),
      tank(`${margin}-lent`, FILLED_DROP + SLOW_SECONDS + 4, [...fill(litres), ...lowered(FILLED_DROP)], {
        samples: [FILLED_DROP],
        fluxFrom: FILLED_DROP - 0.5,
      }),
    ]),
  ];
};
/**
 * K0 (roadmap-cuve-lumineuse-2026-12.md): three gestures in the resting tank `calme`, from 2 s on, as impulses on every
 * quantum of 1/120 s (Standard), each seen before, during and one second after; the last case of a gesture runs to 20 s
 * and reads the water's state and kinetic energy on the way. Run it with --query=glow=1 for K1.
 */
const GESTURE = 2,
  TICK = 1 / 120;
const every = (seconds, action) =>
  Array.from({ length: Math.round(seconds / TICK) }, (_, i) => action(i * TICK)).flatMap((actions, i) =>
    actions.map((a) => [GESTURE + i * TICK, a]),
  );
const GLOW_VIEWS = { vue: { target: [0, 0.1, 0], distance: 1.05, yaw: 0.5, pitch: 0.42 } };
const glow = () => {
  const gestures = {
    // A stirrer drawn along the tank at 0.5 m/s, just under the surface.
    sillage: {
      seconds: 0.6,
      during: 0.5,
      act: (t) => [impulse([-0.15 + 0.5 * t, 0.14, 0], 0.035, [0.16, 0, 0])],
    },
    // A push up from the bottom, at the centre.
    jet: { seconds: 0.5, during: 0.4, act: () => [impulse([0, 0.06, 0], 0.03, [0, 0.22, 0])] },
    // Two opposite pushes turning about the tank's middle for two seconds.
    tourbillon: {
      seconds: 2,
      during: 1.8,
      act: (t) => {
        const a = 7 * t,
          [x, z] = [Math.cos(a), Math.sin(a)];
        return [1, -1].map((s) =>
          impulse([s * 0.06 * x, 0.1, s * 0.06 * z], 0.03, [-s * 0.08 * z, 0, s * 0.08 * x]),
        );
      },
    },
  };
  return Object.entries(gestures).flatMap(([name, { seconds, during, act }]) => {
    const gesture = every(seconds, act);
    const at = (suffix, time, rest = {}) => ({
      name: `K-${name}-${suffix}`,
      route: 'calme',
      at: time,
      actions: gesture.filter(([seconds]) => seconds < time - TICK / 2), // a case would wait for its later actions
      views: GLOW_VIEWS,
      ...rest,
    });
    return [
      at('avant', GESTURE),
      at('pendant', GESTURE + during),
      at('apres', GESTURE + seconds + 1),
      at('fin', 20, { samples: [2, 5, 8, 12] }),
      // K2: a second and a half back from `apres`, then replayed by the journal: the water and the light of `apres`.
      at('rejeu', GESTURE + seconds + 1, {
        actions: [...gesture, [GESTURE + seconds + 1, { kind: 'rewind', seconds: 1.5 }]],
      }),
    ];
  });
};
const PRESETS = {
  glow: glow(),
  environments: environments(),
  pilot: pilot(),
  witness: witness(),
  reference: [
    { name: 'calme-60', route: 'calme', at: 60 },
    {
      name: 'calme-impulsion',
      route: 'calme',
      at: 3,
      actions: [[2, impulse([0, 0.1, 0], 0.03, [0, -0.5, 0])]],
    },
    { name: 'bille', route: 'lacher-balle', at: 1.2 },
    { name: 'rocher', route: 'calme', at: 3, actions: [[1, call('addBody', BOULDER)]] },
    { name: 'barrage-front', route: 'rupture-barrage', at: 0.6 },
    { name: 'barrage-rouleau', route: 'rupture-barrage', at: 1.1 },
    { name: 'plage', route: 'plage', at: 6 },
    { name: 'torricelli', route: 'jets-torricelli', at: 6 },
    { name: 'canard-remorque', route: 'canard', at: 5, actions: [[2, tow(0, [-0.1, 0], [0.1, 0], 3)]] },
    {
      name: 'vinaigrette',
      route: 'vinaigrette',
      at: 16,
      actions: [
        [1, call('setShake', { axis: 'x', amplitudeMetres: 0.012, frequencyHz: 2 })],
        [4, call('setShake', null)],
      ],
    },
    { name: 'goutte', route: 'goutte-apesanteur', at: 6 },
    { name: 'vases', route: 'vases-communicants', at: 5 },
  ],
};
const allCases = args.preset
  ? (PRESETS[args.preset] ??
    (() => {
      throw new Error(`Unknown preset ${args.preset}`);
    })())
  : (args.cases ?? 'rupture-barrage@0.45').split(',').map((spec) => {
      const [route, at] = spec.split('@');
      return { name: `${route}@${at}`, route, at: Number(at) };
    });
// --only=A2-impact+1,A3-coin-droit: those cases of the preset.
const cases = args.only ? allCases.filter((c) => args.only.split(',').includes(c.name)) : allCases;
if (cases.some((c) => c.actions?.length || c.views)) exact = true; // gestures land on their exact tick
// --modes=name:{json},name:{json} (the json may hold commas: split on ",name:{" boundaries)
if (!cases.length) {
  console.error('No case matches');
  process.exit(2);
}
const modes = [...(args.modes ?? 'base:{}').matchAll(/(\w+):(\{[^}]*\})/g)].map((m) => ({
  name: m[1],
  switches: JSON.parse(m[2]),
}));

async function measure() {
  const { renderer, runtime } = globalThis.__water2dDev,
    device = renderer.device,
    volume = renderer.volume;
  const [nx, ny, nz] = volume.dims,
    bytesPerRow = Math.ceil((nx * 8) / 256) * 256;
  const vbuf = device.createBuffer({
    size: bytesPerRow * ny * nz,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const dbuf = device.createBuffer({
    size: renderer.diffuse.size,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer({ texture: volume.texture }, { buffer: vbuf, bytesPerRow, rowsPerImage: ny }, [
    nx,
    ny,
    nz,
  ]);
  encoder.copyBufferToBuffer(renderer.diffuse, 0, dbuf, 0, renderer.diffuse.size);
  device.queue.submit([encoder.finish()]);
  await Promise.all([vbuf.mapAsync(GPUMapMode.READ), dbuf.mapAsync(GPUMapMode.READ)]);
  const halves = new Uint16Array(vbuf.getMappedRange().slice(0));
  const diffuse = new Float32Array(dbuf.getMappedRange().slice(0));
  vbuf.unmap();
  dbuf.unmap();
  vbuf.destroy();
  dbuf.destroy();
  const half = (x) => {
    const s = x & 0x8000 ? -1 : 1,
      e = (x >> 10) & 31,
      f = x & 1023;
    return e === 0 ? s * f * 2 ** -24 : e === 31 ? NaN : s * (1 + f / 1024) * 2 ** (e - 15);
  };
  const stride = bytesPerRow / 2;
  const rho = new Float32Array(nx * ny * nz);
  let nan = 0;
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const v = half(halves[(z * ny + y) * stride + x * 4]);
        if (!Number.isFinite(v)) nan++;
        rho[(z * ny + y) * nx + x] = Number.isFinite(v) ? v : 0;
      }
  const at = (x, y, z) =>
    x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz ? 0 : rho[(z * ny + y) * nx + x];
  let wet = 0,
    band = 0,
    pinholes = 0;
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const r = at(x, y, z);
        if (r >= 0.5) wet++;
        if (r >= 0.15 && r <= 0.85) band++;
        if (r < 0.5) {
          const walled =
            (at(x - 1, y, z) >= 0.5 && at(x + 1, y, z) >= 0.5 ? 1 : 0) +
            (at(x, y - 1, z) >= 0.5 && at(x, y + 1, z) >= 0.5 ? 1 : 0) +
            (at(x, y, z - 1) >= 0.5 && at(x, y, z + 1) >= 0.5 ? 1 : 0);
          if (walled >= 2) pinholes++;
        }
      }
  // 6-connected components of wet voxels.
  const label = new Int32Array(nx * ny * nz).fill(-1);
  const sizes = [];
  const stack = new Int32Array(nx * ny * nz);
  for (let i = 0; i < rho.length; i++) {
    if (rho[i] < 0.5 || label[i] >= 0) continue;
    let top = 0,
      size = 0;
    stack[top++] = i;
    label[i] = sizes.length;
    while (top) {
      const j = stack[--top];
      size++;
      const x = j % nx,
        y = Math.floor(j / nx) % ny,
        z = Math.floor(j / (nx * ny));
      for (const [dx, dy, dz] of [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
      ]) {
        const X = x + dx,
          Y = y + dy,
          Z = z + dz;
        if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
        const k = (Z * ny + Y) * nx + X;
        if (rho[k] >= 0.5 && label[k] < 0) {
          label[k] = label[i];
          stack[top++] = k;
        }
      }
    }
    sizes.push(size);
  }
  sizes.sort((a, b) => b - a);
  const kinds = { spray: 0, foam: 0, bubble: 0, mist: 0, other: 0 };
  let stillBubbles = 0;
  for (let i = 0; i < diffuse.length / 8; i++) {
    const life = diffuse[i * 8 + 3];
    if (!(life > 0)) continue;
    const kind = Math.floor(diffuse[i * 8 + 7]); // + tag / 2
    const name =
      kind === 0 ? 'spray' : kind === 1 ? 'foam' : kind === 2 ? 'bubble' : kind === 4 ? 'mist' : 'other';
    kinds[name]++;
    if (kind === 2 && Math.hypot(diffuse[i * 8 + 4], diffuse[i * 8 + 5], diffuse[i * 8 + 6]) < 0.05)
      stillBubbles++;
  }
  return {
    sim: runtime.status().simSeconds,
    dims: [nx, ny, nz],
    voxelMm: Math.round(volume.voxel * 1e4) / 10,
    nan,
    wet,
    band,
    pinholes,
    components: sizes.length,
    largestShare: sizes.length ? sizes[0] / wet : 0,
    smallComponents: sizes.filter((s) => s <= 3).length,
    whitewater: kinds,
    stillBubbles,
  };
}

/**
 * E1a, in the page, for a scene whose container is made of glass colliders (`world.glassColliderIds`, e.g.
 * `debordement`): stores the container in `globalThis.__benchGlass` (null without glass colliders), and, with `flux`,
 * starts the tally of the water that crosses its sides (see `crossings`). The footprint is the walls' outer bounding box,
 * the opening lies between their inner faces, the rim is their top.
 */
function installGlass({ flux, fluxFrom = 0 }) {
  const { runtime } = globalThis.__water2dDev;
  const scene = runtime.options.scene;
  const ids = new Set(scene.world.glassColliderIds ?? []);
  const walls = scene.colliders
    .filter((c) => ids.has(c.id) && c.shape.kind === 'box')
    .map((c) => {
      const p = c.transform.position,
        e = c.shape.halfExtentMetres;
      return { lo: p.map((v, k) => v - e[k]), hi: p.map((v, k) => v + e[k]), centre: p };
    });
  if (!walls.length) return (globalThis.__benchGlass = null);
  const lo = [0, 1, 2].map((k) => Math.min(...walls.map((w) => w.lo[k]))),
    hi = [0, 1, 2].map((k) => Math.max(...walls.map((w) => w.hi[k])));
  const inner = { lo: [...lo], hi: [...hi] };
  for (const k of [0, 2]) {
    // The walls across this axis (thinner along it than along the other horizontal axis), on either side.
    const across = walls.filter((w) => w.hi[k] - w.lo[k] < w.hi[2 - k] - w.lo[2 - k]);
    const centre = (lo[k] + hi[k]) / 2;
    inner.lo[k] = Math.max(lo[k], ...across.filter((w) => w.centre[k] < centre).map((w) => w.hi[k]));
    inner.hi[k] = Math.min(hi[k], ...across.filter((w) => w.centre[k] > centre).map((w) => w.lo[k]));
  }
  const sides = () => ({ 'x-': 0, 'x+': 0, 'z-': 0, 'z+': 0 });
  // The domain's walls above the tallest other collider (a tray's rims) and its top are artificial limits.
  const others = scene.colliders
    .filter((c) => !ids.has(c.id) && c.shape.kind === 'box')
    .map((c) => c.transform.position[1] + c.shape.halfExtentMetres[1]);
  globalThis.__benchGlass = {
    lo,
    hi,
    inner,
    rim: hi[1],
    floor: scene.tank.bounds.min[1],
    domain: scene.tank.bounds,
    trayTop: Math.max(scene.tank.bounds.min[1], ...others),
    flux: flux
      ? {
          out: sides(),
          in: sides(),
          underRim: 0,
          throughWall: 0,
          limits: { top: 0, sides: 0 },
          peakMetres: 0,
          previous: null,
          quanta: 0,
          fromTick: Math.round(fluxFrom / runtime.sim.quantumSeconds), // the tally starts there (a fill before it)
          trace: [],
          released: null,
          fall: null,
          events: { release: null, contact: null, exit: null, table: null },
        }
      : null,
  };
  return true;
}

/**
 * E1b point 5, in the page, after each quantum of a case with glass and --flux (or `flux: true`): the segment each
 * particle travelled during the quantum, tested against the vertical planes of the footprint's sides. A particle that
 * enters or leaves the footprint counts once, on the side whose plane its segment meets first (ties: x before z, low
 * before high), as `out` or `in`. `underRim`: the segment meets the side's plane below the rim (a particle that passes
 * over the rim's edge and falls in the same quantum counts too); `throughWall`: both ends below the rim, the particle
 * went through the glass (a leak). Rising above the rim crosses nothing. A rewind restarts the tally.
 */
async function crossings() {
  const glass = globalThis.__benchGlass,
    f = glass?.flux;
  if (!f || globalThis.__water2dDev.runtime.sim.completedTicks < f.fromTick) return;
  const { runtime } = globalThis.__water2dDev;
  const sim = runtime.sim,
    { originMetres: o, dxMetres: dx } = sim.layout;
  const state = await sim.snapshot();
  const now = new Float32Array(state.particles);
  // The run's trace: one hash of the whole particle and body records per quantum, and the first body's height and fall.
  const body = new Float32Array(state.bodies);
  f.trace.push([sim.completedTicks, globalThis.__benchHash(state.particles, state.bodies)]);
  const fall = body[5] * dx;
  // First contact: the released body's fall departs from free fall by more than 2 % of one quantum's gain.
  if (f.released !== null && f.events.contact === null && f.fall !== null) {
    const gain = 9.81 * sim.quantumSeconds;
    if (sim.completedTicks > f.released + 1 && Math.abs(fall - f.fall + gain) > 0.02 * gain)
      Object.assign(f.events, {
        contact: sim.completedTicks,
        contactY: o[1] + body[1] * dx,
        contactSpeed: f.fall,
      });
  }
  f.fall = fall;
  const prev = f.previous;
  f.previous = now;
  f.quanta++;
  // Particles within 1.5 cells of an artificial limit (the domain's top; its sides above the tray), this quantum.
  const { domain: d, trayTop } = glass,
    near = 1.5 * dx;
  let top = 0,
    sides = 0;
  for (let i = 0; i < now.length / 20; i++) {
    if (!(now[i * 20 + 3] >= 0)) continue;
    const x = o[0] + now[i * 20] * dx,
      y = o[1] + now[i * 20 + 1] * dx,
      z = o[2] + now[i * 20 + 2] * dx;
    if (y > f.peakMetres) f.peakMetres = y;
    if (
      f.events.table === null &&
      y < glass.floor + 2 * dx &&
      (x < glass.lo[0] || x > glass.hi[0] || z < glass.lo[2] || z > glass.hi[2])
    )
      f.events.table = sim.completedTicks;
    if (y > d.max[1] - near) top++;
    else if (
      y > trayTop &&
      (x < d.min[0] + near || x > d.max[0] - near || z < d.min[2] + near || z > d.max[2] - near)
    )
      sides++;
  }
  f.limits.top += top;
  f.limits.sides += sides;
  f.limitsMost = {
    top: Math.max(f.limitsMost?.top ?? 0, top),
    sides: Math.max(f.limitsMost?.sides ?? 0, sides),
  };
  f.limitsLast = { top, sides };
  if (!prev) return;
  const { lo, hi } = glass;
  const inside = (x, z) => x >= lo[0] && x <= hi[0] && z >= lo[2] && z <= hi[2];
  const planes = [
    ['x-', 0, lo[0]],
    ['x+', 0, hi[0]],
    ['z-', 2, lo[2]],
    ['z+', 2, hi[2]],
  ];
  const count = Math.min(prev.length, now.length) / 20;
  for (let i = 0; i < count; i++) {
    if (!(prev[i * 20 + 3] >= 0) || !(now[i * 20 + 3] >= 0)) continue; // emitted or retired during the quantum
    const wasIn = inside(o[0] + prev[i * 20] * dx, o[2] + prev[i * 20 + 2] * dx),
      isIn = inside(o[0] + now[i * 20] * dx, o[2] + now[i * 20 + 2] * dx);
    if (wasIn === isIn) continue;
    const a = [0, 1, 2].map((k) => o[k] + prev[i * 20 + k] * dx),
      b = [0, 1, 2].map((k) => o[k] + now[i * 20 + k] * dx);
    let best = null;
    for (const [side, k, plane] of planes) {
      const d = b[k] - a[k];
      if (d === 0) continue;
      const t = (plane - a[k]) / d;
      if (t < 0 || t > 1) continue;
      const other = 2 - k,
        across = a[other] + (b[other] - a[other]) * t;
      if (across < lo[other] - 1e-9 || across > hi[other] + 1e-9) continue;
      if (!best || t < best.t) best = { side, t };
    }
    if (!best) continue; // cut a corner without meeting a side within the footprint: left uncounted
    (isIn ? f.in : f.out)[best.side]++;
    if (!isIn) f.events.exit ??= sim.completedTicks;
    if (a[1] + (b[1] - a[1]) * best.t < glass.rim) f.underRim++;
    if (a[1] < glass.rim && b[1] < glass.rim) f.throughWall++;
  }
}

/**
 * E1a, in the page, for a scene with glass (`installGlass`): the water by region, from the solver's particles (metres =
 * origin + position × dx; retired particles, w < 0, left out). `interieur` inside the walls under the rim, `surplomb`
 * above the container's footprint over the rim, `paroi` inside a wall under the rim (a leak), `exterieur` outside the
 * footprint, of which `table` within two cells of the floor. Litres at dx³/8 per particle; with --flux, the crossings.
 */
async function spill() {
  const glass = globalThis.__benchGlass;
  const sim = globalThis.__water2dDev.runtime.sim;
  if (!glass) {
    // No glass colliders: the state's hash and the water's kinetic energy (8 particles of water per cell at rest).
    const snapshot = await sim.snapshot(),
      p = new Float32Array(snapshot.particles),
      cell = sim.layout.dxMetres;
    let squares = 0,
      fastest = 0;
    for (let i = 0; i < sim.count; i++) {
      if (!(p[i * 20 + 3] >= 0)) continue;
      const v2 = (p[i * 20 + 4] ** 2 + p[i * 20 + 5] ** 2 + p[i * 20 + 6] ** 2) * cell * cell;
      squares += v2;
      fastest = Math.max(fastest, v2);
    }
    return {
      tick: sim.completedTicks,
      state: globalThis.__benchHash(snapshot.particles, snapshot.bodies),
      kineticJoules: 0.5 * 1000 * (cell ** 3 / 8) * squares,
      fastestMetresPerSecond: Math.sqrt(fastest),
      ...glowOf(snapshot.glow),
    };
    // K2: the light of the particles: its hash, its sum in particles, and how many are lit at all.
    function glowOf(buffer) {
      if (!buffer) return {};
      const light = new Float32Array(buffer);
      let sum = 0,
        lit = 0;
      for (const e of light) {
        sum += e;
        if (e > 0) lit++;
      }
      return { light: { hash: globalThis.__benchHash(buffer), sum: Math.round(sum * 10) / 10, lit } };
    }
  }
  const { lo, hi, inner, rim, floor } = glass;
  const { originMetres: o, dxMetres: dx } = sim.layout;
  const state = await sim.snapshot();
  const p = new Float32Array(state.particles);
  const n = { interieur: 0, surplomb: 0, paroi: 0, exterieur: 0, table: 0 };
  // Outside water by the side of the container it lies beyond (the farthest beyond, in metres): which face it left by.
  const faces = { 'x-': 0, 'x+': 0, 'z-': 0, 'z+': 0 };
  for (let i = 0; i < sim.count; i++) {
    if (!(p[i * 20 + 3] >= 0)) continue;
    const x = o[0] + p[i * 20] * dx,
      y = o[1] + p[i * 20 + 1] * dx,
      z = o[2] + p[i * 20 + 2] * dx;
    const inFootprint = x >= lo[0] && x <= hi[0] && z >= lo[2] && z <= hi[2];
    const inOpening = x > inner.lo[0] && x < inner.hi[0] && z > inner.lo[2] && z < inner.hi[2];
    if (!inFootprint) {
      n.exterieur++;
      const beyond = { 'x-': lo[0] - x, 'x+': x - hi[0], 'z-': lo[2] - z, 'z+': z - hi[2] };
      faces[Object.entries(beyond).reduce((a, b) => (b[1] > a[1] ? b : a))[0]]++;
      if (y < floor + 2 * dx) n.table++;
    } else if (y > rim) n.surplomb++;
    else if (inOpening) n.interieur++;
    else n.paroi++;
  }
  // FNV-1a over the bits of every live particle's position: two runs that hold the same water hold the same hash.
  const bits = new Uint32Array(p.buffer);
  let hash = 0x811c9dc5;
  for (let i = 0; i < sim.count; i++) {
    if (!(p[i * 20 + 3] >= 0)) continue;
    for (let k = 0; k < 3; k++) hash = Math.imul(hash ^ bits[i * 20 + k], 0x01000193) >>> 0;
  }
  const litres = (count) => Math.round(count * (dx ** 3 / 8) * 1e3 * 1e4) / 1e4;
  // The water's level two cells or more from the panes: per column of one cell, its height as a volume (dx/8 per
  // particle) and its highest particle; the medians over the columns, and the margin left under the rim.
  const columns = new Map();
  for (let i = 0; i < sim.count; i++) {
    if (!(p[i * 20 + 3] >= 0)) continue;
    const x = o[0] + p[i * 20] * dx,
      y = o[1] + p[i * 20 + 1] * dx,
      z = o[2] + p[i * 20 + 2] * dx;
    if (x < inner.lo[0] + 2 * dx || x > inner.hi[0] - 2 * dx) continue;
    if (z < inner.lo[2] + 2 * dx || z > inner.hi[2] - 2 * dx) continue;
    const key = Math.floor(p[i * 20]) * 4096 + Math.floor(p[i * 20 + 2]);
    const column = columns.get(key) ?? [0, 0];
    columns.set(key, [column[0] + 1, Math.max(column[1], y)]);
  }
  const middle = (values) => values.sort((a, b) => a - b)[values.length >> 1] ?? 0;
  const mm = (metres) => Math.round(metres * 1e5) / 100;
  const level = floor + (middle([...columns.values()].map((c) => c[0])) * dx) / 8,
    top = middle([...columns.values()].map((c) => c[1]));
  return {
    particles: n,
    total: n.interieur + n.surplomb + n.paroi + n.exterieur,
    levelMm: { volume: mm(level), top: mm(top), margin: mm(rim - level), marginTop: mm(rim - top) },
    state: globalThis.__benchHash(state.particles, state.bodies),
    faces,
    litres: Object.fromEntries(Object.entries(n).map(([k, v]) => [k, litres(v)])),
    opening: { lo: inner.lo, hi: inner.hi, rim },
    tick: sim.completedTicks,
    hash: hash.toString(16).padStart(8, '0'),
    ...(glass.flux
      ? {
          flux: {
            out: glass.flux.out,
            in: glass.flux.in,
            underRim: glass.flux.underRim,
            throughWall: glass.flux.throughWall,
            limits: glass.flux.limits,
            limitsMost: glass.flux.limitsMost ?? null,
            limitsLast: glass.flux.limitsLast ?? null,
            peakMetres: Math.round(glass.flux.peakMetres * 1e4) / 1e4,
            quanta: glass.flux.quanta,
            events: { ...glass.flux.events },
            outLitres: litres(Object.values(glass.flux.out).reduce((x, y) => x + y, 0)),
            inLitres: litres(Object.values(glass.flux.in).reduce((x, y) => x + y, 0)),
          },
        }
      : {}),
    bodies: (await sim.readBodies()).map((b) => ({
      slot: b.slot,
      centre: b.centerMetres.map((v) => Math.round(v * 1e4) / 1e4),
    })),
  };
}

/** In the page: one hash (FNV-1a over 32-bit words) of whole records, positions, velocities, affine terms and bodies. */
function hashWords(...buffers) {
  let hash = 0x811c9dc5;
  for (const buffer of buffers) {
    const words = new Uint32Array(buffer);
    for (let i = 0; i < words.length; i++) hash = Math.imul(hash ^ words[i], 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * --exact, in the page: draws frames of one quantum each until `goalTick`, applying the gestures that fall due at the
 * start of their quantum. Returns the simulated seconds reached.
 */
async function advance({ goalTick, actions, orbit = 0, orbitFromTick = Infinity, finish = false }) {
  const { renderer, runtime } = globalThis.__water2dDev;
  const sim = runtime.sim,
    quantum = sim.quantumSeconds;
  const state = (globalThis.__benchActions ??= { done: new Set(), tows: [], branch: 0 });
  // A `rewind` starts a new branch: the actions of the branch after it then fall due again from the restored tick.
  // The last advance (`finish`) waits for every action of the current branch, so a case can end before its `at` once
  // rewound.
  const pending = () =>
    finish &&
    actions.some(([, action], index) => (action.branch ?? 0) === state.branch && !state.done.has(index));
  let drawn = 0;
  while (sim.completedTicks < goalTick || pending()) {
    const tick = sim.completedTicks;
    let rewound = false;
    for (const [index, [seconds, action]] of actions.entries()) {
      if (
        state.done.has(index) ||
        (action.branch ?? 0) !== state.branch ||
        Math.round(seconds / quantum) > tick
      )
        continue;
      state.done.add(index);
      let result;
      if (action.kind === 'rewind') {
        result = runtime.rewind(action.seconds);
        state.branch++;
        state.tows.length = 0;
        rewound = true;
        const f = globalThis.__benchGlass?.flux;
        if (f) {
          const sides = () => ({ 'x-': 0, 'x+': 0, 'z-': 0, 'z+': 0 });
          Object.assign(f, {
            out: sides(),
            in: sides(),
            underRim: 0,
            throughWall: 0,
            limits: { top: 0, sides: 0 },
            peakMetres: 0,
            previous: null,
            quanta: 0,
            trace: [],
            released: null,
            fall: null,
            events: { release: null, contact: null, exit: null, table: null },
          });
        }
      } else if (action.kind === 'hold') {
        // A pause: frames drawn without a quantum (the bench is always paused between its frames).
        for (let i = 0; i < action.frames; i++) runtime.benchFrame(0);
        await renderer.device.queue.onSubmittedWorkDone();
      } else if (action.kind === 'command') result = runtime.command(action.command);
      else if (action.kind === 'call') {
        result = runtime[action.method](...action.params);
        const f = globalThis.__benchGlass?.flux;
        if (f && action.method === 'releaseBody') f.released = f.events.release = tick;
      } else if (action.kind === 'body') result = await sim.updateBody(action.slot, action.change);
      else if (action.kind === 'stopTaps')
        for (const { id } of [...sim.materials.clock.emitters]) {
          result = runtime.stopPour(id);
          if (!result.ok) break;
        }
      else if (action.kind === 'tow') {
        const body = (await sim.readBodies()).find((b) => b.slot === action.slot);
        if (!body) throw new Error(`tow: no body in slot ${action.slot}`);
        state.tows.push({
          ...action,
          y: body.centerMetres[1],
          toY: action.toY ?? body.centerMetres[1],
          start: tick,
          ticks: Math.round(action.seconds / quantum),
        });
      }
      if (result && result.ok === false) throw new Error(`${action.method ?? action.kind}: ${result.detail}`);
      if (rewound) break;
    }
    if (rewound) continue; // the restored tick's own actions are looked at again before it is advanced
    for (const t of state.tows) {
      const k = (tick - t.start) / t.ticks;
      if (k > 1) continue;
      const point =
        k === 1 && t.toY === t.y
          ? null
          : [
              t.from[0] + (t.to[0] - t.from[0]) * k,
              t.y + (t.toY - t.y) * k,
              t.from[1] + (t.to[1] - t.from[1]) * k,
            ];
      const moved = await sim.updateBody(t.slot, { grabMetres: point });
      if (!moved.ok) throw new Error(`tow: ${moved.detail}`);
    }
    if (tick >= orbitFromTick) runtime.camera.yaw += orbit * quantum; // --orbit: the camera turns, one step per frame
    if (!runtime.benchFrame(1)) throw new Error('benchFrame refused (not paused or not ready)');
    if (globalThis.__benchGlass?.flux) await globalThis.__benchCrossings(); // one snapshot a quantum
    else if (++drawn % 4 === 0) await renderer.device.queue.onSubmittedWorkDone();
  }
  await renderer.device.queue.onSubmittedWorkDone();
  return runtime.status().simSeconds;
}

/** --flicker, in the page: folds one capture (PNG, base64) into the per-pixel grey range; the first one also reads the
 * scene depth and sorts its pixels into masks. */
async function foldCapture(b64) {
  const { renderer, runtime } = globalThis.__water2dDev;
  const img = new Image();
  img.src = 'data:image/png;base64,' + b64;
  await img.decode();
  const w = img.width,
    h = img.height;
  const canvas = new OffscreenCanvas(w, h),
    g = canvas.getContext('2d');
  g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, w, h).data;
  let f = globalThis.__flicker;
  if (!f) {
    f = globalThis.__flicker = {
      w,
      h,
      lo: new Float32Array(w * h).fill(255),
      hi: new Float32Array(w * h).fill(0),
      mask: new Uint8Array(w * h), // 0 background, 1 eau, 2 verre, 3 table
    };
    const depth = renderer.sceneDepth,
      device = renderer.device;
    const dw = depth.width,
      dh = depth.height,
      bytesPerRow = Math.ceil((dw * 8) / 256) * 256;
    const buffer = device.createBuffer({
      size: bytesPerRow * dh,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture: depth }, { buffer, bytesPerRow }, [dw, dh]);
    device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const d = new Float32Array(buffer.getMappedRange().slice(0));
    buffer.destroy();
    // Camera rays: the inverse of view·projection, unprojected at two depths.
    const cv = document.querySelector('canvas.liquid-workshop-canvas');
    const m = runtime.camera.matrices(cv.clientWidth / cv.clientHeight).viewProj;
    const inv = invert4(m),
      eye = [...runtime.camera.eye];
    // The glass: the scene's glass colliders when it has some (a desk scene: the tank box is the whole domain), else
    // the tank's own box.
    const scene = runtime.options.scene,
      tank = scene.tank,
      glass = tank.wallThicknessMetres;
    const glassIds = new Set(scene.world.glassColliderIds ?? []);
    const glassBoxes = scene.colliders
      .filter((c) => glassIds.has(c.id) && c.shape.kind === 'box')
      .map((c) => {
        const p = c.transform.position,
          e = c.shape.halfExtentMetres;
        return [p.map((v, k) => v - e[k]), p.map((v, k) => v + e[k])];
      });
    if (!glassBoxes.length)
      glassBoxes.push([
        tank.bounds.min.map((v) => v - glass),
        [tank.bounds.max[0] + glass, tank.bounds.max[1], tank.bounds.max[2] + glass],
      ]);
    const unproject = (x, y, z) => {
      const v = [0, 1, 2, 3].map((r) => inv[r] * x + inv[4 + r] * y + inv[8 + r] * z + inv[12 + r]);
      return [v[0] / v[3], v[1] / v[3], v[2] / v[3]];
    };
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const row = Math.min(dh - 1, Math.floor(((y + 0.5) * dh) / h)),
          column = Math.min(dw - 1, Math.floor(((x + 0.5) * dw) / w));
        const i = row * (bytesPerRow / 4) + column * 2;
        const opaque = d[i],
          water = d[i + 1];
        let kind = 0;
        if (water < 1e5 && water <= opaque) kind = 1;
        else {
          const nx = ((x + 0.5) / w) * 2 - 1,
            ny = 1 - ((y + 0.5) / h) * 2;
          const a = unproject(nx, ny, 0.2),
            b = unproject(nx, ny, 0.8);
          const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
          const dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len, (b[2] - a[2]) / len];
          const throughGlass = glassBoxes.some(([lo, hi]) => {
            let near = -Infinity,
              far = Infinity;
            for (let k = 0; k < 3; k++) {
              const t0 = (lo[k] - eye[k]) / dir[k],
                t1 = (hi[k] - eye[k]) / dir[k];
              near = Math.max(near, Math.min(t0, t1));
              far = Math.min(far, Math.max(t0, t1));
            }
            return near < far && far > 0 && near <= opaque + 1e-3; // a glass collider may itself be the opaque hit
          });
          if (throughGlass) kind = 2;
          else if (opaque < 1e5) kind = 3;
        }
        f.mask[y * w + x] = kind;
      }
  }
  for (let i = 0; i < w * h; i++) {
    const grey = 0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2];
    if (grey < f.lo[i]) f.lo[i] = grey;
    if (grey > f.hi[i]) f.hi[i] = grey;
  }
  function invert4(a) {
    const out = new Float64Array(16);
    const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = a;
    const b00 = a00 * a11 - a01 * a10,
      b01 = a00 * a12 - a02 * a10,
      b02 = a00 * a13 - a03 * a10,
      b03 = a01 * a12 - a02 * a11,
      b04 = a01 * a13 - a03 * a11,
      b05 = a02 * a13 - a03 * a12,
      b06 = a20 * a31 - a21 * a30,
      b07 = a20 * a32 - a22 * a30,
      b08 = a20 * a33 - a23 * a30,
      b09 = a21 * a32 - a22 * a31,
      b10 = a21 * a33 - a23 * a31,
      b11 = a22 * a33 - a23 * a32;
    const det = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
    out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return out;
  }
}

/** --flicker, in the page: pixels whose grey range exceeds 10/255, per mask, and the mask sizes. */
function flickerCounts() {
  const f = globalThis.__flicker;
  const names = ['fond', 'eau', 'verre', 'table'];
  const counts = Object.fromEntries(names.map((n) => [n, 0])),
    sizes = Object.fromEntries(names.map((n) => [n, 0])),
    sums = Object.fromEntries(names.map((n) => [n, 0]));
  for (let i = 0; i < f.w * f.h; i++) {
    const name = names[f.mask[i]];
    sizes[name]++;
    sums[name] += f.hi[i] - f.lo[i];
    if (f.hi[i] - f.lo[i] > 10) counts[name]++;
  }
  delete globalThis.__flicker;
  const mean = Object.fromEntries(
    names.map((n) => [n, sizes[n] ? Math.round((sums[n] / sizes[n]) * 100) / 100 : 0]),
  );
  return {
    verre: counts.verre,
    table: counts.table,
    eau: counts.eau,
    fond: counts.fond,
    mean,
    pixels: sizes,
  };
}

const lockPath = defaultLockPath(),
  mission = `realism-bench:${process.pid}`;
if (!acquire(lockPath, mission, { ttlMinutes: 60 }).ok) {
  console.error('GPU lock held');
  process.exit(3);
}
const browser = await chromium.launch({
  headless: true,
  args: [
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan',
    '--use-angle=vulkan',
  ],
});
const results = [],
  traces = new Map(); // per case and mode, the first run's trace
/** Numeric leaves of a row, flattened (`whitewater.bubble`, `flicker.table`…), for the medians. */
const numbers = (row, prefix = '', out = {}) => {
  for (const [key, value] of Object.entries(row)) {
    if (['at', 'run', 'dims', 'voxelMm'].includes(key)) continue;
    if (typeof value === 'number') out[prefix + key] = value;
    else if (value && typeof value === 'object' && !Array.isArray(value))
      numbers(value, `${prefix}${key}.`, out);
  }
  return out;
};
const median = (values) => {
  const v = [...values].sort((a, b) => a - b),
    m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const summarise = () => {
  const groups = new Map();
  for (const row of results) {
    const key = `${row.name}|${row.mode}`;
    if (!groups.has(key))
      groups.set(key, { name: row.name, route: row.route, at: row.at, mode: row.mode, rows: [] });
    groups.get(key).rows.push(row);
  }
  return [...groups.values()].map(({ rows, ...group }) => {
    const fields = {};
    for (const row of rows)
      for (const [key, value] of Object.entries(numbers(row))) (fields[key] ??= []).push(value);
    return {
      ...group,
      runs: rows.length,
      fields: Object.fromEntries(
        Object.entries(fields).map(([key, values]) => {
          const mid = median(values);
          const spread =
            values.length > 1 && mid ? (Math.max(...values) - Math.min(...values)) / Math.abs(mid) : 0;
          return [key, { median: mid, spread: Math.round(spread * 1e4) / 1e4, values }];
        }),
      ),
    };
  });
};
try {
  for (const {
    name,
    route,
    at,
    actions = [],
    views = null,
    flux: caseFlux = false,
    fluxFrom = 0,
    samples = null,
  } of cases)
    for (const mode of modes)
      for (let run = 0; run < repeat; run++) {
        const page = await browser.newPage({ viewport });
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => {
          if (m.type() === 'error' || (m.type() === 'warning' && /Invalid|validation/i.test(m.text())))
            errors.push(m.text().slice(0, 200));
        });
        const query =
          (exact ? '?gpuProfile=1&calm=0&paused=1&dynamicScale=0' : '?gpuProfile=1&calm=0') +
          (args.query ? `&${args.query}` : '');
        await page.goto(`${base}/${query}#/play/${route}`);
        await page.waitForFunction(
          (exact) => {
            const runtime = globalThis.__water2dDev?.runtime;
            return exact
              ? runtime?.status?.().phase === 'ready' && runtime.timeControl?.paused
              : !!runtime?.status;
          },
          exact,
          { timeout: 120_000 },
        );
        // --exact: the camera is the bench's. The product frames the tank around the interface, whose layout settles at
        // its own pace; the first run of a case saves its camera in <out>/<name>-camera.json, later runs (and later
        // invocations with the same --out) reuse it.
        let camera = args.camera ? JSON.parse(args.camera) : (views && Object.values(views)[0]) || null;
        const cameraFile = path.join(out, `${name.replace(/[^\w@.-]/g, '_')}-camera.json`);
        if (exact && !camera) {
          if (existsSync(cameraFile)) camera = JSON.parse(readFileSync(cameraFile, 'utf8'));
          else {
            await page.waitForTimeout(1500);
            camera = await page.evaluate(() => {
              const c = globalThis.__water2dDev.runtime.camera;
              return { target: [...c.target], distance: c.distance, yaw: c.yaw, pitch: c.pitch };
            });
            mkdirSync(out, { recursive: true });
            writeFileSync(cameraFile, JSON.stringify(camera));
          }
        }
        await page.evaluate(
          ({ switches, camera }) => {
            const dev = globalThis.__water2dDev;
            Object.assign(dev.renderer, switches);
            if (camera) {
              Object.assign(dev.runtime.camera, camera);
              dev.runtime.zoom(1);
            }
          },
          { switches: mode.switches, camera },
        );
        if (flickerFrames || ghostCheck || views)
          await page.addStyleTag({
            content:
              'body * { visibility: hidden !important; } canvas.liquid-workshop-canvas { visibility: visible !important; }',
          });
        const sim = () => page.evaluate(() => globalThis.__water2dDev.runtime.status().simSeconds);
        const frameIndex = () => page.evaluate(() => globalThis.__water2dDev.renderer.frameIndex ?? null);
        let profile, frames0, frames1, sampled;
        if (exact) {
          // Every frame drawn by the bench, one quantum each: the same frames on every run.
          const quantum = await page.evaluate(() => globalThis.__water2dDev.runtime.sim.quantumSeconds);
          await page.evaluate(`globalThis.__benchCrossings = ${crossings}`);
          await page.evaluate(`globalThis.__benchHash = ${hashWords}`);
          await page.evaluate(installGlass, { flux: flux || caseFlux, fluxFrom });
          const orbitFromTick = orbit ? Math.max(0, Math.round((at - 0.5) / quantum)) : Infinity;
          const to = (seconds, finish = false) =>
            page.evaluate(advance, {
              goalTick: Math.max(0, Math.round(seconds / quantum)),
              actions,
              orbit,
              orbitFromTick,
              finish,
            });
          if (samples) {
            sampled = { initial: await page.evaluate(spill) };
            for (const seconds of samples) {
              await to(seconds);
              sampled[`t${seconds}`] = await page.evaluate(spill);
            }
          }
          await to(at - 1.75);
          await page.evaluate(() => globalThis.__water2dDev.runtime.takeGpuProfile());
          frames0 = await frameIndex();
          await to(at - 0.25);
          profile = await page.evaluate(() => globalThis.__water2dDev.runtime.takeGpuProfile());
          frames1 = await frameIndex();
          await to(at, true);
        } else {
          // Cost over 1,5 s of live water, then the freeze lands on the same quantum in every mode: paused a little
          // before, then stepped one quantum at a time.
          while ((await sim()) < at - 1.75) await page.waitForTimeout(20);
          await page.evaluate(() => globalThis.__water2dDev.runtime.takeGpuProfile());
          frames0 = await frameIndex();
          while ((await sim()) < at - 0.25) await page.waitForTimeout(10);
          profile = await page.evaluate(() => globalThis.__water2dDev.runtime.takeGpuProfile());
          frames1 = await frameIndex();
          await page.evaluate(() => globalThis.__water2dDev.runtime.setTime({ paused: true }));
          while ((await sim()) < at - 1e-6) {
            const before = await sim();
            await page.evaluate(() => globalThis.__water2dDev.runtime.step());
            while ((await sim()) === before) await page.waitForTimeout(5);
          }
          await page.waitForTimeout(400);
        }
        const data = await page.evaluate(measure);
        const water = exact ? await page.evaluate(spill) : null;
        if (args.shots !== undefined && !views) {
          mkdirSync(out, { recursive: true });
          await page
            .locator('canvas')
            .first()
            .screenshot({ path: path.join(out, `${name}--${mode.name}${repeat > 1 ? `--${run}` : ''}.png`) });
        }
        let ghost;
        if (ghostCheck) {
          // The frozen frame with its TAA history, against the same frame traced without TAA: a trail left behind moving
          // water or by the turning camera shows as pixels apart (the aliasing of the plain frame counts in both modes).
          const canvas = page.locator('canvas.liquid-workshop-canvas');
          await page.evaluate(foldCapture, (await canvas.screenshot()).toString('base64'));
          const taa = await page.evaluate(async () => {
            const { renderer, runtime } = globalThis.__water2dDev;
            const was = renderer.taa;
            renderer.taa = false;
            runtime.benchFrame(0);
            await renderer.device.queue.onSubmittedWorkDone();
            return was;
          });
          await page.evaluate(foldCapture, (await canvas.screenshot()).toString('base64'));
          await page.evaluate((was) => {
            globalThis.__water2dDev.renderer.taa = was;
          }, taa);
          ghost = await page.evaluate(flickerCounts);
        }
        let flicker;
        if (flickerFrames) {
          // The water lives on, camera still: one capture per bench frame.
          const canvas = page.locator('canvas.liquid-workshop-canvas');
          for (let i = 0; i < flickerFrames; i++) {
            await page.evaluate(async () => {
              const { renderer, runtime } = globalThis.__water2dDev;
              runtime.benchFrame(1);
              await renderer.device.queue.onSubmittedWorkDone();
            });
            const png = await canvas.screenshot();
            await page.evaluate(foldCapture, png.toString('base64'));
          }
          flicker = await page.evaluate(flickerCounts);
        }
        if (views && args.shots !== undefined) {
          // Each view of the case on the frozen instant: the camera set, the TAA left to settle on the still frame.
          const canvas = page.locator('canvas.liquid-workshop-canvas');
          mkdirSync(out, { recursive: true });
          for (const [view, viewCamera] of Object.entries(views)) {
            await page.evaluate(async (c) => {
              const { renderer, runtime } = globalThis.__water2dDev;
              Object.assign(runtime.camera, c);
              runtime.zoom(1);
              for (let i = 0; i < 16; i++) runtime.benchFrame(0);
              await renderer.device.queue.onSubmittedWorkDone();
            }, viewCamera ?? camera);
            await canvas.screenshot({
              path: path.join(out, `${name}--${mode.name}${repeat > 1 ? `--${run}` : ''}--${view}.png`),
            });
          }
        }
        // Against the case's first run: the first quantum whose water or body differs.
        const trace = exact ? await page.evaluate(() => globalThis.__benchGlass?.flux?.trace ?? null) : null;
        let divergence;
        if (trace?.length && repeat > 1) {
          const key = `${name}|${mode.name}`;
          const first = traces.get(key);
          if (!first) traces.set(key, trace);
          else {
            const at = trace.findIndex(([tick, hash], i) => first[i]?.[0] !== tick || first[i][1] !== hash);
            divergence = at >= 0 ? trace[at][0] : trace.length === first.length ? null : trace.at(-1)[0];
          }
        }
        const render = (profile?.kernels ?? []).filter((k) => k.label.startsWith('render'));
        const renderMs = render.reduce((sum, k) => sum + k.ms, 0);
        // The solver's share of the same window (every kernel that is not the renderer's), per frame; in --exact one
        // frame is one quantum.
        const solverMs = (profile?.kernels ?? []).reduce(
          (sum, k) => sum + (k.label.startsWith('render') ? 0 : k.ms),
          0,
        );
        const frames = frames0 !== null && frames1 !== null ? frames1 - frames0 : null;
        const row = {
          name,
          route,
          at,
          mode: mode.name,
          run,
          exact,
          ...data,
          ...(flicker ? { flicker } : {}),
          ...(ghost ? { ghost } : {}),
          ...(water ? { spill: water } : {}),
          ...(sampled ? { samples: sampled } : {}),
          ...(divergence !== undefined ? { divergence } : {}),
          renderMsTotal: Math.round(renderMs * 100) / 100,
          renderMsPerFrame: frames ? Math.round((renderMs / frames) * 100) / 100 : null,
          solverMsPerFrame: frames ? Math.round((solverMs / frames) * 100) / 100 : null,
          errors,
        };
        results.push(row);
        console.log(JSON.stringify(row));
        await page.close();
      }
} finally {
  await browser.close();
  release(lockPath, mission);
  mkdirSync(out, { recursive: true });
  const summary = summarise();
  writeFileSync(path.join(out, 'results.json'), JSON.stringify({ rows: results, summary }, null, 2));
  if (repeat > 1)
    for (const group of summary) {
      const keep = [
        'whitewater.bubble',
        'whitewater.foam',
        'whitewater.spray',
        'flicker.table',
        'flicker.verre',
        'flicker.eau',
      ];
      const line = keep
        .filter((k) => group.fields[k])
        .map((k) => `${k} ${group.fields[k].median} (±${(group.fields[k].spread * 50).toFixed(1)} %)`);
      console.log(`${group.name} ${group.mode}: ${line.join(', ')}`);
    }
}
