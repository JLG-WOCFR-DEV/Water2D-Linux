import { describe, expect, it } from 'vitest';
import { params } from '../src/next/params';
import {
  classifyWorldMass3d, collideExteriorBoxParticle3d, projectExteriorBoxNode3d,
  collideClosedWorldParticle3d, projectClosedWorldNode3d,
  packExteriorMpm3d, resolveExteriorBox3d,
} from '../src/next/mpm/exteriorBox3d';
import { packRadialGridForce3d } from '../src/next/mpm/radialGridForce3d';
import { packTransfer3d, type TransferParticle3d } from '../src/next/mpm/transfer3d';
import { planExteriorMpm3dTime, planMpm3dTime,
  runExteriorMpm3dTimePlan } from '../src/next/mpm/time3d';
import { refusal, success } from '../src/next/contracts/common';
import { validateTimePlan } from '../src/next/contracts/time';
import type { SceneDoc4 } from '../src/next/scene-v2/types';
import { freshPreviewGravityScene } from '../src/next/water/previewGravityScene';

const source = freshPreviewGravityScene();
const scene: SceneDoc4 = { ...source,
  tank: { ...source.tank, bounds: { min: [0.5, 0.8, 0.5], max: [1.5, 1.5, 1.5] } },
  world: { bounds: { min: [0, 0, 0], max: [2.4, 2.4, 2.4] }, boundary: 'closed',
    tankTopBoundary: 'open', exteriorColliderIds: ['plateau'] },
  colliders: [{ id: 'plateau', shape: { kind: 'box', halfExtentMetres: [0.9, 0.1, 0.9] },
    transform: { position: [1.2, 0.35, 1.2], orientation: [0, 0, 0, 1], scale: [1, 1, 1] },
    friction: 0 }],
};
const grid = { nodeDimensions: [25, 25, 25] as const,
  originMetres: [0, 0, 0] as const, cellSizeMetres: 0.1 };
const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
function particle(positionMetres: readonly [number, number, number], massKg: number): TransferParticle3d {
  return { positionMetres, velocityMPerSecond: [0, -1, 0], massKg,
    restVolumeM3: massKg / 1000, J: 1, affine: Array(9).fill(0), deformation: identity };
}

