/**
 * S2 (docs/refonte-2026-10/roadmap-atelier-2026-12.md): water left in lumps, followed over time.
 *
 * `clumpSeries`: a scene left alone; every `every` seconds, the fullest cells, how much water they hold and how many
 * particles stand at exactly the same point as another one, which nothing on the grid can part.
 * `bottomSeries`: the table aquarium, a granite ball dropped in it; the density of the cells along the floor and of the
 * layers above, between the panes and away from the ball, against the eight particles a cell is seeded with.
 */
import { sceneById } from '../content/scenes';
import { loadBakedBodies } from '../render/core/bodies/visuals';
import { ApicSim3d } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { advance, fingerprints, take, ticksFor } from './timeCheck';

const REST = 8;
const FULL = 30; // « serrées » in the journals: particles of the cells that hold more than this

const create = async (device: GPUDevice, id: string, tier: ApicTier) => {
  const scene = sceneById(id);
  if (!scene) throw new Error(`Unknown scene ${id}`);
  return take(await ApicSim3d.create(device, scene, tier, await loadBakedBodies()));
};

async function cellsOf(sim: ApicSim3d) {
  const f = new Float32Array((await sim.snapshot()).particles),
    cells = new Map<number, number>(),
    points = new Map<string, number>();
  let live = 0;
  for (let i = 0; i < f.length; i += 20) {
    if (!(f[i + 3] >= 0)) continue; // reserve
    live++;
    const key = Math.floor(f[i]) + 1024 * (Math.floor(f[i + 1]) + 1024 * Math.floor(f[i + 2]));
    cells.set(key, (cells.get(key) ?? 0) + 1);
    const point = `${f[i]},${f[i + 1]},${f[i + 2]}`;
    points.set(point, (points.get(point) ?? 0) + 1);
  }
  return { live, cells, points };
}

export async function clumpSeries(
  device: GPUDevice,
  sceneId: string,
  tier: ApicTier,
  seconds: number,
  every: number,
  seed = 0,
) {
  const sim = await create(device, sceneId, tier),
    { originMetres: o, dxMetres: dx } = sim.layout,
    series = [];
  try {
    // Poured or stirred water is chaotic: the same scene, started with another nudge of a few mm/s, is another draw.
    if (seed) sim.impulse([0, 0.05, 0], 0.05, [0.005 * seed, 0, 0.003 * seed]);
    for (let t = every; t <= seconds; t += every) {
      await advance(device, sim, ticksFor(sim, every));
      const { live, cells, points } = await cellsOf(sim),
        full = [...cells.entries()].filter(([, n]) => n > FULL).sort((a, b) => b[1] - a[1]);
      series.push({
        t,
        live,
        fullest: Math.max(...cells.values()),
        packed: full.reduce((sum, [, n]) => sum + n, 0),
        samePoint: [...points.values()].reduce((sum, n) => sum + (n > 1 ? n : 0), 0),
        largestPoint: Math.max(...points.values()),
        where: full.slice(0, 3).map(([key, n]) => {
          const c = [key % 1024, Math.floor(key / 1024) % 1024, Math.floor(key / 1048576)];
          return { n, cell: c, mm: c.map((v, a) => Math.round(1000 * (o[a] + (v + 0.5) * dx))) };
        }),
      });
    }
    const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
    return {
      scene: sceneId,
      seed,
      meanPacked: mean(series.map((row) => row.packed)),
      worstPacked: Math.max(...series.map((row) => row.packed)),
      meanFullest: mean(series.map((row) => row.fullest)),
      pump: await sim.readPump(),
      state: await fingerprints(await sim.snapshot()),
      series,
    };
  } finally {
    sim.dispose();
  }
}

export async function bottomSeries(device: GPUDevice, tier: ApicTier, seconds: number) {
  const sim = await create(device, 'debordement', tier),
    { originMetres: o, dxMetres: dx } = sim.layout,
    HALF = [0.108, 0.072], // the opening between the panes
    R = 0.03;
  const read = async (t: number) => {
    const { cells } = await cellsOf(sim),
      ball = (await sim.readBodies())[0]?.centerMetres,
      layers = 6,
      held = Array.from({ length: layers }, () => 0),
      room = Array.from({ length: layers }, () => 0),
      // By distance to the nearest pane (0 to 3 cells and more), then by height.
      beside = Array.from({ length: 4 }, () => Array.from({ length: layers }, () => ({ held: 0, room: 0 })));
    for (let k = 0; k < sim.layout.dims[2]; k++)
      for (let i = 0; i < sim.layout.dims[0]; i++) {
        const x = o[0] + (i + 0.5) * dx,
          z = o[2] + (k + 0.5) * dx,
          pane = Math.min(HALF[0] - Math.abs(x), HALF[1] - Math.abs(z));
        if (pane < 0.45 * dx) continue; // outside, or cut by the glass
        for (let j = 0; j < layers; j++) {
          const y = o[1] + (sim.layout.lo[1] + j + 0.5) * dx;
          if (ball && Math.hypot(x - ball[0], y - ball[1], z - ball[2]) < R + dx) continue;
          const n = cells.get(i + 1024 * (Math.floor(sim.layout.lo[1]) + j + 1024 * k)) ?? 0;
          held[j] += n;
          room[j] += REST;
          const at = beside[Math.min(3, Math.floor(pane / dx))][j];
          at.held += n;
          at.room += REST;
        }
      }
    return {
      t,
      layers: held.map((n, j) => n / room[j]),
      besidePanes: beside.map((row) => row.map((at) => at.held / at.room)),
    };
  };
  try {
    await advance(device, sim, ticksFor(sim, 1));
    const series = [await read(0)];
    take(
      sim.addBody({
        centerMetres: [0, 0.2, 0],
        radiusMetres: R,
        densityKgPerM3: 2700,
        colourLinear: [0.3, 0.3, 0.3],
        velocityMPerSecond: [0, -1.5, 0],
      }),
    );
    for (let t = 1; t <= seconds; t++) {
      await advance(device, sim, ticksFor(sim, 1));
      series.push(await read(t));
    }
    return { scene: 'debordement', series };
  } finally {
    sim.dispose();
  }
}
