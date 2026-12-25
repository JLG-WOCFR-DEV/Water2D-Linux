import { ApicSim3d } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { productBaseScene } from '../liquid/productTank';
import type { SceneDoc4, GravityField } from '../scene-v2/types';
import type { Vec3 } from '../contracts/common';
import { particleLitres } from '../liquid/apic/materials';
import { pistonHeightToStroke, waveNumber } from '../liquid/apic/waveMaker';
import { advance, fingerprints, fullParticleHash, take, ticksFor } from './timeCheck';
import { fountainScene } from '../content/scenes/timeScenes';
import { WaveBeach } from './WaveBeach';
import { referenceSolver } from './fixedObstacleCheck';

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const hash = async (device: GPUDevice, sim: ApicSim3d) => ({
  ...(await fingerprints(await sim.snapshot())),
  fullParticleBuffer: await fullParticleHash(device, sim),
});
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function finiteCount(state: Awaited<ReturnType<ApicSim3d['snapshot']>>) {
  let count = 0;
  for (const b of [state.particles, state.pressure, state.bodies])
    for (const v of new Float32Array(b)) if (!Number.isFinite(v)) count++;
  return count;
}

/** Surface at mid-flume: mean of all transverse phi-zero crossings, interpolated between the two nearest X columns. */
export function midFlumeHeight(phi: Float32Array, sim: Pick<ApicSim3d, 'layout'>, x: number): number {
  const {
    dims: [nx, ny, nz],
    originMetres: origin,
    dxMetres: dx,
    tank,
  } = sim.layout;
  const cell = (x - origin[0]) / dx - 0.5,
    lo = Math.floor(cell),
    t = cell - lo;
  const column = (i: number) => {
    let sum = 0,
      count = 0;
    for (let z = 0; z < nz; z++) {
      const pz = origin[2] + (z + 0.5) * dx;
      if (pz < tank.min[2] || pz > tank.max[2]) continue;
      for (let y = ny - 2; y >= 0; y--) {
        const p = phi[i + nx * (y + ny * z)],
          q = phi[i + nx * (y + 1 + ny * z)];
        const py = origin[1] + (y + 0.5) * dx;
        if (py < tank.min[1] || py > tank.max[1] || !(p < 0 && q >= 0)) continue;
        sum += py + (dx * p) / (p - q);
        count++;
        break;
      }
    }
    if (!count) throw new Error('No mid-flume free surface');
    return sum / count;
  };
  return (1 - t) * column(lo) + t * column(lo + 1);
}

/** Least squares of constant, linear drift, sin(wt), cos(wt). No fitted frequency or amplitude calibration. */
export function harmonicHeight(
  samples: readonly { seconds: number; heightMetres: number }[],
  frequency: number,
) {
  const matrix = Array.from({ length: 4 }, () => Array<number>(5).fill(0)),
    mean = samples.reduce((s, p) => s + p.seconds, 0) / samples.length;
  for (const p of samples) {
    const row = [
      1,
      p.seconds - mean,
      Math.sin(2 * Math.PI * frequency * p.seconds),
      Math.cos(2 * Math.PI * frequency * p.seconds),
    ];
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 4; b++) matrix[a][b] += row[a] * row[b];
      matrix[a][4] += row[a] * p.heightMetres;
    }
  }
  for (let a = 0; a < 4; a++) {
    const pivot = matrix[a][a];
    if (Math.abs(pivot) < 1e-12) throw new Error('Singular wave samples');
    for (let b = a; b < 5; b++) matrix[a][b] /= pivot;
    for (let c = 0; c < 4; c++)
      if (c !== a) {
        const factor = matrix[c][a];
        for (let b = a; b < 5; b++) matrix[c][b] -= factor * matrix[a][b];
      }
  }
  const coefficients = matrix.map((row) => row[4]);
  const rmsResidualMetres = Math.sqrt(
    samples.reduce(
      (s, p) =>
        s +
        (p.heightMetres -
          coefficients[0] -
          coefficients[1] * (p.seconds - mean) -
          coefficients[2] * Math.sin(2 * Math.PI * frequency * p.seconds) -
          coefficients[3] * Math.cos(2 * Math.PI * frequency * p.seconds)) **
          2,
      0,
    ) / samples.length,
  );
  return {
    heightMetres: 2 * Math.hypot(coefficients[2], coefficients[3]),
    rmsResidualMetres,
    driftMPerSecond: coefficients[1],
    sineMetres: coefficients[2],
    cosineMetres: coefficients[3],
  };
}