describe('RF-23 exterior plateau prototype', () => {
  it('resolves only a static axis-aligned box with grid clearance from world and tank', () => {
    const accepted = resolveExteriorBox3d(scene, params, grid);
    expect(accepted.ok).toBe(true);
    if (accepted.ok) {
      expect(accepted.value?.min[0]).toBeCloseTo(0.3);
      expect(accepted.value?.min[1]).toBeCloseTo(0.25);
      expect(accepted.value?.max[1]).toBeCloseTo(0.45);
    }
    expect(resolveExteriorBox3d({ ...scene, colliders: [{ ...scene.colliders[0], friction: 0.5 }] }, params, grid).ok).toBe(false);
    expect(resolveExteriorBox3d({ ...scene, colliders: [{ ...scene.colliders[0],
      transform: { ...scene.colliders[0].transform, orientation: [0, 0, 0.1, 0.995] } }] }, params, grid).ok).toBe(false);
    expect(resolveExteriorBox3d({ ...scene, colliders: [{ ...scene.colliders[0],
      transform: { ...scene.colliders[0].transform, position: [1.2, 0.65, 1.2] } }] }, params, grid).ok).toBe(false);
    expect(resolveExteriorBox3d({ ...scene, world: { ...scene.world, exteriorColliderIds: [] } }, params, grid)).toMatchObject({ ok: true, value: null });
  });

  it('projects top and side inward nodal momentum while leaving tangential motion', () => {
    const resolved = resolveExteriorBox3d(scene, params, grid);
    if (!resolved.ok || !resolved.value) throw new Error('fixture invalid');
    expect(projectExteriorBoxNode3d(resolved.value, [1.2, 0.5, 1.2], [0.5, -2, 0], 0.2, 0.1)).toMatchObject({
      ok: true, value: { velocityMPerSecond: [0.5, 0, 0], impulseKgMPerSecond: [0, 0.4, 0] },
    });
    expect(projectExteriorBoxNode3d(resolved.value, [0.2, 0.35, 1.2], [2, 0.3, 0], 0.2, 0.1)).toMatchObject({
      ok: true, value: { velocityMPerSecond: [0, 0.3, 0], impulseKgMPerSecond: [-0.4, 0, 0] },
    });
    expect(projectExteriorBoxNode3d(resolved.value, [1.2, 0.7, 1.2], [0, -2, 0], 0.2, 0.1)).toMatchObject({
      ok: true, value: { velocityMPerSecond: [0, -2, 0], impulseKgMPerSecond: [0, 0, 0] },
    });
  });

  it('sweeps a particle over the plateau rather than tunnelling through it', () => {
    const resolved = resolveExteriorBox3d(scene, params, grid);
    if (!resolved.ok || !resolved.value) throw new Error('fixture invalid');
    const hit = collideExteriorBoxParticle3d(resolved.value, [1.2, 0.48, 1.2],
      [1.25, 0.2, 1.2], [0.5, -2.8, 0], 0.2, 0.1);
    expect(hit.ok).toBe(true);
    if (!hit.ok) return;
    expect(hit.value.face).toBe('y-max');
    expect(hit.value.positionMetres[1]).toBeGreaterThan(resolved.value.max[1]);
    expect(hit.value.velocityMPerSecond).toEqual([0.5, 0, 0]);
    expect(hit.value.impulseKgMPerSecond[1]).toBeCloseTo(0.56);
    const side = collideExteriorBoxParticle3d(resolved.value, [0.1, 0.35, 1.2],
      [0.6, 0.35, 1.2], [5, 0, 0], 0.2, 0.1);
    expect(side).toMatchObject({ ok: true, value: { face: 'x-min',
      velocityMPerSecond: [0, 0, 0], impulseKgMPerSecond: [-1, 0, 0] } });
    expect(collideExteriorBoxParticle3d(resolved.value, [0.1, 0.65, 1.2],
      [0.6, 0.15, 1.2], [5, -5, 0], 0.2, 0.1)).toMatchObject({ ok: false, code: 'unsupported' });
    expect(collideExteriorBoxParticle3d(resolved.value, [1.2, 0.3, 1.2],
      [1.2, 0.2, 1.2], [0, -1, 0], 0.2, 0.1).ok).toBe(false);
  });

  it('reacts at each closed-world normal and handles simultaneous corner exit', () => {
    const bounds = scene.world.bounds;
    const cornerNode = projectClosedWorldNode3d(bounds, [0, 1, 2.4], [-2, 0.5, 3], 0.2, 0.1);
    expect(cornerNode).toMatchObject({ ok: true, value: { velocityMPerSecond: [0, 0.5, 0] } });
    if (cornerNode.ok) {
      expect(cornerNode.value.impulseKgMPerSecond[0]).toBeCloseTo(0.4);
      expect(cornerNode.value.impulseKgMPerSecond[2]).toBeCloseTo(-0.6);
    }
    expect(projectClosedWorldNode3d(bounds, [1, 0, 1], [0.3, -2, 0], 0.2, 0.1))
      .toMatchObject({ ok: true, value: { velocityMPerSecond: [0.3, 0, 0] } });
    expect(projectClosedWorldNode3d(bounds, [1, 2.4, 1], [0.3, 2, 0], 0.2, 0.1))
      .toMatchObject({ ok: true, value: { velocityMPerSecond: [0.3, 0, 0] } });
    const impact = collideClosedWorldParticle3d(bounds, [0.01, 1, 2.39],
      [-0.02, 1.01, 2.42], [-2, 1, 3], 0.2, 0.1);
    expect(impact).toMatchObject({ ok: true, value: { contacts: 2,
      velocityMPerSecond: [0, 1, 0] } });
    if (impact.ok) {
      expect(impact.value.impulseKgMPerSecond[0]).toBeCloseTo(0.4);
      expect(impact.value.impulseKgMPerSecond[2]).toBeCloseTo(-0.6);
      expect(impact.value.positionMetres[0]).toBeGreaterThan(bounds.min[0]);
      expect(impact.value.positionMetres[2]).toBeLessThan(bounds.max[2]);
      expect(Math.fround(impact.value.positionMetres[2])).toBeLessThanOrEqual(bounds.max[2]);
    }
    expect(collideClosedWorldParticle3d(bounds, [-0.01, 1, 1], [0, 1, 1],
      [1, 0, 0], 0.2, 0.1)).toMatchObject({ ok: false, code: 'invalid-input' });
  });

  it('classifies tank, exterior and above-rim mass without losing water', () => {
    const masses = classifyWorldMass3d(scene, [particle([1.1, 1.2, 1.1], 0.2),
      particle([1.1, 0.48, 1.1], 0.3), particle([1.1, 1.8, 1.1], 0.4)]);
    expect(masses.ok).toBe(true);
    if (!masses.ok) return;
    expect(masses.value).toEqual({ worldKg: 0.9, tankKg: 0.2, exteriorKg: 0.7, aboveRimKg: 0.4 });
    expect(masses.value.tankKg + masses.value.exteriorKg).toBeCloseTo(masses.value.worldKg, 12);
    expect(classifyWorldMass3d(scene, [particle([2.5, 1, 1], 0.2)]).ok).toBe(false);
  });

  it('requires the explicitly chained exterior packet for GPU work', () => {
    expect(packRadialGridForce3d(scene, params, grid, 0.005)).toMatchObject({ ok: false, code: 'unsupported' });
    const limits = { bulkModulusPa: 1000, jBounds: [0.5, 1.5] as const,
      nodeOccupancyMax: 1, massMaxKg: 0.3, restVolumeMaxM3: 0.0003,
      speedMaxMPerSecond: 3, affineMaxPerSecond: 10 };
    expect(packTransfer3d(scene, params, grid, 0.005,
      [particle([1.1, 1.2, 1.1], 0.2)], limits)).toMatchObject({ ok: false, code: 'unsupported' });
    const chained = packExteriorMpm3d(scene, params, grid, 0.005,
      [particle([1.1, 1.2, 1.1], 0.2)], limits);
    expect(chained.ok).toBe(true);
    if (!chained.ok) return;
    expect(chained.value.transfer.slots).toBe(chained.value.radial.slots);
    expect(chained.value.colliderUniform.byteLength).toBe(112);
    const f = new Float32Array(chained.value.colliderUniform);
    expect(f[1]).toBeCloseTo(0.25);
    expect(f[5]).toBeCloseTo(0.45);
    expect(new Uint32Array(chained.value.colliderUniform).slice(12, 16)).toEqual(new Uint32Array([25, 25, 25, 1]));
    expect(f.slice(20, 23)).toEqual(new Float32Array([0, 0, 0]));
    expect(f.slice(24, 27)).toEqual(new Float32Array([2.4, 2.4, 2.4]));
    expect(packExteriorMpm3d(scene, params, grid, 0.005,
      [particle([1.1, 0.35, 1.1], 0.2)], limits)).toMatchObject({ ok: false, code: 'invalid-input' });
  });

  it('admits exterior time through the complete packet and keeps refused candidates unpublished', async () => {
    const limits = { bulkModulusPa: 1000, jBounds: [0.5, 1.5] as const,
      nodeOccupancyMax: 1, massMaxKg: 0.3, restVolumeMaxM3: 0.0003,
      speedMaxMPerSecond: 3, affineMaxPerSecond: 10 };
    const sourceParticle = particle([1.1, 1.2, 1.1], 0.2);
    expect(planMpm3dTime(scene, params, grid, [sourceParticle], limits, 0.02, 3))
      .toMatchObject({ ok: false, code: 'unsupported' });
    const admission = planExteriorMpm3dTime(scene, params, grid,
      [sourceParticle], limits, 0.02, 3);
    expect(admission.ok).toBe(true);
    if (!admission.ok) return;
    expect(admission.value.firstStepPacket?.box.id).toBe('plateau');
    expect(admission.value.firstStepPacket?.colliderUniform.byteLength).toBe(112);
    expect(validateTimePlan(admission.value.plan).ok).toBe(true);
    const capped = planExteriorMpm3dTime(scene, params, grid,
      [sourceParticle], limits, 0.02, 3, 0.002);
    expect(capped.ok).toBe(true);
    if (capped.ok) {
      expect(capped.value.plan.substeps).toBe(3);
      expect(capped.value.plan.substepSeconds).toBeLessThanOrEqual(0.002);
      expect(capped.value.plan.substepSeconds).toBeLessThan(admission.value.plan.substepSeconds);
    }
    expect(planExteriorMpm3dTime(scene, params, grid,
      [sourceParticle], limits, 0.02, 3, 0)).toMatchObject({ ok: false, code: 'invalid-input' });
    const moved = particle([1.8, 1.2, 1.1], 0.2);
    const accepted = await runExteriorMpm3dTimePlan(scene, params, grid,
      [sourceParticle], limits, 0.02, 3, (packet, _current, index) => {
        expect(packet.transfer.slots).toBe(packet.radial.slots);
        return index === 0 ? success([moved]) : refusal('overflow', 'Injected GPU refusal');
      });
    expect(accepted).toMatchObject({ ok: true, value: { particles: [moved],
      plan: { substeps: 1 }, stop: { kind: 'step', code: 'overflow' } } });
    if (accepted.ok) {
      expect(validateTimePlan(accepted.value.plan).ok).toBe(true);
      expect(accepted.value.plan.encodedSeconds + accepted.value.plan.returnedSeconds).toBe(0.02);
    }
    const invalid = await runExteriorMpm3dTimePlan(scene, params, grid,
      [sourceParticle], limits, 0.02, 3,
      () => success([particle([1.1, 0.35, 1.1], 0.2)]));
    expect(invalid).toMatchObject({ ok: true, value: { particles: [sourceParticle],
      plan: { substeps: 0, returnedSeconds: 0.02 },
      stop: { kind: 'candidate', code: 'invalid-input' } } });
    const changedMass = await runExteriorMpm3dTimePlan(scene, params, grid,
      [sourceParticle], limits, 0.02, 3,
      () => success([particle([1.8, 1.2, 1.1], 0.19)]));
    expect(changedMass).toMatchObject({ ok: true, value: { particles: [sourceParticle],
      plan: { substeps: 0 }, stop: { kind: 'candidate', code: 'invalid-input' } } });
    const mutatedThenRefused = await runExteriorMpm3dTimePlan(scene, params, grid,
      [sourceParticle], limits, 0.02, 3, (_packet, callbackSource) => {
        (callbackSource[0].positionMetres as unknown as number[])[0] = 2.2;
        return refusal('faulted', 'Injected GPU failure');
      });
    expect(mutatedThenRefused).toMatchObject({ ok: true, value: { particles: [sourceParticle],
      plan: { substeps: 0 }, stop: { kind: 'step', code: 'faulted' } } });
    expect(sourceParticle.positionMetres[0]).toBe(1.1);
  });
});
