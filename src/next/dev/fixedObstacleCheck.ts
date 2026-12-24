import { productBaseScene } from '../liquid/productTank';
import { ApicSim3d } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { fixedBoxes, fixedDistance, fixedFractions } from '../liquid/apic/fixedObstacles';
import type { SceneDoc4 } from '../scene-v2/types';
import { advance, fingerprints, fullParticleHash, take, ticksFor } from './timeCheck';
declare global {
  interface Window {
    __liquidWaitForIdleGpu?: (label: string) => Promise<void>;
  }
}

export function fixedSlopeScene(depthMetres = 0.15): SceneDoc4 {
  const base = productBaseScene(),
    theta = Math.atan(0.25),
    normal = [-Math.sin(theta), Math.cos(theta), 0];
  const bounds = { min: [0, 0, -0.04] as const, max: [1.2, 0.32, 0.04] as const };
  return {
    ...base,
    id: 'fixed-slope-check',
    tank: { ...base.tank, bounds },
    world: { ...base.world, bounds },
    bodies: [],
    waveMaker: { amplitudeMetres: 0, frequencyHz: 0.2 },
    colliders: [
      {
        id: 'slope',
        shape: { kind: 'box', halfExtentMetres: [0.6, 0.125, 0.1] },
        friction: 0,
        transform: {
          position: [0.8 - normal[0] * 0.125, 0.125 - normal[1] * 0.125, 0],
          orientation: [0, 0, Math.sin(theta / 2), Math.cos(theta / 2)],
          scale: [1, 1, 1],
        },
      },
    ],
    initialFluidRegions: [
      { ...base.initialFluidRegions![0], bounds: { min: bounds.min, max: [1.2, depthMetres, 0.04] } },
    ],
  };
}