/** Crest-to-trough of the repeated, phase-averaged regular wave; unrelated grid-scale surface noise averages out. */
export function phaseAveragedHeight(
  samples: readonly { seconds: number; heightMetres: number }[],
  frequency: number,
) {
  const bins = Math.min(24, Math.floor(60 / frequency)),
    sums = Array<number>(bins).fill(0),
    counts = Array<number>(bins).fill(0);
  for (const p of samples) {
    const phase = (((p.seconds * frequency) % 1) + 1) % 1,
      bin = Math.floor(phase * bins + 1e-9) % bins;
    sums[bin] += p.heightMetres;
    counts[bin]++;
  }
  if (counts.some((c) => c === 0)) throw new Error('Insufficient phase coverage for a regular wave height');
  const means = sums.map((sum, i) => sum / counts[i]);
  return {
    heightMetres: Math.max(...means) - Math.min(...means),
    bins,
    minimumSamplesPerBin: Math.min(...counts),
    means,
  };
}

export async function waveMakerCheck(device: GPUDevice, tier: ApicTier) {
  const params = new URLSearchParams(location.search),
    absorbing = params.get('beach') !== '0';
  const length = Number(params.get('length') ?? (absorbing ? 0.6 : 2.4)),
    depth = Number(params.get('depth') ?? (absorbing ? 0.05 : 0.12)),
    width = Number(params.get('width') ?? (absorbing ? 0.025 : 0.04));
  const amplitude = Number(params.get('amplitude') ?? (absorbing ? 0.003 : 0.006)),
    frequencies = (params.get('frequencies') ?? (absorbing ? '1.6,1.8' : '0.8,1.2')).split(',').map(Number);
  const base = productBaseScene(),
    bounds = { min: [0, 0, -width / 2] as Vec3, max: [length, 0.28, width / 2] as Vec3 };
  const scene: SceneDoc4 = {
    ...base,
    world: { ...base.world, bounds },
    tank: { ...base.tank, bounds },
    bodies: [],
    emitters: [],
    gravityFields: [],
    initialFluidRegions: [
      { ...base.initialFluidRegions![0], bounds: { min: bounds.min, max: [length, depth, width / 2] } },
    ],
  };
  const results = [];
  for (const frequency of frequencies) {
    const sim = take(await ApicSim3d.create(device, scene, tier)),
      samples = [],
      nearSamples = [],
      pressureSamples = [],
      fluxSamples = [];
    // Rate of the bench's sponge, in ω. A stronger one sends the wave back itself: at 1.6 Hz, 4 % at 2 ω, 6.5 % at 4 ω and
    // 12 % at 8 ω (journal roadmap-2026-12-25).
    const beachRate = Number(params.get('beachRate') ?? 2) * 2 * Math.PI * frequency;
    const beach = absorbing ? await WaveBeach.create(device, sim, length / 2, length, beachRate) : null;
    try {
      await advance(device, sim, ticksFor(sim, 2));
      const initial = await sim.snapshot(),
        initialCount = sim.count;
      take(sim.setWaveMaker({ amplitudeMetres: amplitude, frequencyHz: frequency }));
      const k = waveNumber(frequency, depth),
        kh = k * depth,
        c = (2 * Math.PI * frequency) / k;
      const groupVelocity = 0.5 * c * (1 + (2 * kh) / Math.sinh(2 * kh));
      // Fastest linear signal sqrt(gh) bounds the earliest reflected front. Window fixed before reading the curve.
      const reflectedFrontSeconds = (1.5 * length) / Math.sqrt(9.81 * depth),
        windowEnd = reflectedFrontSeconds - 0.15;
      const windowStart = absorbing ? 6 / frequency : length / (2 * groupVelocity) + 0.5 / frequency;
      const measuredWindowEnd = absorbing ? 14 / frequency : windowEnd;
      let crossedPlate = 0,
        nonFinite = 0,
        minimumGapMetres = Infinity;
      const endFrame = Math.ceil((absorbing ? 16 / frequency : reflectedFrontSeconds + 1 / frequency) * 60);
      for (let frame = 1; frame <= endFrame; frame++) {
        if (beach)
          for (let q = 0; q < ticksFor(sim, 1 / 60); q++) {
            const encoder = device.createCommandEncoder();
            sim.encodeQuanta(encoder, 1);
            beach.encode(encoder);
            device.queue.submit([encoder.finish()]);
          }
        else await advance(device, sim, ticksFor(sim, 1 / 60));
        const phi = await sim.readCellPhi(),
          heightMetres = midFlumeHeight(phi, sim, length / 2);
        const seconds = frame / 60;
        samples.push({ seconds, heightMetres });
        nearSamples.push({ seconds, heightMetres: midFlumeHeight(phi, sim, length / 4) });
        if (frame % 2 === 0 || frame % 15 === 0 || frame === endFrame) {
          const state = await sim.snapshot(),
            p = new Float32Array(state.particles),
            plate = sim.waveMaker()!.positionMetres;
          if (frame % 15 === 0 || frame === endFrame) {
            pressureSamples.push({ seconds, ...(await sim.readPcgStatus()) });
            nonFinite += finiteCount(state);
          }
          const dx = sim.layout.dxMetres;
          let bandVelocity = 0;
          for (let i = 0; i < sim.count; i++) {
            const gap = sim.layout.originMetres[0] + p[i * 20] * sim.layout.dxMetres - plate;
            minimumGapMetres = Math.min(minimumGapMetres, gap);
            if (gap < -1e-7) crossedPlate++;
            const x = sim.layout.originMetres[0] + p[i * 20] * dx;
            if (Math.abs(x - length / 2) < 4 * dx) {
              bandVelocity += p[i * 20 + 4] * dx;
            }
          }
          fluxSamples.push({
            seconds,
            heightMetres: (((bandVelocity * dx ** 3) / 8 / (width * 8 * dx)) * k) / (2 * Math.PI * frequency),
          });
        }
      }
      const selected = samples.filter((p) => p.seconds >= windowStart && p.seconds <= measuredWindowEnd),
        fitted = harmonicHeight(selected, frequency);
      const phaseAverage = phaseAveragedHeight(selected, frequency),
        expectedHeightMetres = 2 * amplitude * pistonHeightToStroke(kh),
        relativeError = phaseAverage.heightMetres / expectedHeightMetres - 1;
      const crestToTroughMetres =
        Math.max(...selected.map((p) => p.heightMetres)) - Math.min(...selected.map((p) => p.heightMetres));
      const nearStart = absorbing ? windowStart : length / (4 * groupVelocity) + 0.5 / frequency,
        nearEnd = absorbing ? measuredWindowEnd : (1.75 * length) / Math.sqrt(9.81 * depth) - 0.15;
      const near = harmonicHeight(
        nearSamples.filter((p) => p.seconds >= nearStart && p.seconds <= nearEnd),
        frequency,
      );
      const inWindow = (p: { seconds: number }) => p.seconds >= windowStart && p.seconds <= measuredWindowEnd;
      const flux = harmonicHeight(fluxSamples.filter(inWindow), frequency);
      const reflectionRatio =
        Math.hypot(fitted.sineMetres - flux.sineMetres, fitted.cosineMetres - flux.cosineMetres) /
        Math.hypot(fitted.sineMetres + flux.sineMetres, fitted.cosineMetres + flux.cosineMetres);
      const massKg = ((initialCount * sim.layout.dxMetres ** 3) / 8) * scene.fluidMaterials[0].densityKgPerM3;
      results.push({
        frequencyHz: frequency,
        kh,
        amplitudeMetres: amplitude,
        strokeMetres: 2 * amplitude,
        expectedHeightMetres,
        heightMetres: phaseAverage.heightMetres,
        relativeError,
        phaseAverage,
        fundamental: { ...fitted, relativeError: fitted.heightMetres / expectedHeightMetres - 1 },
        rawCrestToTroughMetres: crestToTroughMetres,
        rawCrestToTroughRelativeError: crestToTroughMetres / expectedHeightMetres - 1,
        windowStart,
        windowEnd: measuredWindowEnd,
        reflectedFrontSeconds,
        selectedSamples: selected.length,
        massKg,
        massConserved: sim.count === initialCount,
        crossedPlate,
        minimumGapMetres,
        nonFinite,
        dxMetres: sim.layout.dxMetres,
        dims: sim.layout.dims,
        samples,
        near: {
          xMetres: length / 4,
          windowStart: nearStart,
          windowEnd: nearEnd,
          ...near,
          relativeError: near.heightMetres / expectedHeightMetres - 1,
        },
        fluxHeight: flux,
        reflectionRatio,
        beachRatePerSecond: beach ? beachRate : 0,
        pressureSamples,
        initialParticleBytes: initial.particles.byteLength,
      });
    } finally {
      beach?.dispose();
      sim.dispose();
    }
  }
  return {
    passed:
      results.length >= 1 &&
      results.every(
        (r) =>
          r.kh < 1 &&
          Math.abs(r.relativeError) <= 0.15 &&
          Math.abs(r.fundamental.relativeError) <= 0.15 &&
          (!absorbing || r.reflectionRatio <= 0.05) &&
          r.massConserved &&
          !r.crossedPlate &&
          !r.nonFinite,
      ),
    protocol: {
      lengthMetres: length,
      depthMetres: depth,
      widthMetres: width,
      measurementXMetres: length / 2,
      sampleHz: 60,
      absorbing,
      beachStartMetres: absorbing ? length / 2 : null,
      theory: 'Dean & Dalrymple 1991 ch.6; progressive piston wave',
    },
    results,
  };
}

