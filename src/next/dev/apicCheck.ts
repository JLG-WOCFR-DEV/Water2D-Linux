import { pumpCheck } from './pumpCheck';
import { bowlCheck } from './bowlCheck';
import { objectivesRuntimeCheck } from './objectivesRuntimeCheck';
import { objectivesCheck } from './objectivesCheck';
import { ApicSim3d, BODY_SURFACE_SAMPLES, SHAPE_MASS_OFFSET } from '../liquid/apic/ApicSim3d';
import { PARTICLES_PER_CELL, TIERS, type ApicTier } from '../liquid/apic/layout';
import { resolveBenchTier, type BenchTierResolution } from './benchTier';
import { EnergyLedger, type LedgerRow } from './energyLedger';
import { chooseTier } from '../liquid/tier';
import { productBaseScene } from '../liquid/productTank';
import { sceneById } from '../content/scenes';
import { liquidDeviceLimits } from '../liquid/gpu';
import { loadBakedBodies } from '../render/core/bodies/visuals';
import { remotePhiSurface, submergedSphereVolume, voxelVolumeDiagnostic } from '../liquid/apic/bodyGeometry';
import {
  interpolate,
  MARTIN_MOYCE,
  percentile,
  sloshPeriod,
  zeroCrossingPeriod,
} from '../liquid/spike/scenes';
import planetScene from '../content/scenes/planete-eau.json';
import faradayScene from '../content/scenes/ondes-faraday.json';
import bucketScene from '../content/scenes/seau-newton.json';
import { bucketProfile, heightSpectrum, motionSurface, surfaceModes } from './motionMetrics';
import type { SceneDoc4 } from '../scene-v2/types';
import { immersedPlanetBallFraction, phiVolume, planetSurface } from './planetMetrics';
import { shapeStack } from './shapeStack';
import { immersedMeshFraction } from './shapeMetrics';
import { shapeSurfaceTriangles, SHAPE_TRACTION_SAMPLES } from '../liquid/apic/shapeQuadrature';
import { dyeCheck, rayleighCheck } from './matterCheck';
import { eurekaCheck, honeyCheck, vinaigretteCheck, pourCheck, materialCostCheck } from './materialCheck';
import {
  rewindCheck,
  dropCheck,
  fountainCheck,
  rewindCostCheck,
  calmRewindCheck,
  tuningRewindCheck,
  take,
} from './timeCheck';
import {
  waveMakerCheck,
  jetsCheck,
  movingFieldCheck,
  forcesRewindCheck,
  forcesEquivalenceCheck,
  wallSlipCheck,
} from './forcesCheck';
import { SNAPSHOT_PARTICLE_STRIDE_BYTES as PARTICLE_STRIDE_BYTES } from '../liquid/apic/particleLayout';
import { sceneFormatCheck } from './sceneFormatCheck';
import { resonanceCheck, crossedFountainsCheck, satelliteCheck } from './forcesScenesCheck';
import { solitaryWaveCheck, pulseRewindCheck } from './solitaryCheck';
import { damBreakCheck, densityCurrentCheck, teaLeavesCheck, tidesCheck } from './flowScenesCheck';
import { damBreakScene } from '../content/scenes/flowScenes';
import { lobovskyCheck } from './lobovskyCheck';
import { fixedObstacleCheck, fixedObstacleCost, fixedObstacleEquivalence } from './fixedObstacleCheck';
import { plageCheck } from './plageCheck';

/** V2-10 liquid suite on the product tank: `?counts=65536,131072&rest=10`. Results in window.__apicCheck. */
const log = (line: string) => {
  const element = document.getElementById('log');
  if (element) element.textContent += line + '\n';
};
function measurementTierInfo(count: number): BenchTierResolution {
  return resolveBenchTier(new URLSearchParams(location.search), count);
}
function measurementTier(count: number): ApicTier {
  return measurementTierInfo(count).tier;
}

/**
 * O3 flatness: after one stir, how flat is the surface once the water has calmed? Per column, the solver's phi zero
 * crossing, the top particle, and the height the column's particles would fill at rest (8 per cell): a bump in the
 * last one is real water, a bump in the first two only is particle noise.
 */
async function flatness(device: GPUDevice, count: number) {
  const params = new URLSearchParams(location.search);
  const sceneId = params.get('scene'),
    scene = sceneId ? sceneById(sceneId) : productBaseScene();
  if (!scene) throw new Error(`Unknown scene ${sceneId}`);
  const tier = measurementTier(count),
    created = await ApicSim3d.create(device, scene, tier, sceneId ? await loadBakedBodies() : null);
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value,
    perSecond = Math.round(1 / (tier.quantumSeconds ?? 1 / 120)),
    seconds = Number(params.get('seconds') ?? 60),
    every = Number(params.get('every') ?? 10),
    { dims, lo, hi, originMetres: origin, dxMetres: dx } = sim.layout;
  sim.setCalm(params.get('calm') !== '0');
  const spread = (values: number[]) => {
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
    return {
      meanMm: mean * 1000,
      sdMm: sd * 1000,
      rangeMm: (Math.max(...values) - Math.min(...values)) * 1000,
    };
  };
  const series = [];
  try {
    if (params.get('stir') !== '0') sim.impulse([0.1, 0.1, 0], 0.1, [0.8, 0.5, 0]);
    for (let t = 0; t <= seconds; t += every) {
      if (t) await advance(device, sim, every * perSecond);
      const state = await sim.snapshot(),
        f = new Float32Array(state.particles),
        phi = await sim.readCellPhi(),
        countIn = new Float32Array(dims[0] * dims[2]),
        top = new Float32Array(dims[0] * dims[2]).fill(-Infinity);
      let sumV2 = 0;
      for (let i = 0; i < sim.count; i++) {
        const o = (i * PARTICLE_STRIDE_BYTES) / 4,
          x = Math.floor(f[o]),
          z = Math.floor(f[o + 2]);
        sumV2 += (f[o + 4] ** 2 + f[o + 5] ** 2 + f[o + 6] ** 2) * dx * dx;
        if (x < 0 || z < 0 || x >= dims[0] || z >= dims[2]) continue;
        countIn[x + dims[0] * z]++;
        top[x + dims[0] * z] = Math.max(top[x + dims[0] * z], f[o + 1]);
      }
      const surface: number[] = [],
        tops: number[] = [],
        masses: number[] = [];
      // Every column's phi crossing (mm, -1 dry), walls included, for a map of the surface.
      const map: number[][] = [];
      for (let z = 0; z < dims[2]; z++) {
        const row: number[] = [];
        for (let x = 0; x < dims[0]; x++) {
          let h = -1;
          for (let y = dims[1] - 2; y >= 0; y--) {
            const lower = phi[x + dims[0] * (y + dims[1] * z)],
              upper = phi[x + dims[0] * (y + 1 + dims[1] * z)];
            if (lower < 0 && upper >= 0) {
              h = Math.round((origin[1] + (y + 0.5 + lower / (lower - upper)) * dx) * 10000) / 10;
              break;
            }
          }
          row.push(h);
        }
        map.push(row);
      }
      // Interior columns only (one cell from the walls), with water.
      for (let z = Math.ceil(lo[2]) + 1; z < Math.floor(hi[2]) - 1; z++)
        for (let x = Math.ceil(lo[0]) + 1; x < Math.floor(hi[0]) - 1; x++) {
          const c = x + dims[0] * z;
          if (!countIn[c]) continue;
          for (let y = dims[1] - 2; y >= 0; y--) {
            const lower = phi[x + dims[0] * (y + dims[1] * z)],
              upper = phi[x + dims[0] * (y + 1 + dims[1] * z)];
            if (lower < 0 && upper >= 0) {
              surface.push(origin[1] + (y + 0.5 + lower / (lower - upper)) * dx);
              break;
            }
          }
          tops.push(origin[1] + top[c] * dx);
          masses.push(origin[1] + (lo[1] + countIn[c] / PARTICLES_PER_CELL) * dx);
        }
      series.push({
        t,
        keMilliJ: ((0.5 * scene.fluidMaterials[0].densityKgPerM3 * dx ** 3) / 8) * sumV2 * 1000,
        calm: sim.calmAmount,
        phi: spread(surface),
        top: spread(tops),
        mass: spread(masses),
        ...(params.get('map') === '1' ? { map } : {}),
      });
    }
    return { particles: sim.count, dx, columns: series[0]?.phi, series };
  } finally {
    sim.dispose();
  }
}

/** Rest decay after one stir (10 December): does the tank calm down, or does something feed it? KE every 2 s. */
async function decay(device: GPUDevice, count: number) {
  const params = new URLSearchParams(location.search);
  const sceneId = params.get('scene'),
    scene = sceneId ? sceneById(sceneId) : productBaseScene();
  if (!scene) throw new Error(`Unknown scene ${sceneId}`);
  const { profile, tier, overrides } = measurementTierInfo(count),
    created = await ApicSim3d.create(device, scene, tier, sceneId ? await loadBakedBodies() : null);
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value,
    rho = scene.fluidMaterials[0].densityKgPerM3,
    perSecond = Math.round(1 / sim.quantumSeconds),
    seconds = Number(params.get('seconds') ?? 30),
    series: { t: number; keJ: number; p99: number; level: number; nonFinite: number }[] = [];
  try {
    // stirSeed moves the stir a little: a stirred tank is chaotic, judge on an ensemble of seeds (journal/lobovsky.md).
    const seed = Number(params.get('stirSeed') ?? 0);
    if (params.get('stir') !== '0') sim.impulse([0.1 + 0.03 * seed, 0.1, 0.02 * seed], 0.1, [0.8, 0.5, 0]);
    for (let t = 0; t <= seconds; t += 2) {
      if (t) await advance(device, sim, 2 * perSecond);
      const v = enduranceStats(sim, await sim.snapshot(), rho);
      series.push({
        t,
        keJ: v.kineticEnergyJ,
        p99: v.p99SpeedMPerSecond,
        level: v.particleCentileLevelM,
        nonFinite: v.nonFiniteValues,
      });
    }
    return {
      profile,
      overrides,
      stirSeed: seed,
      particles: sim.count,
      dx: sim.layout.dxMetres,
      quantum: sim.quantumSeconds,
      substepsPerQuantum: tier.substepsPerQuantum,
      tier,
      series,
    };
  } finally {
    sim.dispose();
  }
}

/**
 * Energy balance of water left alone after a lean of gravity (24 December): kinetic, potential (above the start) and
 * their sum, the angular momentum about the vertical through the water's centre, the fullest cell. Water that nothing
 * moves must never gain energy. `?scenario=energy&scene=bocal-rond&lean=10&leanSeconds=1&seconds=10&every=0.1`
 * `scene=product-base` is the plain 0.6 m tank; `ledger=1` adds what the move and the density shift each gave or took.
 */
async function energy(device: GPUDevice, count: number) {
  const params = new URLSearchParams(location.search),
    sceneId = params.get('scene') ?? 'bocal-rond',
    scene = sceneId === 'product-base' ? productBaseScene() : sceneById(sceneId);
  if (!scene) throw new Error(`Unknown scene ${sceneId}`);
  const { profile, tier, overrides } = measurementTierInfo(count),
    created = await ApicSim3d.create(device, scene, tier, await loadBakedBodies());
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value,
    perSecond = Math.round(1 / sim.quantumSeconds),
    dx = sim.layout.dxMetres,
    mass = (scene.fluidMaterials[0].densityKgPerM3 * dx ** 3) / 8,
    lean = (Number(params.get('lean') ?? 10) * Math.PI) / 180,
    seconds = Number(params.get('seconds') ?? 30),
    every = Number(params.get('every') ?? 1),
    g = 9.81;
  const read = async (t: number) => {
    const f = new Float32Array((await sim.snapshot()).particles),
      n = f.length / 20,
      mean = [0, 0, 0],
      cells = new Map<number, number>();
    let v2 = 0;
    for (let i = 0; i < n; i++) {
      const o = i * 20;
      for (let a = 0; a < 3; a++) mean[a] += (f[o + a] * dx) / n;
      v2 += (f[o + 4] ** 2 + f[o + 5] ** 2 + f[o + 6] ** 2) * dx * dx;
      const key = Math.floor(f[o]) + 1024 * (Math.floor(f[o + 1]) + 1024 * Math.floor(f[o + 2]));
      cells.set(key, (cells.get(key) ?? 0) + 1);
    }
    let spin = 0;
    for (let i = 0; i < n; i++) {
      const o = i * 20;
      spin += ((f[o + 2] * dx - mean[2]) * f[o + 4] - (f[o] * dx - mean[0]) * f[o + 6]) * dx;
    }
    return {
      t,
      kineticMilliJ: 500 * mass * v2,
      side: [mean[0], mean[2]],
      height: mean[1],
      spin: spin / n,
      rms: Math.sqrt(v2 / n),
      fullest: Math.max(...cells.values()),
    };
  };
  try {
    await advance(device, sim, 2 * perSecond);
    const rest = await read(-1);
    take(sim.setGravity([g * Math.sin(lean), -g * Math.cos(lean), 0]));
    await advance(device, sim, Math.round(Number(params.get('leanSeconds') ?? 1) * perSecond));
    take(sim.setGravity([0, -g, 0]));
    // A swirl to start from (m/s): eight tangential pushes around the vertical through the middle.
    const swirl = Number(params.get('swirl') ?? 0);
    if (swirl)
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        sim.impulse([0.055 * Math.cos(a), 0.06, 0.055 * Math.sin(a)], 0.03, [
          swirl * Math.sin(a),
          0,
          -swirl * Math.cos(a),
        ]);
      }
    const series: (Awaited<ReturnType<typeof read>> & { potentialMilliJ: number; totalMilliJ: number })[] =
      [];
    const ledger = params.get('ledger') === '1' ? new EnergyLedger(device, sim, mass, g) : null,
      work: LedgerRow[] = [];
    for (let k = 0; k <= Math.round(seconds / every); k++) {
      const t = k * every;
      if (k) {
        await advance(device, sim, Math.round(every * perSecond));
        if (ledger) work.push(await ledger.read());
      }
      const s = await read(t),
        potentialMilliJ = 1000 * mass * sim.count * g * (s.height - rest.height);
      series.push({ ...s, potentialMilliJ, totalMilliJ: s.kineticMilliJ + potentialMilliJ });
    }
    // Sideways swing of the water's centre (m) between two instants; it must end no wider than it began.
    const swing = (from: number, to: number) =>
      Math.max(
        ...[0, 1].map((a) => {
          const v = series.filter((s) => s.t >= from - 1e-6 && s.t <= to + 1e-6).map((s) => s.side[a]);
          return (Math.max(...v) - Math.min(...v)) / 2;
        }),
      );
    // By windows of two seconds: none may be wider than the first.
    const swings: number[] = [];
    for (let from = 0; from + 2 <= seconds + 1e-6; from += 2) swings.push(swing(from, from + 2));
    const passed = every > 0.1 || swings.length < 2 ? null : Math.max(...swings.slice(1)) <= swings[0];
    return {
      profile,
      overrides,
      particles: sim.count,
      dx,
      quantum: sim.quantumSeconds,
      passed,
      swings,
      rest,
      series,
      ...(ledger ? { work } : {}),
    };
  } finally {
    sim.dispose();
  }
}