export async function fixedObstacleCheck(device: GPUDevice, tier: ApicTier) {
  const scene = fixedSlopeScene(Number(new URLSearchParams(location.search).get('depth') ?? 0.15)),
    sim = take(await ApicSim3d.create(device, scene, tier)),
    samples = [];
  const dx = sim.layout.dxMetres,
    boxes = take(fixedBoxes(scene.colliders, sim.layout)),
    cuts = fixedFractions(boxes, sim.layout),
    initialCount = sim.activeCount;
  let penetrations = 0,
    nonFinite = 0,
    minDistance = Infinity,
    maxRestSpeed = 0;
  const params = new URLSearchParams(location.search),
    ticks = Number(params.get('ticks') ?? ticksFor(sim, 10)),
    restTick = ticksFor(sim, 8);
  try {
    // Every quantum, including startup: an endpoint-only final check is insufficient.
    for (let tick = 0; tick <= ticks; tick++) {
      if (tick) await advance(device, sim, 1);
      const state = await sim.snapshot(),
        p = new Float32Array(state.particles);
      let maxSpeed = 0,
        fastest = 0;
      for (let i = 0; i < sim.count; i++) {
        const d = fixedDistance(boxes, p.subarray(i * 20, i * 20 + 3)) * dx;
        minDistance = Math.min(minDistance, d);
        if (d < -1e-7) penetrations++;
        const speed = Math.hypot(...p.subarray(i * 20 + 4, i * 20 + 7)) * dx;
        if (speed > maxSpeed) {
          maxSpeed = speed;
          fastest = i;
        }
      }
      for (const buffer of [state.particles, state.pressure])
        for (const v of new Float32Array(buffer)) if (!Number.isFinite(v)) nonFinite++;
      if (sim.activeCount !== initialCount) throw new Error('Fixed obstacle changed particle mass');
      if (tick >= restTick) maxRestSpeed = Math.max(maxRestSpeed, maxSpeed);
      if (tick === 1 || tick % ticksFor(sim, 0.5) === 0) {
        const phi = await sim.readCellPhi(),
          heights: number[] = [];
        let volume = 0;
        const [nx, ny, nz] = sim.layout.dims,
          fx = nx + 1,
          fy = ny + 1;
        let reconstructedVolumeM3 = 0;
        for (let z = 0; z < nz; z++)
          for (let y = 0; y < ny; y++)
            for (let x = 0; x < nx; x++) {
              const fraction = [x, y, z].reduce(
                (s, c, a) =>
                  s * Math.max(0, Math.min(c + 1, sim.layout.hi[a]) - Math.max(c, sim.layout.lo[a])),
                1,
              );
              const liquid = Math.max(0, Math.min(1, 0.5 - phi[x + nx * (y + ny * z)]));
              reconstructedVolumeM3 += fraction * liquid * cuts[(x + fx * (y + fy * z)) * 4 + 3] * dx ** 3;
            }
        for (let z = 0; z < nz; z++)
          for (let x = 0; x < nx; x++) {
            const siX = sim.layout.originMetres[0] + (x + 0.5) * dx,
              siZ = sim.layout.originMetres[2] + (z + 0.5) * dx;
            if (siX < 0.05 || siX > 0.75 || Math.abs(siZ) > 0.02) continue;
            let height = -1;
            for (let y = 0; y < ny - 1; y++) {
              const i = x + nx * (y + ny * z),
                v = cuts[(x + fx * (y + fy * z)) * 4 + 3];
              if (phi[i] < 0) volume += v * dx ** 3;
              if (phi[i] < 0 && phi[i + nx] >= 0 && v > 0)
                height = sim.layout.originMetres[1] + (y + 0.5 + phi[i] / (phi[i] - phi[i + nx])) * dx;
            }
            if (height >= 0) heights.push(height);
          }
        samples.push({
          tick,
          seconds: tick * sim.quantumSeconds,
          maxSpeedMPerSecond: maxSpeed,
          pressure: await sim.readPcgStatus(),
          fastestPositionMetres: [0, 1, 2].map((a) => sim.layout.originMetres[a] + p[fastest * 20 + a] * dx),
          fastestVelocityMPerSecond: [0, 1, 2].map((a) => p[fastest * 20 + 4 + a] * dx),
          meanHeightMetres: heights.reduce((s, v) => s + v, 0) / heights.length,
          surfaceRangeMetres: Math.max(...heights) - Math.min(...heights),
          probeVolumeM3: volume,
          reconstructedVolumeM3,
        });
      }
    }
    // Rewind with an obstacle and the same immutable geometry; different tick batching.
    take(sim.enableRewind());
    await advance(device, sim, ticksFor(sim, 130 / 120));
    take(sim.impulse([0.35, 0.1, 0], 0.12, [0.1, 0.15, 0]));
    await advance(device, sim, ticksFor(sim, 130 / 120));
    const hash = async () => ({
      ...(await fingerprints(await sim.snapshot())),
      full: await fullParticleHash(device, sim),
    });
    const before = await hash();
    take(sim.rewind(1));
    await advance(device, sim, ticksFor(sim, 1), 7);
    const after = await hash();
    // Density repeats content/solids.json's granite fixture: Wikipedia, Granite, 2026,
    // https://en.wikipedia.org/wiki/Granite (catalogue consulted 2026-10-23).
    // Radius/launch are authored contact tests; 4 m/s is the solver's existing transport safety limit.
    const sphere = {
      centerMetres: [0.65, 0.27, 0] as const,
      radiusMetres: 0.02,
      densityKgPerM3: 2700,
      colourLinear: [0.5, 0.5, 0.5] as const,
      velocityMPerSecond: [0, -4, 0] as const,
    };
    const overlapRefused = !sim.addBody({ ...sphere, centerMetres: [0.8, 0.05, 0] }).ok;
    const slot = take(sim.addBody(sphere));
    let bodyPenetrations = 0,
      minimumBodyGap = Infinity;
    for (let tick = 0; tick < ticksFor(sim, 2.5); tick++) {
      if (tick === ticksFor(sim, 1.5)) take(await sim.updateBody(slot, { grabMetres: [1.1, 0.02, 0] }));
      await advance(device, sim, 1);
      const body = (await sim.readBodies())[0],
        cells = body.centerMetres.map((v, a) => (v - sim.layout.originMetres[a]) / dx);
      const gap = fixedDistance(boxes, cells) * dx - body.radiusMetres;
      minimumBodyGap = Math.min(minimumBodyGap, gap);
      if (gap < -1e-6) bodyPenetrations++;
    }
    const settled = samples.filter((s) => s.tick >= restTick),
      maxRange = Math.max(...settled.map((s) => s.surfaceRangeMetres));
    const volumes = settled.map((s) => s.probeVolumeM3),
      volumeDrift = volumes.length ? Math.max(...volumes) / Math.min(...volumes) - 1 : Infinity;
    const fullVolumes = samples.filter((s) => s.tick > 0).map((s) => s.reconstructedVolumeM3),
      fullVolumeDrift = Math.max(...fullVolumes) / Math.min(...fullVolumes) - 1;
    return {
      passed:
        penetrations === 0 &&
        nonFinite === 0 &&
        maxRestSpeed <= 0.005 &&
        maxRange <= dx * 0.5 &&
        volumeDrift <= 0.01 &&
        fullVolumeDrift <= 0.01 &&
        overlapRefused &&
        bodyPenetrations === 0 &&
        JSON.stringify(before) === JSON.stringify(after),
      ticks,
      dxMetres: dx,
      count: initialCount,
      particleVolumeM3: (initialCount * dx ** 3) / 8,
      penetrations,
      minDistanceMetres: minDistance,
      nonFinite,
      maxRestSpeedMPerSecond: maxRestSpeed,
      maxSurfaceRangeMetres: maxRange,
      probeVolumeRelativeDrift: volumeDrift,
      reconstructedVolumeRelativeDrift: fullVolumeDrift,
      tolerance: { restSpeedMPerSecond: 0.005, surfaceRangeCells: 0.5, probeVolumeRelativeDrift: 0.01 },
      samples,
      rewind: { before, after, exact: JSON.stringify(before) === JSON.stringify(after) },
      bodies: {
        overlapRefused,
        bodyPenetrations,
        minimumBodyGapMetres: minimumBodyGap,
        ticks: ticksFor(sim, 2.5),
      },
    };
  } finally {
    sim.dispose();
  }
}

