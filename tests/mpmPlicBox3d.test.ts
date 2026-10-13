import { describe, expect, it } from 'vitest';
import { plicWaterVolumeInBox3d, plicWetRayDistance3d,
  reconstructPlicPlane3d } from './oracles/mpmPlicBox3d';

const cube = [1, 1, 1] as const;
const origin = [0, 0, 0] as const;

describe('bounded plane reconstruction on physical cut cells', () => {
  it('distinguishes near-face and far-face water at identical volume', () => {
    const plane = reconstructPlicPlane3d(cube, 0.25, [1, 0, 0]);
    expect(plane.offsetMetres).toBeCloseTo(0.25, 12);
    expect(plane.reconstructedVolumeCubicMetres).toBeCloseTo(0.25, 12);
    expect(plicWaterVolumeInBox3d(plane.normalUnit, plane.offsetMetres,
      [0.9, 0, 0], cube)).toBe(0);
    expect(plicWaterVolumeInBox3d(plane.normalUnit, plane.offsetMetres,
      origin, [0.1, 1, 1])).toBeCloseTo(0.1, 12);
  });

  it('matches an independent oblique tetrahedron and face prism', () => {
    const plane = reconstructPlicPlane3d(cube, 1 / 6, [1, 1, 1]);
    expect(plane.offsetMetres).toBeCloseTo(1 / Math.sqrt(3), 11);
    expect(plane.reconstructedVolumeCubicMetres).toBeCloseTo(1 / 6, 11);
    expect(plicWaterVolumeInBox3d(plane.normalUnit, plane.offsetMetres,
      [0.9, 0, 0], cube)).toBeCloseTo(0.1 ** 3 / 6, 11);
  });

  it('keeps a diagonal surface asymmetric across opposite face prisms', () => {
    const plane = reconstructPlicPlane3d(cube, 0.5, [1, 1, 0]);
    expect(plane.offsetMetres).toBeCloseTo(1 / Math.sqrt(2), 11);
    expect(plicWaterVolumeInBox3d(plane.normalUnit, plane.offsetMetres,
      [0.75, 0, 0], cube)).toBeCloseTo(0.03125, 11);
    expect(plicWaterVolumeInBox3d(plane.normalUnit, plane.offsetMetres,
      origin, [0.25, 1, 1])).toBeCloseTo(0.21875, 11);
  });

  it('handles exactly zero and negative normal components', () => {
    const plane = reconstructPlicPlane3d(cube, 0.5, [-1, 0, 0]);
    expect(plane.offsetMetres).toBeCloseTo(-0.5, 12);
    expect(plicWaterVolumeInBox3d(plane.normalUnit, plane.offsetMetres,
      [0.8, 0, 0], cube)).toBeCloseTo(0.2, 12);
    expect(plicWaterVolumeInBox3d(plane.normalUnit, plane.offsetMetres,
      origin, [0.2, 1, 1])).toBe(0);
  });

  it('reports axial distance to the interface only from wet points', () => {
    const plane = reconstructPlicPlane3d(cube, 0.5, [1, 1, 0]);
    const distance = plicWetRayDistance3d(plane, cube,
      [0.1, 0.2, 0.5], [1, 0, 0]);
    expect(distance).toBeCloseTo(0.7, 12);
    expect(distance).not.toBeCloseTo(0.7 / Math.sqrt(2), 6);
    expect(plicWetRayDistance3d(plane, cube,
      [0.1, 0.2, 0.5], [0, 0, 1])).toBeNull();
    expect(plicWetRayDistance3d(plane, cube,
      [0.8, 0.5, 0.5], [1, 0, 0])).toBeNull();
    expect(plicWetRayDistance3d(plane, cube,
      [0.1, 0.2, 0.5], [-1, 0, 0])).toBeNull();
  });

  it('does not turn a trace of water into a pressure cell at its dry centre', () => {
    const plane = reconstructPlicPlane3d(cube, 0.25, [0, 1, 0]);
    expect(plicWetRayDistance3d(plane, cube,
      [0.5, 0.5, 0.5], [0, 1, 0])).toBeNull();
    expect(plicWetRayDistance3d(plane, cube,
      [0.5, 0.1, 0.5], [0, 1, 0])).toBeCloseTo(0.15, 12);
    expect(plicWetRayDistance3d(plane, cube,
      [0.1, 0.1, 0.5], [1, 0, 0])).toBeNull();
  });

  it('rejects unresolved cells and ill-conditioned thin prisms', () => {
    expect(() => reconstructPlicPlane3d(cube, 0, [1, 0, 0]))
      .toThrow(/partial cell/);
    expect(() => reconstructPlicPlane3d(cube, 1e-7, [1, 0, 0]))
      .toThrow(/partial cell/);
    expect(() => reconstructPlicPlane3d(cube, 0.5, [1, 1e-6, 1e-6]))
      .toThrow(/Ill-conditioned/);
    const diagonal = reconstructPlicPlane3d(cube, 0.5, [1, 1, 0]);
    expect(() => plicWaterVolumeInBox3d(diagonal.normalUnit,
      diagonal.offsetMetres, [1 - 1e-6, 0, 0], cube))
      .toThrow(/Ill-conditioned/);
  });

  it('keeps conditioned unequal coefficients and normal scale invariant', () => {
    expect(plicWaterVolumeInBox3d([1, 0.01, 0.01], 0.25,
      origin, cube)).toBeCloseTo(0.24, 10);
    const ordinary = reconstructPlicPlane3d(cube, 0.5, [1, 1, 0]);
    const huge = reconstructPlicPlane3d(cube, 0.5, [1e100, 1e100, 0]);
    const tiny = reconstructPlicPlane3d(cube, 0.5, [1e-100, 1e-100, 0]);
    const subnormal = reconstructPlicPlane3d(cube, 0.5,
      [Number.MIN_VALUE, Number.MIN_VALUE, 0]);
    expect(huge.offsetMetres).toBeCloseTo(ordinary.offsetMetres, 12);
    expect(tiny.offsetMetres).toBeCloseTo(ordinary.offsetMetres, 12);
    expect(subnormal.normalUnit).toEqual(ordinary.normalUnit);
    expect(subnormal.offsetMetres).toBeCloseTo(ordinary.offsetMetres, 12);
    expect(plicWetRayDistance3d(subnormal, cube,
      [0.1, 0.2, 0.5], [Number.MIN_VALUE, 0, 0]))
      .toBeCloseTo(0.7, 12);
  });
});
