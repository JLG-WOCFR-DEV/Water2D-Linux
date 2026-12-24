import { ApicSim3d } from '../liquid/apic/ApicSim3d';
import { DEFAULT_TIER, type ApicTier } from '../liquid/apic/layout';
import { productBaseScene } from '../liquid/productTank';
import { dropScene, fountainScene } from '../content/scenes/timeScenes';
import type { SceneDoc4 } from '../scene-v2/types';
import type { Result, Vec3 } from '../contracts/common';
import { capillaryTimeStep } from '../liquid/apic/surfaceTension';
import { planetSurface, phiVolume } from './planetMetrics';

export function take<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.detail);
  return result.value;
}
async function make(device: GPUDevice, scene: SceneDoc4, tier: ApicTier) {
  return take(await ApicSim3d.create(device, scene, tier));
}
/** The benches are written in simulated seconds: a step lasts 1/120 s at Standard, 1/60 s at High and Ultra. */
export const ticksFor = (sim: ApicSim3d, seconds: number) =>
  Math.max(1, Math.round(seconds / sim.quantumSeconds));
export async function advance(device: GPUDevice, sim: ApicSim3d, ticks: number, batch = 10) {
  for (let i = 0; i < ticks; i += batch) {
    const encoder = device.createCommandEncoder();
    sim.encodeQuanta(encoder, Math.min(batch, ticks - i));
    device.queue.submit([encoder.finish()]);
    if (i % 60 === 0) await device.queue.onSubmittedWorkDone();
  }
  await device.queue.onSubmittedWorkDone();
}
export async function fingerprints(state: Awaited<ReturnType<ApicSim3d['snapshot']>>) {
  const { particles, pressure, bodies, materials, band, ...controls } = state,
    { codes, overflow, ...materialControls } = materials;
  const buffers = {
    particles,
    pressure,
    bodies,
    codes,
    overflow,
    ...(band
      ? { bandPool: band.pool, ...Object.fromEntries(band.buffers.map((b, i) => [`bandGrid${i}`, b])) }
      : {}),
    controls: new TextEncoder().encode(JSON.stringify({ ...controls, materialControls })).buffer,
  };
  const sha = async (buffer: ArrayBuffer) =>
    Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)))
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('');
  return Object.fromEntries(
    await Promise.all(Object.entries(buffers).map(async ([key, bytes]) => [key, await sha(bytes)])),
  );
}
export async function fullParticleHash(device: GPUDevice, sim: ApicSim3d): Promise<string> {
  const sources = sim.particleStateBuffers(),
    size = sources.reduce((sum, source) => sum + source.size, 0);
  const staging = device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  try {
    const encoder = device.createCommandEncoder();
    let offset = 0;
    for (const source of sources) {
      encoder.copyBufferToBuffer(source, 0, staging, offset, source.size);
      offset += source.size;
    }
    device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const bytes = staging.getMappedRange().slice(0);
    staging.unmap();
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('');
  } finally {
    staging.destroy();
  }
}
/**
 * O3 (apic/calm.ts): water calming after its last action replays bit for bit after a rewind, whatever the batch sizes.
 * Last action at tick 397 (a pour stopped); the calm starts 12 s later (tick 1837) and is full 8 s after (tick 2797).
 * The rewind lands at tick 2237, mid-ramp, and the replay runs in batches of 10 then 7 instead of 13 and 11.
 */
