import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { bocalScene } from '../content/scenes/bocalScene';
import { advance, fingerprints, fullParticleHash, take } from './timeCheck';

const TICKS_PER_SECOND = Math.round(1 / QUANTUM_SECONDS);
const R = (bocalScene.tank.bounds.max[0] - bocalScene.tank.bounds.min[0]) / 2;
const CENTRE = bocalScene.tank.bounds.min.map((v) => v + R);

/** Where the water of the bowl is: its centre of mass (m), the farthest particle from the bowl's centre (m). */
async function census(sim: ApicSim3d) {
  const f = new Float32Array((await sim.snapshot()).particles),
    n = f.length / 20,
    o = sim.layout.originMetres,
    dx = sim.layout.dxMetres;
  const sum = [0, 0, 0];
  let farthest = 0,
    nonFinite = 0;
  const cells = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map((a) => o[a] + f[i * 20 + a] * dx);
    if (!p.every(Number.isFinite)) {
      nonFinite++;
      continue;
    }
    const key = Math.floor(f[i * 20]) + 1024 * (Math.floor(f[i * 20 + 1]) + 1024 * Math.floor(f[i * 20 + 2]));
    cells.set(key, (cells.get(key) ?? 0) + 1);
    for (let a = 0; a < 3; a++) sum[a] += p[a];
    farthest = Math.max(farthest, Math.hypot(p[0] - CENTRE[0], p[1] - CENTRE[1], p[2] - CENTRE[2]));
  }
  // Crowding: particles per occupied cell. A pile-up shows as a few cells holding many times the seeded eight.
  const counts = [...cells.values()].sort((a, b) => a - b);
  let crowded = 0;
  for (const c of counts) if (c > 16) crowded += c;
  // The five fullest cells: their particle count, and their centre's distance to the glass in cells (inward positive).
  const centreCells = CENTRE.map((v, a) => (v - o[a]) / dx);
  const fullest = [...cells.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([key, count]) => {
      const c = [key % 1024, Math.floor(key / 1024) % 1024, Math.floor(key / 1048576)];
      return {
        cell: c,
        count,
        toGlassCells: R / dx - Math.hypot(...c.map((v, a) => v + 0.5 - centreCells[a])),
      };
    });
  // Density of the core: the cells more than three cells from the glass and three under the resting level, which a
  // slosh never uncovers. Their mean population against the seeded eight tells a swelling or a packing of the water.
  let coreCells = 0,
    coreParticles = 0;
  const radiusCells = R / dx,
    reach = Math.ceil(radiusCells);
  for (let z = -reach; z <= reach; z++)
    for (let y = -reach; y <= reach; y++)
      for (let x = -reach; x <= reach; x++) {
        const c = [x, y, z].map((v, a) => Math.floor(centreCells[a]) + v),
          offset = c.map((v, a) => v + 0.5 - centreCells[a]);
        if (offset[1] > -3 || radiusCells - Math.hypot(...offset) < 3) continue;
        coreCells++;
        coreParticles += cells.get(c[0] + 1024 * (c[1] + 1024 * c[2])) ?? 0;
      }
  // Aloft: the particles more than two cells above the resting level (the bowl is half full: its centre's height).
  let aloft = 0,
    aloftToGlass = 0;
  for (let i = 0; i < n; i++) {
    const q = [0, 1, 2].map((a) => f[i * 20 + a] - centreCells[a]);
    if (q[1] > 2) {
      aloft++;
      aloftToGlass += radiusCells - Math.hypot(...q);
    }
  }
  const crowding = {
    aloft,
    aloftToGlassCells: aloft ? aloftToGlass / aloft : 0,
    coreDensity: coreParticles / Math.max(1, coreCells),
    fullest,
    occupiedCells: counts.length,
    max: counts.at(-1) ?? 0,
    p99: counts[Math.floor(0.99 * (counts.length - 1))] ?? 0,
    shareAboveDouble: crowded / Math.max(1, n),
  };
  return {
    particles: n,
    nonFinite,
    farthest,
    centroid: sum.map((v) => v / Math.max(1, n - nonFinite)),
    crowding,
  };
}