export async function jetsCheck(device: GPUDevice, tier: ApicTier) {
  const scene = productBaseScene(),
    sim = take(await ApicSim3d.create(device, scene, tier));
  try {
    take(sim.enableRewind());
    await advance(device, sim, ticksFor(sim, 1));
    const initial = sim.count,
      first = take(
        sim.pour({
          materialId: 'eau',
          positionMetres: [-0.2, 0.28, 0],
          velocityMPerSecond: [1.5, 0, 0],
          rateLitresPerSecond: 0.05,
        }),
      );
    const second = take(
      sim.pour({
        materialId: 'eau',
        positionMetres: [0.2, 0.28, 0],
        velocityMPerSecond: [-1.5, 0, 0],
        rateLitresPerSecond: 0.1,
      }),
    );
    const descriptors = sim.jets();
    await advance(device, sim, ticksFor(sim, 3));
    const volumeLitres = (sim.count - initial) * particleLitres(sim.layout.dxMetres),
      expectedLitres = (0.05 + 0.1) * 3;
    const beforeStop = sim.pourState();
    take(sim.stopPour(first));
    const onlySecond =
      sim.jets().length === 1 && sim.jets()[0].id === second && sim.pourState().activeEmitterId === second;
    await advance(device, sim, ticksFor(sim, 1));
    take(sim.stopPour(second));
    const state = await sim.snapshot(),
      before = await hash(device, sim),
      info = sim.rewindInfo();
    const head = sim.completedTicks;
    take(sim.rewind(4.2));
    await advance(device, sim, head - sim.completedTicks, 7);
    const after = await hash(device, sim);
    return {
      passed:
        Math.abs(volumeLitres / expectedLitres - 1) <= 0.01 &&
        onlySecond &&
        same(before, after) &&
        !finiteCount(state),
      volumeLitres,
      expectedLitres,
      massKg: (volumeLitres / 1000) * 998.2,
      expectedMassKg: (expectedLitres / 1000) * 998.2,
      relativeError: volumeLitres / expectedLitres - 1,
      initialParticles: initial,
      emittedParticles: Math.round(volumeLitres / particleLitres(sim.layout.dxMetres)),
      descriptors,
      beforeStop,
      onlySecond,
      rewindExact: same(before, after),
      before,
      after,
      nonFinite: finiteCount(state),
      rewind: info,
    };
  } finally {
    sim.dispose();
  }
}

