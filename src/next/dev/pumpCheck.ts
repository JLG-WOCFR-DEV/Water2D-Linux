import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { emittedParticles, particleLitres } from '../liquid/apic/materials';
import { fontaineScene } from '../content/scenes/fontaineScene';
import { loadBakedBodies } from '../render/core/bodies/visuals';
import { advance, fingerprints, fullParticleHash, take } from './timeCheck';

/** The fountain is authored on the 65 k grid: one cell (fontaineScene.ts). */
const U = 0.0072;
/** Where the water of the fountain is, in litres of particle volume (dx³ / 8 each). */
async function census(sim: ApicSim3d) {
  const f = new Float32Array((await sim.snapshot()).particles),
    n = f.length / 20,
    o = sim.layout.originMetres,
    dx = sim.layout.dxMetres;
  const tank = fontaineScene.tank.bounds,
    boxes = fontaineScene.colliders.flatMap((c) =>
      c.shape.kind === 'box' ? [{ c: c.transform.position, h: c.shape.halfExtentMetres }] : [],
    );
  const where = { outside: 0, nonFinite: 0, insideBox: 0, pool: 0, lower: 0, upper: 0, elsewhere: 0 };
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map((a) => o[a] + f[i * 20 + a] * dx);
    if (!p.every(Number.isFinite)) where.nonFinite++;
    else if (p.some((v, a) => v < tank.min[a] - 1e-4 || v > tank.max[a] + 1e-4)) where.outside++;
    else if (boxes.some((b) => p.every((v, a) => Math.abs(v - b.c[a]) < b.h[a] - 0.002))) where.insideBox++; // 2 mm inside a box
    else if (p[1] < 8 * U) where.pool++; // under the lower basin's floor
    else if (p[1] >= 10 * U && p[1] < 18 * U && Math.abs(p[0]) < 7 * U && p[2] < 3 * U) where.lower++;
    else if (p[1] >= 20 * U && p[1] < 29 * U && Math.abs(p[0]) < 5 * U && p[2] < -6 * U) where.upper++;
    else where.elsewhere++;
  }
  const litres = (dx ** 3 / 8) * 1000;
  return {
    particles: n,
    counts: where,
    litres: Object.fromEntries(Object.entries(where).map(([key, value]) => [key, value * litres])) as Record<
      keyof typeof where,
      number
    >,
  };
}

/**
 * Fontaine: the recirculation pump on the fountain scene, 40 simulated seconds.
 * - population constant, nothing outside the tank, non-finite or deep inside a box;
 * - the pump never starves (as many particles moved as asked);
 * - steady state: the pool and both basins hold, between 20 s and 40 s, within 15 % of their volume at 20 s, and each
 *   basin stays under twice the volume of its cavity (the water does not pile up as it did with a FLIP share);
 * - determinism: two runs give the same state after 600 ticks; a rewind of 5 s replays to the same state.
 */
export async function pumpCheck(device: GPUDevice, tier: ApicTier) {
  const shapes = await loadBakedBodies(),
    make = async () => take(await ApicSim3d.create(device, fontaineScene, tier, shapes));
  const sim = await make(),
    twin = await make();
  try {
    const quantum = sim.tier.quantumSeconds ?? QUANTUM_SECONDS;
    const ticksFor = (seconds: number) => Math.round(seconds / quantum);
    const initial = await census(sim),
      asked = () => sim.readPump();
    const rateLps = fontaineScene.emitters.reduce((sum, e) => {
      if (!e.enabled || !(e.massKgPerSecond > 0)) return sum;
      const mat = fontaineScene.fluidMaterials.find((m) => m.id === e.fluidMaterialId);
      return sum + (e.massKgPerSecond / (mat?.densityKgPerM3 ?? 998.2)) * 1000;
    }, 0);
    await advance(device, sim, ticksFor(5));
    await advance(device, twin, ticksFor(5), 7);
    const deterministic =
      JSON.stringify(await fingerprints(await sim.snapshot())) ===
      JSON.stringify(await fingerprints(await twin.snapshot()));
    take(sim.enableRewind());
    await advance(device, sim, ticksFor(15));
    const at20 = await census(sim),
      pump20 = await asked();
    const before = {
        ...(await fingerprints(await sim.snapshot())),
        full: await fullParticleHash(device, sim),
      },
      tick = sim.completedTicks;
    take(sim.rewind(5));
    const rewoundTo = sim.completedTicks;
    await advance(device, sim, tick - rewoundTo, 9);
    const after = {
      ...(await fingerprints(await sim.snapshot())),
      full: await fullParticleHash(device, sim),
    };
    const rewindExact =
      JSON.stringify(before) === JSON.stringify(after) && rewoundTo === tick - ticksFor(5);
    await advance(device, sim, ticksFor(20));
    const at40 = await census(sim),
      pump40 = await asked();
    const drift = (key: 'pool' | 'lower' | 'upper') =>
      (at40.litres[key] - at20.litres[key]) / at20.litres[key];
    const cavities = { upper: 10 * 8 * 6 * U ** 3, lower: 14 * 17 * 6 * U ** 3 }; // m³, floor to the top of the side walls
    const fill = {
      upper: at40.litres.upper / (cavities.upper * 1000),
      lower: at40.litres.lower / (cavities.lower * 1000),
    };
    const clean = [at20, at40].every(
      (c) =>
        c.counts.outside === 0 &&
        c.counts.nonFinite === 0 &&
        c.counts.insideBox === 0 &&
        c.particles === initial.particles,
    );
    const demandedAt20 = emittedParticles(rateLps, ticksFor(20), sim.layout.dxMetres, quantum);
    const litresPerParticle = particleLitres(sim.layout.dxMetres);
    const flowAt20 = {
      demandedParticles: demandedAt20,
      demandedLitresPerSecond: (demandedAt20 * litresPerParticle) / 20,
      askedLitresPerSecond: ((pump20?.asked ?? 0) * litresPerParticle) / 20,
      pumpedLitresPerSecond: ((pump20?.pumped ?? 0) * litresPerParticle) / 20,
      availableLastTick: pump20?.available ?? 0,
    };
    // The rewind replays five seconds: the diagnostic counters (not part of the state) count them twice.
    const starved = pump20!.pumped !== pump20!.asked || pump20!.asked < demandedAt20;
    const steady =
      (['pool', 'lower', 'upper'] as const).every((key) => Math.abs(drift(key)) < 0.15) &&
      fill.upper < 2 &&
      fill.lower < 2;
    return {
      passed: deterministic && rewindExact && clean && !starved && steady,
      deterministic,
      rewindExact,
      clean,
      starved,
      steady,
      dxMetres: sim.layout.dxMetres,
      quantumSeconds: quantum,
      particles: initial.particles,
      flipRatio: sim.tier.flipRatio,
      initialLitres: initial.litres,
      at20: at20.litres,
      at40: at40.litres,
      drift: { pool: drift('pool'), lower: drift('lower'), upper: drift('upper') },
      fillOfCavity: fill,
      flowAt20,
      pumpAt20: pump20,
      pumpAt40IncludingReplay: pump40,
      rewoundTo,
      tick,
    };
  } finally {
    sim.dispose();
    twin.dispose();
  }
}
