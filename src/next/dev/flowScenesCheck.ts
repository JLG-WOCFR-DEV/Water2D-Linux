import {
  damBreakScene,
  densityCurrentScene,
  densityCurrentSpeed,
  teaLeavesScene,
  tidesScene,
  softenedTidalReference,
} from '../content/scenes/flowScenes';
import { ApicSim3d } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { MARTIN_MOYCE, interpolate, percentile } from '../liquid/spike/scenes';
import { advance, take } from './timeCheck';

export async function damBreakCheck(device: GPUDevice, tier: ApicTier) {
  const scene = damBreakScene,
    sim = take(await ApicSim3d.create(device, scene, tier)),
    samples = [];
  const a = 0.12,
    g = 9.81,
    tolerance = 0.15,
    initialCount = sim.count;
  try {
    for (let tick = 0; tick <= Math.ceil(0.2 / sim.quantumSeconds); tick++) {
      if (tick) await advance(device, sim, 1);
      const p = new Float32Array((await sim.snapshot()).particles),
        xs = [];
      for (let i = 0; i < sim.count; i++)
        xs.push(sim.layout.originMetres[0] + p[i * 20] * sim.layout.dxMetres - scene.tank.bounds.min[0]);
      const seconds = tick * sim.quantumSeconds,
        T = seconds * Math.sqrt((2 * g) / a),
        Z = percentile(xs, 0.999) / a;
      const referenceZ = interpolate(MARTIN_MOYCE, T);
      samples.push({
        tick,
        seconds,
        T,
        Z,
        referenceZ,
        relativeError: referenceZ === null ? null : Z / referenceZ - 1,
      });
    }
    // T<=2.5, before the leading film thins below a few cells; no right-wall reflection in this window.
    const compared = samples.filter((s) => s.T >= 0.41 && s.T <= 2.5 && s.relativeError !== null);
    const maxRelativeError = Math.max(...compared.map((s) => Math.abs(s.relativeError!)));
    return {
      passed: compared.length > 0 && maxRelativeError <= tolerance && sim.count === initialCount,
      aMetres: a,
      heightMetres: 2 * a,
      dxMetres: sim.layout.dxMetres,
      particles: sim.count,
      massConserved: sim.count === initialCount,
      tolerance,
      maxRelativeError,
      protocol:
        'Martin & Moyce 1952, n²=2, local interpolated reference; front x percentile .999, no time fit, .41<=T<=2.5',
      samples,
    };
  } finally {
    sim.dispose();
  }
}

export async function densityCurrentCheck(device: GPUDevice, tier: ApicTier) {
  const scene = densityCurrentScene,
    sim = take(await ApicSim3d.create(device, scene, tier)),
    samples = [];
  const depth = scene.initialFluidRegions![0].bounds.max[1],
    expectedSpeed = densityCurrentSpeed(depth),
    initialCount = sim.count;
  let initialSalt = 0,
    nonFinite = 0;
  try {
    for (let sample = 0; sample <= 60; sample++) {
      const tick = Math.round(sample / 20 / sim.quantumSeconds);
      if (tick) await advance(device, sim, tick - sim.completedTicks);
      const state = await sim.snapshot(),
        p = new Float32Array(state.particles),
        xs = [];
      let salt = 0;
      for (const b of [state.particles, state.pressure, state.bodies])
        for (const v of new Float32Array(b)) if (!Number.isFinite(v)) nonFinite++;
      for (let i = 0; i < sim.count; i++) {
        const s = p[i * 20 + 19],
          y = sim.layout.originMetres[1] + p[i * 20 + 1] * sim.layout.dxMetres;
        salt += s;
        if (s > 0.5 && y < depth / 2) xs.push(sim.layout.originMetres[0] + p[i * 20] * sim.layout.dxMetres);
      }
      if (!tick) initialSalt = salt;
      samples.push({
        tick,
        seconds: tick * sim.quantumSeconds,
        frontMetres: percentile(xs, 0.999),
        salt,
        saltRelativeDrift: salt / initialSalt - 1,
      });
    }
    // Fixed [1,3] s window, beyond initial collapse, before arrival/reflection at x=.4m.
    const window = samples.filter((s) => s.seconds >= 1),
      meanT = window.reduce((sum, s) => sum + s.seconds, 0) / window.length;
    const meanX = window.reduce((s, p) => s + p.frontMetres, 0) / window.length;
    const speed =
      window.reduce((s, p) => s + (p.seconds - meanT) * (p.frontMetres - meanX), 0) /
      window.reduce((s, p) => s + (p.seconds - meanT) ** 2, 0);
    const relativeError = speed / expectedSpeed - 1,
      tolerance = 0.2;
    const saltRelativeDrift = Math.max(...samples.map((s) => Math.abs(s.saltRelativeDrift)));
    return {
      passed:
        Math.abs(relativeError) <= tolerance &&
        saltRelativeDrift < 1e-4 &&
        sim.count === initialCount &&
        !nonFinite,
      speedMPerSecond: speed,
      expectedSpeedMPerSecond: expectedSpeed,
      froude: (0.5 * speed) / expectedSpeed,
      relativeError,
      tolerance,
      depthMetres: depth,
      reducedGravityMPerSecond2: (9.81 * (1024.9 - 998.2)) / 998.2,
      dxMetres: sim.layout.dxMetres,
      massConserved: sim.count === initialCount,
      saltRelativeDrift,
      nonFinite,
      protocol:
        'Front x percentile .999 among salt>.5 and y<H/2; linear least squares on [1,3] s; U=.5 sqrt(g prime H), total depth H; stationary zero-stroke piston/free slip; authored +/-20% numerical tolerance',
      samples,
    };
  } finally {
    sim.dispose();
  }
}

