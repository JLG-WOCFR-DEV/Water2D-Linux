import { damBreakScene, densityCurrentScene, densityCurrentSpeed } from '../content/scenes/flowScenes';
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

export async function densityCurrentCheck(device: GPUDevice, tier: ApicTier) {
  const scene = densityCurrentScene, sim = take(await ApicSim3d.create(device, scene, tier)), samples = [];
  const depth = scene.initialFluidRegions![0].bounds.max[1], expectedSpeed = densityCurrentSpeed(depth), initialCount = sim.count;
  let initialSalt = 0, nonFinite = 0;
  try {
    for (let tick = 0; tick <= 360; tick += 6) {
      if (tick) await advance(device, sim, 6);
      const state = await sim.snapshot(), p = new Float32Array(state.particles), xs = [];
      let salt = 0;
      for (const b of [state.particles, state.pressure, state.bodies]) for (const v of new Float32Array(b)) if (!Number.isFinite(v)) nonFinite++;
      for (let i = 0; i < sim.count; i++) {
        const s = p[i * 20 + 19], y = sim.layout.originMetres[1] + p[i * 20 + 1] * sim.layout.dxMetres;
        salt += s;
        if (s > .5 && y < depth / 2) xs.push(sim.layout.originMetres[0] + p[i * 20] * sim.layout.dxMetres);
      }
      if (!tick) initialSalt = salt;
      samples.push({ tick, seconds: tick * QUANTUM_SECONDS, frontMetres: percentile(xs, .999), salt, saltRelativeDrift: salt / initialSalt - 1 });
    }
    // Fixed [1,3] s window, beyond initial collapse, before arrival/reflection at x=.4m.
    const window = samples.filter(s => s.seconds >= 1), meanT = 2;
    const meanX = window.reduce((s, p) => s + p.frontMetres, 0) / window.length;
    const speed = window.reduce((s, p) => s + (p.seconds - meanT) * (p.frontMetres - meanX), 0)
      / window.reduce((s, p) => s + (p.seconds - meanT) ** 2, 0);
    const relativeError = speed / expectedSpeed - 1, tolerance = .2;
    const saltRelativeDrift = Math.max(...samples.map(s => Math.abs(s.saltRelativeDrift)));
    return { passed: Math.abs(relativeError) <= tolerance && saltRelativeDrift < 1e-4 && sim.count === initialCount && !nonFinite,
      speedMPerSecond: speed, expectedSpeedMPerSecond: expectedSpeed, froude: .5 * speed / expectedSpeed, relativeError, tolerance,
      depthMetres: depth, reducedGravityMPerSecond2: 9.81 * (1024.9 - 998.2) / 998.2, dxMetres: sim.layout.dxMetres,
      massConserved: sim.count === initialCount, saltRelativeDrift, nonFinite,
      protocol: 'Front x percentile .999 among salt>.5 and y<H/2; linear least squares on [1,3] s; U=.5 sqrt(g prime H), total depth H; stationary zero-stroke piston/free slip; authored +/-20% numerical tolerance', samples };
  } finally { sim.dispose(); }
}
