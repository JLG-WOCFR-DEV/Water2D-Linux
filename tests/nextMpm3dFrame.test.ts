import { describe, expect, it } from 'vitest';
import { refusal, success } from '../src/next/contracts/common';
import { advanceExteriorMpm3dFrame, type ExteriorMpm3dFrameState } from '../src/next/mpm/frame3d';
import type { TransferParticle3d } from '../src/next/mpm/transfer3d';
import { params } from '../src/next/params';
import type { SceneDoc4 } from '../src/next/scene-v2/types';
import { freshPreviewGravityScene } from '../src/next/water/previewGravityScene';

const source = freshPreviewGravityScene();
const scene: SceneDoc4 = { ...source,
  gravityMPerSecond2: [0, 0, 0],
  tank: { ...source.tank, bounds: { min: [0.5, 0.8, 0.5], max: [1.5, 1.5, 1.5] } },
  world: { bounds: { min: [0, 0, 0], max: [2.4, 2.4, 2.4] }, boundary: 'closed',
    tankTopBoundary: 'open', exteriorColliderIds: ['plateau'] },
  colliders: [{ id: 'plateau', shape: { kind: 'box', halfExtentMetres: [0.9, 0.1, 0.9] },
    transform: { position: [1.2, 0.35, 1.2], orientation: [0, 0, 0, 1], scale: [1, 1, 1] },
    friction: 0 }],
};
const grid = { nodeDimensions: [25, 25, 25] as const,
  originMetres: [0, 0, 0] as const, cellSizeMetres: 0.1 };
const limits = { bulkModulusPa: 10000, jBounds: [0.2, 2] as const,
  nodeOccupancyMax: 1, massMaxKg: 0.3, restVolumeMaxM3: 0.0003,
  speedMaxMPerSecond: 8, affineMaxPerSecond: 150 };
const particle: TransferParticle3d = { positionMetres: [1.1, 1.2, 1.1],
  velocityMPerSecond: [0, 0, 0], massKg: 0.2, restVolumeM3: 0.0002,
  J: 1, affine: Array(9).fill(0), deformation: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
const initial = (): ExteriorMpm3dFrameState => ({ particles: [particle],
  debtSeconds: 0, completedSeconds: 0, tick: 0 });
const take = <T>(result: { ok: true; value: T } | { ok: false; detail: string }): T => {
  if (!result.ok) throw Error(result.detail);
  return result.value;
};

describe('RF-23 exterior MPM frame accumulator', () => {
  it('returns remaining time at a step budget and carries it into the next frame', async () => {
    const first = take(await advanceExteriorMpm3dFrame(scene, params, grid,
      initial(), limits, 0.02, 2, (_packet, particles) => success(particles), 0.002));
    expect(first.accepted).toHaveLength(2);
    expect(first.budgetUsed).toBe(true);
    expect(first.state.tick).toBe(2);
    expect(first.state.debtSeconds).toBeGreaterThan(0.015);
    expect(first.encodedSeconds + first.returnedSeconds).toBeCloseTo(0.02, 12);
    const next = take(await advanceExteriorMpm3dFrame(scene, params, grid,
      first.state, limits, 0, 2, (_packet, particles) => success(particles), 0.002));
    expect(next.state.tick).toBe(4);
    expect(next.state.completedSeconds + next.state.debtSeconds).toBeCloseTo(0.02, 12);
  });

  it('keeps the last accepted state and the unconsumed time after a rejected GPU candidate', async () => {
    const seen: number[] = [];
    const outcome = take(await advanceExteriorMpm3dFrame(scene, params, grid,
      initial(), limits, 0.02, 8, (_packet, particles, tick) => {
        seen.push(tick);
        if (tick === 2) return refusal('faulted', 'Injected GPU completion failure');
        return success(particles.map(item => ({ ...item,
          positionMetres: [item.positionMetres[0] + 0.001,
            item.positionMetres[1], item.positionMetres[2]] as const })));
      }, 0.002));
    expect(seen).toEqual([0, 1, 2]);
    expect(outcome.stop).toMatchObject({ kind: 'step', code: 'faulted' });
    expect(outcome.accepted).toHaveLength(2);
    expect(outcome.state.tick).toBe(2);
    expect(outcome.state.particles[0].positionMetres[0]).toBeCloseTo(1.102, 12);
    expect(particle.positionMetres[0]).toBe(1.1);
    expect(outcome.state.completedSeconds + outcome.state.debtSeconds).toBeCloseTo(0.02, 12);
  });

  it('gives 60 and 120 Hz the same accepted steps and debt for the same physical request', async () => {
    const run = async (frames: number, seconds: number) => {
      let state = initial();
      for (let frame = 0; frame < frames; frame++) {
        const outcome = take(await advanceExteriorMpm3dFrame(scene, params, grid,
          state, limits, seconds, 24, (_packet, particles) => success(particles), 0.002));
        expect(outcome.stop).toBeNull();
        state = outcome.state;
      }
      expect(state.completedSeconds + state.debtSeconds).toBeCloseTo(0.1, 12);
      return state;
    };
    const sixty = await run(6, 1 / 60), oneTwenty = await run(12, 1 / 120);
    expect(sixty.tick).toBe(oneTwenty.tick);
    expect(sixty.completedSeconds).toBe(oneTwenty.completedSeconds);
    expect(sixty.debtSeconds).toBeCloseTo(oneTwenty.debtSeconds, 12);
  });

  it('rejects an invalid frame before invoking a GPU step', async () => {
    let calls = 0;
    const outcome = await advanceExteriorMpm3dFrame(scene, params, grid,
      { ...initial(), tick: -1 }, limits, 0.01, 8,
      () => { calls++; return success([particle]); }, 0.002);
    expect(outcome).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(calls).toBe(0);
  });
});