export async function movingFieldCheck(device: GPUDevice, tier: ApicTier) {
  const scene = productBaseScene(),
    sim = take(await ApicSim3d.create(device, scene, tier));
  try {
    await advance(device, sim, ticksFor(sim, 1));
    take(sim.enableRewind());
    const field: GravityField = {
      id: 'finger',
      kind: 'attractor',
      centerMetres: [0, 0.18, 0],
      rangeMetres: 0.3,
      softeningMetres: 0.03,
      maxAccelerationMPerSecond2: 9.81,
      profile: 'softened-quadratic-v1',
      contribution: 'external',
      affectFluid: true,
      affectBodies: true,
      affectOutsideTank: false,
      enabled: true,
    };
    take(sim.setFields([field]));
    const cpuMs = [];
    for (let i = 0; i < 600; i++) {
      const angle = (2 * Math.PI * i) / 600,
        centre: Vec3 = [0.08 * Math.sin(angle), 0.16 + 0.04 * Math.cos(angle), 0.03 * Math.sin(2 * angle)];
      const start = performance.now();
      take(sim.moveField(field.id, centre));
      cpuMs.push(performance.now() - start);
      await advance(device, sim, ticksFor(sim, 1 / 60));
    }
    const head = sim.completedTicks,
      info = sim.rewindInfo(),
      before = await hash(device, sim);
    take(sim.rewind(10));
    await advance(device, sim, head - sim.completedTicks, 7);
    const after = await hash(device, sim);
    const replayExact = same(before, after),
      nonFinite = finiteCount(await sim.snapshot());
    // Aggregate timing avoids a misleading zero median from the browser's per-call timer quantisation.
    // Independent instance: same journal growth (600 entries), no integration and no pending initial GPU work.
    const costSim = take(await ApicSim3d.create(device, scene, tier));
    let cpuBatchMs = 0,
      queueDrainWallMs = 0,
      costJournalBytes = 0;
    try {
      take(costSim.enableRewind());
      take(costSim.setFields([field]));
      await device.queue.onSubmittedWorkDone();
      const start = performance.now();
      for (let i = 0; i < 600; i++)
        take(costSim.moveField(field.id, [0.08 * Math.sin((2 * Math.PI * i) / 600), 0.18, 0]));
      cpuBatchMs = performance.now() - start;
      const drain = performance.now();
      await device.queue.onSubmittedWorkDone();
      queueDrainWallMs = performance.now() - drain;
      costJournalBytes = costSim.rewindInfo().journalBytes;
    } finally {
      costSim.dispose();
    }
    return {
      passed: replayExact && info.journalBytes <= 4 * 1024 ** 2 && !nonFinite,
      calls: 600,
      simulatedSeconds: 10,
      updatesHz: 60,
      uploadBytesPerCall: 12,
      totalUploadBytes: 600 * 12,
      additionalComputeDispatchesPerCall: 0,
      cpuMedianMs: median(cpuMs),
      cpuP95Ms: [...cpuMs].sort((a, b) => a - b)[Math.floor(cpuMs.length * 0.95)],
      cpuTotalMs: cpuMs.reduce((a, b) => a + b),
      cpuBatchMs,
      cpuMeanPerCallMs: cpuBatchMs / 600,
      queueDrainWallMs,
      costJournalBytes,
      gpuWriteTimestampMs: null,
      gpuWriteTimestampNote:
        'queue.writeBuffer has no WebGPU timestamp scope; no extra force kernel is encoded',
      rewind: info,
      replayExact,
      nonFinite,
      before,
      after,
    };
  } finally {
    sim.dispose();
  }
}