/**
 * The gesture of scripts/crowd-check.mjs with the bench's own tier: gravity leans to one side then the other, twice, a
 * second each, then stands upright for ten seconds. Share of the water in cells over twice their rest, fullest cell.
 */
async function crowd(device: GPUDevice, count: number) {
  const params = new URLSearchParams(location.search),
    sceneId = params.get('scene') ?? 'calme',
    scene = sceneById(sceneId),
    angle = (Number(params.get('lean') ?? 45) * Math.PI) / 180;
  if (!scene) throw new Error(`Unknown scene ${sceneId}`);
  const { profile, tier, overrides } = measurementTierInfo(count),
    created = await ApicSim3d.create(device, scene, tier, await loadBakedBodies());
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value,
    perSecond = Math.round(1 / sim.quantumSeconds);
  const census = async () => {
    const p = new Float32Array((await sim.snapshot()).particles),
      cells = new Map<number, number>();
    let live = 0;
    for (let i = 0; i < p.length; i += 20) {
      if (!(p[i + 3] >= 0)) continue; // reserve
      live++;
      const key = Math.floor(p[i]) + 1024 * (Math.floor(p[i + 1]) + 1024 * Math.floor(p[i + 2]));
      cells.set(key, (cells.get(key) ?? 0) + 1);
    }
    const counts = [...cells.values()];
    return {
      fullest: Math.max(...counts),
      crowdedShare: counts.reduce((sum, n) => sum + (n > 2 * PARTICLES_PER_CELL ? n : 0), 0) / live,
    };
  };
  try {
    for (const side of [1, -1, 1, -1]) {
      take(sim.setGravity([side * 9.81 * Math.sin(angle), -9.81 * Math.cos(angle), 0]));
      await advance(device, sim, perSecond);
    }
    const tipped = await census();
    take(sim.setGravity([0, -9.81, 0]));
    await advance(device, sim, 10 * perSecond);
    const upright = await census();
    return {
      scene: sceneId,
      profile,
      overrides,
      tipped,
      upright,
      passed: tipped.crowdedShare <= 0.05 && upright.crowdedShare <= 0.05,
    };
  } finally {
    sim.dispose();
  }
}

async function advance(device: GPUDevice, sim: ApicSim3d, quanta: number) {
  for (let done = 0; done < quanta;) {
    const batch = Math.min(10, quanta - done),
      encoder = device.createCommandEncoder();
    sim.encodeQuanta(encoder, batch);
    device.queue.submit([encoder.finish()]);
    done += batch;
    if (done % 60 === 0 || done === quanta) await device.queue.onSubmittedWorkDone();
  }
}
/** Full saved particle/pressure state, not just position and velocity; SI kinetic energy of equal-volume particles. */
function enduranceStats(sim: ApicSim3d, state: Awaited<ReturnType<ApicSim3d['snapshot']>>, rho: number) {
  const values = stats(sim, state.particles),
    data = new Float32Array(state.particles),
    dx = sim.layout.dxMetres;
  let sumV2 = 0,
    nonFiniteValues = 0;
  for (const buffer of [state.particles, state.pressure, state.bodies])
    for (const value of new Float32Array(buffer)) if (!Number.isFinite(value)) nonFiniteValues++;
  for (let i = 0; i < sim.count; i++) {
    const o = (i * PARTICLE_STRIDE_BYTES) / 4;
    sumV2 += dx * dx * (data[o + 4] ** 2 + data[o + 5] ** 2 + data[o + 6] ** 2);
  }
  return {
    particleCentileLevelM: values.level,
    p99SpeedMPerSecond: values.p99Speed,
    kineticEnergyJ: ((0.5 * rho * dx ** 3) / 8) * sumV2,
    nonFiniteValues,
  };
}
async function longrun(device: GPUDevice, count: number) {
  if (count !== 65536) throw new Error('M3 endurance requires the 64k tier');
  const scene = productBaseScene(),
    tier = measurementTier(count),
    created = await ApicSim3d.create(device, scene, tier);
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value,
    samples = [],
    depthM = 0.18;
  const protocol = {
    seconds: 1200,
    settleSeconds: 2,
    impulseEverySeconds: 2,
    sampleEverySeconds: 60,
    impulseCenterM: [0, 0.1, 0] as const,
    impulseRadiusM: 0.08,
    impulseMotifMPerSecond: [
      [0.25, 0, 0],
      [-0.25, 0, 0],
    ] as const,
    levelReference: 'equal-column mean of linear phi-zero crossings; centile also reported',
    depthM,
  };
  try {
    await advance(device, sim, Math.round(2 / sim.quantumSeconds));
    const initial = remotePhiSurface(await sim.readCellPhi(), sim.layout, 0);
    for (let seconds = 0; seconds <= 1200; seconds += 2) {
      if (seconds % 60 === 0) {
        const state = await sim.snapshot(),
          values = enduranceStats(sim, state, scene.fluidMaterials[0].densityKgPerM3);
        const surface = remotePhiSurface(await sim.readCellPhi(), sim.layout, 0);
        const sample = {
          seconds,
          tick: state.ticks,
          ...values,
          phiSurface: surface,
          driftRelative: Math.abs(surface.meanM - initial.meanM) / depthM,
        };
        samples.push(sample);
        window.__apicProgress = { scenario: 'longrun', sample, checkpoints: samples.length };
        log(JSON.stringify(sample));
        if (values.nonFiniteValues) throw new Error(`Non-finite saved state at endurance second ${seconds}`);
      }
      if (seconds === 1200) break;
      const impulse = protocol.impulseMotifMPerSecond[(seconds / 2) % protocol.impulseMotifMPerSecond.length];
      sim.impulse(protocol.impulseCenterM, protocol.impulseRadiusM, impulse);
      await advance(device, sim, Math.round(2 / sim.quantumSeconds));
    }
    return {
      tier,
      particles: sim.count,
      dxMetres: sim.layout.dxMetres,
      protocol,
      samples,
      maxDriftRelative: Math.max(...samples.map((sample) => sample.driftRelative)),
      nonFiniteValues: samples.reduce((sum, sample) => sum + sample.nonFiniteValues, 0),
    };
  } finally {
    sim.dispose();
  }
}
/**
 * Lot 1: decay of a stirred tank, for the vorticity confinement (`?scenario=vortex&vorticity=0|0.25`). Settles 2 s, kicks
 * two opposite jets (a shear layer that rolls up into eddies), then samples kinetic energy and speeds every 0.25 s.
 */
async function vortex(device: GPUDevice, count: number) {
  const scene = productBaseScene(),
    tier = measurementTier(count),
    created = await ApicSim3d.create(device, scene, tier);
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value,
    rho = scene.fluidMaterials[0].densityKgPerM3,
    samples = [];
  try {
    await advance(device, sim, Math.round(2 / sim.quantumSeconds));
    const rest = enduranceStats(sim, await sim.snapshot(), rho);
    sim.impulse([-0.06, 0.08, 0], 0.06, [0, 0, 0.6]);
    sim.impulse([0.06, 0.08, 0], 0.06, [0, 0, -0.6]);
    const startTick = sim.completedTicks;
    for (let sample = 0; sample <= 16; sample++) {
      const q = Math.round(sample / 4 / sim.quantumSeconds);
      if (q) await advance(device, sim, startTick + q - sim.completedTicks);
      const state = await sim.snapshot(),
        f = new Float32Array(state.particles),
        dx = sim.layout.dxMetres,
        centre = [0, 1, 2].map((a) => (sim.layout.lo[a] + sim.layout.hi[a]) / 2);
      // Mean angular momentum about the vertical axis through the tank centre (m²/s): the two jets' swirl.
      let swirl = 0;
      for (let i = 0; i < sim.count; i++) {
        const o = (i * PARTICLE_STRIDE_BYTES) / 4;
        swirl += dx * dx * ((f[o + 2] - centre[2]) * f[o + 4] - (f[o] - centre[0]) * f[o + 6]);
      }
      const field = await sim.readVorticity(),
        magnitudes: number[] = [];
      if (field) for (let c = 3; c < field.length; c += 4) if (field[c] > 0) magnitudes.push(field[c]);
      magnitudes.sort((a, b) => a - b);
      samples.push({
        seconds: q * sim.quantumSeconds,
        swirlM2PerSecond: swirl / sim.count,
        vorticityP99: magnitudes[Math.floor(magnitudes.length * 0.99)] ?? 0,
        vorticityMean: magnitudes.reduce((sum, value) => sum + value, 0) / Math.max(1, magnitudes.length),
        ...enduranceStats(sim, state, rho),
      });
    }
    const start = performance.now();
    await advance(device, sim, 120);
    return {
      vorticity: tier.vorticityConfinement ?? 0,
      particles: sim.count,
      dims: sim.layout.dims,
      rest,
      samples,
      msPerQuantum: (performance.now() - start) / 120,
      nonFiniteValues: samples.reduce((sum, sample) => sum + sample.nonFiniteValues, 0),
    };
  } finally {
    sim.dispose();
  }
}
/**
 * Lot 1: does the solver need reseeding? Dam break of the product scene, every 0.1 s for 3 s: share of liquid cells
 * (phi < -1.5, away from the surface) that hold at most 2 particles where the rest density is 8 (`?scenario=holes`).
 */
