import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { bocalScene } from '../content/scenes/bocalScene';
import { advance, fingerprints, fullParticleHash, take } from './timeCheck';

const TICKS_PER_SECOND = Math.round(1 / QUANTUM_SECONDS);
const R = (bocalScene.tank.bounds.max[0] - bocalScene.tank.bounds.min[0]) / 2;
const CENTRE = bocalScene.tank.bounds.min.map(v => v + R);

/** Where the water of the bowl is: its centre of mass (m), the farthest particle from the bowl's centre (m). */
async function census(sim: ApicSim3d) {
  const f = new Float32Array((await sim.snapshot()).particles), n = f.length / 20, o = sim.layout.originMetres, dx = sim.layout.dxMetres;
  const sum = [0, 0, 0]; let farthest = 0, nonFinite = 0;
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map(a => o[a] + f[i * 20 + a] * dx);
    if (!p.every(Number.isFinite)) { nonFinite++; continue; }
    for (let a = 0; a < 3; a++) sum[a] += p[a];
    farthest = Math.max(farthest, Math.hypot(p[0] - CENTRE[0], p[1] - CENTRE[1], p[2] - CENTRE[2]));
  }
  return { particles: n, nonFinite, farthest, centroid: sum.map(v => v / Math.max(1, n - nonFinite)) };
}

/** Mean period (s) of a signal about its mean, from its upward zero crossings (linear interpolation); null under two. */
export function sloshPeriod(times: readonly number[], values: readonly number[]): { period: number | null; crossings: number } {
  const mean = values.reduce((s, v) => s + v, 0) / values.length, up: number[] = [];
  for (let i = 1; i < values.length; i++) {
    const a = values[i - 1] - mean, b = values[i] - mean;
    if (a < 0 && b >= 0) up.push(times[i - 1] + (times[i] - times[i - 1]) * (-a / (b - a)));
  }
  return { period: up.length >= 2 ? (up[up.length - 1] - up[0]) / (up.length - 1) : null, crossings: up.length };
}

/**
 * Bocal rond: the half-full glass sphere.
 * - containment: after a rest, a lean of gravity and 12 s of sloshing, no particle is lost, non-finite or beyond the
 *   glass (the contact keeps them 0.001 cell inside it);
 * - level: at rest the centre of mass of a half sphere of water lies 3R/8 under its flat surface; it is read after the
 *   first rest and after the sloshing has died down, a drop of it would be the water packing against the glass;
 * - sloshing: gravity leans 10 degrees for one second, then stands upright; the sideways position of the centre of mass
 *   is read every 1/60 s for four seconds, its period is the bowl's fundamental sloshing period at this resolution;
 * - determinism: two runs give the same state after the rest; a rewind of 2 s replays to the same state.
 */
export async function bowlCheck(device: GPUDevice, tier: ApicTier) {
  const make = async () => take(await ApicSim3d.create(device, bocalScene, tier));
  const sim = await make(), twin = await make();
  try {
    const initial = await census(sim);
    await advance(device, sim, 2 * TICKS_PER_SECOND); await advance(device, twin, 2 * TICKS_PER_SECOND, 7);
    const deterministic = JSON.stringify(await fingerprints(await sim.snapshot())) === JSON.stringify(await fingerprints(await twin.snapshot()));
    const rested = await census(sim);
    const lean = 10 * Math.PI / 180, g = 9.81;
    take(sim.setGravity([g * Math.sin(lean), -g * Math.cos(lean), 0]));
    await advance(device, sim, TICKS_PER_SECOND);
    take(sim.setGravity([0, -g, 0]));
    const times: number[] = [], sideways: number[] = [];
    for (let sample = 0; sample < 240; sample++) {
      await advance(device, sim, 2);
      times.push((sample + 1) * 2 * QUANTUM_SECONDS); sideways.push((await census(sim)).centroid[0]);
    }
    const slosh = sloshPeriod(times, sideways), amplitude = (Math.max(...sideways) - Math.min(...sideways)) / 2;
    take(sim.enableRewind());
    await advance(device, sim, 4 * TICKS_PER_SECOND);
    const before = { ...await fingerprints(await sim.snapshot()), full: await fullParticleHash(device, sim) }, tick = sim.completedTicks;
    take(sim.rewind(2)); const rewoundTo = sim.completedTicks;
    await advance(device, sim, tick - rewoundTo, 9);
    const after = { ...await fingerprints(await sim.snapshot()), full: await fullParticleHash(device, sim) };
    const rewindExact = JSON.stringify(before) === JSON.stringify(after) && rewoundTo === tick - Math.round(2 / QUANTUM_SECONDS);
    await advance(device, sim, 4 * TICKS_PER_SECOND);
    const settled = await census(sim);
    const glass = R + 0.5 * sim.layout.dxMetres; // the contact holds particles inside R; half a cell of margin for the read-back
    const contained = [rested, settled].every(c => c.particles === initial.particles && c.nonFinite === 0 && c.farthest <= glass);
    const idealCentroidY = bocalScene.tank.bounds.min[1] + R - 3 * R / 8;
    const levelDrop = rested.centroid[1] - settled.centroid[1];
    // Half a cell: below it the read-back cannot tell a packing from the surface's own roughness after a slosh.
    const level = Math.abs(levelDrop) < 0.5 * sim.layout.dxMetres;
    const sloshing = slosh.period !== null && slosh.crossings >= 4 && amplitude > 1e-4;
    return { passed: deterministic && rewindExact && contained && level && sloshing, deterministic, rewindExact, contained, level, sloshing,
      dxMetres: sim.layout.dxMetres, radiusCells: R / sim.layout.dxMetres, particles: initial.particles, flipRatio: sim.tier.flipRatio,
      farthestMetres: { rested: rested.farthest, settled: settled.farthest, glass: R },
      centroidYMetres: { ideal: idealCentroidY, initial: initial.centroid[1], rested: rested.centroid[1], settled: settled.centroid[1], drop: levelDrop },
      slosh: { periodSeconds: slosh.period, crossings: slosh.crossings, amplitudeMetres: amplitude,
        omega2ROverG: slosh.period ? (2 * Math.PI / slosh.period) ** 2 * R / g : null }, rewoundTo, tick };
  } finally { sim.dispose(); twin.dispose(); }
}