export async function forcesRewindCheck(device: GPUDevice, tier: ApicTier) {
  const sim = take(await ApicSim3d.create(device, productBaseScene(), tier));
  try {
    take(sim.enableRewind());
    await advance(device, sim, ticksFor(sim, 137 / 120));
    take(sim.setWaveMaker({ amplitudeMetres: 0.012, frequencyHz: 1.2 }));
    take(
      sim.addBody({
        centerMetres: [-0.265, 0.08, 0],
        radiusMetres: 0.02,
        densityKgPerM3: 600,
        colourLinear: [0.5, 0.3, 0.2],
      }),
    );
    const first = take(
      sim.pour({
        materialId: 'eau',
        positionMetres: [-0.12, 0.3, 0],
        velocityMPerSecond: [1.5, 0, 0],
        rateLitresPerSecond: 0.05,
      }),
    );
    const second = take(
      sim.pour({
        materialId: 'eau',
        positionMetres: [0.12, 0.3, 0],
        velocityMPerSecond: [-1.5, 0, 0],
        rateLitresPerSecond: 0.03,
      }),
    );
    const third = take(
      sim.pour({ materialId: 'eau', positionMetres: [0, 0.3, -0.08], rateLitresPerSecond: 0.02 }),
    );
    const fourth = take(
      sim.pour({
        materialId: 'eau',
        positionMetres: [0, 0.3, 0.08],
        velocityMPerSecond: [0, -0.5, 0],
        rateLitresPerSecond: 0.01,
      }),
    );
    const fifthRefused = !sim.pour({
      materialId: 'eau',
      positionMetres: [0, 0.3, 0],
      rateLitresPerSecond: 0.01,
    }).ok;
    await advance(device, sim, ticksFor(sim, 1.5));
    take(sim.stopPour(first));
    take(sim.stopPour(third));
    const mid = await hash(device, sim),
      midTick = sim.completedTicks,
      midPlate = sim.waveMaker(),
      midJets = sim.jets();
    await advance(device, sim, ticksFor(sim, 117 / 120));
    take(sim.stopPour(fourth));
    take(sim.setWaveMaker({ amplitudeMetres: 0.03, frequencyHz: 3 }));
    await advance(device, sim, ticksFor(sim, 301 / 120));
    take(sim.stopPour(second));
    take(sim.setWaveMaker(null));
    await advance(device, sim, ticksFor(sim, 211 / 120));
    take(sim.setWaveMaker({ amplitudeMetres: 0.008, frequencyHz: 0.2 }));
    await advance(device, sim, ticksFor(sim, 377 / 120));
    const before = await hash(device, sim),
      head = sim.completedTicks,
      info = sim.rewindInfo();
    take(sim.rewind(10));
    await advance(device, sim, head - sim.completedTicks, 7);
    const after = await hash(device, sim);
    take(sim.rewind((head - midTick) * sim.quantumSeconds));
    const middleRestored =
      same(mid, await hash(device, sim)) && same(midPlate, sim.waveMaker()) && same(midJets, sim.jets());
    await advance(device, sim, head - midTick, 3);
    return {
      passed: same(before, after) && middleRestored && fifthRefused,
      before,
      after,
      middleRestored,
      fifthRefused,
      midTick,
      headTick: head,
      rewind: info,
    };
  } finally {
    sim.dispose();
  }
}