/** Bottom ink is a passive tracer; the P4 two-cell momentum closure is not a resolved Ekman layer. */
export async function teaLeavesCheck(device: GPUDevice, tier: ApicTier) {
  const results = [];
  for (const stop of [true, false]) {
    const sim = take(await ApicSim3d.create(device, teaLeavesScene, tier)),
      samples = [],
      initialCount = sim.count;
    let initialDye = 0,
      nonFinite = 0;
    try {
      for (let second = 0; second <= 20; second++) {
        const tick = Math.round(second / sim.quantumSeconds);
        if (tick) await advance(device, sim, tick - sim.completedTicks);
        const state = await sim.snapshot(),
          p = new Float32Array(state.particles),
          dx = sim.layout.dxMetres;
        let dye = 0,
          radial = 0,
          central = 0;
        for (const b of [state.particles, state.pressure, state.bodies])
          for (const v of new Float32Array(b)) if (!Number.isFinite(v)) nonFinite++;
        for (let i = 0; i < sim.count; i++) {
          const x = sim.layout.originMetres[0] + p[i * 20] * dx,
            z = sim.layout.originMetres[2] + p[i * 20 + 2] * dx;
          const weight = p[i * 20 + 11]; // Magenta, seeded only in the bottom slab.
          dye += weight;
          radial += weight * Math.hypot(x, z);
          if (Math.abs(x) < 0.05 && Math.abs(z) < 0.05) central += weight;
        }
        if (!tick) initialDye = dye;
        samples.push({
          tick,
          seconds: tick * sim.quantumSeconds,
          meanRadiusMetres: radial / dye,
          centralDyeFraction: central / dye,
          dyeRelativeDrift: dye / initialDye - 1,
        });
        if (second === 10 && stop) take(sim.setRotation(0));
      }
      const before = samples[10],
        after = samples[20];
      results.push({
        stopped: stop,
        before,
        after,
        radiusRatio: after.meanRadiusMetres / before.meanRadiusMetres,
        maxDyeRelativeDrift: Math.max(...samples.map((s) => Math.abs(s.dyeRelativeDrift))),
        massConserved: sim.count === initialCount,
        nonFinite,
        dxMetres: sim.layout.dxMetres,
        samples,
      });
    } finally {
      sim.dispose();
    }
  }
  return {
    passed:
      results[0].radiusRatio <= 0.9 &&
      results[0].after.meanRadiusMetres < results[1].after.meanRadiusMetres &&
      results.every((r) => r.massConserved && !r.nonFinite && r.maxDyeRelativeDrift < 1e-4),
    referenceMaximumRatio: 0.9,
    protocol:
      'Einstein 1926: qualitative inward return; authored >=10% reduction of dye-weighted mean radius between stop at 10s and 20s. Matched continued-spin control; dye drift <.01%. No 32mm solid-leaf claim.',
    results,
  };
}