/** Mean period (s) of a signal about its mean, from its upward zero crossings (linear interpolation); null under two. */
export function sloshPeriod(
  times: readonly number[],
  values: readonly number[],
): { period: number | null; crossings: number } {
  const mean = values.reduce((s, v) => s + v, 0) / values.length,
    up: number[] = [];
  for (let i = 1; i < values.length; i++) {
    const a = values[i - 1] - mean,
      b = values[i] - mean;
    if (a < 0 && b >= 0) up.push(times[i - 1] + (times[i] - times[i - 1]) * (-a / (b - a)));
  }
  return {
    period: up.length >= 2 ? (up[up.length - 1] - up[0]) / (up.length - 1) : null,
    crossings: up.length,
  };
}

/**
 * Bocal rond: the half-full glass sphere.
 * - containment: after a rest, a lean of gravity and 12 s of sloshing, no particle is lost, non-finite or beyond the
 *   glass (the contact keeps them 0.001 cell inside it);
 * - level: at rest the centre of mass of a half sphere of water lies 3R/8 under its flat surface (read after the first
 *   rest, within half a cell); once the water has moved, its volume is read as the density of its core;
 * - sloshing: gravity leans 10 degrees for one second, then stands upright; the sideways position of the centre of mass
 *   is read every 1/60 s for four seconds, its period is the bowl's fundamental sloshing period at this resolution;
 * - the visitor's gesture: gravity leans 45 degrees to each side twice, a second apiece, then stands upright for twelve
 *   seconds, and again, then twenty seconds of rest; containment, core density and crowding (particles per cell, eight
 *   are seeded) are read after each;
 * - determinism: two runs give the same state after the rest; a rewind of 2 s replays to the same state.
 */