/**
 * The solver of an archived revision, served by Vite next to this one and named by `?referenceModule=`. `output/` is
 * not versioned, so there is no default copy to fall back on: without the parameter the check says how to make one,
 * before any request (a missing module would only surface as an anonymous 404 in the page console).
 * `node scripts/reference-source.mjs <revision> output/<dir>` prints the URL to pass (P18 used 367012d, P10 14ff6ce).
 */
export async function referenceSolver(url = new URLSearchParams(location.search).get('referenceModule')) {
  const how =
    'run node scripts/reference-source.mjs <revision> output/<dir> and pass the referenceModule it prints';
  if (!url) throw new Error(`referenceModule required: ${how}`);
  if (
    url.includes('..') ||
    !/^\/output\/[\w.-]+(\/[\w.-]+)*\/reference-source\/src\/next\/liquid\/apic\/ApicSim3d\.ts$/.test(url)
  )
    throw new Error(
      `referenceModule must be /output/<dir>/reference-source/src/next/liquid/apic/ApicSim3d.ts, not ${url}`,
    );
  try {
    return (await import(/* @vite-ignore */ url)) as { ApicSim3d: typeof ApicSim3d };
  } catch (cause) {
    throw new Error(`Reference solver missing at ${url}: ${how}`, { cause });
  }
}

/** Paired old/new kernels on the same device. Reference source is a git archive, never the other worktree. */
export async function fixedObstacleEquivalence(device: GPUDevice, tier: ApicTier) {
  const previous = await referenceSolver();
  const scene = productBaseScene(),
    old = take(await previous.ApicSim3d.create(device, scene, tier)),
    current = take(await ApicSim3d.create(device, scene, tier));
  try {
    for (const sim of [old, current]) {
      take(sim.impulse([0, 0.1, 0], 0.12, [0.7, 0.2, 0]));
      await advance(device, sim, 600);
    }
    const hash = async (sim: ApicSim3d) => ({
      ...(await fingerprints(await sim.snapshot())),
      full: await fullParticleHash(device, sim),
    });
    const before = await hash(old),
      after = await hash(current);
    return { passed: JSON.stringify(before) === JSON.stringify(after), before, after };
  } finally {
    old.dispose();
    current.dispose();
  }
}

export async function fixedObstacleCost(device: GPUDevice, tier: ApicTier) {
  const previous = await referenceSolver();
  const scene = productBaseScene(),
    sims = [
      take(await previous.ApicSim3d.create(device, scene, tier)),
      take(await ApicSim3d.create(device, scene, tier)),
      take(await ApicSim3d.create(device, fixedSlopeScene(), tier)),
    ];
  const costs: number[][] = [[], [], []];
  try {
    for (const sim of sims) {
      take(sim.impulse([0.15, 0.1, 0], 0.12, [0.5, 0.2, 0]));
      await advance(device, sim, 240);
    }
    if (!window.__liquidWaitForIdleGpu)
      throw new Error('P18 cost qualification requires liquid-spike --gpu-idle');
    await window.__liquidWaitForIdleGpu('P18 resident old/new/slope: immediately before timing');
    for (const sim of sims) await advance(device, sim, 60);
    for (let repeat = 0; repeat < 9; repeat++)
      for (let k = 0; k < 3; k++) {
        const i = (k + repeat) % 3,
          start = performance.now();
        await advance(device, sims[i], 120);
        costs[i].push((performance.now() - start) / 120);
      }
    const rows = costs.map((runs, i) => ({
      name: ['previous-no-obstacle', 'current-no-obstacle', 'current-slope'][i],
      count: sims[i].count,
      dxMetres: sims[i].layout.dxMetres,
      runs,
      medianMsPerQuantum: [...runs].sort((a, b) => a - b)[4],
    }));
    const oldHash = await fullParticleHash(device, sims[0]),
      newHash = await fullParticleHash(device, sims[1]);
    return {
      passed: oldHash === newHash,
      identicalTimedControls: oldHash === newHash,
      oldHash,
      newHash,
      rows,
      withoutObstacleRelativeChange: rows[1].medianMsPerQuantum / rows[0].medianMsPerQuantum - 1,
    };
  } finally {
    sims.forEach((sim) => sim.dispose());
  }
}