async function holes(device: GPUDevice, count: number) {
  const created = await ApicSim3d.create(device, damBreakScene, measurementTier(count));
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value,
    [nx, ny] = sim.layout.dims,
    samples = [];
  try {
    for (let sample = 0; sample <= 30; sample++) {
      const q = Math.round(sample / 10 / sim.quantumSeconds);
      if (q) await advance(device, sim, q - sim.completedTicks);
      const f = new Float32Array((await sim.snapshot()).particles),
        phi = await sim.readCellPhi(),
        counts = new Uint16Array(phi.length);
      for (let i = 0; i < sim.count; i++) {
        const o = (i * PARTICLE_STRIDE_BYTES) / 4,
          c = Math.floor(f[o]) + nx * (Math.floor(f[o + 1]) + ny * Math.floor(f[o + 2]));
        if (c >= 0 && c < counts.length) counts[c]++;
      }
      let deep = 0,
        sparse = 0,
        empty = 0;
      for (let c = 0; c < phi.length; c++)
        if (phi[c] < -1.5) {
          deep++;
          if (counts[c] <= 2) sparse++;
          if (counts[c] === 0) empty++;
        }
      samples.push({
        seconds: q * sim.quantumSeconds,
        deep,
        sparseShare: sparse / deep,
        emptyShare: empty / deep,
      });
    }
    return {
      particles: sim.count,
      maxSparseShare: Math.max(...samples.map((sample) => sample.sparseShare)),
      maxEmptyShare: Math.max(...samples.map((sample) => sample.emptyShare)),
      samples,
    };
  } finally {
    sim.dispose();
  }
}
async function dam(device: GPUDevice, count: number) {
  const base = productBaseScene(),
    bounds = base.tank.bounds,
    a = 0.12,
    height = 0.24,
    gravity = 9.81,
    maxT = 2.5;
  const scene = {
    ...base,
    initialFluidRegions: [
      {
        ...base.initialFluidRegions![0],
        bounds: { min: bounds.min, max: [bounds.min[0] + a, height, bounds.max[2]] as const },
      },
    ],
  };
  const tier = measurementTier(count),
    created = await ApicSim3d.create(device, scene, tier);
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value,
    samples = [];
  try {
    // Preserve the research banc's 99.9th percentile front; report the raw furthest particle too, without a fitted offset.
    for (let q = 0; q <= Math.ceil(maxT / Math.sqrt((2 * gravity) / a) / sim.quantumSeconds); q++) {
      if (q) await advance(device, sim, 1);
      const state = await sim.snapshot(),
        data = new Float32Array(state.particles),
        xs = [];
      for (let i = 0; i < sim.count; i++)
        xs.push(
          sim.layout.originMetres[0] +
            data[(i * PARTICLE_STRIDE_BYTES) / 4] * sim.layout.dxMetres -
            bounds.min[0],
        );
      const seconds = q * sim.quantumSeconds,
        T = seconds * Math.sqrt((2 * gravity) / a),
        referenceZ = interpolate(MARTIN_MOYCE, T);
      const frontM = percentile(xs, 0.999),
        maximumParticleM = xs.reduce((maximum, x) => Math.max(maximum, x), -Infinity),
        values = enduranceStats(sim, state, scene.fluidMaterials[0].densityKgPerM3);
      samples.push({
        seconds,
        T,
        frontM,
        maximumParticleM,
        referenceZ,
        relativeError: referenceZ === null ? null : Math.abs(frontM / a / referenceZ - 1),
        ...values,
      });
    }
    const compared = samples.filter((sample) => sample.T <= maxT && sample.relativeError !== null);
    return {
      tier,
      particles: sim.count,
      dxMetres: sim.layout.dxMetres,
      dims: sim.layout.dims,
      protocol: {
        a,
        heightM: height,
        gravityMPerSecond2: gravity,
        maxT,
        front: 'particle x percentile 0.999 from left wall',
        timeShiftSeconds: 0,
        reference: 'Martin & Moyce 1952, table 2, n²=2, a=2¼ in mean; original pp.313,317',
      },
      maxRelativeError: compared.length ? Math.max(...compared.map((sample) => sample.relativeError!)) : null,
      points: compared.length,
      samples,
    };
  } finally {
    sim.dispose();
  }
}
function stats(sim: ApicSim3d, particles: ArrayBuffer) {
  const f = new Float32Array(particles),
    n = sim.count,
    dx = sim.layout.dxMetres,
    ys: number[] = [];
  let momentum = [0, 0, 0],
    maxSpeed = 0,
    nonFinite = 0;
  const speeds = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = (i * PARTICLE_STRIDE_BYTES) / 4;
    const v = [f[o + 4] * dx, f[o + 5] * dx, f[o + 6] * dx];
    momentum = momentum.map((m, a) => m + v[a]);
    speeds[i] = Math.hypot(...v);
    maxSpeed = Math.max(maxSpeed, speeds[i]);
    ys.push(sim.layout.originMetres[1] + f[o + 1] * dx);
    if (![f[o], f[o + 1], f[o + 2], ...v].every(Number.isFinite)) nonFinite++;
  }
  ys.sort((a, b) => a - b);
  const sorted = Float32Array.from(speeds).sort();
  return {
    level: ys[Math.floor(ys.length * 0.995)],
    meanMomentum: momentum.map((m) => m / n),
    p99Speed: sorted[Math.floor(n * 0.99)],
    maxSpeed,
    nonFinite,
  };
}
async function digestBytes(bytes: Uint8Array): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes).buffer)))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
}
async function measure(device: GPUDevice, count: number, restSeconds: number) {
  const created = await ApicSim3d.create(device, productBaseScene(), measurementTier(count));
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value,
    out: Record<string, unknown> = {
      requested: count,
      particles: sim.count,
      dxMm: sim.layout.dxMetres * 1000,
      dims: sim.layout.dims,
    };
  try {
    const timedTicks = Math.max(1, Math.round(1 / sim.quantumSeconds));
    await advance(device, sim, Math.round(0.25 / sim.quantumSeconds));
    const start = performance.now();
    await advance(device, sim, timedTicks);
    out.msPerQuantum = (performance.now() - start) / timedTicks;
    // rest: level after settling at 2 s, drift to the end, residual speed
    await advance(device, sim, Math.round(2 / sim.quantumSeconds) - sim.completedTicks);
    const settled = stats(sim, (await sim.snapshot()).particles);
    await advance(device, sim, Math.round((restSeconds - 2) / sim.quantumSeconds));
    const rest = stats(sim, (await sim.snapshot()).particles);
    out.rest = {
      levelM: rest.level,
      driftRelative: Math.abs(rest.level - settled.level) / 0.18,
      p99SpeedMs: rest.p99Speed,
      maxSpeedMs: rest.maxSpeed,
      nonFinite: rest.nonFinite,
    };
    // impulse response: a 1 m/s kick in +x must create motion, then decay without blow-up
    sim.impulse([0, 0.12, 0], 0.08, [1, 0, 0]);
    await advance(device, sim, 1);
    const kicked = stats(sim, (await sim.snapshot()).particles);
    await advance(device, sim, Math.round(2 / sim.quantumSeconds));
    const after = stats(sim, (await sim.snapshot()).particles);
    out.impulse = {
      maxSpeedAfterKickMs: kicked.maxSpeed,
      p99SpeedAfter2sMs: after.p99Speed,
      nonFinite: after.nonFinite,
    };
    // weightlessness: momentum stays bounded by wall contacts only (no gravity input)
    sim.setGravity([0, 0, 0]);
    await advance(device, sim, timedTicks);
    const weightless = stats(sim, (await sim.snapshot()).particles);
    out.weightless = { meanMomentumMs: weightless.meanMomentum, nonFinite: weightless.nonFinite };
  } finally {
    sim.dispose();
  }
  return out;
}
/** Submerged volume fraction of a sphere of radius r whose bottom is h below the surface (0 <= h <= 2r). */
function capFraction(h: number, r: number): number {
  return submergedSphereVolume(r, h) / ((4 / 3) * Math.PI * r ** 3);
}
/** Equal-weight remote columns avoid the meniscus and body wake bias of one global percentile. */
function remoteSurface(sim: ApicSim3d, particles: ArrayBuffer, radius: number): number {
  const data = new Float32Array(particles),
    { dxMetres: dx, originMetres: origin } = sim.layout;
  const columns = new Map<string, number[]>();
  for (let i = 0; i < sim.count; i++) {
    const offset = (i * PARTICLE_STRIDE_BYTES) / 4,
      x = Math.floor(data[offset]),
      z = Math.floor(data[offset + 2]);
    if (Math.hypot(origin[0] + (x + 0.5) * dx, origin[2] + (z + 0.5) * dx) <= 3 * radius) continue;
    const key = `${x},${z}`,
      column = columns.get(key) ?? [];
    column.push(origin[1] + data[offset + 1] * dx);
    columns.set(key, column);
  }
  if (!columns.size) throw new Error('No remote columns for the surface measurement');
  let sum = 0;
  for (const column of columns.values()) {
    column.sort((a, b) => a - b);
    sum += column[Math.floor(0.995 * column.length)] + 0.25 * dx;
  }
  return sum / columns.size;
}
/** Independent pressure-head intercept, to distinguish a traction error from a surface-measurement offset. */
function pressureHeadProfile(
  sim: ApicSim3d,
  buffer: ArrayBuffer,
  surface: number,
  radius: number,
  gravity: number,
) {
  const pressure = new Float32Array(buffer),
    { dims, originMetres: origin, dxMetres: dx } = sim.layout;
  const regions = {
    near: { sum: 0, min: Infinity, max: -Infinity, count: 0 },
    remote: { sum: 0, min: Infinity, max: -Infinity, count: 0 },
  };
  for (let i = 0; i < pressure.length; i++) {
    if (!(pressure[i] > 0)) continue; // air, body and wall cells have zero solver pressure
    const x = origin[0] + ((i % dims[0]) + 0.5) * dx;
    const y = origin[1] + ((Math.floor(i / dims[0]) % dims[1]) + 0.5) * dx;
    const z = origin[2] + (Math.floor(i / (dims[0] * dims[1])) + 0.5) * dx;
    if (y > surface - 2 * dx) continue;
    const region = Math.hypot(x, z) > 3 * radius ? regions.remote : regions.near;
    const head = y + (pressure[i] * dx * dx) / gravity;
    region.sum += head;
    region.min = Math.min(region.min, head);
    region.max = Math.max(region.max, head);
    region.count++;
  }
  return Object.fromEntries(
    Object.entries(regions).map(([name, values]) => [
      name,
      { meanM: values.sum / values.count, minM: values.min, maxM: values.max, cells: values.count },
    ]),
  );
}
async function buoyancy(device: GPUDevice, density: number, count: number, r = 0.03) {
  const scene = productBaseScene(),
    rho = scene.fluidMaterials[0].densityKgPerM3;
  const created = await ApicSim3d.create(device, scene, measurementTier(count));
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value;
  try {
    const neutral = density === rho;
    const startY = Math.abs(density - rho) < 60 ? 0.09 : 0.26; // Preserve submerged starts for the old 998 diagnostic too.
    const added = sim.addBody({
      centerMetres: [0, startY, 0],
      radiusMetres: r,
      densityKgPerM3: density,
      colourLinear: [0.6, 0.4, 0.2],
    });
    if (!added.ok) throw new Error(added.detail);
    await advance(device, sim, Math.round(6 / sim.quantumSeconds));
    const [body] = await sim.readBodies();
    const snapshot = await sim.snapshot(),
      water = stats(sim, snapshot.particles);
    const phiSurface = remotePhiSurface(await sim.readCellPhi(), sim.layout, r),
      sampleTick = sim.completedTicks;
    const settle = []; // speed check: is it still moving?
    await advance(device, sim, Math.round(0.5 / sim.quantumSeconds));
    const [later] = await sim.readBodies();
    settle.push(Math.hypot(...later.velocityMPerSecond));
    // continuum surface: the top particle sits about a quarter cell below it with 2×2×2 stratified samples
    const legacySurface = water.level + 0.25 * sim.layout.dxMetres;
    const centileSurface = remoteSurface(sim, snapshot.particles, r),
      surface = phiSurface.meanM;
    const bottomDepth = surface - (body.centerMetres[1] - r);
    const fraction = capFraction(bottomDepth, r),
      expected = Math.min(1, density / rho);
    const centileFraction = capFraction(centileSurface - (body.centerMetres[1] - r), r);
    return {
      density,
      liquidDensityKgPerM3: rho,
      neutral,
      radiusM: r,
      tick: sampleTick,
      simSeconds: sampleTick * sim.quantumSeconds,
      startYM: startY,
      driftFromStartM: body.centerMetres[1] - startY,
      neutralDriftM: neutral ? Math.abs(body.centerMetres[1] - startY) : null,
      centreYM: body.centerMetres[1],
      levelM: surface,
      legacyLevelM: legacySurface,
      legacyParticleLevelM: water.level,
      immersedFraction: fraction,
      legacyImmersedFraction: capFraction(legacySurface - (body.centerMetres[1] - r), r),
      expectedFraction: expected,
      relativeError: density < rho ? Math.abs(fraction - expected) / expected : null,
      onFloor: body.centerMetres[1] - r < 0.002,
      phiSurface,
      centileLevelM: centileSurface,
      centileImmersedFraction: centileFraction,
      centileRelativeError: density < rho ? Math.abs(centileFraction - expected) / expected : null,
      speedMs: settle[0],
      nonFinite: water.nonFinite,
    };
  } finally {
    sim.dispose();
  }
}
async function forceProbe(device: GPUDevice, count: number, radius: number) {
  const rows = [],
    scene = productBaseScene(),
    rho = scene.fluidMaterials[0].densityKgPerM3,
    gravity = Math.hypot(...scene.gravityMPerSecond2);
  for (const immersion of [0, 0.25, 0.5, 0.75, 1]) {
    const created = await ApicSim3d.create(device, scene, measurementTier(count));
    if (!created.ok) throw new Error(created.detail);
    const sim = created.value;
    try {
      await advance(device, sim, Math.round(2 / sim.quantumSeconds));
      const initialSurface = remotePhiSurface(await sim.readCellPhi(), sim.layout, radius).meanM;
      const center = [0, initialSurface + radius - 2 * radius * immersion, 0] as const;
      const added = sim.addBody({
        centerMetres: center,
        radiusMetres: radius,
        densityKgPerM3: 600,
        colourLinear: [0.6, 0.4, 0.2],
      });
      if (!added.ok) throw new Error(added.detail);
      const held = await sim.updateBody(added.value, { grabMetres: center });
      if (!held.ok) throw new Error(held.detail);
      await advance(device, sim, Math.round(2 / sim.quantumSeconds));
      const force = [0, 0, 0];
      for (let sample = 0; sample < 10; sample++) {
        await advance(device, sim, 3);
        const pressure = (await sim.readBodyPressureForces())[added.value];
        for (let a = 0; a < 3; a++) force[a] += pressure[a] / 10;
      }
      const snapshot = await sim.snapshot(),
        centileSurface = remoteSurface(sim, snapshot.particles, radius);
      const phiSurface = remotePhiSurface(await sim.readCellPhi(), sim.layout, radius),
        surface = phiSurface.meanM;
      const depth = surface - (center[1] - radius),
        expectedN = rho * gravity * submergedSphereVolume(radius, depth);
      const centileExpectedN =
        rho * gravity * submergedSphereVolume(radius, centileSurface - (center[1] - radius));
      const [body] = await sim.readBodies();
      rows.push({
        radiusM: radius,
        immersion,
        actualDepthM: depth,
        surfaceM: surface,
        pressureForceN: force,
        expectedN,
        relativeError: expectedN > 0 ? Math.abs(force[1] / expectedN - 1) : null,
        heldDisplacementM: Math.hypot(...body.centerMetres.map((v, a) => v - center[a])),
        nonFinite: stats(sim, snapshot.particles).nonFinite,
        initialSurfaceM: initialSurface,
        phiSurface,
        centileSurfaceM: centileSurface,
        centileExpectedN,
        centileRelativeError: centileExpectedN > 0 ? Math.abs(force[1] / centileExpectedN - 1) : null,
        pressureHead: pressureHeadProfile(sim, snapshot.pressure, surface, radius, gravity),
      });
    } finally {
      sim.dispose();
    }
  }
  return rows;
}
/** Equal column weights, linear phi=0, outer quarters of the tank; no screen-space height or percentile. */
function quarterHeights(sim: ApicSim3d, phi: Float32Array) {
  const { dims, lo, hi, originMetres: origin, dxMetres: dx, tank } = sim.layout;
  if (!phi.every(Number.isFinite)) throw new Error('Non-finite slosh level set');
  const length = tank.max[0] - tank.min[0],
    sum = [0, 0],
    columns = [0, 0];
  for (let z = Math.ceil(lo[2] - 0.5); z + 0.5 <= hi[2]; z++)
    for (let x = Math.ceil(lo[0] - 0.5); x + 0.5 <= hi[0]; x++) {
      const fraction = (origin[0] + (x + 0.5) * dx - tank.min[0]) / length,
        side = fraction < 0.25 ? 0 : fraction > 0.75 ? 1 : -1;
      if (side < 0) continue;
      for (let y = Math.floor(hi[1] - 0.5) - 1; y >= Math.ceil(lo[1] - 0.5); y--) {
        const index = x + dims[0] * (y + dims[1] * z),
          lower = phi[index],
          upper = phi[index + dims[0]];
        if (!(lower < 0 && upper >= 0)) continue;
        sum[side] += origin[1] + (y + 0.5 + lower / (lower - upper)) * dx;
        columns[side]++;
        break;
      }
    }
  if (columns.some((count) => count === 0)) throw new Error('Missing slosh quarter surface');
  return { left: sum[0] / columns[0], right: sum[1] / columns[1], columns };
}
/** S4: particles per cell over the cells whose six neighbours also hold particles (the bulk), relative to the seed rate. */
function bulkDensity(sim: ApicSim3d, particles: ArrayBuffer) {
  const f = new Float32Array(particles),
    [nx, ny, nz] = sim.layout.dims,
    counts = new Uint16Array(nx * ny * nz);
  for (let i = 0; i < sim.count; i++) {
    const o = (i * PARTICLE_STRIDE_BYTES) / 4,
      x = Math.floor(f[o]),
      y = Math.floor(f[o + 1]),
      z = Math.floor(f[o + 2]);
    if (x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz) counts[x + nx * (y + ny * z)]++;
  }
  const ratios: number[] = [];
  for (let z = 1; z < nz - 1; z++)
    for (let y = 1; y < ny - 1; y++)
      for (let x = 1; x < nx - 1; x++) {
        const i = x + nx * (y + ny * z);
        if (
          counts[i] &&
          counts[i - 1] &&
          counts[i + 1] &&
          counts[i - nx] &&
          counts[i + nx] &&
          counts[i - nx * ny] &&
          counts[i + nx * ny]
        )
          ratios.push(counts[i] / 8);
      }
  ratios.sort((a, b) => a - b);
  let occupied = 0,
    maxCount = 0,
    packed = 0;
  const piles: { cell: number[]; count: number }[] = [];
  counts.forEach((c, i) => {
    if (c) occupied++;
    maxCount = Math.max(maxCount, c);
    if (c > 16) packed += c;
    if (c > 64) piles.push({ cell: [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny))], count: c });
  });
  piles.sort((a, b) => b.count - a.count);
  piles.length = Math.min(piles.length, 8);
  return {
    occupiedCells: occupied,
    maxCount,
    piles,
    lo: sim.layout.lo,
    hi: sim.layout.hi,
    particlesInCellsOver16: packed / sim.count,
    bulkCells: ratios.length,
    mean: ratios.reduce((sum, r) => sum + r, 0) / ratios.length,
    p05: ratios[Math.floor(ratios.length * 0.05)],
    p95: ratios[Math.floor(ratios.length * 0.95)],
    over150: ratios.filter((r) => r > 1.5).length / ratios.length,
    under50: ratios.filter((r) => r < 0.5).length / ratios.length,
  };
}
/** S4 diagnostic: where the density projection acts on water at rest, by height. */
async function densityField(device: GPUDevice, count: number) {
  const created = await ApicSim3d.create(device, productBaseScene(), measurementTier(count));
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value,
    [nx, ny] = sim.layout.dims,
    rows = [];
  try {
    for (const seconds of [0.1, 2, 10]) {
      await advance(
        device,
        sim,
        Math.round(seconds / sim.quantumSeconds) -
          (rows.length ? Math.round(rows[rows.length - 1].seconds / sim.quantumSeconds) : 0),
      );
      const rhs = await sim.readDensityRhs(),
        byY: Record<number, { expand: number; contract: number; sum: number }> = {};
      rhs.forEach((value, i) => {
        if (!value) return;
        const y = Math.floor(i / nx) % ny,
          row = (byY[y] ??= { expand: 0, contract: 0, sum: 0 });
        if (value < 0) row.expand++;
        else row.contract++;
        row.sum += value;
      });
      rows.push({ seconds, byY });
    }
    return rows;
  } finally {
    sim.dispose();
  }
}
/** S4: repeated kicks for 20 s, then 6 s of rest: lost free-surface level and packing of the particles. */
async function compaction(device: GPUDevice, count: number) {
  const { profile, tier, overrides } = measurementTierInfo(count);
  const scene = productBaseScene(),
    created = await ApicSim3d.create(device, scene, tier);
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value,
    depthM = 0.18,
    quantumSeconds = sim.quantumSeconds,
    perSecond = Math.round(1 / quantumSeconds),
    settleQuanta = 2 * perSecond,
    kickQuanta = perSecond,
    agitatedQuanta = 20 * kickQuanta,
    restQuanta = 6 * perSecond,
    k = Number(new URLSearchParams(location.search).get('kick') ?? 0.9);
  const kicks = [
    [k, 0, 0],
    [0, 0.8 * k, 0.5 * k],
    [-k, 0, 0],
    [0, 0.8 * k, -0.5 * k],
  ];
  try {
    await advance(device, sim, settleQuanta);
    const initialLevel = remotePhiSurface(await sim.readCellPhi(), sim.layout, 0).meanM,
      initial = bulkDensity(sim, (await sim.snapshot()).particles);
    const t0 = performance.now();
    for (let second = 0; second < 20; second++) {
      sim.impulse(
        [second % 2 ? 0.08 : -0.08, 0.1, 0],
        0.09,
        kicks[second % kicks.length] as [number, number, number],
      );
      await advance(device, sim, kickQuanta);
    }
    const agitatedElapsedMs = performance.now() - t0,
      agitatedMsPerQuantum = agitatedElapsedMs / agitatedQuanta,
      agitatedMsPerSimSecond = agitatedElapsedMs / 20,
      agitated = bulkDensity(sim, (await sim.snapshot()).particles);
    await advance(device, sim, restQuanta);
    const state = await sim.snapshot(),
      finalLevel = remotePhiSurface(await sim.readCellPhi(), sim.layout, 0).meanM;
    return {
      profile,
      overrides,
      tier,
      particles: sim.count,
      dxMetres: sim.layout.dxMetres,
      quantumSeconds,
      substepsPerQuantum: tier.substepsPerQuantum,
      agitatedQuanta,
      kickMPerSecond: k,
      initialLevelM: initialLevel,
      finalLevelM: finalLevel,
      levelLossRelative: (initialLevel - finalLevel) / depthM,
      initial,
      agitated,
      final: bulkDensity(sim, state.particles),
      p99SpeedMs: stats(sim, state.particles).p99Speed,
      agitatedMsPerQuantum,
      agitatedMsPerSimSecond,
      nonFinite: [...new Float32Array(state.particles)].filter((value) => !Number.isFinite(value)).length,
    };
  } finally {
    sim.dispose();
  }
}
async function slosh(device: GPUDevice, count: number) {
  const scene = productBaseScene(),
    tier = measurementTier(count),
    created = await ApicSim3d.create(device, scene, tier);
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value,
    length = scene.tank.bounds.max[0] - scene.tank.bounds.min[0];
  const depth = 0.18,
    referencePeriod = sloshPeriod(length, depth, 9.81);
  const samples: {
    seconds: number;
    left: number;
    right: number;
    columns: number[];
    differenceM: number;
    residual: Awaited<ReturnType<ApicSim3d['readDivergenceResidual']>>;
  }[] = [];
  const pcg: Awaited<ReturnType<ApicSim3d['readPcgStatus']>>[] = [];
  try {
    await advance(device, sim, Math.round(2 / sim.quantumSeconds)); // settle before the prescribed 0.5 s tilt; simulated time only
    sim.setGravity([1, -9.81, 0]);
    await advance(device, sim, Math.round(0.5 / sim.quantumSeconds));
    sim.setGravity([0, -9.81, 0]);
    for (let quantum = 1; quantum <= Math.round(6 / sim.quantumSeconds); quantum++) {
      await advance(device, sim, 1);
      const heights = quarterHeights(sim, await sim.readCellPhi()),
        residual = await sim.readDivergenceResidual(
          quantum === 1 || quantum === Math.round(3 / sim.quantumSeconds),
        );
      if (sim.tier.pressureSolver === 'mgpcg') pcg.push(await sim.readPcgStatus());
      // A few float32 ULPs of the compared magnitude: absolute 1e-6 is below one ULP once the pre-projection divergence exceeds 8 cells/s.
      if (
        residual.cpuOracleError !== null &&
        residual.cpuOracleError > 1e-6 * Math.max(1, residual.maxBefore)
      )
        throw new Error(
          `GPU divergence differs from the independent CPU oracle: ${JSON.stringify(residual)} at quantum ${quantum}`,
        );
      samples.push({
        seconds: quantum * sim.quantumSeconds,
        ...heights,
        differenceM: heights.left - heights.right,
        residual,
      });
    }
    const periodSamples = samples.filter((sample) => sample.seconds >= referencePeriod / 2);
    const period = zeroCrossingPeriod(
      periodSamples.map((sample) => sample.seconds),
      periodSamples.map((sample) => sample.differenceM),
    );
    const amplitude = (rows: typeof samples) =>
      (Math.max(...rows.map((row) => row.differenceM)) - Math.min(...rows.map((row) => row.differenceM))) / 2;
    const firstAmplitude = amplitude(samples.filter((row) => row.seconds <= 3)),
      secondAmplitude = amplitude(samples.filter((row) => row.seconds > 3));
    const costRuns = [];
    for (let repeat = 0; repeat < 5; repeat++) {
      const start = performance.now();
      await advance(device, sim, 60);
      costRuns.push((performance.now() - start) / 60);
    }
    const sortedCosts = [...costRuns].sort((a, b) => a - b),
      relatives = samples.flatMap((sample) =>
        sample.residual.relative === null ? [] : [sample.residual.relative],
      );
    return {
      tier,
      particles: sim.count,
      reference: { lengthM: length, depthM: depth, gravityMPerSecond2: 9.81, periodSeconds: referencePeriod },
      periodSeconds: period,
      relativePeriodError: period === null ? null : Math.abs(period / referencePeriod - 1),
      firstAmplitudeM: firstAmplitude,
      secondAmplitudeM: secondAmplitude,
      amplitudeRatio: secondAmplitude / firstAmplitude,
      msPerQuantum: sortedCosts[2],
      costRuns,
      maxDivergence: Math.max(...samples.map((sample) => sample.residual.maxAfter)),
      maxRelativeResidual: relatives.length ? Math.max(...relatives) : null,
      maxCpuOracleError: Math.max(...samples.map((sample) => sample.residual.cpuOracleError ?? 0)),
      pcg: pcg.length
        ? {
            meanIterations: pcg.reduce((sum, row) => sum + row.iterations, 0) / pcg.length,
            maxIterations: Math.max(...pcg.map((row) => row.iterations)),
            convergedShare: pcg.filter((row) => row.converged).length / pcg.length,
          }
        : null,
      samples,
    };
  } finally {
    sim.dispose();
  }
}
async function bodyCost(device: GPUDevice, count: number) {
  type Model = 'faces' | 'surface';
  const models = ['faces', 'surface'] as const,
    sims = new Map<Model, ApicSim3d>();
  const runs: { model: Model; pair: number; startedMs: number; msPerQuantum: number }[] = [];
  try {
    for (const model of models) {
      const created = await ApicSim3d.create(device, productBaseScene(), {
        ...measurementTier(count),
        bodyForceModel: model,
      });
      if (!created.ok) throw new Error(created.detail);
      const sim = created.value;
      sims.set(model, sim);
      for (let i = 0; i < 8; i++) {
        const center = [-0.18 + (i % 4) * 0.12, 0.09, i < 4 ? -0.1 : 0.1] as const;
        const added = sim.addBody({
          centerMetres: center,
          radiusMetres: 0.03,
          densityKgPerM3: 600,
          colourLinear: [0.6, 0.4, 0.2],
        });
        if (!added.ok) throw new Error(added.detail);
        const held = await sim.updateBody(added.value, { grabMetres: center });
        if (!held.ok) throw new Error(held.detail);
      }
    }
    // Both kernels remain resident. Interleaved warm-up and AB/BA pairs control load drift without selecting favourable runs.
    for (let warm = 0; warm < 12; warm++)
      for (const model of models) await advance(device, sims.get(model)!, 10);
    const [a, b] = await Promise.all(models.map((model) => sims.get(model)!.snapshot()));
    const warmStateIdentical = (['particles', 'pressure', 'bodies'] as const).every((key) => {
      const left = new Uint8Array(a[key]),
        right = new Uint8Array(b[key]);
      return left.length === right.length && left.every((value, index) => value === right[index]);
    });
    if (!warmStateIdentical) throw new Error('Held-body cost controls do not have identical warm states');
    for (let pair = 0; pair < 24; pair++)
      for (const model of pair % 2 === 0 ? models : (['surface', 'faces'] as const)) {
        const start = performance.now();
        await advance(device, sims.get(model)!, 30);
        runs.push({ model, pair, startedMs: start, msPerQuantum: (performance.now() - start) / 30 });
      }
    const median = (values: number[]) => {
      const v = [...values].sort((x, y) => x - y);
      return (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2;
    };
    const duration = (model: Model) =>
      median(runs.filter((run) => run.model === model).map((run) => run.msPerQuantum));
    const pairedAddedMs = Array.from(
      { length: 24 },
      (_, pair) =>
        runs.find((run) => run.pair === pair && run.model === 'surface')!.msPerQuantum -
        runs.find((run) => run.pair === pair && run.model === 'faces')!.msPerQuantum,
    );
    return {
      bodies: 8,
      radiusM: 0.03,
      samples: BODY_SURFACE_SAMPLES,
      warmStateIdentical,
      sampling: '24 alternating AB/BA pairs; 30 quanta per leg; 120 warm quanta per resident model',
      facesMs: duration('faces'),
      surfaceMs: duration('surface'),
      addedMs: duration('surface') - duration('faces'),
      pairedMedianAddedMs: median(pairedAddedMs),
      pairedAddedMs,
      runs,
    };
  } finally {
    for (const sim of sims.values()) sim.dispose();
  }
}
/** Interleaved cost of resident solver variants (`variants=sor-scatter,sor-tiled,mg2-tiled`): rotating order, median. */
async function solverCost(device: GPUDevice, count: number, variants: readonly string[]) {
  // name = solver[t<cells>]-transfer
  const parse = (name: string): ApicTier => {
    const [head, ...options] = name.split(/[+ :]/);
    const match = /^(sor|mg(\d)(?:p(\d+))?|pcg(\d))(?:t(\d+))?-(scatter|tiled)$/.exec(head);
    if (!match) throw new Error(`Invalid variant ${name}`);
    const base = measurementTier(count);
    const tier: ApicTier = {
      ...base,
      transfer: match[6] as 'scatter' | 'tiled',
      pressureSolver: match[1] === 'sor' ? 'sor' : match[4] ? 'mgpcg' : 'multigrid',
      multigridCycles: Number(match[2] ?? match[4] ?? 2),
      multigridPostSweeps: match[3] ? Number(match[3]) : 0,
      multigridTailCells: match[5] !== undefined ? Number(match[5]) : base.multigridTailCells,
      fusedCg: options.includes('fused') ? true : options.includes('separate') ? false : base.fusedCg,
    };
    if (options.length > 1 || options.some((option) => !['fused', 'separate'].includes(option)))
      throw new Error(`Invalid options in ${name}`);
    return tier;
  };

  const sims: ApicSim3d[] = [];
  try {
    for (const name of variants) {
      const created = await ApicSim3d.create(device, productBaseScene(), parse(name));
      if (!created.ok) throw new Error(created.detail);
      sims.push(created.value);
      if (!new URLSearchParams(location.search).has('still'))
        created.value.impulse([0.1, 0.1, 0], 0.1, [0.8, 0.5, 0]);
    }
    for (let warm = 0; warm < 6; warm++) for (const sim of sims) await advance(device, sim, 20);
    const runs: number[][] = variants.map(() => []);
    const rounds = Number(new URLSearchParams(location.search).get('rounds') ?? 24);
    for (let round = 0; round < rounds; round++)
      for (let k = 0; k < sims.length; k++) {
        const v = (k + round) % sims.length,
          start = performance.now();
        await advance(device, sims[v], 30);
        await device.queue.onSubmittedWorkDone();
        runs[v].push((performance.now() - start) / 30);
      }
    const median = (values: number[]) => {
      const v = [...values].sort((x, y) => x - y);
      return (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2;
    };
    return {
      particles: sims[0].count,
      sampling: `${rounds} rotating rounds x 30 quanta per variant, 120 warm quanta each, median`,
      variants: variants.map((name, v) => ({
        name,
        medianMsPerQuantum: median(runs[v]),
        minMs: Math.min(...runs[v]),
        maxMs: Math.max(...runs[v]),
      })),
    };
  } finally {
    for (const sim of sims) sim.dispose();
  }
}
/** Where the projection leaves divergence: the 12 worst fluid cells after a sloshing tilt, with depth and neighbour kinds. */
async function hotspots(device: GPUDevice, count: number) {
  const created = await ApicSim3d.create(device, productBaseScene(), measurementTier(count));
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value,
    { dims } = sim.layout;
  try {
    await advance(device, sim, Math.round(2 / sim.quantumSeconds));
    sim.setGravity([1, -9.81, 0]);
    await advance(device, sim, Math.round(0.5 / sim.quantumSeconds));
    sim.setGravity([0, -9.81, 0]);
    await advance(device, sim, Math.round(0.75 / sim.quantumSeconds));
    const { divergence, before, types } = await sim.readCellDivergence();
    const at = (x: number, y: number, z: number) =>
      x < 0 || y < 0 || z < 0 || x >= dims[0] || y >= dims[1] || z >= dims[2]
        ? 2
        : types[x + dims[0] * (y + dims[1] * z)];
    const maxBefore = before.reduce((m, v) => Math.max(m, Math.abs(v)), 0),
      rows = [];
    let fluid = 0,
      airAdjacent = 0,
      airAdjacentAbove = 0;
    for (let i = 0; i < divergence.length; i++)
      if (types[i] === 1) {
        const x = i % dims[0],
          y = Math.floor(i / dims[0]) % dims[1],
          z = Math.floor(i / (dims[0] * dims[1]));
        const nbs = [
          at(x - 1, y, z),
          at(x + 1, y, z),
          at(x, y - 1, z),
          at(x, y + 1, z),
          at(x, y, z - 1),
          at(x, y, z + 1),
        ];
        let depth = 0;
        while (at(x, y + depth + 1, z) === 1) depth++;
        const air = nbs.filter((kind) => kind === 0).length,
          solid = nbs.filter((kind) => kind === 2 || kind === 3).length;
        fluid++;
        if (air) airAdjacent++;
        rows.push({
          x,
          y,
          z,
          relative: Math.abs(divergence[i]) / maxBefore,
          air,
          solid,
          depthToAirCells: at(x, y + depth + 1, z) === 0 ? depth : -1,
        });
      }
    rows.sort((a, b) => b.relative - a.relative);
    const top = rows.slice(0, 200);
    airAdjacentAbove = top.filter((row) => row.air > 0).length;
    return {
      particles: sim.count,
      dims,
      fluidCells: fluid,
      airAdjacentShare: airAdjacent / fluid,
      top200AirAdjacentShare: airAdjacentAbove / top.length,
      top200Depth: top.reduce((s, r) => s + Math.max(0, r.depthToAirCells), 0) / top.length,
      worst: rows.slice(0, 12),
    };
  } finally {
    sim.dispose();
  }
}
/** GPU time per kernel (timestamps, one pass per dispatch), averaged over profiled quanta after a stir. */
/**
 * Unprofiled solver throughput (vulkan-fluid-sim idea: a headless regression bench). One quantum per submit, as the
 * product does; the GPU pipelines them, so the mean over a batch is GPU time per quantum unless encoding is slower.
 * The state digest after the fixed step count tells whether an optimisation left the simulation bit-identical.
 */
async function throughput(device: GPUDevice, count: number) {
  const params = new URLSearchParams(location.search);
  const sceneId = params.get('scene'),
    scene = sceneId ? sceneById(sceneId) : productBaseScene();
  if (!scene) throw new Error(`Unknown scene ${sceneId}`);
  const { profile, tier, overrides } = measurementTierInfo(count);
  const baked = sceneId ? await loadBakedBodies() : null;
  const created = await ApicSim3d.create(device, scene, tier, baked);
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value;
  try {
    sim.impulse([0.1, 0.1, 0], 0.1, [0.8, 0.5, 0]);
    await advance(device, sim, Number(params.get('warm') ?? 120));
    const batches: number[] = [],
      encoding: number[] = [],
      quanta = 60;
    for (let trial = 0; trial < 5; trial++) {
      await device.queue.onSubmittedWorkDone();
      const start = performance.now();
      let encode = 0;
      for (let q = 0; q < quanta; q++) {
        const t = performance.now(),
          encoder = device.createCommandEncoder();
        sim.encodeQuanta(encoder, 1);
        const commands = encoder.finish();
        encode += performance.now() - t;
        device.queue.submit([commands]);
      }
      await device.queue.onSubmittedWorkDone();
      batches.push((performance.now() - start) / quanta);
      encoding.push(encode / quanta);
    }
    const sorted = [...batches].sort((a, b) => a - b);
    const warm = await sim.snapshot();
    const parts = [warm.particles, warm.pressure, warm.bodies];
    const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
    let offset = 0;
    for (const part of parts) {
      bytes.set(new Uint8Array(part), offset);
      offset += part.byteLength;
    }
    return {
      profile,
      overrides,
      tier,
      scene: sceneId ?? 'product-base',
      particles: sim.count,
      dxMetres: sim.layout.dxMetres,
      quantumSeconds: sim.quantumSeconds,
      substepsPerQuantum: tier.substepsPerQuantum,
      dims: sim.layout.dims,
      msPerQuantum: sorted[2],
      msPerSimSecond: sorted[2] / sim.quantumSeconds,
      msPerQuantumMin: sorted[0],
      encodeMsPerQuantum: encoding.reduce((sum, value) => sum + value, 0) / encoding.length,
      stateSha256: await digestBytes(bytes),
    };
  } finally {
    sim.dispose();
  }
}

async function profileKernels(device: GPUDevice, count: number) {
  const params = new URLSearchParams(location.search),
    visual = Number(params.get('visual') ?? 0),
    still = params.has('still');
  // O2: `scene=<id>` profiles an experience's authored scene instead of the product base tank.
  const sceneId = params.get('scene'),
    scene = sceneId ? sceneById(sceneId) : productBaseScene();
  if (!scene) throw new Error(`Unknown scene ${sceneId}`);
  const baked = visual || sceneId ? await loadBakedBodies() : null;
  const created = await ApicSim3d.create(device, scene, measurementTier(count), baked);
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value;
  try {
    if (visual) {
      const added = sim.addBody({
        centerMetres: [0, 0.2, 0],
        radiusMetres: 0.04,
        densityKgPerM3: 600,
        colourLinear: [0.6, 0.4, 0.2],
        visual,
      });
      if (!added.ok) throw new Error(added.detail);
      const held = await sim.updateBody(added.value, { grabMetres: [0, 0.2, 0] });
      if (!held.ok) throw new Error(held.detail);
    }
    if (!still) sim.impulse([0.1, 0.1, 0], 0.1, [0.8, 0.5, 0]);
    await advance(device, sim, Number(params.get('warm') ?? 120));
    // Count the actual unprofiled command stream; timestamp mode deliberately splits every dispatch into a pass.
    const commands = {
      queueSubmits: 1,
      computePasses: 0,
      dispatches: 0,
      indirectDispatches: 0,
      copies: 0,
      clears: 0,
    };
    const encoder = device.createCommandEncoder();
    const counted = new Proxy(encoder, {
      get(target, name) {
        if (name === 'beginComputePass')
          return (...args: Parameters<GPUCommandEncoder['beginComputePass']>) => {
            commands.computePasses++;
            const pass = target.beginComputePass(...args);
            return new Proxy(pass, {
              get(p, key) {
                if (key === 'dispatchWorkgroups' || key === 'dispatchWorkgroupsIndirect')
                  return (...values: number[]) => {
                    commands.dispatches++;
                    if (key === 'dispatchWorkgroupsIndirect') commands.indirectDispatches++;
                    // oxlint-disable-next-line prefer-spread -- the call must keep the proxied GPU object as `this`
                    return (p[key] as (...args: number[]) => void).apply(p, values);
                  };
                const value = Reflect.get(p, key);
                return typeof value === 'function' ? value.bind(p) : value;
              },
            });
          };
        if (name === 'copyBufferToBuffer' || name === 'clearBuffer')
          return (...args: unknown[]) => {
            if (name === 'copyBufferToBuffer') commands.copies++;
            else commands.clears++;
            // oxlint-disable-next-line prefer-spread -- the call must keep the proxied GPU object as `this`
            return (target[name] as (...args: unknown[]) => void).apply(target, args);
          };
        const value = Reflect.get(target, name);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    sim.encodeQuanta(counted, 1);
    device.queue.submit([encoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    const warm = await sim.snapshot(),
      buffers = [warm.particles, warm.pressure, warm.bodies];
    const phi = await sim.readCellPhi(),
      positions = new Float32Array(warm.particles),
      dims = sim.layout.dims;
    const bandCandidates = [2, 3].map((widthCells) => {
      let particles = 0;
      for (let i = 0; i < sim.count; i++) {
        const o = (i * PARTICLE_STRIDE_BYTES) / 4,
          x = Math.floor(positions[o]),
          y = Math.floor(positions[o + 1]),
          z = Math.floor(positions[o + 2]);
        if (phi[x + dims[0] * (y + dims[1] * z)] >= -widthCells) particles++;
      }
      return { widthCells, particles, fraction: particles / sim.count };
    });
    const bytes = new Uint8Array(buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0));
    let offset = 0;
    for (const buffer of buffers) {
      bytes.set(new Uint8Array(buffer), offset);
      offset += buffer.byteLength;
    }
    const warmStateSha256 = await digestBytes(bytes);
    const enabled = sim.enableProfiling();
    if (!enabled.ok) throw new Error(enabled.detail);
    const totals = new Map<string, { ms: number; dispatches: number }>(),
      quanta = 20;
    let wall = 0;
    for (let q = 0; q < quanta; q++) {
      const start = performance.now(),
        encoder = device.createCommandEncoder();
      sim.encodeQuanta(encoder, 1);
      device.queue.submit([encoder.finish()]);
      const rows = await sim.readProfile();
      wall += performance.now() - start;
      for (const row of rows) {
        const group = row.label.startsWith('mg.') ? row.label.replace(/\.\d+(\.\d)?$/, '') : row.label;
        const entry = totals.get(group) ?? { ms: 0, dispatches: 0 };
        entry.ms += row.ms;
        entry.dispatches++;
        totals.set(group, entry);
      }
    }
    const kernels = [...totals]
      .map(([label, value]) => ({
        label,
        msPerQuantum: value.ms / quanta,
        dispatchesPerQuantum: value.dispatches / quanta,
      }))
      .sort((a, b) => b.msPerQuantum - a.msPerQuantum);
    return {
      scene: sceneId ?? 'product-base',
      particles: sim.count,
      dims: sim.layout.dims,
      substepsPerQuantum: sim.tier.substepsPerQuantum,
      visual,
      still,
      commandsPerQuantum: commands,
      bandCandidates,
      narrowBand: await sim.narrowBandStatus(),
      warmStateSha256,
      quanta,
      gpuMsPerQuantum: kernels.reduce((sum, k) => sum + k.msPerQuantum, 0),
      wallMsPerQuantumProfiled: wall / quanta,
      dispatchesPerQuantum: kernels.reduce((sum, k) => sum + k.dispatchesPerQuantum, 0),
      kernels,
    };
  } finally {
    sim.dispose();
  }
}
/** S2: baked shapes floating at several densities; immersed volume of the oriented shape against the density ratio. */
async function shapes(device: GPUDevice, count: number) {
  const baked = await loadBakedBodies();
  if (!baked) throw new Error('Baked shapes unavailable');
  const rows = [],
    params = new URLSearchParams(location.search);
  const rotate = (q: readonly number[], v: readonly number[]) => {
    const [x, y, z, w] = q,
      t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
    return [
      v[0] + w * t[0] + (y * t[2] - z * t[1]),
      v[1] + w * t[1] + (z * t[0] - x * t[2]),
      v[2] + w * t[2] + (x * t[1] - y * t[0]),
    ];
  };
  const cells = baked.n ** 3,
    step = (2 * baked.extent) / baked.n;
  const half = (h: number) => {
    const sign = h >> 15 ? -1 : 1,
      e = (h >> 10) & 31,
      m = h & 1023;
    return sign * (e ? 2 ** (e - 15) * (1 + m / 1024) : (2 ** -14 * m) / 1024);
  };
  for (const [visual, name, radius] of [
    [1, 'duck', 0.04],
    [2, 'cube', 0.03],
    [3, 'pebble', 0.03],
    [4, 'cylinder', 0.03],
  ] as const) {
    if (visual > baked.count) continue;
    if (params.has('shapeNames') && !params.get('shapeNames')!.split(',').includes(name)) continue;
    for (const density of (params.get('densities') ?? '300,600,900,2700').split(',').map(Number)) {
      const created = await ApicSim3d.create(device, productBaseScene(), measurementTier(count), baked);
      if (!created.ok) throw new Error(created.detail);
      const sim = created.value;
      try {
        const added = sim.addBody({
          centerMetres: [0, 0.26, 0],
          radiusMetres: radius,
          densityKgPerM3: density,
          colourLinear: [0.6, 0.4, 0.2],
          visual,
        });
        if (!added.ok) throw new Error(added.detail);
        const seconds = Number(params.get('seconds') ?? 8);
        const late: {
          centerMetres: readonly number[];
          orientation: readonly number[];
          angularRadPerSecond: number;
        }[] = [];
        await advance(device, sim, Math.round((seconds - 1) / sim.quantumSeconds));
        for (let step = 0; step < 10; step++) {
          await advance(device, sim, Math.round(0.1 / sim.quantumSeconds));
          const [body] = await sim.readBodies(),
            [pose] = await sim.readPoses();
          late.push({
            centerMetres: body.centerMetres,
            orientation: pose.orientation,
            angularRadPerSecond: Math.hypot(...pose.angularRadPerSecond),
          });
        }
        const [body] = await sim.readBodies(),
          [pose] = await sim.readPoses();
        const surface = remotePhiSurface(await sim.readCellPhi(), sim.layout, radius * 1.5).meanM;
        let inside = 0,
          below = 0;
        for (let i = 0; i < cells; i++) {
          if (half(baked.distances[(visual - 1) * cells + i]) >= 0) continue;
          const q = [i % baked.n, Math.floor(i / baked.n) % baked.n, Math.floor(i / baked.n ** 2)].map(
            (c) => -baked.extent + (c + 0.5) * step,
          );
          const offset = SHAPE_MASS_OFFSET[visual]; // body position is the ballasted centre of mass
          const y =
            body.centerMetres[1] +
            rotate(
              pose.orientation,
              q.map((value, axis) => value - offset[axis]),
            )[1] *
              radius;
          inside++;
          if (y < surface) below++;
        }
        const q = pose.orientation,
          normal = rotate([-q[0], -q[1], -q[2], q[3]], [0, 1, 0]);
        const height =
          (surface - body.centerMetres[1]) / radius +
          normal.reduce((sum, value, a) => sum + value * SHAPE_MASS_OFFSET[visual][a], 0);
        const expected = Math.min(1, density / 998.2),
          fraction = immersedMeshFraction(shapeSurfaceTriangles(baked, visual - 1), normal, height);
        rows.push({
          shape: name,
          density,
          radiusM: radius,
          immersedFraction: fraction,
          expectedFraction: expected,
          voxelImmersedFraction: below / inside,
          voxelRelativeError: density < 998.2 ? Math.abs(below / inside - expected) / expected : null,
          surfaceM: surface,
          surfaceReference: 'remote phi zero; exact plane clip of the triangulated baked SDF',
          tractionSamples: SHAPE_TRACTION_SAMPLES,
          relativeError: density < 998.2 ? Math.abs(fraction - expected) / expected : null,
          onFloor: body.centerMetres[1] < radius * 1.4,
          speedMs: Math.hypot(...body.velocityMPerSecond),
          angularRadPerSecond: Math.hypot(...pose.angularRadPerSecond),
          upright: rotate(pose.orientation, [0, 1, 0])[1],
          finite: [...body.centerMetres, ...pose.orientation].every(Number.isFinite),
          centerMetres: body.centerMetres,
          orientation: pose.orientation,
          late,
          lateCenterRangeMetres: Math.hypot(
            ...[0, 1, 2].map(
              (a) =>
                Math.max(...late.map((s) => s.centerMetres[a])) -
                Math.min(...late.map((s) => s.centerMetres[a])),
            ),
          ),
          lateHeightRangeMetres:
            Math.max(...late.map((s) => s.centerMetres[1])) - Math.min(...late.map((s) => s.centerMetres[1])),
          lateOrientationRangeRadians: Math.max(
            ...late.map(
              (s) =>
                2 *
                Math.acos(
                  Math.min(1, Math.abs(s.orientation.reduce((sum, value, a) => sum + value * q[a], 0))),
                ),
            ),
          ),
          lateAngularMax: Math.max(...late.map((s) => s.angularRadPerSecond)),
        });
      } finally {
        sim.dispose();
      }
    }
  }
  return rows;
}
async function determinism(device: GPUDevice, withBodies = false, tiers?: readonly [ApicTier, ApicTier]) {
  const run = async (tier: ApicTier) => {
    const created = await ApicSim3d.create(device, productBaseScene(), tier);
    if (!created.ok) throw new Error(created.detail);
    const sim = created.value;
    try {
      if (withBodies)
        for (const [x, density] of [
          [-0.08, 300],
          [0.08, 2700],
        ]) {
          const added = sim.addBody({
            centerMetres: [x, 0.12, 0],
            radiusMetres: 0.03,
            densityKgPerM3: density,
            colourLinear: [0.6, 0.4, 0.2],
          });
          if (!added.ok) throw new Error(added.detail);
        }
      sim.impulse([0.1, 0.1, 0], 0.1, [0.8, 0.5, 0]);
      await advance(device, sim, 600);
      const state = await sim.snapshot();
      const buffers = withBodies ? [state.particles, state.pressure, state.bodies] : [state.particles];
      const joined = new Uint8Array(buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0));
      let offset = 0;
      for (const buffer of buffers) {
        joined.set(new Uint8Array(buffer), offset);
        offset += buffer.byteLength;
      }
      return joined;
    } finally {
      sim.dispose();
    }
  };
  const [a, b] = tiers
    ? [await run(tiers[0]), await run(tiers[1])]
    : [await run(measurementTier(16384)), await run(measurementTier(16384))];
  let differing = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) differing++;
  return {
    bytes: a.length,
    differingBytes: differing,
    identical: differing === 0,
    sha256: [await digestBytes(a), await digestBytes(b)],
  };
}

/** Authored upload versus live replacement, then clearing and replacing while both solvers are running. */
async function liveFields(device: GPUDevice, count: number) {
  const scene = planetScene as unknown as SceneDoc4,
    sims: ApicSim3d[] = [],
    phases = [];
  try {
    for (const gravityFields of [scene.gravityFields, []]) {
      const created = await ApicSim3d.create(device, { ...scene, gravityFields }, measurementTier(count));
      if (!created.ok) throw new Error(created.detail);
      sims.push(created.value);
    }
    const replaced = sims[1].setFields(scene.gravityFields);
    if (!replaced.ok) throw new Error(replaced.detail);
    for (const [phase, fields] of [
      ['create-vs-set', scene.gravityFields],
      ['cleared', []],
      ['repulsor', scene.gravityFields.map((f) => ({ ...f, kind: 'repulsor' as const }))],
    ] as const) {
      if (phase !== 'create-vs-set')
        for (const sim of sims) {
          const changed = sim.setFields(fields);
          if (!changed.ok) throw new Error(changed.detail);
        }
      const hashes: string[][] = [];
      for (const sim of sims) {
        await advance(device, sim, 120);
        const state = await sim.snapshot();
        hashes.push(
          await Promise.all(
            [state.particles, state.pressure, state.bodies].map((b) => digestBytes(new Uint8Array(b))),
          ),
        );
      }
      phases.push({ phase, hashes, identical: hashes[0].every((hash, i) => hash === hashes[1][i]) });
    }
    return { phases, identical: phases.every((p) => p.identical) };
  } finally {
    sims.forEach((sim) => sim.dispose());
  }
}

/** S6: authored planet, fixed 10 simulated seconds, including radial flotation and geometric volume. */
async function planet(device: GPUDevice, count: number) {
  const scene = planetScene as unknown as SceneDoc4,
    tier = measurementTier(count);
  const created = await ApicSim3d.create(device, scene, tier);
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value,
    center = scene.gravityFields[0].centerMetres,
    samples = [];
  const seededVolumeM3 = (sim.count * sim.layout.dxMetres ** 3) / 8;
  try {
    for (let seconds = 0; seconds <= 10; seconds++) {
      if (seconds) await advance(device, sim, Math.round(1 / sim.quantumSeconds));
      const state = await sim.snapshot(),
        phi = await sim.readCellPhi(),
        bodies = await sim.readBodies();
      const surface = seconds ? planetSurface(phi, sim.layout, center, bodies) : null;
      const ball = bodies[0],
        distance = ball ? Math.hypot(...ball.centerMetres.map((v, a) => v - center[a])) : null;
      const values = enduranceStats(sim, state, scene.fluidMaterials[0].densityKgPerM3);
      const sample = {
        seconds,
        ...values,
        surface,
        phiVolumeM3: seconds ? phiVolume(phi, sim.layout) : null,
        nonFinitePhi: phi.reduce((n, v) => n + (Number.isFinite(v) ? 0 : 1), 0),
        ball:
          ball && distance !== null
            ? {
                centerMetres: ball.centerMetres,
                distanceFromAttractorM: distance,
                speedMPerSecond: Math.hypot(...ball.velocityMPerSecond),
                surfaceOffsetM: surface ? distance - surface.meanRadiusM : null,
                immersedFraction: surface
                  ? immersedPlanetBallFraction(surface.meanRadiusM, ball.radiusMetres, distance)
                  : null,
                expectedImmersedFraction: ball.densityKgPerM3 / scene.fluidMaterials[0].densityKgPerM3,
                intersectsSurface: surface
                  ? Math.abs(distance - surface.meanRadiusM) <= ball.radiusMetres
                  : false,
              }
            : null,
      };
      samples.push(sample);
      log(JSON.stringify(sample));
    }
    const settled = samples.filter((s) => s.seconds >= 6),
      volumes = settled.map((s) => s.phiVolumeM3!);
    return {
      tier,
      particles: sim.count,
      dxMetres: sim.layout.dxMetres,
      centerMetres: center,
      seededVolumeM3,
      equivalentVolumeRadiusM: Math.cbrt((3 * seededVolumeM3) / (4 * Math.PI)),
      protocol: {
        seconds: 10,
        sampleEverySeconds: 1,
        surface: '512 equal-solid-angle rays, outermost trilinear phi=0; ball wake excluded',
        volume:
          'cell-centred linear Heaviside over phi, body cavity included; mass from fixed particle count',
      },
      settledVolumeDriftRelative: (Math.max(...volumes) - Math.min(...volumes)) / volumes[0],
      nonFiniteValues: samples.reduce((n, s) => n + s.nonFiniteValues + s.nonFinitePhi, 0),
      samples,
    };
  } finally {
    sim.dispose();
  }
}
/** P4: frame batching, live replacement, one-quantum stop, fields combination, bodies and snapshot resume. */
async function liveMotion(device: GPUDevice, count: number) {
  const base = productBaseScene(),
    fields = (planetScene as unknown as SceneDoc4).gravityFields.map((f) => ({
      ...f,
      maxAccelerationMPerSecond2: 0.3,
    }));
  const scene: SceneDoc4 = {
    ...base,
    gravityFields: fields,
    tankMotion: {
      shake: { axis: 'y', amplitudeMetres: 0.004, frequencyHz: 7.3 },
      rotationRadiansPerSecond: 2,
    },
  };
  const sims: ApicSim3d[] = [],
    phases = [];
  try {
    for (let i = 0; i < 2; i++) {
      const created = await ApicSim3d.create(device, scene, measurementTier(count));
      if (!created.ok) throw new Error(created.detail);
      sims.push(created.value);
      const added = created.value.addBody({
        centerMetres: [0.04, 0.3, 0.02],
        radiusMetres: 0.03,
        densityKgPerM3: 510,
        colourLinear: [0.5, 0.3, 0.1],
      });
      if (!added.ok) throw new Error(added.detail);
    }
    for (const [phase, quanta] of [
      ['moving-fields', 600],
      ['changed-and-stopped', 7],
      ['no-motion', 120],
      ['restored', 120],
    ] as const) {
      if (phase === 'changed-and-stopped')
        for (const sim of sims) {
          sim.setRotation(-3);
          sim.setShake(null);
        }
      if (phase === 'no-motion')
        for (const sim of sims) {
          sim.setRotation(0);
          sim.setFields([]);
        }
      if (phase === 'restored') {
        for (const sim of sims) {
          sim.setShake({ axis: 'x', amplitudeMetres: 0.008, frequencyHz: 2.7 });
          sim.setRotation(6);
        }
        sims[1].setShake({ axis: 'y', amplitudeMetres: 0.001, frequencyHz: 20 });
        sims[1].setRotation(-1);
        sims[1].restore(await sims[0].snapshot());
      }
      const hashes: string[][] = [],
        poses = [],
        finite = [];
      for (let i = 0; i < 2; i++) {
        if (i === 0) await advance(device, sims[i], quanta);
        else for (let q = 0; q < quanta; q++) await advance(device, sims[i], 1);
        const state = await sims[i].snapshot();
        hashes.push(
          await Promise.all(
            [state.particles, state.pressure, state.bodies].map((b) => digestBytes(new Uint8Array(b))),
          ),
        );
        poses.push(sims[i].tankMotion());
        finite.push(enduranceStats(sims[i], state, base.fluidMaterials[0].densityKgPerM3).nonFiniteValues);
      }
      phases.push({
        phase,
        hashes,
        poses,
        nonFiniteValues: finite,
        identical:
          hashes[0].every((hash, j) => hash === hashes[1][j]) &&
          JSON.stringify(poses[0]) === JSON.stringify(poses[1]),
      });
    }
    return { phases, identical: phases.every((p) => p.identical && p.nonFiniteValues.every((n) => n === 0)) };
  } finally {
    sims.forEach((sim) => sim.dispose());
  }
}

async function bucket(device: GPUDevice, count: number) {
  const params = new URLSearchParams(location.search),
    omegas = (params.get('omegas') ?? '2,4,6').split(',').map(Number);
  const seconds = Number(params.get('seconds') ?? 30),
    results = [];
  for (const omega of omegas) {
    const initialOmega = params.has('from') ? Number(params.get('from')) : omega;
    const scene = {
      ...bucketScene,
      tankMotion: { shake: null, rotationRadiansPerSecond: initialOmega },
    } as unknown as SceneDoc4;
    const created = await ApicSim3d.create(device, scene, measurementTier(count));
    if (!created.ok) throw new Error(created.detail);
    const sim = created.value,
      samples = [];
    try {
      if (params.has('from')) {
        await advance(device, sim, Math.round(20 / sim.quantumSeconds));
        const changed = sim.setRotation(omega);
        if (!changed.ok) throw new Error(changed.detail);
      }
      for (let time = 2; time <= seconds; time += 2) {
        await advance(device, sim, Math.round(2 / sim.quantumSeconds));
        const state = await sim.snapshot(),
          phi = await sim.readCellPhi();
        samples.push({
          seconds: time,
          ...bucketProfile(motionSurface(phi, sim.layout), omega, [0, 0, 0]),
          phiVolumeM3: phiVolume(phi, sim.layout),
          ...enduranceStats(sim, state, scene.fluidMaterials[0].densityKgPerM3),
        });
      }
      const final = samples.at(-1)!;
      const result = {
        omega,
        initialOmega,
        dxMetres: sim.layout.dxMetres,
        particles: sim.count,
        seededVolumeM3: (sim.count * sim.layout.dxMetres ** 3) / 8,
        final,
        samples,
        passed:
          final.slopeRelativeError <= 0.05 &&
          final.radialMaxRelativeError <= 0.05 &&
          samples.every((s) => s.nonFiniteValues === 0),
      };
      results.push(result);
      log(JSON.stringify(result));
    } finally {
      sim.dispose();
    }
  }
  return {
    protocol: {
      seconds,
      initial: 'solid rotation, zero relative velocity; initially flat surface',
      surface: 'linear phi=0, two-cell wall exclusion',
      criterion:
        'relative slope error and MAX error of the ten radial annular means / reference height span <= 5%; free volume intercept; raw column RMS retained',
    },
    results,
    passed: results.every((r) => r.passed),
  };
}

async function faraday(device: GPUDevice, count: number) {
  const params = new URLSearchParams(location.search),
    frequencyHz = Number(params.get('frequency') ?? 4.2);
  const amplitudes = (params.get('amplitudes') ?? '0.001,0.004').split(',').map(Number),
    seconds = Number(params.get('seconds') ?? 24),
    runs = [];
  for (const amplitudeMetres of amplitudes) {
    const scene = {
      ...faradayScene,
      tankMotion: { shake: null, rotationRadiansPerSecond: 0 },
    } as unknown as SceneDoc4;
    const created = await ApicSim3d.create(device, scene, measurementTier(count));
    if (!created.ok) throw new Error(created.detail);
    const sim = created.value,
      modes: number[][] = [],
      envelopes = [],
      b = scene.tank.bounds;
    try {
      await advance(device, sim, Math.round(2 / sim.quantumSeconds));
      // Identical small, local vertical perturbation in both trials. Not renewed during forcing.
      sim.impulse([-0.11, 0.045, 0.03], 0.05, [0, Number(params.get('seed') ?? 0.003), 0]);
      sim.setShake({ axis: 'y', amplitudeMetres, frequencyHz });
      const startTick = sim.completedTicks;
      for (let frame = 1; frame <= seconds * 60; frame++) {
        const tick = Math.round(frame / 60 / sim.quantumSeconds);
        await advance(device, sim, startTick + tick - sim.completedTicks);
        const phi = await sim.readCellPhi(),
          columns = motionSurface(phi, sim.layout);
        const row = surfaceModes(columns, b.max[0] - b.min[0], b.max[2] - b.min[2], b.min[0], b.min[2]);
        modes.push(row); // signed heights at 60 Hz; spectrum discards the first two seconds below
        if ((frame - 1) % 60 === 0) {
          const mean = columns.reduce((s, p) => s + p.height, 0) / columns.length;
          envelopes.push({
            seconds: tick * sim.quantumSeconds,
            spatialRmsM: Math.sqrt(columns.reduce((s, p) => s + (p.height - mean) ** 2, 0) / columns.length),
            phiVolumeM3: phiVolume(phi, sim.layout),
          });
        }
      }
      const windowRms = (from: number, to: number) => {
        const rows = modes.slice(Math.round(from * 60), Math.round(to * 60));
        const mean = rows[0].map((_, j) => rows.reduce((s, r) => s + r[j], 0) / rows.length);
        return Math.sqrt(
          rows.reduce((s, r) => s + r.reduce((sum, v, j) => sum + (v - mean[j]) ** 2, 0), 0) /
            (rows.length * mean.length),
        );
      };
      // Measure onset after the C2 ramp, before an unstable wave can reach nonlinear saturation.
      const startRmsM = windowRms(0.5, 1.5),
        endRmsM = windowRms(seconds - 4, seconds),
        spectrum = heightSpectrum(modes.slice(120), 60, frequencyHz * 1.5);
      const state = await sim.snapshot();
      runs.push({
        amplitudeMetres,
        accelerationOverG: (amplitudeMetres * (2 * Math.PI * frequencyHz) ** 2) / 9.81,
        dxMetres: sim.layout.dxMetres,
        ...spectrum,
        startRmsM,
        endRmsM,
        growth: endRmsM / startRmsM,
        subharmonicRelativeError: Math.abs(spectrum.dominantHz / (frequencyHz / 2) - 1),
        envelopes,
        seededVolumeM3: (sim.count * sim.layout.dxMetres ** 3) / 8,
        finalPhiVolumeM3: phiVolume(await sim.readCellPhi(), sim.layout),
        ...enduranceStats(sim, state, scene.fluidMaterials[0].densityKgPerM3),
      });
      log(JSON.stringify(runs.at(-1)));
    } finally {
      sim.dispose();
    }
  }
  const low = runs[0],
    high = runs.at(-1)!;
  return {
    frequencyHz,
    protocol: {
      seconds,
      sampleHz: 60,
      spectrum:
        'sum of Hann-windowed signed cosine modal height powers, modes 0..8 × 0..6, mean mode excluded',
      criterion:
        'RMS onset 0.5..1.5s vs final 4s: low growth <= 1.2; high growth >= 2; high final RMS >= 3 × low; dominant peak at f/2 ± 5%',
    },
    runs,
    passed:
      low.growth <= 1.2 &&
      high.growth >= 2 &&
      high.endRmsM >= 3 * low.endRmsM &&
      high.subharmonicRelativeError <= 0.05 &&
      runs.every((r) => r.nonFiniteValues === 0),
  };
}

async function main() {
  const params = new URLSearchParams(location.search);
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('WebGPU adapter unavailable');
  const rawProfile = params.get('profile');
  const selectedTier = chooseTier(adapter.info, adapter.limits, rawProfile ?? params.get('tier'));
  const counts = (params.get('counts') ?? String(TIERS[selectedTier].targetParticles)).split(',').map(Number),
    restSeconds = Number(params.get('rest') ?? 10);
  const tierInfo = measurementTierInfo(counts[0]);
  log(
    JSON.stringify({
      selectedTier,
      profile: tierInfo.profile,
      overrides: tierInfo.overrides,
      counts,
      adapterFallback: adapter.info.isFallbackAdapter,
      maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
    }),
  );
  const profile =
    ['profile', 'material-cost', 'rewind-cost'].includes(params.get('scenario') ?? '') &&
    adapter.features.has('timestamp-query');
  // O2: `sorted=0` keeps the WebGPU default of eight storage buffers, hence g2p in particle order (equivalence checks).
  const limits = params.get('sorted') === '0' ? {} : liquidDeviceLimits(adapter);
  const device = await adapter.requestDevice({
    ...(profile ? { requiredFeatures: ['timestamp-query'] as GPUFeatureName[] } : {}),
    requiredLimits: limits,
  });
  const errors: string[] = [];
  device.addEventListener('uncapturederror', (event) =>
    errors.push((event as GPUUncapturedErrorEvent).error.message),
  );
  const radii = (params.get('radii') ?? '0.03').split(',').map(Number);
  if (radii.some((radius) => !Number.isFinite(radius) || radius <= 0)) throw new Error('Invalid radius');
  const rho = productBaseScene().fluidMaterials[0].densityKgPerM3;
  const densities = (params.get('densities') ?? '300,600,900,neutral,2700')
    .split(',')
    .map((value) => (value === 'neutral' ? rho : Number(value)));
  if (densities.some((density) => !Number.isFinite(density) || density <= 0))
    throw new Error('Invalid density');
  const protocol = {
    decisionDate: '2026-10-17',
    surfaceReference: 'phi-zero-linear',
    neutralDensityKgPerM3: rho,
  };
  const forceModel = measurementTier(counts[0]).bodyForceModel,
    surfaceSamples = BODY_SURFACE_SAMPLES;
  if (['plage', 'plage-breaking'].includes(params.get('scenario') ?? '')) {
    const result = await plageCheck(
      device,
      measurementTier(counts[0]),
      params.get('scenario') === 'plage-breaking',
    );
    return { status: errors.length || !result.passed ? 'fail' : 'done', plage: result, errors };
  }
  if (['fixed-obstacles', 'fixed-equivalence', 'fixed-cost'].includes(params.get('scenario') ?? '')) {
    const check =
      params.get('scenario') === 'fixed-cost'
        ? fixedObstacleCost
        : params.get('scenario') === 'fixed-equivalence'
          ? fixedObstacleEquivalence
          : fixedObstacleCheck;
    const result = await check(device, measurementTier(counts[0]));
    return { status: errors.length || !result.passed ? 'fail' : 'done', fixedObstacles: result, errors };
  }
  if (
    ['rupture-barrage', 'courant-densite', 'feuilles-the', 'marees'].includes(params.get('scenario') ?? '')
  ) {
    const scenario = params.get('scenario')!,
      checks = {
        'rupture-barrage': damBreakCheck,
        'courant-densite': densityCurrentCheck,
        'feuilles-the': teaLeavesCheck,
        marees: tidesCheck,
      };
    const result = await checks[scenario as keyof typeof checks](device, measurementTier(counts[0]));
    return { status: errors.length || !result.passed ? 'fail' : 'done', [scenario]: result, errors };
  }
  if (params.get('scenario') === 'lobovsky') {
    const result = await lobovskyCheck(device, measurementTier(counts[0]));
    return { status: errors.length || !result.passed ? 'fail' : 'done', lobovsky: result, errors };
  }
  if (params.get('scenario') === 'holes')
    return { status: errors.length ? 'fail' : 'done', holes: await holes(device, counts[0]), errors };
  if (params.get('scenario') === 'vortex') {
    const result = await vortex(device, counts[0]);
    return { status: errors.length || result.nonFiniteValues ? 'fail' : 'done', vortex: result, errors };
  }
  if (params.get('scenario') === 'objectives-runtime') {
    const result = await objectivesRuntimeCheck(measurementTier(counts[0]));
    return {
      status: errors.length || !result.passed ? 'fail' : 'done',
      'objectives-runtime': result,
      errors,
    };
  }
  if (params.get('scenario') === 'objectives') {
    const result = await objectivesCheck(device, measurementTier(counts[0]));
    return { status: errors.length || !result.passed ? 'fail' : 'done', objectives: result, errors };
  }
  if (params.get('scenario') === 'scene-format') {
    const result = await sceneFormatCheck(device, measurementTier(counts[0]));
    return { status: errors.length || !result.passed ? 'fail' : 'done', 'scene-format': result, errors };
  }
  if (
    [
      'resonance-bac',
      'fontaines-croisees',
      'satellite',
      'vague-solitaire',
      'solitary',
      'pulse-rewind',
    ].includes(params.get('scenario') ?? '')
  ) {
    const scenario = params.get('scenario')!,
      checks = {
        'resonance-bac': resonanceCheck,
        'fontaines-croisees': crossedFountainsCheck,
        satellite: satelliteCheck,
        'vague-solitaire': solitaryWaveCheck,
        solitary: solitaryWaveCheck,
        'pulse-rewind': pulseRewindCheck,
      };
    const result = await checks[scenario as keyof typeof checks](device, measurementTier(counts[0]));
    return { status: errors.length || !result.passed ? 'fail' : 'done', [scenario]: result, errors };
  }
  if (
    ['wavemaker', 'jets', 'moving-field', 'forces-rewind', 'forces-equivalence', 'wall-slip'].includes(
      params.get('scenario') ?? '',
    )
  ) {
    const scenario = params.get('scenario')!,
      checks = {
        wavemaker: waveMakerCheck,
        jets: jetsCheck,
        'moving-field': movingFieldCheck,
        'forces-rewind': forcesRewindCheck,
        'forces-equivalence': forcesEquivalenceCheck,
        'wall-slip': wallSlipCheck,
      };
    const result = await checks[scenario as keyof typeof checks](device, measurementTier(counts[0]));
    return { status: errors.length || !result.passed ? 'fail' : 'done', [scenario]: result, errors };
  }
  if (params.get('scenario') === 'bowl') {
    const result = await bowlCheck(device, measurementTier(counts[0]));
    return { status: errors.length || !result.passed ? 'fail' : 'done', bowl: result, errors };
  }
  if (params.get('scenario') === 'pump') {
    const result = await pumpCheck(device, measurementTier(counts[0]));
    return { status: errors.length || !result.passed ? 'fail' : 'done', pump: result, errors };
  }
  if (
    ['rewind', 'drop', 'fountain', 'rewind-cost', 'calm-rewind', 'tuning-rewind'].includes(
      params.get('scenario') ?? '',
    )
  ) {
    const scenario = params.get('scenario')!,
      checks = {
        rewind: rewindCheck,
        'calm-rewind': calmRewindCheck,
        'tuning-rewind': tuningRewindCheck,
        drop: dropCheck,
        fountain: fountainCheck,
        'rewind-cost': rewindCostCheck,
      };
    const result = await checks[scenario as keyof typeof checks](device, measurementTier(counts[0]));
    return { status: errors.length || !result.passed ? 'fail' : 'done', [scenario]: result, errors };
  }
  if (['eureka', 'honey', 'vinaigrette', 'pour', 'material-cost'].includes(params.get('scenario') ?? '')) {
    const scenario = params.get('scenario')!;
    const checks = {
      eureka: eurekaCheck,
      honey: honeyCheck,
      vinaigrette: vinaigretteCheck,
      pour: pourCheck,
      'material-cost': materialCostCheck,
    };
    const check = checks[scenario as keyof typeof checks];
    const result = await check(device, measurementTier(counts[0]));
    return { status: errors.length || !result.passed ? 'fail' : 'done', [scenario]: result, errors };
  }
  if (params.get('scenario') === 'dye' || params.get('scenario') === 'rayleigh') {
    const scenario = params.get('scenario')!,
      result =
        scenario === 'dye'
          ? await dyeCheck(device, measurementTier(counts[0]))
          : await rayleighCheck(device, measurementTier(counts[0]));
    return { status: errors.length || !result.passed ? 'fail' : 'done', [scenario]: result, errors };
  }
  if (params.get('scenario') === 'motion-live') {
    const result = await liveMotion(device, counts[0]);
    return { status: errors.length || !result.identical ? 'fail' : 'done', liveMotion: result, errors };
  }
  if (params.get('scenario') === 'faraday' || params.get('scenario') === 'bucket') {
    const scenario = params.get('scenario')!,
      result = scenario === 'faraday' ? await faraday(device, counts[0]) : await bucket(device, counts[0]);
    return { status: errors.length || !result.passed ? 'fail' : 'done', [scenario]: result, errors };
  }
  if (params.get('scenario') === 'fields-live') {
    const result = await liveFields(device, counts[0]);
    return { status: errors.length || !result.identical ? 'fail' : 'done', liveFields: result, errors };
  }
  if (params.get('scenario') === 'planet') {
    const result = await planet(device, counts[0]);
    return { status: errors.length || result.nonFiniteValues ? 'fail' : 'done', planet: result, errors };
  }
  if (params.get('scenario') === 'dam' || params.get('scenario') === 'longrun') {
    const scenario = params.get('scenario')!,
      result = scenario === 'dam' ? await dam(device, counts[0]) : await longrun(device, counts[0]);
    return {
      status: errors.length ? 'fail' : 'done',
      adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
      selectedTier,
      protocol,
      [scenario]: result,
      errors,
    };
  }
  if (params.get('scenario') === 'flatness') {
    const rows = [];
    for (const count of counts) rows.push(await flatness(device, count));
    return { status: errors.length ? 'fail' : 'done', flatness: rows, errors };
  }
  if (params.get('scenario') === 'decay') {
    const rows = [];
    for (const count of counts) rows.push(await decay(device, count));
    return {
      status: errors.length ? 'fail' : 'done',
      adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
      profile: tierInfo.profile,
      overrides: tierInfo.overrides,
      decay: rows,
      errors,
    };
  }
  if (params.get('scenario') === 'energy') {
    const rows = [];
    for (const count of counts) rows.push(await energy(device, count));
    const failed = errors.length || rows.some((row) => row.passed === false);
    return { status: failed ? 'fail' : 'done', energy: rows, errors };
  }
  if (params.get('scenario') === 'crowd') {
    const row = await crowd(device, counts[0]);
    return { status: errors.length || !row.passed ? 'fail' : 'done', crowd: row, errors };
  }
  if (params.get('scenario') === 'throughput') {
    const rows = [];
    for (const count of counts) rows.push(await throughput(device, count));
    return {
      status: errors.length ? 'fail' : 'done',
      adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
      profile: tierInfo.profile,
      overrides: tierInfo.overrides,
      throughput: rows,
      errors,
    };
  }
  if (params.get('scenario') === 'profile') {
    const profiles = [];
    for (const count of counts) profiles.push(await profileKernels(device, count));
    return { status: errors.length ? 'fail' : 'done', profiles, errors };
  }
  if (params.get('scenario') === 'shapes') {
    const rows = await shapes(device, counts[0]);
    const passed = rows.every(
      (row) =>
        row.finite &&
        (row.relativeError === null || row.relativeError <= 0.05) &&
        (row.shape !== 'cube' || row.density !== 900 || row.angularRadPerSecond < 0.5),
    );
    return { status: errors.length || !passed ? 'fail' : 'done', shapes: rows, passed, errors };
  }
  if (params.get('scenario') === 'stack') {
    const result = await shapeStack(device, measurementTier(counts[0]));
    return { status: errors.length || !result.passed ? 'fail' : 'done', stack: result, errors };
  }
  if (params.get('scenario') === 'hotspots') {
    return { status: errors.length ? 'fail' : 'done', hotspots: await hotspots(device, counts[0]), errors };
  }
  if (params.get('scenario') === 'solver-cost') {
    const variants = (params.get('variants') ?? 'sor-scatter,sor-tiled,mg2-tiled').split(','),
      costs = [];
    for (const count of counts) costs.push(await solverCost(device, count, variants));
    return {
      status: errors.length ? 'fail' : 'done',
      adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
      costs,
      errors,
    };
  }
  if (['p2g-equivalence', 'fusion-equivalence'].includes(params.get('scenario') ?? '')) {
    // P1 acceptance: block-tiled and scatter P2G produce the same bytes after 600 quanta with an impulse and two bodies.
    const results = [];
    for (const count of counts) {
      const base = measurementTier(count);
      const variants: [ApicTier, ApicTier] =
        params.get('scenario') === 'fusion-equivalence'
          ? [
              { ...base, fusedCg: false },
              { ...base, fusedCg: true },
            ]
          : [
              { ...base, transfer: 'scatter' },
              { ...base, transfer: 'tiled' },
            ];
      results.push({ count, ...(await determinism(device, true, variants)) });
    }
    return {
      status: errors.length || results.some((result) => !result.identical) ? 'fail' : 'done',
      adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
      equivalence: results,
      errors,
    };
  }
  if (params.get('scenario') === 'density-field') {
    return {
      status: errors.length ? 'fail' : 'done',
      densityField: await densityField(device, counts[0]),
      errors,
    };
  }
  if (params.get('scenario') === 'compaction') {
    return {
      status: errors.length ? 'fail' : 'done',
      adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
      profile: tierInfo.profile,
      overrides: tierInfo.overrides,
      compaction: await compaction(device, counts[0]),
      errors,
    };
  }
  if (params.get('scenario') === 'slosh') {
    const result = await slosh(device, counts[0]);
    return {
      status: errors.length ? 'fail' : 'done',
      adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
      protocol,
      slosh: result,
      errors,
    };
  }
  if (params.get('scenario') === 'body-cost') {
    const cost = await bodyCost(device, counts[0]);
    return { status: errors.length ? 'fail' : 'done', protocol, cost, errors };
  }
  if (params.get('scenario') === 'force-probe') {
    const probes = [];
    for (const radius of radii) probes.push(...(await forceProbe(device, counts[0], radius)));
    return {
      status: errors.length ? 'fail' : 'done',
      adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
      protocol,
      forceModel,
      surfaceSamples,
      forceProbe: probes,
      geometry: voxelVolumeDiagnostic(),
      errors,
    };
  }
  const results = [];
  if (params.get('scenario') !== 'buoyancy')
    for (const count of counts) {
      const result = await measure(device, count, restSeconds);
      results.push(result);
      log(JSON.stringify(result));
    }
  const deterministic = params.get('scenario') === 'buoyancy' ? null : await determinism(device);
  log(JSON.stringify({ deterministic }));
  const deterministicWithBodies =
    params.get('scenario') === 'buoyancy' ? null : await determinism(device, true);
  const floating = [];
  for (const radius of radii)
    for (const density of densities) {
      const result = await buoyancy(device, density, Number(params.get('bodyCount') ?? 65536), radius);
      floating.push(result);
      log(JSON.stringify(result));
    }
  return {
    status: errors.length ? 'fail' : 'done',
    adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
    protocol,
    forceModel,
    surfaceSamples,
    results,
    deterministic,
    deterministicWithBodies,
    floating,
    geometry: voxelVolumeDiagnostic(),
    errors,
  };
}
declare global {
  interface Window {
    __apicCheck?: unknown;
    __apicProgress?: unknown;
  }
}
main().then(
  (result) => {
    window.__apicCheck = result;
  },
  (error) => {
    window.__apicCheck = {
      status: 'fail',
      error: String(error instanceof Error ? (error.stack ?? error.message) : error),
    };
  },
);