/** Ellipsoid-equivalent semi-axes from volume-weighted moments, about the water COM, never the tank origin. */
function tidalMoments(sim: ApicSim3d, particles: ArrayBuffer) {
  const p = new Float32Array(particles),
    dx = sim.layout.dxMetres,
    center = [0, 0, 0];
  for (let i = 0; i < sim.count; i++)
    for (let a = 0; a < 3; a++) center[a] += sim.layout.originMetres[a] + p[i * 20 + a] * dx;
  for (let a = 0; a < 3; a++) center[a] /= sim.count;
  let parallel = 0,
    transverse = 0,
    near = 0,
    far = 0,
    nearCount = 0,
    farCount = 0;
  for (let i = 0; i < sim.count; i++) {
    const d = [0, 1, 2].map((a) => sim.layout.originMetres[a] + p[i * 20 + a] * dx - center[a]);
    parallel += d[1] ** 2;
    transverse += (d[0] ** 2 + d[2] ** 2) / 2;
    if (d[1] >= 0) {
      near += d[1] ** 2;
      nearCount++;
    } else {
      far += d[1] ** 2;
      farCount++;
    }
  }
  return {
    centerMetres: center,
    ellipticity: Math.sqrt(parallel / transverse) - 1,
    nearAxisMetres: Math.sqrt((5 * near) / nearCount),
    farAxisMetres: Math.sqrt((5 * far) / farCount),
    transverseAxisMetres: Math.sqrt((5 * transverse) / sim.count),
  };
}
export async function tidesCheck(device: GPUDevice, tier: ApicTier) {
  const results = [];
  let radius = 0;
  for (const moon of [false, true]) {
    const scene = moon
      ? tidesScene
      : {
          ...tidesScene,
          gravityFields: tidesScene.gravityFields.slice(0, 1),
          gravityMPerSecond2: [0, 0, 0] as const,
        };
    const sim = take(await ApicSim3d.create(device, scene, tier)),
      initialCount = sim.count;
    const samples: ({ tick: number; seconds: number } & ReturnType<typeof tidalMoments>)[] = [];
    radius = Math.cbrt((3 * initialCount * sim.layout.dxMetres ** 3) / 8 / (4 * Math.PI));
    let nonFinite = 0;
    try {
      // Sample at 20 Hz between 8 s and 10 s for every quality tier.
      for (let sample = 160; sample <= 200; sample++) {
        const tick = Math.round(sample / 20 / sim.quantumSeconds);
        await advance(device, sim, tick - sim.completedTicks);
        const state = await sim.snapshot();
        for (const b of [state.particles, state.pressure, state.bodies])
          for (const v of new Float32Array(b)) if (!Number.isFinite(v)) nonFinite++;
        samples.push({ tick, seconds: tick * sim.quantumSeconds, ...tidalMoments(sim, state.particles) });
      }
      const mean = (key: 'ellipticity' | 'nearAxisMetres' | 'farAxisMetres' | 'transverseAxisMetres') =>
        samples.reduce((s, p) => s + p[key], 0) / samples.length;
      results.push({
        moon,
        meanEllipticity: mean('ellipticity'),
        meanNearAxisMetres: mean('nearAxisMetres'),
        meanFarAxisMetres: mean('farAxisMetres'),
        meanTransverseAxisMetres: mean('transverseAxisMetres'),
        dxMetres: sim.layout.dxMetres,
        massConserved: sim.count === initialCount,
        nonFinite,
        samples,
      });
    } finally {
      sim.dispose();
    }
  }
  const reference = softenedTidalReference(radius),
    increment = results[1].meanEllipticity - results[0].meanEllipticity;
  const relativeError = increment / reference.ellipticity - 1,
    tolerance = 0.5;
  const nearBulge = results[1].meanNearAxisMetres / results[0].meanNearAxisMetres - 1;
  const farBulge = results[1].meanFarAxisMetres / results[0].meanFarAxisMetres - 1;
  return {
    passed:
      Math.abs(relativeError) <= tolerance &&
      nearBulge > 0 &&
      farBulge > 0 &&
      results.every((r) => r.massConserved && !r.nonFinite),
    reference,
    measuredEllipticityIncrement: increment,
    relativeError,
    tolerance,
    nearBulge,
    farBulge,
    protocol:
      'Paired with/without moon, same nearly spherical box seed; COM-centred volume moments; a/b-1 averaged at 20Hz in [8,10]s. Linear softened-field tidal potential, authored +/-50% order-of-magnitude tolerance; both half-ball axial moments must increase.',
    results,
  };
}
