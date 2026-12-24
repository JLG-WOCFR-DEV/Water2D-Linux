import { ApicSim3d } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { heldBrush } from '../liquid/apic/brush';
import {
  CUVE_HEIGHT_METRES as H,
  CUVE_RADIUS_METRES as R,
  CUVE_WATER_METRES as DEPTH,
  cuveScene,
} from '../content/scenes/cuveScene';
import type { Vec3 } from '../contracts/common';
import { advance, fingerprints, take, ticksFor } from './timeCheck';

/** The water of the round vessel: particles, farthest from the axis, level from its volume, crowding, motion. */
async function census(sim: ApicSim3d) {
  const f = new Float32Array((await sim.snapshot()).particles),
    n = f.length / 20,
    o = sim.layout.originMetres,
    dx = sim.layout.dxMetres;
  const cells = new Map<number, number>(),
    perColumn = new Map<number, number>();
  let lost = 0,
    farthest = 0,
    height = 0,
    v2 = 0,
    fastest = 0,
    above = 0;
  for (let i = 0; i < n; i++) {
    const k = i * 20,
      p = [0, 1, 2].map((a) => o[a] + f[k + a] * dx),
      speed = Math.hypot(f[k + 4], f[k + 5], f[k + 6]) * dx,
      radius = Math.hypot(p[0], p[2]);
    if (![...p, speed].every(Number.isFinite) || radius > R + 1e-4 || p[1] < -1e-4) {
      lost++;
      continue;
    }
    farthest = Math.max(farthest, radius);
    height += p[1] / n;
    v2 += speed * speed;
    fastest = Math.max(fastest, speed);
    if (p[1] > H) above++;
    const c = [0, 1, 2].map((a) => Math.floor(f[k + a]));
    const key = c[0] + 1024 * (c[1] + 1024 * c[2]);
    cells.set(key, (cells.get(key) ?? 0) + 1);
    if (radius < 0.8 * R) perColumn.set(c[0] + 1024 * c[2], (perColumn.get(c[0] + 1024 * c[2]) ?? 0) + 1);
  }
  // Level of the middle, by count: the columns wholly inside 0.8 R hold a particle per eighth of a cell at rest.
  const whole = [...perColumn.entries()].filter(([key]) =>
    [0, 1].every((i) =>
      [0, 1].every((j) => {
        const x = o[0] + ((key % 1024) + i) * dx,
          z = o[2] + (Math.floor(key / 1024) + j) * dx;
        return Math.hypot(x, z) < 0.8 * R;
      }),
    ),
  );
  const middle = (whole.reduce((s, [, c]) => s + c, 0) / Math.max(1, whole.length) / 8) * dx;
  const counts = [...cells.entries()].sort((a, b) => b[1] - a[1]);
  return {
    particles: n,
    lost,
    above,
    farthest,
    level: 2 * height,
    middle,
    rms: Math.sqrt(v2 / n),
    fastest,
    fullest: counts.slice(0, 3).map(([key, count]) => {
      const c = [key % 1024, Math.floor(key / 1024) % 1024, Math.floor(key / 1048576)],
        at = c.map((v, a) => o[a] + (v + 0.5) * dx);
      return { count, toGlass: (R - Math.hypot(at[0], at[2])) / dx, y: at[1] };
    }),
    crowded: counts.filter(([, c]) => c > 16).reduce((s, [, c]) => s + c, 0) / n,
  };
}

/**
 * K4, the round open vessel: sixty seconds at rest without a leak; its level within a cell of V / (pi R²); then the four
 * held gestures near the wall and four leans of gravity, and at most 32 particles in a cell once each gesture is over (while
 * it lasts the water may be piled up: over the rim in a lean, at the finger when drawn to it); a rewind replays the bits.
 */
export async function vesselCheck(device: GPUDevice, tier: ApicTier, seconds: number) {
  const sim = take(await ApicSim3d.create(device, cuveScene, tier));
  try {
    const initial = await census(sim),
      rest: object[] = [];
    let last = initial;
    const cell = sim.layout.dxMetres;
    for (let t = 0; t < seconds; t += 10) {
      await advance(device, sim, ticksFor(sim, Math.min(10, seconds - t)));
      last = await census(sim);
      rest.push({ t: t + 10, ...last });
    }
    const rested = last;
    take(sim.enableRewind());
    const gestures: Record<string, object> = {};
    let fullest = 0,
      fullestHeld = 0,
      lost = rested.lost;
    const read = async (name: string) => {
      const c = await census(sim);
      if (name.endsWith('held')) fullestHeld = Math.max(fullestHeld, c.fullest[0].count);
      else fullest = Math.max(fullest, c.fullest[0].count);
      lost = Math.max(lost, c.lost, initial.particles - c.particles);
      gestures[name] = c;
    };
    for (const shape of ['spout', 'swirl', 'attract'] as const) {
      const surface: Vec3 = [shape === 'swirl' ? 0 : 0.6 * R, DEPTH, 0];
      take(sim.setBrush(heldBrush(shape, 0.05, { surface, centre: null, depth: DEPTH })));
      await advance(device, sim, ticksFor(sim, 1.5));
      await read(`${shape} held`);
      take(sim.setBrush(null));
      await advance(device, sim, ticksFor(sim, 3));
      await read(`${shape} after`);
    }
    const g = 9.81;
    for (const degrees of [30, 45])
      for (const side of [1, -1]) {
        const a = (side * degrees * Math.PI) / 180;
        take(sim.setGravity([g * Math.sin(a), -g * Math.cos(a), 0]));
        await advance(device, sim, ticksFor(sim, 1));
        await read(`lean ${side * degrees} held`);
      }
    take(sim.setGravity([0, -g, 0]));
    await advance(device, sim, ticksFor(sim, 1));
    await read('upright');
    const before = await fingerprints(await sim.snapshot()),
      tick = sim.completedTicks;
    take(sim.rewind(2));
    await advance(device, sim, tick - sim.completedTicks, 7);
    const rewindExact = JSON.stringify(before) === JSON.stringify(await fingerprints(await sim.snapshot()));
    await advance(device, sim, ticksFor(sim, 9));
    await read('calmed');
    const contained = lost === 0,
      level = Math.abs(rested.level - DEPTH) < cell && Math.abs(rested.middle - DEPTH) < cell,
      uncrowded = fullest <= 32;
    return {
      passed: contained && level && uncrowded && rewindExact,
      contained,
      level,
      uncrowded,
      rewindExact,
      fullest,
      fullestHeld,
      dx: cell,
      across: (2 * R) / cell,
      substeps: sim.tier.substepsPerQuantum,
      initial,
      rest,
      gestures,
    };
  } finally {
    sim.dispose();
  }
}