export async function bowlCheck(device: GPUDevice, tier: ApicTier) {
  const make = async () => take(await ApicSim3d.create(device, bocalScene, tier));
  const sim = await make(),
    twin = await make();
  try {
    const initial = await census(sim);
    await advance(device, sim, 2 * TICKS_PER_SECOND);
    await advance(device, twin, 2 * TICKS_PER_SECOND, 7);
    const deterministic =
      JSON.stringify(await fingerprints(await sim.snapshot())) ===
      JSON.stringify(await fingerprints(await twin.snapshot()));
    const rested = await census(sim);
    const lean = (10 * Math.PI) / 180,
      g = 9.81;
    take(sim.setGravity([g * Math.sin(lean), -g * Math.cos(lean), 0]));
    await advance(device, sim, TICKS_PER_SECOND);
    take(sim.setGravity([0, -g, 0]));
    const times: number[] = [],
      sideways: number[] = [];
    for (let sample = 0; sample < 240; sample++) {
      await advance(device, sim, 2);
      times.push((sample + 1) * 2 * QUANTUM_SECONDS);
      sideways.push((await census(sim)).centroid[0]);
    }
    const slosh = sloshPeriod(times, sideways),
      amplitude = (Math.max(...sideways) - Math.min(...sideways)) / 2;
    take(sim.enableRewind());
    await advance(device, sim, 4 * TICKS_PER_SECOND);
    const before = {
        ...(await fingerprints(await sim.snapshot())),
        full: await fullParticleHash(device, sim),
      },
      tick = sim.completedTicks;
    take(sim.rewind(2));
    const rewoundTo = sim.completedTicks;
    await advance(device, sim, tick - rewoundTo, 9);
    const after = {
      ...(await fingerprints(await sim.snapshot())),
      full: await fullParticleHash(device, sim),
    };
    const rewindExact =
      JSON.stringify(before) === JSON.stringify(after) &&
      rewoundTo === tick - Math.round(2 / QUANTUM_SECONDS);
    await advance(device, sim, 4 * TICKS_PER_SECOND);
    const settled = await census(sim);
    // The visitor's gesture: gravity leans 45 degrees one way, then the other, then stands upright.
    const hard = (45 * Math.PI) / 180;
    const shake = async () => {
      for (const side of [1, -1, 1, -1]) {
        take(sim.setGravity([side * g * Math.sin(hard), -g * Math.cos(hard), 0]));
        await advance(device, sim, TICKS_PER_SECOND);
      }
      take(sim.setGravity([0, -g, 0]));
      await advance(device, sim, 12 * TICKS_PER_SECOND);
      return census(sim);
    };
    const shaken = await shake(),
      shakenAgain = await shake();
    // Twenty seconds upright: the sideways swing of the centre of mass is read ten times a second. Left alone, the
    // water must not rock harder at the end than at the start.
    const swing: number[][] = [];
    for (let sample = 0; sample < 200; sample++) {
      await advance(device, sim, TICKS_PER_SECOND / 10);
      const c = (await census(sim)).centroid;
      swing.push([c[0], c[2]]);
    }
    const reach = (from: number, to: number) =>
      Math.max(
        ...[0, 1].map((a) => {
          const v = swing.slice(from, to).map((s) => s[a]);
          return (Math.max(...v) - Math.min(...v)) / 2;
        }),
      );
    const swingMetres = [0, 50, 100, 150].map((from) => reach(from, from + 50));
    const calmed = await census(sim);
    const moved = [settled, shaken, shakenAgain, calmed];
    const glass = R + 0.5 * sim.layout.dxMetres; // the contact holds particles inside R; half a cell of margin for the read-back
    const contained = [rested, ...moved].every(
      (c) => c.particles === initial.particles && c.nonFinite === 0 && c.farthest <= glass,
    );
    const idealCentroidY = bocalScene.tank.bounds.min[1] + R - (3 * R) / 8;
    const levelDrop = rested.centroid[1] - settled.centroid[1];
    // Level: at rest, the centre of mass against the half sphere's. After a slosh the water keeps rocking for more than
    // thirty seconds, which lifts its centre of mass: the volume is then read as the density of the core, within 3 %.
    const level =
      Math.abs(rested.centroid[1] - idealCentroidY) < 0.5 * sim.layout.dxMetres &&
      moved.every((c) => Math.abs(c.crowding.coreDensity / initial.crowding.coreDensity - 1) < 0.03);
    // Eight particles are seeded per cell. Before 18 November the water piled up against the glass, where nothing
    // corrected its density: 2 693 particles in one cell after the slosh, 43 939 after the leans.
    const uncrowded = moved.every((c) => c.crowding.max <= 40 && c.crowding.shareAboveDouble < 0.02);
    const steady = swingMetres[3] <= 1.1 * swingMetres[0]; // weakly damped (free slip, no viscosity), but never growing
    const sloshing = slosh.period !== null && slosh.crossings >= 4 && amplitude > 1e-4;
    return {
      passed: deterministic && rewindExact && contained && level && sloshing && uncrowded && steady,
      deterministic,
      rewindExact,
      contained,
      level,
      sloshing,
      uncrowded,
      steady,
      dxMetres: sim.layout.dxMetres,
      radiusCells: R / sim.layout.dxMetres,
      particles: initial.particles,
      flipRatio: sim.tier.flipRatio,
      farthestMetres: {
        rested: rested.farthest,
        settled: settled.farthest,
        shaken: shaken.farthest,
        glass: R,
      },
      crowding: {
        initial: initial.crowding,
        rested: rested.crowding,
        settled: settled.crowding,
        shaken: shaken.crowding,
        shakenAgain: shakenAgain.crowding,
        calmed: calmed.crowding,
      },
      shakenCentroidYMetres: shaken.centroid[1],
      shakenAgainCentroidYMetres: shakenAgain.centroid[1],
      calmedCentroidYMetres: calmed.centroid[1],
      swingMetres,
      centroidYMetres: {
        ideal: idealCentroidY,
        initial: initial.centroid[1],
        rested: rested.centroid[1],
        settled: settled.centroid[1],
        drop: levelDrop,
      },
      slosh: {
        periodSeconds: slosh.period,
        crossings: slosh.crossings,
        amplitudeMetres: amplitude,
        omega2ROverG: slosh.period ? (((2 * Math.PI) / slosh.period) ** 2 * R) / g : null,
      },
      rewoundTo,
      tick,
    };
  } finally {
    sim.dispose();
    twin.dispose();
  }
}
