import { describe, expect, it } from 'vitest';
import { planMpm3dTime, runMpm3dTimePlan } from '../src/next/mpm/time3d';
import { mpm3dFixedSlotBatchBound, mpm3dStabilityBound } from '../src/next/mpm/stability3d';
import { packTransfer3d, type TransferParticle3d } from '../src/next/mpm/transfer3d';
import { validateTimePlan } from '../src/next/contracts/time';
import { refusal, success } from '../src/next/contracts/common';
import { params } from '../src/next/params';
import { freshPreviewGravityScene } from '../src/next/water/previewGravityScene';

const source = freshPreviewGravityScene();
const scene = { ...source, gravityMPerSecond2: [0, 0, 0] as const,
  tank: { ...source.tank, bounds: { min: [0.5, 0.5, 0.5] as const, max: [1.5, 1.5, 1.5] as const } },
  world: { bounds: { min: [0, 0, 0] as const, max: [2.4, 2.4, 2.4] as const },
    boundary: 'closed' as const, tankTopBoundary: 'open' as const, exteriorColliderIds: [] } };
const grid = { nodeDimensions: [25, 25, 25] as const, originMetres: [0, 0, 0] as const, cellSizeMetres: 0.1 };
const limits = { bulkModulusPa: 1000, jBounds: [0.5, 1.5] as const, nodeOccupancyMax: 2,
  massMaxKg: 0.3, restVolumeMaxM3: 0.0003, speedMaxMPerSecond: 30, affineMaxPerSecond: 50 };