/** Archived reference module served by Vite (`?referenceModule=`; P10 used `reference-source.mjs 14ff6ce output/p10e`). */
export async function forcesEquivalenceCheck(device: GPUDevice, tier: ApicTier) {
  const referenceUrl = new URLSearchParams(location.search).get('referenceModule');
  const reference = await referenceSolver(referenceUrl);
  const results = [];
  // P11a: compare the general (non-unit) pressure path with an API 9 reference, including population and piston BCs.
  const forces = new URLSearchParams(location.search).get('forces') === '1';
  const cases = forces
    ? ([['piston-bodies-jets-field', productBaseScene()]] as const)
    : // B6: the fountain without its drain, as the archived solvers knew it (reservoir emitter); the pump has its own check.
      ([
        ['null-piston', productBaseScene()],
        ['single-fountain', { ...fountainScene, drains: [] }],
      ] as const);
  for (const [name, scene] of cases) {
    const sims = [
      take(await reference.ApicSim3d.create(device, scene, tier)),
      take(await ApicSim3d.create(device, scene, tier)),
    ];
    try {
      for (const sim of sims) {
        if (forces) {
          take(sim.setWaveMaker({ amplitudeMetres: 0.012, frequencyHz: 1.2 }));
          take(
            sim.addBody({
              centerMetres: [-0.265, 0.08, 0],
              radiusMetres: 0.02,
              densityKgPerM3: 600,
              colourLinear: [0.5, 0.3, 0.2],
            }),
          );
          for (const [x, z, rate] of [
            [-0.12, 0, 0.05],
            [0.12, 0, 0.03],
            [0, -0.08, 0.02],
            [0, 0.08, 0.01],
          ])
            take(
              sim.pour({
                materialId: 'eau',
                positionMetres: [x, 0.3, z],
                velocityMPerSecond: [x < 0 ? 1.5 : x > 0 ? -1.5 : 0, x === 0 ? -0.5 : 0, 0],
                rateLitresPerSecond: rate,
              }),
            );
          take(
            sim.setFields([
              {
                id: 'equivalence-field',
                kind: 'attractor',
                centerMetres: [0, 0.18, 0],
                rangeMetres: 0.15,
                softeningMetres: 0.03,
                maxAccelerationMPerSecond2: 0.2,
                profile: 'softened-quadratic-v1',
                contribution: 'external',
                affectOutsideTank: false,
                affectFluid: true,
                affectBodies: true,
                enabled: true,
              },
            ]),
          );
          take(sim.moveField('equivalence-field', [0.01, 0.18, 0]));
        }
        sim.impulse([0, 0.1, 0], 0.08, [0.5, 0.2, 0]);
        await advance(device, sim, 600);
      }
      const hashes = await Promise.all(
        sims.map(async (sim) => {
          const state = await hash(device, sim);
          if (forces) return state;
          const { controls: _controls, ...physical } = state;
          void _controls;
          return physical;
        }),
      );
      results.push({ name, identical: same(hashes[0], hashes[1]), before: hashes[0], after: hashes[1] });
    } finally {
      sims.forEach((sim) => sim.dispose());
    }
  }
  return { passed: results.every((r) => r.identical), referenceUrl, results };
}

