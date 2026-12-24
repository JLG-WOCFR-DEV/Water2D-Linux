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
import { VESSEL_GESTURE } from '../liquid/roundTank';
import { advance, fingerprints, take, ticksFor } from './timeCheck';

const UNITS = 1024; // per particle (liquid/spill/units.ts)
const GLASS = cuveScene.tank.wallThicknessMetres;
/** The water of the round vessel: particles, farthest from the axis, level from its volume, crowding, motion; and the
 * water that has gone over the rim, in the air, on the table and past its edge, in units. */
async function census(sim: ApicSim3d) {
  const f = new Float32Array((await sim.snapshot()).particles),
    slots = f.length / 20,
    n = Array.from({ length: slots }, (_, i) => f[i * 20 + 3] >= 0).filter(Boolean).length,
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
  for (let i = 0; i < slots; i++) {
    const k = i * 20;
    if (f[k + 3] < 0) continue; // gone over the rim
    const p = [0, 1, 2].map((a) => o[a] + f[k + a] * dx),
      speed = Math.hypot(f[k + 4], f[k + 5], f[k + 6]) * dx,
      radius = Math.hypot(p[0], p[2]);
    if (![...p, speed].every(Number.isFinite) || radius > (p[1] < H ? R : R + GLASS) + 1e-4 || p[1] < -1e-4) {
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
  const spilt = (await sim.readSpillTransfer())!,
    onTable = spilt.volume.reduce((a, b) => a + b, 0);
  return {
    particles: n,
    lost,
    spilt: {
      flying: spilt.pooledFlightUnits / UNITS,
      table: onTable / UNITS,
      exited: spilt.exitedUnits / UNITS,
      refused: [spilt.refusedCapacity, spilt.refusedBlocked],
      wetCells: spilt.volume.filter((v) => v > 0).length,
      deepestMetres:
        (spilt.volume.reduce((a, b) => Math.max(a, b), 0) * dx ** 3) / 8 / UNITS / spilt.cellMetres ** 2,
    },
    /** Units missing or in excess: 0, exactly. */
    residual: slots * UNITS - n * UNITS - spilt.pooledFlightUnits - onTable - spilt.exitedUnits,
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
 * K5: the leans pour water over the rim; vessel, air, table and what ran off it add up to the first water, to the unit.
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
      lost = rested.lost,
      residual = Math.abs(rested.residual);
    const read = async (name: string) => {
      const c = await census(sim);
      if (name.endsWith('held')) fullestHeld = Math.max(fullestHeld, c.fullest[0].count);
      else fullest = Math.max(fullest, c.fullest[0].count);
      lost = Math.max(lost, c.lost);
      residual = Math.max(residual, Math.abs(c.residual));
      gestures[name] = c;
    };
    for (const shape of ['spout', 'swirl', 'attract'] as const) {
      const surface: Vec3 = [shape === 'swirl' ? 0 : 0.6 * R, DEPTH, 0];
      take(
        sim.setBrush(
          heldBrush(shape, VESSEL_GESTURE.radiusShare * R, {
            surface,
            centre: null,
            depth: DEPTH,
            strength: VESSEL_GESTURE.strength,
          }),
        ),
      );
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
    const state = async () => {
      const { volume, momU, momV, pooledFlightUnits, exitedUnits } = (await sim.readSpillTransfer())!;
      const hash = (cells: ArrayLike<number>) =>
        Array.from(cells).reduce((h, v) => (Math.imul(h, 31) + v) | 0, 7);
      const table = [volume, momU, momV].map(hash);
      return JSON.stringify([
        await fingerprints(await sim.snapshot()),
        table,
        pooledFlightUnits,
        exitedUnits,
      ]);
    };
    const before = await state(),
      tick = sim.completedTicks;
    take(sim.rewind(2));
    await advance(device, sim, tick - sim.completedTicks, 7);
    const rewindExact = before === (await state());
    await advance(device, sim, ticksFor(sim, 9));
    await read('calmed');
    const contained = lost === 0 && residual === 0 && rested.particles === initial.particles,
      spills =
        last.particles === rested.particles &&
        initial.particles - (gestures.calmed as typeof rested).particles,
      level = Math.abs(rested.level - DEPTH) < cell && Math.abs(rested.middle - DEPTH) < cell,
      uncrowded = fullest <= 32;
    return {
      passed: contained && level && uncrowded && rewindExact && Number(spills) > 0,
      spills,
      residual,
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