const particle: TransferParticle3d = { positionMetres: [1.1, 1.2, 1],
  velocityMPerSecond: [1, 0, 0], massKg: 0.216, restVolumeM3: 0.000216, J: 1,
  affine: Array(9).fill(0), deformation: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
const particles = [particle, { ...particle, positionMetres: [1.8, 1, 1] as const }];

function take<T>(result: { ok: true; value: T } | { ok: false; detail: string }): T {
  if (!result.ok) throw Error(result.detail);
  return result.value;
}

describe('RF-23 state-derived MPM 3D step admission', () => {
  it('uses SI density, sound speed and isolated-particle restriction, then returns excess time', () => {
    const bound = take(mpm3dStabilityBound(scene, grid, particles, limits));
    const encodedDensity = Math.fround(particle.massKg) / Math.fround(particle.restVolumeM3);
    expect(bound.minRestDensityKgPerM3).toBeCloseTo(encodedDensity, 9);
    expect(bound.soundSpeedBoundMPerSecond).toBeCloseTo(1.5 * Math.sqrt(1000 / encodedDensity), 9);
    expect(bound.transportSpeedBoundMPerSecond).toBeCloseTo(1, 9);
    expect(bound.isolatedParticleDtSeconds).toBeCloseTo(0.1 / 3 * Math.sqrt(encodedDensity / 18000), 9);
    expect(bound.stabilityDtSeconds).toBe(bound.isolatedParticleDtSeconds);
    const admission = take(planMpm3dTime(scene, params, grid, particles, limits, 0.05, 3));
    expect(admission.plan.substeps).toBe(3);
    expect(admission.plan.substepSeconds).toBeLessThanOrEqual(bound.stabilityDtSeconds);
    expect(admission.plan.encodedSeconds + admission.plan.returnedSeconds).toBe(0.05);
    expect(validateTimePlan(admission.plan).ok).toBe(true);
    expect(admission.firstStepPacket?.stabilityDtSeconds).toBe(bound.stabilityDtSeconds);
  });

  it('tightens for stronger pressure, transport and external acceleration independently of display FPS', () => {
    const base = take(mpm3dStabilityBound(scene, grid, particles, limits));
    const stiff = take(mpm3dStabilityBound(scene, grid, particles, { ...limits, bulkModulusPa: 4000 }));
    expect(stiff.isolatedParticleDtSeconds).toBeCloseTo(base.isolatedParticleDtSeconds / 2, 12);
    const fast = take(mpm3dStabilityBound(scene, grid,
      [{ ...particles[0], velocityMPerSecond: [20, 0, 0] }, particles[1]], limits));
    expect(fast.stabilityDtSeconds).toBeLessThan(base.stabilityDtSeconds);
    const accelerated = take(mpm3dStabilityBound({ ...scene, gravityMPerSecond2: [0, -1000, 0] },
      grid, particles, limits));
    expect(accelerated.stabilityDtSeconds).toBeLessThan(base.stabilityDtSeconds);
    const a = take(planMpm3dTime(scene, params, grid, particles, limits, 1 / 60, 8));
    const b = take(planMpm3dTime(scene, params, grid, particles, limits, 1 / 30, 8));
    expect(a.stability).toEqual(b.stability);
    expect(a.plan.substepSeconds).toBe(b.plan.substepSeconds);
  });

  it('bounds every admitted fixed-mass intermediate velocity and affine state', () => {
    const batch = take(mpm3dFixedSlotBatchBound(scene, grid, particles, limits));
    for (const sign of [-1, 0, 1]) {
      const candidate = particles.map(item => ({ ...item,
        velocityMPerSecond: [30 * sign, -30 * sign, 30 * sign] as const,
        affine: Array(9).fill(50 * sign) }));
      const current = take(mpm3dStabilityBound(scene, grid, candidate, limits));
      expect(batch.stabilityDtSeconds).toBeLessThanOrEqual(current.stabilityDtSeconds);
    }
    expect(mpm3dFixedSlotBatchBound(scene, grid, particles,
      { ...limits, speedMaxMPerSecond: Number.POSITIVE_INFINITY }))
      .toMatchObject({ ok: false, code: 'invalid-input' });
  });

  it('returns all time below one quantum, and refuses a direct unsafe packet', () => {
    const short = take(planMpm3dTime(scene, params, grid, particles, limits, 1e-4, 8));
    expect(short.plan).toMatchObject({ substeps: 0, encodedSeconds: 0, returnedSeconds: 1e-4 });
    expect(short.firstStepPacket).toBeNull();
    expect(packTransfer3d(scene, params, grid, 0.01, particles, limits).ok).toBe(false);
    expect(packTransfer3d(scene, params, grid, 0.005, particles, limits).ok).toBe(true);
  });

  it('carries unconsumed time across display frames without changing the physics quantum', () => {
    const run = (frames: number, frameSeconds: number) => {
      let debt = 0, encoded = 0, steps = 0;
      for (let frame = 0; frame < frames; frame++) {
        const admission = take(planMpm3dTime(scene, params, grid, particles, limits,
          frameSeconds + debt, 8));
        expect(validateTimePlan(admission.plan).ok).toBe(true);
        debt = admission.plan.returnedSeconds;
        encoded += admission.plan.encodedSeconds;
        steps += admission.plan.substeps;
      }
      expect(encoded + debt).toBeCloseTo(frames * frameSeconds, 12);
      return { encoded, debt, steps };
    };
    const sixty = run(6, 1 / 60), oneTwenty = run(12, 1 / 120);
    expect(sixty.steps).toBe(oneTwenty.steps);
    expect(sixty.encoded).toBe(oneTwenty.encoded);
    expect(sixty.debt).toBeCloseTo(oneTwenty.debt, 12);
  });

  it('admits each accepted candidate and returns time after a newly tightened bound', async () => {
    const original = particles;
    const executed = take(await runMpm3dTimePlan(scene, params, grid, original, limits,
      0.05, 8, (_packet, current) => success(current.map((p, index) => index === 0
        ? { ...p, velocityMPerSecond: [20, 0, 0] as const } : p))));
    expect(executed.plan.substeps).toBe(1);
    expect(executed.stop?.kind).toBe('bound-tightened');
    expect(executed.plan.encodedSeconds + executed.plan.returnedSeconds).toBe(0.05);
    expect(validateTimePlan(executed.plan).ok).toBe(true);
    expect(executed.particles[0].velocityMPerSecond[0]).toBe(20);
    expect(original[0].velocityMPerSecond[0]).toBe(1);
  });

  it('does not accept a refused step or invalid candidate', async () => {
    const rejected = take(await runMpm3dTimePlan(scene, params, grid, particles, limits,
      0.05, 8, () => refusal('overflow', 'Injected grid overflow')));
    expect(rejected).toMatchObject({ plan: { substeps: 0, encodedSeconds: 0,
      returnedSeconds: 0.05 }, particles, stop: { kind: 'step', code: 'overflow' } });
    const invalid = take(await runMpm3dTimePlan(scene, params, grid, particles, limits,
      0.05, 8, () => success([{ ...particles[0], massKg: 0 }, particles[1]])));
    expect(invalid).toMatchObject({ plan: { substeps: 0, returnedSeconds: 0.05 },
      particles, stop: { kind: 'candidate', code: 'invalid-input' } });
  });

  it('runs the same number of accepted steps for 60 and 120 Hz frame requests', async () => {
    const run = async (frames: number, frameSeconds: number) => {
      let debt = 0, steps = 0;
      for (let frame = 0; frame < frames; frame++) {
        const execution = take(await runMpm3dTimePlan(scene, params, grid, particles, limits,
          debt + frameSeconds, 8, (_packet, current) => success(current)));
        expect(execution.stop).toBeNull();
        debt = execution.plan.returnedSeconds;
        steps += execution.plan.substeps;
      }
      return { debt, steps };
    };
    const sixty = await run(6, 1 / 60), oneTwenty = await run(12, 1 / 120);
    expect(sixty.steps).toBe(oneTwenty.steps);
    expect(sixty.debt).toBeCloseTo(oneTwenty.debt, 12);
  });

  it('refuses malformed density, deformation state and unrepresentable bounds', () => {
    expect(mpm3dStabilityBound(scene, grid,
      [{ ...particles[0], restVolumeM3: 0 }, particles[1]], limits).ok).toBe(false);
    expect(mpm3dStabilityBound(scene, grid,
      [{ ...particles[0], affine: [Infinity, ...Array(8).fill(0)] }, particles[1]], limits).ok).toBe(false);
    expect(planMpm3dTime(scene, params, grid, particles, limits, -1, 8).ok).toBe(false);
    expect(planMpm3dTime(scene, params, grid, particles, limits, 0.01, 0).ok).toBe(false);
  });
});
