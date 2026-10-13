import { describe, expect, it } from 'vitest';
import { packRadialGridForce3d, RADIAL_GRID_3D_LIMITS,
  validateGridImpulses3d } from '../src/next/mpm/radialGridForce3d';
import { params } from '../src/next/params';
import type { GravityField, SceneDoc4 } from '../src/next/scene-v2';
import { freshPreviewGravityScene } from '../src/next/water/previewGravityScene';

const bounds = { min: [0, 0, 0], max: [2.4, 2.4, 2.4] } as const;
const grid = { nodeDimensions: [25, 25, 25], originMetres: [0, 0, 0], cellSizeMetres: 0.1 } as const;
const field: GravityField = { id: 'push', kind: 'repulsor', centerMetres: [1, 1, 1], rangeMetres: 0.8,
  softeningMetres: 0.1, maxAccelerationMPerSecond2: 4, profile: 'softened-quadratic-v1',
  contribution: 'external', affectOutsideTank: true, affectFluid: true, affectBodies: false, enabled: true };
function scene(fields: readonly GravityField[] = [field]): SceneDoc4 {
  const source = freshPreviewGravityScene();
  return { ...source, world: { bounds, boundary: 'closed', tankTopBoundary: 'open', exteriorColliderIds: [] },
    tank: { ...source.tank, bounds: { min: [0.5, 0.5, 0.5], max: [1.5, 1.5, 1.5] } },
    gravityMPerSecond2: [0, -9.81, 0], gravityFields: fields };
}

