import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../src/next/contracts/common';
import { encodeGravityFields, GRAVITY_FIELDS_BYTES } from '../src/next/liquid/apic/gravityFields';
import { apicLayout, DEFAULT_TIER, toCells } from '../src/next/liquid/apic/layout';
import { productBaseScene } from '../src/next/liquid/productTank';
import { referenceGravityFieldAcceleration } from '../src/next/scene-v2/gravity';
import type { GravityField } from '../src/next/scene-v2/types';

const scene = {
  ...productBaseScene(),
  world: {
    ...productBaseScene().world,
    bounds: { min: [-0.5, -0.1, -0.4] as Vec3, max: [0.5, 0.6, 0.4] as Vec3 },
  },
};
const laid = apicLayout(scene, DEFAULT_TIER);
if (!laid.ok) throw new Error(laid.detail);
const layout = laid.value;
const field = (patch: Partial<GravityField> = {}): GravityField => ({
  id: 'attractor',
  kind: 'attractor',
  centerMetres: [0, 0.2, 0],
  rangeMetres: 0.3,
  softeningMetres: 0.03,
  maxAccelerationMPerSecond2: 9.81,
  profile: 'softened-quadratic-v1',
  contribution: 'external',
  affectOutsideTank: false,
  affectFluid: true,
  affectBodies: true,
  enabled: true,
  ...patch,
});
function encoded(fields: readonly GravityField[]) {
  const result = encodeGravityFields(fields, scene, layout);
  if (!result.ok) throw new Error(result.detail);
  return result.value;
}
/** Independent evaluator of the GPU ABI, including its grid-space bounds and category bits. SI output. */
function evaluate(data: ArrayBuffer, position: Vec3, target: 'fluid' | 'body'): number[] {
  const f = new Float32Array(data),
    count = new Uint32Array(data)[0],
    point = toCells(layout, position),
    out = [0, 0, 0];
  if (point.some((v, a) => v < f[4 + a] || v > f[8 + a])) return out;
  for (let i = 0; i < count; i++) {
    const o = 20 + i * 8,
      flags = f[o + 6];
    if (!(flags & (target === 'fluid' ? 1 : 2))) continue;
    const d = point.map((v, a) => v - f[o + a]),
      radius = Math.hypot(...d),
      range = f[o + 3],
      softening = f[o + 5];
    if (radius === 0 || radius >= range) continue;
    const fade =
      flags & 4
        ? 1
        : Math.min(
            1,
            Math.max(0, Math.min(...point.flatMap((v, a) => [v - f[12 + a], f[16 + a] - v]))) / softening,
          );
    const acceleration = (f[o + 4] * fade * (1 - radius / range) ** 2) / Math.max(radius, softening);
    for (let a = 0; a < 3; a++) out[a] += d[a] * acceleration * layout.dxMetres;
  }
  return out;
}

describe('APIC gravity field GPU encoding', () => {
  it('matches the SI reference at the centre, softening, range, tank fade, outside tank and world, for both targets', () => {
    const fields = [
      field(),
      field({
        id: 'repulsor',
        kind: 'repulsor',
        centerMetres: [0.1, 0.25, 0],
        affectFluid: false,
        affectOutsideTank: true,
      }),
      field({ id: 'fluid-only', centerMetres: [-0.1, 0.1, 0.1], affectBodies: false }),
      field({ id: 'disabled', enabled: false }),
    ];
    const data = encoded(fields);
    expect(data.byteLength).toBe(GRAVITY_FIELDS_BYTES);
    expect(new Uint32Array(data)[0]).toBe(3);
    for (const target of ['fluid', 'body'] as const)
      for (const position of [
        [0, 0.2, 0],
        [0.001, 0.2, 0],
        [0.03, 0.2, 0],
        [0.12, 0.24, -0.05],
        [0.3, 0.2, 0],
        [0, 0.005, 0],
        [0, 0, 0],
        [0, -0.01, 0],
        [0.1, 0.41, 0],
        [0, 0.7, 0],
      ] as Vec3[]) {
        const reference = fields.reduce(
          (sum, item) => {
            const a = referenceGravityFieldAcceleration(item, scene, position, target);
            return sum.map((v, axis) => v + a[axis]);
          },
          [0, 0, 0],
        );
        evaluate(data, position, target).forEach((v, axis) => expect(v).toBeCloseTo(reference[axis], 5));
      }
  });
  it('preserves active order, signed strengths, masks and clears unused records on replacement', () => {
    const a = field(),
      b = field({ id: 'b', kind: 'repulsor', affectFluid: false, affectOutsideTank: true });
    const f = new Float32Array(
      encoded([
        field({ id: 'off', enabled: false }),
        a,
        field({ id: 'zero', maxAccelerationMPerSecond2: 0 }),
        b,
      ]),
    );
    expect(f[24]).toBeCloseTo(-9.81 / layout.dxMetres, 4);
    expect(f[32]).toBeCloseTo(9.81 / layout.dxMetres, 4);
    expect(f[26]).toBe(3);
    expect(f[34]).toBe(6);
    expect(Array.from(f.slice(36))).toEqual(Array(16).fill(0));
    expect(new Uint32Array(encoded([]))[0]).toBe(0);
  });
  it('uses codec admission and refuses excess fields without silently truncating disabled records', () => {
    for (const patch of [
      { profile: 'inverse-square' },
      { softeningMetres: 0 },
      { softeningMetres: 0.4 },
      { enabled: 1 },
      { maxAccelerationMPerSecond2: NaN },
      { centerMetres: [1, 0, 0] },
      { affectFluid: false, affectBodies: false },
      { extra: true },
    ]) {
      expect(encodeGravityFields([{ ...field(), ...patch }], scene, layout)).toMatchObject({
        ok: false,
        code: 'invalid-input',
      });
    }
    expect(encodeGravityFields([field(), field()], scene, layout)).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
    expect(encodeGravityFields([field({ id: scene.fluidMaterials[0].id })], scene, layout)).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
    expect(
      encodeGravityFields(
        Array.from({ length: 5 }, (_, i) => field({ id: `f${i}`, enabled: false })),
        scene,
        layout,
      ),
    ).toMatchObject({ ok: false, code: 'budget', detail: expect.stringContaining('4') });
    expect(encodeGravityFields(new Array(1), scene, layout)).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
  });
});
