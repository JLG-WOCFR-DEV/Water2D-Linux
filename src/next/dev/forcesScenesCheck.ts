import { resonanceScene } from '../content/scenes/forcesScenes';
import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import type { SceneDoc4 } from '../scene-v2/types';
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