describe('RF-23 bounded SI 3D radial grid force packet', () => {
  it('packs v4 world, tank, gravity and persistent field without unit conversion', () => {
    const input = scene(), original = structuredClone(input);
    const packed = packRadialGridForce3d(input, params, grid, 0.005);
    expect(packed.ok).toBe(true);
    if (!packed.ok) return;
    expect(packed.value.slots).toBe(31250);
    const f = new Float32Array(packed.value.uniform), u = new Uint32Array(packed.value.uniform);
    expect(f.slice(0, 3)).toEqual(new Float32Array([0, 0, 0]));
    expect(f.slice(4, 7)).toEqual(new Float32Array([2.4, 2.4, 2.4]));
    expect(f.slice(8, 11)).toEqual(new Float32Array([0.5, 0.5, 0.5]));
    expect(f.slice(12, 15)).toEqual(new Float32Array([1.5, 1.5, 1.5]));
    expect(u.slice(20, 23)).toEqual(new Uint32Array([25, 25, 25]));
    expect(f[24]).toBeCloseTo(0.005, 8);
    expect(f.slice(25, 28)).toEqual(new Float32Array([0, -9.81, 0]));
    expect(u[28]).toBe(31250); expect(u[29]).toBe(1); expect(u[30]).toBe(1);
    expect(packed.value.fields.slice(0, 4)).toEqual(new Float32Array([1, 1, 1, 0.8]));
    expect(packed.value.fields.slice(4, 7)).toEqual(new Float32Array([0.1, 4, 1]));
    expect(packed.value.fields.slice(8, 12)).toEqual(new Float32Array([1, 0, 1, 1]));
    expect(input).toEqual(original);
  });
  it('admits zero fields with a nonempty binding allocation', () => {
    const packed = packRadialGridForce3d(scene([]), params, grid, 0.01);
    expect(packed.ok).toBe(true);
    if (packed.ok) {
      expect(new Uint32Array(packed.value.uniform)[29]).toBe(0);
      expect(packed.value.fields).toEqual(new Float32Array(12));
    }
  });
  it('packs a transient impulse separately from persistent gravity fields', () => {
    const command = { kind: 'impulse' as const, centerMetres: [1, 1.2, 1] as const,
      radiusMetres: 0.4, deltaVelocityMPerSecond: [0, 2, 0] as const };
    const original = structuredClone(command);
    const packed = packRadialGridForce3d(scene([]), params, grid, 0.005, [command]);
    expect(packed.ok).toBe(true);
    if (!packed.ok) return;
    expect(new Uint32Array(packed.value.uniform)[31]).toBe(1);
    expect(packed.value.impulses.slice(0, 8)).toEqual(
      new Float32Array([1, 1.2, 1, 0.4, 0, 2, 0, 0]));
    expect(packed.value.impulses.slice(8)).toEqual(new Float32Array(24));
    expect(command).toEqual(original);
    expect(packRadialGridForce3d(scene([]), params, grid, 0.005,
      Array(5).fill(command))).toMatchObject({ ok: false, code: 'budget' });
    expect(packRadialGridForce3d(scene([]), params, grid, 0.005,
      [{ ...command, radiusMetres: 0 }])).toMatchObject({ ok: false, code: 'invalid-input' });
  });
  it('refuses sparse or nonnumeric runtime impulse data before GPU packing', () => {
    const command = { kind: 'impulse' as const, centerMetres: [1, 1, 1] as const,
      radiusMetres: 0.3, deltaVelocityMPerSecond: [0, 1, 0] as const };
    const sparse = new Array<typeof command>(1);
    expect(validateGridImpulses3d(sparse)).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(packRadialGridForce3d(scene([]), params, grid, 0.005, sparse))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(validateGridImpulses3d([{ ...command,
      centerMetres: [1, undefined, 1] } as unknown as typeof command]))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(validateGridImpulses3d([{ ...command,
      deltaVelocityMPerSecond: [0, '2', 0] } as unknown as typeof command]))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(validateGridImpulses3d([{ ...command,
      radiusMetres: 1e-100 }])).toMatchObject({ ok: false, code: 'invalid-input' });
  });
  it('encodes the tank lid independently of world boundaries', () => {
    const open = scene([]);
    const closed = { ...open, world: { ...open.world, tankTopBoundary: 'closed' as const } };
    const packed = packRadialGridForce3d(closed, params, grid, 0.005);
    expect(packed.ok).toBe(true);
    if (packed.ok) expect(new Uint32Array(packed.value.uniform)[30]).toBe(0);
  });
  it('rejects lost world, wrong scene dimension and invalid field data', () => {
    expect(packRadialGridForce3d(scene(), params, { ...grid, nodeDimensions: [20, 20, 20] }, 0.005))
      .toEqual(expect.objectContaining({ ok: false, code: 'unsupported' }));
    expect(packRadialGridForce3d({ ...scene(), dimension: 2 }, params, grid, 0.005).ok).toBe(false);
    expect(packRadialGridForce3d(scene([{ ...field, maxAccelerationMPerSecond2: Infinity }]), params, grid, 0.005))
      .toEqual(expect.objectContaining({ ok: false, code: 'invalid-input' }));
  });
  it('bounds timestep, field count and grid memory before allocation', () => {
    expect(packRadialGridForce3d(scene(), params, grid, 0).ok).toBe(false);
    expect(packRadialGridForce3d(scene(), params, { ...grid, cellSizeMetres: 1e-50 }, 0.005).ok).toBe(false);
    expect(packRadialGridForce3d(scene(), params, grid, 1e-50).ok).toBe(false);
    expect(packRadialGridForce3d(scene(), params, grid, RADIAL_GRID_3D_LIMITS.maxDtSeconds + 0.001).ok).toBe(false);
    const tooMany = Array.from({ length: 9 }, (_, index) => ({ ...field, id: `field-${index}` }));
    expect(packRadialGridForce3d(scene(tooMany), params, grid, 0.005))
      .toEqual(expect.objectContaining({ ok: false, code: 'budget' }));
    expect(packRadialGridForce3d(scene(), params, { ...grid, nodeDimensions: [64, 64, 64] }, 0.005))
      .toEqual(expect.objectContaining({ ok: false, code: 'budget' }));
  });
});