/** Analytic divergence-free slip vortex; one quantum must not erase tangential velocity near a side wall. */
export async function wallSlipCheck(device: GPUDevice, tier: ApicTier) {
  const base = productBaseScene(),
    length = 0.64,
    width = 0.16,
    depth = 0.08,
    speed = 0.01;
  const bounds = { min: [0, 0, 0] as Vec3, max: [length, 0.12, width] as Vec3 };
  const scene: SceneDoc4 = {
    ...base,
    world: { ...base.world, bounds },
    tank: { ...base.tank, bounds },
    gravityMPerSecond2: [0, 0, 0],
    gravityFields: [],
    bodies: [],
    emitters: [],
    initialFluidRegions: [
      { ...base.initialFluidRegions![0], bounds: { min: bounds.min, max: [length, depth, width] } },
    ],
  };
  const results = [];
  for (const slip of [false, true]) {
    const sim = take(await ApicSim3d.create(device, scene, tier));
    try {
      const state = await sim.snapshot(),
        p = new Float32Array(state.particles),
        dx = sim.layout.dxMetres,
        wall: number[] = [];
      for (let i = 0; i < sim.count; i++) {
        const o = i * 20,
          x = sim.layout.originMetres[0] + p[o] * dx,
          y = sim.layout.originMetres[1] + p[o + 1] * dx,
          z = sim.layout.originMetres[2] + p[o + 2] * dx;
        const sx = Math.sin((Math.PI * x) / length),
          cx = Math.cos((Math.PI * x) / length),
          sz = Math.sin((Math.PI * z) / width),
          cz = Math.cos((Math.PI * z) / width);
        p[o + 4] = (speed * sx * cz) / dx;
        p[o + 6] = (((-speed * width) / length) * cx * sz) / dx;
        p[o + 8] = ((speed * Math.PI) / length) * cx * cz;
        p[o + 10] = ((-speed * Math.PI) / width) * sx * sz;
        p[o + 16] = ((speed * width * Math.PI) / length ** 2) * sx * sz;
        p[o + 18] = ((-speed * Math.PI) / length) * cx * cz;
        if (x > 3 * dx && x < length - 3 * dx && y > dx && y < depth - dx && (z < dx || z > width - dx))
          wall.push(i);
      }
      take(sim.restore(state));
      if (slip) take(sim.setWaveMaker({ amplitudeMetres: 0, frequencyHz: 1 }));
      await advance(device, sim, 1);
      const after = new Float32Array((await sim.snapshot()).particles);
      const reference = wall.reduce((s, i) => s + p[i * 20 + 4] ** 2, 0);
      const error = Math.sqrt(
        wall.reduce((s, i) => s + (after[i * 20 + 4] - p[i * 20 + 4]) ** 2, 0) / reference,
      );
      results.push({ slip, sampledParticles: wall.length, relativeRmsTangentialError: error });
    } finally {
      sim.dispose();
    }
  }
  return {
    passed:
      results[1].relativeRmsTangentialError < 0.02 &&
      results[1].relativeRmsTangentialError < results[0].relativeRmsTangentialError / 2,
    results,
  };
}
