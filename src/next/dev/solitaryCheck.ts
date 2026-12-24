import { solitaryWaveScene } from '../content/scenes/forcesScenes';
import { ApicSim3d } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import type { SceneDoc4 } from '../scene-v2/types';
import type { Vec3 } from '../contracts/common';
import { advance, fingerprints, fullParticleHash, take, ticksFor } from './timeCheck';
import { midFlumeHeight } from './forcesCheck';
import { productBaseScene } from '../liquid/productTank';

/** Spatial phi crest, transverse mean, three-column binomial smoothing and local parabolic interpolation.
 * Neither speed nor reference c participates in locating the crest. End-wall reflection excluded by a fixed window.
 */
export function profileCrest(profile: readonly { xMetres: number; heightMetres: number }[]) {
  const smooth = profile.map((p, i) =>
    i === 0 || i === profile.length - 1
      ? p.heightMetres
      : (profile[i - 1].heightMetres + 2 * p.heightMetres + profile[i + 1].heightMetres) / 4,
  );
  let index = 1;
  for (let i = 2; i < smooth.length - 1; i++) if (smooth[i] > smooth[index]) index = i;
  const [a, b, c] = smooth.slice(index - 1, index + 2),
    curvature = a - 2 * b + c;
  const shift = curvature < 0 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * curvature))) : 0;
  return {
    xMetres: profile[index].xMetres + shift * (profile[index + 1].xMetres - profile[index].xMetres),
    heightMetres: b - ((a - c) * shift) / 4,
    boundaryPeak: index === 1 || index === smooth.length - 2,
  };
}

function slope(samples: readonly { seconds: number; xMetres: number }[]) {
  const t = samples.reduce((s, p) => s + p.seconds, 0) / samples.length,
    x = samples.reduce((s, p) => s + p.xMetres, 0) / samples.length;
  const speed =
    samples.reduce((s, p) => s + (p.seconds - t) * (p.xMetres - x), 0) /
    samples.reduce((s, p) => s + (p.seconds - t) ** 2, 0);
  return {
    speedMPerSecond: speed,
    rmsPositionResidualMetres: Math.sqrt(
      samples.reduce((s, p) => s + (p.xMetres - x - speed * (p.seconds - t)) ** 2, 0) / samples.length,
    ),
  };
}

export async function solitaryWaveCheck(device: GPUDevice, tier: ApicTier) {
  const params = new URLSearchParams(location.search),
    authored = solitaryWaveScene;
  const length = Number(params.get('length') ?? authored.tank.bounds.max[0]),
    depth = Number(params.get('depth') ?? authored.initialFluidRegions![0].bounds.max[1]);
  const width = Number(params.get('width') ?? 0.04),
    durationSeconds = Number(params.get('duration') ?? 0.5);
  const strokes = (params.get('strokes') ?? '0.036,0.06').split(',').map(Number);
  const windowStart = Number(params.get('windowStart') ?? 0.65),
    windowEnd = Number(params.get('windowEnd') ?? 1.05),
    endSeconds = Number(params.get('end') ?? 1.2);
  const bounds = {
    min: [0, 0, -width / 2] as Vec3,
    max: [length, authored.tank.bounds.max[1], width / 2] as Vec3,
  };
  const scene: SceneDoc4 = {
    ...authored,
    tank: { ...authored.tank, bounds },
    world: { ...authored.world, bounds },
    initialFluidRegions: [
      { ...authored.initialFluidRegions![0], bounds: { min: bounds.min, max: [length, depth, width / 2] } },
    ],
  };
  const results = [];
  for (const strokeMetres of strokes) {
    const sim = take(await ApicSim3d.create(device, scene, tier)),
      samples = [];
    try {
      await advance(device, sim, ticksFor(sim, 2));
      const initialCount = sim.count,
        dx = sim.layout.dxMetres;
      const xs = Array.from({ length: Math.floor((length - 0.16) / dx) }, (_, i) => 0.08 + i * dx);
      const baseline = await sim.readCellPhi(),
        restHeights = xs.map((x) => midFlumeHeight(baseline, sim, x));
      const restHeightMetres = restHeights.reduce((s, h) => s + h, 0) / restHeights.length;
      take(sim.pulseWaveMaker({ strokeMetres, durationSeconds }));
      let crossedPlate = 0,
        minimumGapMetres = Infinity,
        nonFinite = 0;
      for (let frame = 1; frame <= Math.ceil(endSeconds * 60); frame++) {
        await advance(device, sim, ticksFor(sim, 1 / 60));
        const phi = await sim.readCellPhi(),
          profile = xs.map((xMetres) => ({ xMetres, heightMetres: midFlumeHeight(phi, sim, xMetres) }));
        const seconds = frame / 60,
          crest = profileCrest(profile);
        samples.push({ seconds, ...crest, elevationMetres: crest.heightMetres - restHeightMetres, profile });
        // Every sampled tick, not just the last state: mass/contact invariant throughout the advance and hold.
        const state = await sim.snapshot(),
          p = new Float32Array(state.particles),
          plate = sim.waveMaker()!.positionMetres;
        for (let i = 0; i < sim.count; i++) {
          const gap = sim.layout.originMetres[0] + p[i * 20] * dx - plate;
          minimumGapMetres = Math.min(minimumGapMetres, gap);
          if (gap < -1e-7) crossedPlate++;
        }
        for (const buffer of [state.particles, state.pressure])
          for (const v of new Float32Array(buffer)) if (!Number.isFinite(v)) nonFinite++;
        if (sim.count !== initialCount) throw new Error('Pulse changed particle mass');
      }
      const selected = samples.filter((p) => p.seconds >= windowStart && p.seconds <= windowEnd);
      const heightMetres = selected.reduce((s, p) => s + p.elevationMetres, 0) / selected.length;
      const measured = slope(selected),
        expectedSpeedMPerSecond = Math.sqrt(9.81 * (depth + heightMetres));
      const relativeError = measured.speedMPerSecond / expectedSpeedMPerSecond - 1;
      results.push({
        passed:
          selected.length >= 10 &&
          !selected.some((p) => p.boundaryPeak) &&
          heightMetres > 0 &&
          Math.abs(relativeError) <= 0.15 &&
          !crossedPlate &&
          !nonFinite,
        strokeMetres,
        durationSeconds,
        depthMetres: depth,
        heightMetres,
        restHeightMetres,
        expectedSpeedMPerSecond,
        ...measured,
        relativeError,
        windowSeconds: [windowStart, windowEnd],
        selectedSamples: selected.length,
        dxMetres: dx,
        dims: sim.layout.dims,
        depthCells: depth / dx,
        massKg: ((initialCount * dx ** 3) / 8) * scene.fluidMaterials[0].densityKgPerM3,
        massConserved: sim.count === initialCount,
        crossedPlate,
        minimumGapMetres,
        nonFinite,
        finalPiston: sim.waveMaker(),
        samples,
      });
    } finally {
      sim.dispose();
    }
  }
  return {
    passed:
      results.length >= 2 &&
      results.every((r) => r.passed) &&
      Math.max(...results.map((r) => r.heightMetres)) > 1.3 * Math.min(...results.map((r) => r.heightMetres)),
    reference: 'c=sqrt(g*(h+H)); Russell 1844/1845, Boussinesq 1872',
    tolerance: 0.15,
    lengthMetres: length,
    widthMetres: width,
    results,
  };
}