export async function calmRewindCheck(device: GPUDevice, tier: ApicTier) {
  const sim = await make(device, productBaseScene(), tier);
  try {
    sim.setCalm(true);
    take(sim.enableRewind());
    take(sim.impulse([0, 0.1, 0], 0.12, [0.7, 0.2, 0]));
    await advance(device, sim, ticksFor(sim, 2.5));
    const tap = take(
      sim.pour({ materialId: 'eau-salee', positionMetres: [-0.1, 0.3, 0], rateLitresPerSecond: 0.05 }),
    );
    await advance(device, sim, ticksFor(sim, 97 / 120));
    take(sim.stopPour(tap));
    await advance(device, sim, ticksFor(sim, 2200 / 120), 13);
    const rampAmount = sim.calmAmount;
    await advance(device, sim, ticksFor(sim, 5), 11);
    const calmAmount = sim.calmAmount,
      head = sim.completedTicks;
    const before = {
      ...(await fingerprints(await sim.snapshot())),
      fullParticleBuffer: await fullParticleHash(device, sim),
    };
    take(sim.rewind(8));
    const targetTick = sim.completedTicks;
    await advance(device, sim, head - targetTick, 7);
    const after = {
      ...(await fingerprints(await sim.snapshot())),
      fullParticleBuffer: await fullParticleHash(device, sim),
    };
    const equal = JSON.stringify(before) === JSON.stringify(after);
    return {
      passed:
        equal &&
        targetTick === head - ticksFor(sim, 8) &&
        rampAmount > 0 &&
        rampAmount < 1 &&
        calmAmount === 1,
      equal,
      targetTick,
      rampAmount,
      calmAmount,
      before,
      after,
    };
  } finally {
    sim.dispose();
  }
}
/** O3 expert mode: live solver settings changed twice, then a rewind across both replays the same bits. */
export async function tuningRewindCheck(device: GPUDevice, tier: ApicTier) {
  const sim = await make(device, productBaseScene(), tier);
  try {
    sim.setCalm(true);
    take(sim.enableRewind());
    take(sim.impulse([0, 0.1, 0], 0.12, [0.7, 0.2, 0]));
    await advance(device, sim, ticksFor(sim, 100 / 120));
    take(
      sim.setTuning({
        flipRatio: 0.2,
        surfaceFlipRatio: 0.1,
        vorticity: 2,
        densityCorrection: false,
        pressureIterations: 6,
        pressureTolerance: 1e-4,
        maxSpeed: 2,
        surfaceRadiusCells: 0.7,
        bodyForces: 'faces',
        calm: { afterSeconds: 1, rampSeconds: 1, ratePerSecond: 4 },
      }),
    );
    await advance(device, sim, ticksFor(sim, 2.5), 13);
    take(sim.setTuning({ flipRatio: 0.9, densityCorrection: true, calm: { enabled: false } }));
    await advance(device, sim, ticksFor(sim, 200 / 120), 11);
    const tuning = JSON.stringify(sim.solverTuning.tuning);
    const before = {
      ...(await fingerprints(await sim.snapshot())),
      fullParticleBuffer: await fullParticleHash(device, sim),
    };
    const head = sim.completedTicks;
    take(sim.rewind(4));
    const targetTick = sim.completedTicks;
    const rewoundTuning = sim.solverTuning.tuning;
    await advance(device, sim, head - targetTick, 7);
    const after = {
      ...(await fingerprints(await sim.snapshot())),
      fullParticleBuffer: await fullParticleHash(device, sim),
    };
    const equal = JSON.stringify(before) === JSON.stringify(after);
    const refused = !sim.setTuning({ flipRatio: 1.5 }).ok;
    return {
      passed:
        equal &&
        targetTick === ticksFor(sim, 1) &&
        rewoundTuning.flipRatio === 0.2 &&
        JSON.stringify(sim.solverTuning.tuning) === tuning &&
        refused,
      equal,
      targetTick,
      rewoundFlip: rewoundTuning.flipRatio,
      refused,
      before,
      after,
    };
  } finally {
    sim.dispose();
  }
}
export async function rewindCheck(device: GPUDevice, tier: ApicTier) {
  const sim = await make(device, productBaseScene(), tier);
  try {
    take(sim.enableRewind());
    await advance(device, sim, ticksFor(sim, 200 / 120));
    take(sim.impulse([0, 0.1, 0], 0.12, [0.7, 0.2, 0]));
    take(sim.setShake({ axis: 'x', amplitudeMetres: 0.004, frequencyHz: 0.94 }));
    take(sim.setRotation(0.4));
    await advance(device, sim, ticksFor(sim, 50 / 120));
    const slot = take(
      sim.addBody({
        centerMetres: [0.08, 0.24, 0],
        radiusMetres: 0.03,
        densityKgPerM3: 600,
        colourLinear: [0.6, 0.3, 0.1],
      }),
    );
    await advance(device, sim, ticksFor(sim, 20 / 120));
    take(await sim.updateBody(slot, { grabMetres: [0.08, 0.15, 0] }));
    for (let i = 0; i < 4; i++) {
      take(sim.moveGrab(slot, [0.08 + i * 0.01, 0.15, 0]));
      await advance(device, sim, ticksFor(sim, 10 / 120));
    }
    take(await sim.updateBody(slot, { grabMetres: null }));
    const tap = take(
      sim.pour({ materialId: 'eau-salee', positionMetres: [-0.1, 0.3, 0], rateLitresPerSecond: 0.05 }),
    );
    take(sim.paintDye({ positionMetres: [0, 0.1, 0], radiusMetres: 0.05, pigment: 'cyan', amount: 0.7 }));
    await advance(device, sim, ticksFor(sim, 65 / 120));
    const activePourTick = sim.completedTicks,
      activePourState = await fingerprints(await sim.snapshot());
    await advance(device, sim, ticksFor(sim, 45 / 120));
    take(sim.stopPour(tap));
    take(sim.setGravity([0.3, -9.81, 0]));
    take(
      sim.setFields([
        {
          id: 'rewind-field',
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
    await advance(device, sim, ticksFor(sim, 65 / 120));
    const activeFieldsTick = sim.completedTicks,
      activeFieldsState = await fingerprints(await sim.snapshot());
    await advance(device, sim, ticksFor(sim, 15 / 120));
    take(sim.setFields([]));
    take(sim.setGravity([0, -9.81, 0]));
    take(sim.setShake(null));
    take(sim.setRotation(0));
    take(await sim.updateBody(slot, { densityKgPerM3: 900, lift: true }));
    await advance(device, sim, ticksFor(sim, 100 / 120));
    take(await sim.updateBody(slot, { remove: true }));
    take(
      sim.addBody({
        centerMetres: [-0.08, 0.26, 0],
        radiusMetres: 0.025,
        densityKgPerM3: 300,
        colourLinear: [0.2, 0.4, 0.6],
      }),
    );
    await advance(device, sim, ticksFor(sim, 763 / 120)); // 1363 ticks at 1/120 s; target 163 lies between checkpoints
    const original = await sim.snapshot(),
      before = { ...(await fingerprints(original)), fullParticleBuffer: await fullParticleHash(device, sim) },
      info = sim.rewindInfo();
    take(sim.rewind(10));
    const targetTick = sim.completedTicks;
    await advance(device, sim, original.ticks - targetTick, 7);
    const after = {
      ...(await fingerprints(await sim.snapshot())),
      fullParticleBuffer: await fullParticleHash(device, sim),
    };
    const equal = JSON.stringify(before) === JSON.stringify(after);
    take(sim.rewind((original.ticks - activePourTick) * sim.quantumSeconds));
    const activePourRestored =
      JSON.stringify(await fingerprints(await sim.snapshot())) === JSON.stringify(activePourState);
    await advance(device, sim, original.ticks - activePourTick, 3);
    take(sim.rewind((original.ticks - activeFieldsTick) * sim.quantumSeconds));
    const activeFieldsRestored =
      JSON.stringify(await fingerprints(await sim.snapshot())) === JSON.stringify(activeFieldsState);
    await advance(device, sim, original.ticks - activeFieldsTick, 9);
    take(sim.rewind(2.3));
    const branchTick = sim.completedTicks;
    take(sim.setGravity([0, 0, 0]));
    await advance(device, sim, ticksFor(sim, 277 / 120));
    const branchKeepsNewGravity = sim.gravity()[1] === 0;
    return {
      passed:
        equal &&
        activePourRestored &&
        activeFieldsRestored &&
        targetTick === original.ticks - ticksFor(sim, 10) &&
        branchKeepsNewGravity,
      before,
      after,
      equal,
      activePourRestored,
      activeFieldsRestored,
      originalTick: original.ticks,
      targetTick,
      branchTick,
      branchKeepsNewGravity,
      ...info,
    };
  } finally {
    sim.dispose();
  }
}
function slice(sim: ApicSim3d, state: Awaited<ReturnType<ApicSim3d['snapshot']>>, title: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 480;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#fafafa';
  c.fillRect(0, 0, 640, 480);
  c.fillStyle = '#222';
  c.fillText(title, 20, 20);
  const p = new Float32Array(state.particles),
    min = sim.layout.tank.min,
    max = sim.layout.tank.max;
  const scale = Math.min(600 / (max[0] - min[0]), 420 / (max[1] - min[1])),
    left = 320 - ((max[0] - min[0]) * scale) / 2;
  for (let i = 0; i < sim.count; i++) {
    const o = i * 20,
      x = sim.layout.originMetres[0] + p[o] * sim.layout.dxMetres,
      y = sim.layout.originMetres[1] + p[o + 1] * sim.layout.dxMetres,
      z = sim.layout.originMetres[2] + p[o + 2] * sim.layout.dxMetres;
    if (p[o + 3] < 0 || Math.abs(z) > 1.5 * sim.layout.dxMetres) continue;
    c.fillStyle = '#1784ae';
    c.fillRect(left + (x - min[0]) * scale, 460 - (y - min[1]) * scale, 2, 2);
  }
  document.body.append(canvas);
}
export async function dropCheck(device: GPUDevice, tier: ApicTier) {
  const seconds = Number(new URLSearchParams(location.search).get('seconds') ?? 3);
  if (!Number.isInteger(seconds) || seconds < 3 || seconds > 30)
    throw new Error('Drop duration must be within 3–30 seconds');
  const results = [];
  for (const tension of [false, true]) {
    const sim = await make(device, { ...dropScene, surfaceTension: tension }, tier),
      samples = [];
    try {
      const mass = ((sim.count * sim.layout.dxMetres ** 3) / 8) * dropScene.fluidMaterials[0].densityKgPerM3;
      for (let half = 1; half <= seconds * 2; half++) {
        await advance(device, sim, Math.round(half / 2 / sim.quantumSeconds) - sim.completedTicks);
        const state = await sim.snapshot(),
          phi = await sim.readCellPhi();
        const p = new Float32Array(state.particles),
          centre = [0, 0, 0];
        let nonFinite = 0,
          speedSquaredSum = 0;
        for (let i = 0; i < sim.count; i++)
          for (let a = 0; a < 3; a++) {
            centre[a] += (sim.layout.originMetres[a] + p[i * 20 + a] * sim.layout.dxMetres) / sim.count;
            speedSquaredSum += (p[i * 20 + 4 + a] * sim.layout.dxMetres) ** 2;
          }
        for (const buffer of [state.particles, state.pressure, state.bodies])
          for (const v of new Float32Array(buffer)) if (!Number.isFinite(v)) nonFinite++;
        const surface = planetSurface(phi, sim.layout, centre as unknown as Vec3, []);
        samples.push({
          seconds: sim.completedTicks * sim.quantumSeconds,
          ...surface,
          axisRatio: surface.maxRadiusM / surface.minRadiusM,
          phiLitres: phiVolume(phi, sim.layout) * 1000,
          massKg: ((sim.count * sim.layout.dxMetres ** 3) / 8) * dropScene.fluidMaterials[0].densityKgPerM3,
          rmsSpeedMPerSecond: Math.sqrt(speedSquaredSum / sim.count),
          nonFinite,
        });
      }
      slice(
        sim,
        await sim.snapshot(),
        `Goutte ${tension ? 'CSF' : 'sans tension'}, t = ${seconds} s, coupe centrale, echelles X/Y identiques`,
      );
      results.push({
        tension,
        particles: sim.count,
        dxMetres: sim.layout.dxMetres,
        substeps: sim.tier.substepsPerQuantum,
        capillaryBoundSeconds: capillaryTimeStep(
          998.2,
          sim.layout.dxMetres,
          dropScene.fluidMaterials[0].surfaceTensionNewtonsPerMetre,
        ),
        massKg: mass,
        samples,
        massConserved: samples.every((s) => s.massKg === mass),
      });
    } finally {
      sim.dispose();
    }
  }
  const final = results[1].samples[5]; // sixth half-second sample
  return {
    passed:
      final.axisRatio < 1.1 &&
      final.sampledRays === 512 &&
      results.every((r) => r.massConserved && r.samples.every((s) => s.nonFinite === 0)),
    results,
  };
}
export async function fountainCheck(device: GPUDevice, tier: ApicTier) {
  const sim = await make(device, fountainScene, tier);
  try {
    // B6: the scene recirculates (a drain feeds the nozzle), so no particle is new. The first tick's cohort is found
    // where the pump puts it, on the nozzle's disk and one tick of travel from it; the jet in flight by where it is.
    const count = sim.count,
      jet = sim.jet()!,
      crossings: number[] = [],
      dx = sim.layout.dxMetres,
      o = sim.layout.originMetres;
    const level = fountainScene.initialFluidRegions![0].bounds.max[1],
      speed = jet.velocityMPerSecond[0];
    const at = (p: Float32Array, i: number, a: number) => o[a] + p[i * 20 + a] * dx;
    let previous: Float32Array | null = null;
    const cohort: number[] = [],
      crossed = new Set<number>();
    for (let tick = 0; tick < Math.round(0.25 / sim.quantumSeconds); tick++) {
      await advance(device, sim, 1);
      const p = new Float32Array((await sim.snapshot()).particles);
      if (tick === 0)
        for (let i = 0; i < count; i++) {
          if (
            Math.hypot(
              at(p, i, 0) - jet.positionMetres[0],
              at(p, i, 1) - jet.positionMetres[1],
              at(p, i, 2) - jet.positionMetres[2],
            ) <
            jet.radiusMetres + 2 * speed * sim.quantumSeconds + dx
          )
            cohort.push(i);
        }
      if (previous)
        for (const i of cohort) {
          const oldY = at(previous, i, 1),
            y = at(p, i, 1);
          if (!crossed.has(i) && oldY > level && y <= level) {
            const f = (oldY - level) / (oldY - y);
            crossings.push(
              at(previous, i, 0) + f * (at(p, i, 0) - at(previous, i, 0)) - jet.positionMetres[0],
            );
            crossed.add(i);
          }
        }
      previous = p;
    }
    await advance(device, sim, Math.round(1 / sim.quantumSeconds) - sim.completedTicks);
    const state = await sim.snapshot(),
      p = new Float32Array(state.particles),
      points = [];
    const g = 9.81,
      height = jet.positionMetres[1] - level,
      flight = Math.sqrt((2 * height) / g),
      range = speed * flight;
    // In flight: clear of the nozzle wall and of the pool surface by two cells, short of the landing zone and its splashes.
    for (let i = 0; i < count; i++) {
      const x = at(p, i, 0),
        y = at(p, i, 1);
      if (x > jet.positionMetres[0] + 2 * dx && x < jet.positionMetres[0] + 0.8 * range && y > level + 2 * dx)
        points.push({
          x,
          y,
          errorM: y - (jet.positionMetres[1] - (g * ((x - jet.positionMetres[0]) / speed) ** 2) / 2),
        });
    }
    slice(sim, state, 'Fontaine : jet horizontal, t = 1 s, coupe centrale');
    const rmsErrorM = Math.sqrt(points.reduce((s, p) => s + p.errorM ** 2, 0) / points.length),
      pump = await sim.readPump();
    return {
      passed:
        points.length > 20 &&
        rmsErrorM < 2 * dx &&
        sim.count === count &&
        sim.recirculating &&
        pump!.pumped === pump!.asked,
      jet,
      dxMetres: dx,
      idealRangeM: range,
      dropM: height,
      flightSeconds: flight,
      rmsParabolaErrorM: rmsErrorM,
      sampledParticles: points.length,
      observedAirborneRangeM: Math.max(...points.map((p) => p.x)) - jet.positionMetres[0],
      pumpedParticles: pump!.pumped,
      askedParticles: pump!.asked,
      populationConstant: sim.count === count,
      landingRangeM: crossings.length ? crossings.reduce((a, b) => a + b) / crossings.length : null,
      landingCohort: cohort.length,
      landingCrossings: crossings.length,
    };
  } finally {
    sim.dispose();
  }
}
export async function rewindCostCheck(device: GPUDevice) {
  const sims = await Promise.all(
    [false, true].map(async (history) => {
      const sim = await make(device, productBaseScene(), DEFAULT_TIER);
      if (history) take(sim.enableRewind());
      return sim;
    }),
  );
  try {
    for (const s of sims) {
      s.impulse([0.1, 0.1, 0], 0.1, [0.8, 0.5, 0]);
      await advance(device, s, 1320);
    }
    const runs: number[][] = [[], []];
    for (let round = 0; round < 5; round++)
      for (const i of round % 2 ? [1, 0] : [0, 1]) {
        const start = performance.now();
        await advance(device, sims[i], 240);
        runs[i].push((performance.now() - start) / 240);
      }
    const hashes = await Promise.all((await Promise.all(sims.map((s) => s.snapshot()))).map(fingerprints));
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    const copyGpuMs: number[] = [],
      profiling = sims[1].enableProfiling();
    if (profiling.ok)
      for (let q = 0; q < 361; q++) {
        await advance(device, sims[1], 1);
        copyGpuMs.push(
          ...(await sims[1].readProfile()).filter((p) => p.label === 'rewind.copy').map((p) => p.ms),
        );
      }
    return {
      passed: JSON.stringify(hashes[0]) === JSON.stringify(hashes[1]),
      msPerQuantum: runs.map(median),
      runs,
      hashes,
      rewind: sims[1].rewindInfo(),
      copyGpuMs,
      medianCopyGpuMs: copyGpuMs.length ? median(copyGpuMs) : null,
    };
  } finally {
    sims.forEach((s) => s.dispose());
  }
}
