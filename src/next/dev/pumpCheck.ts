import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { fontaineScene } from '../content/scenes/fontaineScene';
import { loadBakedBodies } from '../render/core/bodies/visuals';
import { advance, fingerprints, fullParticleHash, take } from './timeCheck';

/** The fountain is authored on the 65 k grid: one cell (fontaineScene.ts). */
const U = 0.0072;
/** Where the water of the fountain is, in litres of particle volume (dx³ / 8 each). */
async function census(sim: ApicSim3d) {
  const f = new Float32Array((await sim.snapshot()).particles), n = f.length / 20, o = sim.layout.originMetres, dx = sim.layout.dxMetres;
  const tank = fontaineScene.tank.bounds, boxes = fontaineScene.colliders.flatMap(c => c.shape.kind === 'box' ? [{ c: c.transform.position, h: c.shape.halfExtentMetres }] : []);
  const where = { outside: 0, nonFinite: 0, insideBox: 0, pool: 0, lower: 0, upper: 0, elsewhere: 0 };
  // Packing: particles per cell, and particles that share their position bit for bit with another one. Such a group
  // reads the same grid velocity for ever (pure APIC) and travels as one particle: it must not form.
  const cells = new Map<string, number>(), points = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const x = f[i * 20], y = f[i * 20 + 1], z = f[i * 20 + 2], cell = `${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`, point = `${x},${y},${z}`;
    cells.set(cell, (cells.get(cell) ?? 0) + 1); points.set(point, (points.get(point) ?? 0) + 1);
  }
  let perCellMax = 0, coincident = 0;
  for (const count of cells.values()) perCellMax = Math.max(perCellMax, count);
  for (const count of points.values()) if (count > 1) coincident += count;
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map(a => o[a] + f[i * 20 + a] * dx);
    if (!p.every(Number.isFinite)) where.nonFinite++;
    else if (p.some((v, a) => v < tank.min[a] - 1e-4 || v > tank.max[a] + 1e-4)) where.outside++;
    else if (boxes.some(b => p.every((v, a) => Math.abs(v - b.c[a]) < b.h[a] - 0.002))) where.insideBox++; // 2 mm inside a box
    else if (p[1] < 8 * U) where.pool++; // under the lower basin's floor
    else if (p[1] >= 10 * U && p[1] < 18 * U && Math.abs(p[0]) < 7 * U && p[2] < 3 * U) where.lower++;
    else if (p[1] >= 20 * U && p[1] < 29 * U && Math.abs(p[0]) < 5 * U && p[2] < -6 * U) where.upper++;
    else where.elsewhere++;
  }
  const litres = dx ** 3 / 8 * 1000;
  return { particles: n, counts: where, perCellMax, coincident, litres: Object.fromEntries(Object.entries(where).map(([key, value]) => [key, value * litres])) as Record<keyof typeof where, number> };
}

/**
 * Fontaine: the recirculation pump on the fountain scene, 40 simulated seconds.
 * - population constant, nothing outside the tank, non-finite or deep inside a box;
 * - the pump never starves (as many particles moved as asked);
 * - steady state: the pool and both basins hold, between 20 s and 40 s, within 15 % of their volume at 20 s, and each
 *   basin stays under twice the volume of its cavity (the water does not pile up as it did with a FLIP share);
 * - packing: at 20 s and 40 s no cell holds 100 particles (8 at rest) and no two particles share a position (before
 *   FIXED_GHOST_AT_WALL, about 540 particles sat in clusters of up to 235 identical positions on the basin floors);
 * - determinism: two runs give the same state after 600 ticks; a rewind of 5 s replays to the same state.
 */
export async function pumpCheck(device: GPUDevice, tier: ApicTier) {
  const shapes = await loadBakedBodies(), make = async () => take(await ApicSim3d.create(device, fontaineScene, tier, shapes));
  const sim = await make(), twin = await make();
  try {
    const initial = await census(sim), asked = () => sim.readPump();
    await advance(device, sim, 600); await advance(device, twin, 600, 7);
    const deterministic = JSON.stringify(await fingerprints(await sim.snapshot())) === JSON.stringify(await fingerprints(await twin.snapshot()));
    take(sim.enableRewind());
    await advance(device, sim, 1800); const at20 = await census(sim), pump20 = await asked();
    const before = { ...await fingerprints(await sim.snapshot()), full: await fullParticleHash(device, sim) }, tick = sim.completedTicks;
    take(sim.rewind(5)); const rewoundTo = sim.completedTicks;
    await advance(device, sim, tick - rewoundTo, 9);
    const after = { ...await fingerprints(await sim.snapshot()), full: await fullParticleHash(device, sim) };
    const rewindExact = JSON.stringify(before) === JSON.stringify(after) && rewoundTo === tick - Math.round(5 / QUANTUM_SECONDS);
    await advance(device, sim, 2400); const at40 = await census(sim), pump40 = await asked();
    const drift = (key: 'pool' | 'lower' | 'upper') => (at40.litres[key] - at20.litres[key]) / at20.litres[key];
    const cavities = { upper: 10 * 8 * 6 * U ** 3, lower: 14 * 17 * 6 * U ** 3 }; // m³, floor to the top of the side walls
    const fill = { upper: at40.litres.upper / (cavities.upper * 1000), lower: at40.litres.lower / (cavities.lower * 1000) };
    const clean = [at20, at40].every(c => c.counts.outside === 0 && c.counts.nonFinite === 0 && c.counts.insideBox === 0 && c.particles === initial.particles);
    // The rewind replays five seconds: the diagnostic counters (not part of the state) count them twice.
    const starved = pump20!.pumped !== pump20!.asked;
    const packing = { perCellMaxAt20: at20.perCellMax, perCellMaxAt40: at40.perCellMax, coincidentAt20: at20.coincident, coincidentAt40: at40.coincident };
    const spread = [at20, at40].every(c => c.perCellMax < 100 && c.coincident === 0);
    const steady = (['pool', 'lower', 'upper'] as const).every(key => Math.abs(drift(key)) < 0.15) && fill.upper < 2 && fill.lower < 2;
    return { passed: deterministic && rewindExact && clean && !starved && steady && spread, deterministic, rewindExact, clean, starved, steady, spread, packing,
      dxMetres: sim.layout.dxMetres, particles: initial.particles, flipRatio: sim.tier.flipRatio, initialLitres: initial.litres,
      at20: at20.litres, at40: at40.litres, drift: { pool: drift('pool'), lower: drift('lower'), upper: drift('upper') }, fillOfCavity: fill,
      pumpAt20: pump20, pumpAt40IncludingReplay: pump40, rewoundTo, tick };
  } finally { sim.dispose(); twin.dispose(); }
}