const hash = async (device: GPUDevice, sim: ApicSim3d) => ({
  ...(await fingerprints(await sim.snapshot())),
  fullParticleBuffer: await fullParticleHash(device, sim),
});
export async function pulseRewindCheck(device: GPUDevice, tier: ApicTier) {
  const sim = take(await ApicSim3d.create(device, productBaseScene(), tier)),
    checkpoints = [];
  try {
    take(sim.enableRewind());
    await advance(device, sim, ticksFor(sim, 137 / 120));
    take(sim.pulseWaveMaker({ strokeMetres: 0.033, durationSeconds: 0.333 }));
    for (const tick of [170, 220].map((n) => ticksFor(sim, n / 120))) {
      await advance(device, sim, tick - sim.completedTicks);
      checkpoints.push({ tick, phase: sim.waveMaker(), hash: await hash(device, sim) });
    }
    await advance(device, sim, ticksFor(sim, 0.25));
    take(sim.setWaveMaker(null));
    const beforeRefusal = sim.rewindInfo().journalBytes;
    const busyRefused =
      !sim.pulseWaveMaker({ strokeMetres: 0.01, durationSeconds: 0.5 }).ok &&
      beforeRefusal === sim.rewindInfo().journalBytes;
    for (const tick of [400, 790].map((n) => ticksFor(sim, n / 120))) {
      await advance(device, sim, tick - sim.completedTicks);
      checkpoints.push({ tick, phase: sim.waveMaker(), hash: await hash(device, sim) });
    }
    await advance(device, sim, ticksFor(sim, 10 / 120));
    take(sim.pulseWaveMaker({ strokeMetres: 0.02, durationSeconds: 0.5 }));
    await advance(device, sim, ticksFor(sim, 5 / 120));
    take(sim.setWaveMaker(null));
    await advance(device, sim, ticksFor(sim, 19 / 120));
    checkpoints.push({ tick: sim.completedTicks, phase: sim.waveMaker(), hash: await hash(device, sim) });
    await advance(device, sim, ticksFor(sim, 499 / 120));
    const head = sim.completedTicks,
      before = await hash(device, sim),
      rewind = sim.rewindInfo();
    take(sim.rewind(10));
    const target = sim.completedTicks;
    await advance(device, sim, head - target, 7);
    const after = await hash(device, sim);
    const restored = [];
    for (const point of checkpoints) {
      take(sim.rewind((head - point.tick) * sim.quantumSeconds));
      restored.push({
        tick: point.tick,
        phase: sim.waveMaker(),
        exact:
          JSON.stringify(point.hash) === JSON.stringify(await hash(device, sim)) &&
          JSON.stringify(point.phase) === JSON.stringify(sim.waveMaker()),
      });
      await advance(device, sim, head - point.tick, 3);
    }
    const finalReplayExact = JSON.stringify(before) === JSON.stringify(await hash(device, sim));
    take(sim.rewind((head - checkpoints[1].tick) * sim.quantumSeconds));
    const branchTick = sim.completedTicks;
    take(sim.setWaveMaker(null));
    await advance(device, sim, ticksFor(sim, 3), 7);
    const branched = sim.waveMaker()?.phase === 'parked';
    return {
      passed:
        JSON.stringify(before) === JSON.stringify(after) &&
        restored.every((p) => p.exact) &&
        finalReplayExact &&
        busyRefused &&
        branched,
      before,
      after,
      head,
      target,
      restored,
      finalReplayExact,
      busyRefused,
      branchTick,
      branched,
      rewind,
    };
  } finally {
    sim.dispose();
  }
}
