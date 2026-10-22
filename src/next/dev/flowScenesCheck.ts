import { damBreakScene } from '../content/scenes/flowScenes';
import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { MARTIN_MOYCE, interpolate, percentile } from '../liquid/spike/scenes';
import { advance, take } from './timeCheck';

export async function damBreakCheck(device: GPUDevice, tier: ApicTier) {
  const scene = damBreakScene, sim = take(await ApicSim3d.create(device, scene, tier)), samples = [];
  const a = .12, g = 9.81, tolerance = .15, initialCount = sim.count;
  try {
    for (let tick = 0; tick <= 24; tick++) {
      if (tick) await advance(device, sim, 1);
      const p = new Float32Array((await sim.snapshot()).particles), xs = [];
      for (let i = 0; i < sim.count; i++) xs.push(sim.layout.originMetres[0] + p[i * 20] * sim.layout.dxMetres - scene.tank.bounds.min[0]);
      const seconds = tick * QUANTUM_SECONDS, T = seconds * Math.sqrt(2 * g / a), Z = percentile(xs, .999) / a;
      const referenceZ = interpolate(MARTIN_MOYCE, T);
      samples.push({ tick, seconds, T, Z, referenceZ, relativeError: referenceZ === null ? null : Z / referenceZ - 1 });
    }
    // T<=2.5, before the leading film thins below a few cells; no right-wall reflection in this window.
    const compared = samples.filter(s => s.T >= .41 && s.T <= 2.5 && s.relativeError !== null);
    const maxRelativeError = Math.max(...compared.map(s => Math.abs(s.relativeError!)));
    return { passed: compared.length > 0 && maxRelativeError <= tolerance && sim.count === initialCount,
      aMetres: a, heightMetres: 2 * a, dxMetres: sim.layout.dxMetres, particles: sim.count, massConserved: sim.count === initialCount,
      tolerance, maxRelativeError, protocol: 'Martin & Moyce 1952 table 2, n²=2, a=2¼in mean; front x percentile .999, no time fit, .41<=T<=2.5', samples };
  } finally { sim.dispose(); }
}
