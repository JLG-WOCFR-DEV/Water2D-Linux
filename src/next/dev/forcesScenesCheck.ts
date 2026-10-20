import { resonanceScene, crossedFountainsScene } from '../content/scenes/forcesScenes';
import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { emittedParticles, particleLitres } from '../liquid/apic/materials';
import type { SceneDoc4 } from '../scene-v2/types';
import type { Vec3 } from '../contracts/common';
import { advance, take } from './timeCheck';
import { harmonicHeight, midFlumeHeight } from './forcesCheck';

function nonFinite(state: Awaited<ReturnType<ApicSim3d['snapshot']>>) {
  let count = 0;
  for (const buffer of [state.particles, state.bodies, state.pressure]) for (const v of new Float32Array(buffer)) if (!Number.isFinite(v)) count++;
  return count;
}

/** Last two simulated seconds, same right-wall probe and half range for both frequencies. No fitted resonance. */
export async function resonanceCheck(device: GPUDevice, tier: ApicTier) {
  const params = new URLSearchParams(location.search), frequency = resonanceScene.waveMaker!.frequencyHz;
  const offFrequency = Number(params.get('offFrequency') ?? 0.2), results = [];
  for (const frequencyHz of [frequency, offFrequency]) {
    const scene: SceneDoc4 = { ...resonanceScene, waveMaker: { ...resonanceScene.waveMaker!, frequencyHz } };
    const sim = take(await ApicSim3d.create(device, scene, tier)), samples = [];
    try {
      const initialCount = sim.count;
      for (let tick = 2; tick <= 1200; tick += 2) {
        await advance(device, sim, 2);
        const phi = await sim.readCellPhi(), x = scene.tank.bounds.max[0] - 2 * sim.layout.dxMetres;
        samples.push({ seconds: tick * QUANTUM_SECONDS, heightMetres: midFlumeHeight(phi, sim, x) });
      }
      const window = samples.filter(p => p.seconds >= 8), heights = window.map(p => p.heightMetres);
      results.push({ frequencyHz, amplitudeMetres: (Math.max(...heights) - Math.min(...heights)) / 2,
        fundamental: harmonicHeight(window, frequencyHz), windowSeconds: [8, 10], samples,
        dxMetres: sim.layout.dxMetres, massConserved: initialCount === sim.count, nonFinite: nonFinite(await sim.snapshot()) });
    } finally { sim.dispose(); }
  }
  const ratio = results[0].amplitudeMetres / results[1].amplitudeMetres;
  return { passed: ratio > 3 && results.every(r => r.massConserved && !r.nonFinite), ratio, referenceMinimumRatio: 3,
    referenceFrequencyHz: frequency, protocol: 'First slosh mode, identical 2 mm half-stroke, right wall at 2 dx; half crest-to-trough in [8,10] s', results };
}

export async function crossedFountainsCheck(device: GPUDevice, tier: ApicTier) {
  const scene = crossedFountainsScene, sim = take(await ApicSim3d.create(device, scene, tier));
  try {
    const initialCount = sim.count, descriptors = sim.jets(), samples = [], centre: Vec3 = [0, 0.08, 0];
    const fifth = sim.pour({ materialId: 'eau', positionMetres: [0, 0.14, 0], velocityMPerSecond: [0, -1, 0], rateLitresPerSecond: 0.05 });
    const reached = [false, false, false, false], counts = [0, 0, 0, 0];
    // Ownership from the prescribed integer quantisation and stable document allocation order.
    const owners: number[] = []; let previous = 0;
    for (let tick = 1; tick <= 240; tick++) {
      const desired = emittedParticles(0.05, tick, sim.layout.dxMetres);
      for (let jet = 0; jet < 4; jet++) for (let i = previous; i < desired; i++) owners.push(jet);
      previous = desired;
    }
    let peakNearCentre = 0;
    for (let tick = 2; tick <= 240; tick += 2) {
      await advance(device, sim, 2);
      const state = await sim.snapshot(), p = new Float32Array(state.particles); let near = 0;
      for (let i = initialCount; i < sim.count; i++) {
        const point = [0, 1, 2].map(a => sim.layout.originMetres[a] + p[i * 20 + a] * sim.layout.dxMetres);
        if (Math.hypot(...point.map((v, a) => v - centre[a])) < 0.02) { near++; reached[owners[i - initialCount]] = true; counts[owners[i - initialCount]]++; }
      }
      peakNearCentre = Math.max(peakNearCentre, near);
      if (tick % 30 === 0) samples.push({ seconds: tick * QUANTUM_SECONDS, nearCentre: near, emittedParticles: sim.count - initialCount });
    }
    const seconds = 2, volumeLitres = (sim.count - initialCount) * particleLitres(sim.layout.dxMetres);
    const expectedMassKg = scene.emitters.reduce((s, e) => s + e.massKgPerSecond, 0) * seconds;
    const massKg = volumeLitres / 1000 * scene.fluidMaterials[0].densityKgPerM3, relativeError = massKg / expectedMassKg - 1, state = await sim.snapshot();
    return { passed: descriptors.length === 4 && !fifth.ok && Math.abs(relativeError) <= 0.01 && reached.every(Boolean) && !nonFinite(state),
      seconds, massKg, expectedMassKg, relativeError, initialCount, emittedCount: sim.count - initialCount,
      peakNearCentre, centreMetres: centre, radiusMetres: 0.02, reachedByEmitter: reached, nearCentreObservationsByEmitter: counts,
      descriptors, fifthRefused: !fifth.ok, dxMetres: sim.layout.dxMetres, nonFinite: nonFinite(state), samples };
  } finally { sim.dispose(); }
}
