import { describe, expect, it } from 'vitest';
import { plicFacePartition3d, plicFacePartitionGeometry3d,
  plicFreeFacet3d, plicLiquidBoundary3d,
  plicSharedWetFaceArea3d,
  plicWetFaceArea3d, plicWetFaceGeometry3d } from '../src/next/mpm/plicWetFaceArea3d';

describe('PLIC wet area on a physical face', () => {
  it('matches the triangular cut x+y+z ≤ 1 on all six cube faces', () => {
    const plane = { normalUnit: [1 / Math.sqrt(3), 1 / Math.sqrt(3),
      1 / Math.sqrt(3)] as const, offsetMetres: 1 / Math.sqrt(3) };
    for (const axis of [0, 1, 2] as const) {
      expect(plicWetFaceArea3d(plane, [1, 1, 1], axis, 'min'))
        .toBeCloseTo(0.5, 12);
      expect(plicWetFaceArea3d(plane, [1, 1, 1], axis, 'max'))
        .toBe(0);
    }
  });

  it('scales as area and keeps an axis-aligned layer exact', () => {
    const plane = { normalUnit: [0, 1, 0] as const,
      offsetMetres: 0.4 };
    expect(plicWetFaceArea3d(plane, [2, 1, 3], 0, 'min'))
      .toBeCloseTo(1.2, 12);
    expect(plicWetFaceArea3d(plane, [2, 1, 3], 0, 'max'))
      .toBeCloseTo(1.2, 12);
    expect(plicWetFaceArea3d(plane, [2, 1, 3], 1, 'min')).toBe(6);
    expect(plicWetFaceArea3d(plane, [2, 1, 3], 1, 'max')).toBe(0);
    expect(plicWetFaceArea3d({ ...plane, offsetMetres: 1.2 },
      [6, 3, 9], 0, 'min')).toBeCloseTo(10.8, 11);
  });

  it('locates the centroid of each wetted physical face', () => {
    const layer = { normalUnit: [0, 1, 0] as const,
      offsetMetres: 0.5 };
    expect(plicWetFaceGeometry3d(layer, [2, 1, 3], 0, 'max'))
      .toEqual({ areaSquareMetres: 1.5,
        centroidLocalMetres: [2, 0.25, 1.5] });
    expect(plicWetFaceGeometry3d(layer, [2, 1, 3], 1, 'min'))
      .toEqual({ areaSquareMetres: 6,
        centroidLocalMetres: [1, 0, 1.5] });
    expect(plicWetFaceGeometry3d(layer, [2, 1, 3], 1, 'max'))
      .toEqual({ areaSquareMetres: 0, centroidLocalMetres: null });
    const scale = 1 / Math.sqrt(3);
    const tetrahedron = { normalUnit: [scale, scale, scale] as const,
      offsetMetres: scale };
    expect(plicWetFaceGeometry3d(tetrahedron, [1, 1, 1], 0, 'min'))
      .toEqual({ areaSquareMetres: 0.5,
        centroidLocalMetres: [0, 1 / 3, 1 / 3] });
  });

  it('intersects wet patches instead of taking the lesser area', () => {
    const lower = { normalUnit: [0, 1, 0] as const,
      offsetMetres: 0.5 };
    const upper = { normalUnit: [0, -1, 0] as const,
      offsetMetres: -0.5 };
    const overlap = { normalUnit: [0, -1, 0] as const,
      offsetMetres: -0.25 };
    expect(plicWetFaceArea3d(lower, [1, 1, 1], 0, 'max')).toBe(0.5);
    expect(plicWetFaceArea3d(upper, [1, 1, 1], 0, 'min')).toBe(0.5);
    expect(plicSharedWetFaceArea3d(lower, [1, 1, 1],
      upper, [1, 1, 1], 0)).toBe(0);
    expect(plicSharedWetFaceArea3d(lower, [1, 1, 1],
      overlap, [1, 1, 1], 0)).toBeCloseTo(0.25, 12);
    expect(plicFacePartition3d({ kind: 'partial', plane: lower }, [1, 1, 1],
      { kind: 'partial', plane: upper }, [1, 1, 1], 0)).toEqual({
      waterWaterSquareMetres: 0,
      waterAirSquareMetres: 0.5,
      airWaterSquareMetres: 0.5,
      airAirSquareMetres: 0,
    });
    expect(plicFacePartition3d({ kind: 'partial', plane: lower }, [1, 1, 1],
      { kind: 'partial', plane: overlap }, [1, 1, 1], 0)).toEqual({
      waterWaterSquareMetres: 0.25,
      waterAirSquareMetres: 0.25,
      airWaterSquareMetres: 0.5,
      airAirSquareMetres: 0,
    });
  });

  it('locates four shared-face phases and closes their first moments', () => {
    const lower = { kind: 'partial' as const,
      plane: { normalUnit: [0, 1, 0] as const,
        offsetMetres: 0.5 } };
    const upper = { kind: 'partial' as const,
      plane: { normalUnit: [0, -1, 0] as const,
        offsetMetres: -0.25 } };
    const result = plicFacePartitionGeometry3d(lower, [1, 1, 1],
      upper, [1, 1, 1], 0);
    expect(result).toEqual({
      waterWater: { areaSquareMetres: 0.25,
        centroidLocalMetres: [1, 0.375, 0.5] },
      waterAir: { areaSquareMetres: 0.25,
        centroidLocalMetres: [1, 0.125, 0.5] },
      airWater: { areaSquareMetres: 0.5,
        centroidLocalMetres: [1, 0.75, 0.5] },
      airAir: { areaSquareMetres: 0,
        centroidLocalMetres: null },
    });
    const patches = Object.values(result);
    expect(patches.reduce((total, patch) => total
      + patch.areaSquareMetres, 0)).toBe(1);
    for (const axis of [1, 2])
      expect(patches.reduce((total, patch) => total
        + patch.areaSquareMetres
          * (patch.centroidLocalMetres?.[axis] ?? 0), 0))
        .toBeCloseTo(0.5, 12);
  });

  it('uses the first cell frame when normal cell widths differ', () => {
    const layer = { kind: 'partial' as const, plane: {
      normalUnit: [0, 1, 0] as const,
      offsetMetres: 0.5,
    } };
    const result = plicFacePartitionGeometry3d(layer, [2, 1, 1],
      layer, [3, 1, 1], 0);
    expect(result.waterWater).toEqual({ areaSquareMetres: 0.5,
      centroidLocalMetres: [2, 0.25, 0.5] });
    expect(result.waterAir.areaSquareMetres).toBe(0);
    expect(result.airWater.areaSquareMetres).toBe(0);
    expect(result.airAir).toEqual({ areaSquareMetres: 0.5,
      centroidLocalMetres: [2, 0.75, 0.5] });
  });

  it('shares one oblique wet triangle across neighboring local frames', () => {
    const scale = 1 / Math.sqrt(3);
    const first = { kind: 'partial' as const, plane: {
      normalUnit: [scale, scale, scale] as const,
      offsetMetres: 1.25 * scale,
    } };
    // Preserve the exact f64 face trace after shifting the local origin.
    const second = { kind: 'partial' as const, plane: {
      normalUnit: [scale, scale, scale] as const,
      offsetMetres: 1.25 * scale - scale,
    } };
    const result = plicFacePartitionGeometry3d(first, [1, 1, 1],
      second, [1, 1, 1], 0);
    expect(result.waterWater.areaSquareMetres).toBeCloseTo(1 / 32, 12);
    expect(result.waterWater.centroidLocalMetres?.[0]).toBe(1);
    expect(result.waterWater.centroidLocalMetres?.[1])
      .toBeCloseTo(1 / 12, 12);
    expect(result.waterWater.centroidLocalMetres?.[2])
      .toBeCloseTo(1 / 12, 12);
    expect(result.waterAir.areaSquareMetres).toBeCloseTo(0, 12);
    expect(result.airWater.areaSquareMetres).toBeCloseTo(0, 12);
    expect(result.airAir.areaSquareMetres).toBeCloseTo(31 / 32, 12);
  });

  it('refuses a diagonal overlap erased by rounded endpoint coordinates', () => {
    const scale = Math.SQRT1_2;
    const first = { kind: 'partial' as const, plane: {
      normalUnit: [-scale, scale, 0] as const,
      offsetMetres: 0,
    } };
    const second = { kind: 'partial' as const, plane: {
      normalUnit: [scale, -scale, 0] as const,
      offsetMetres: 1e-20 * scale,
    } };
    // The water/water band x−10⁻²⁰ ≤ y ≤ x has finite area ~10⁻²⁰.
    // A raw endpoint (1,1) rounds its second signed distance to zero.
    expect(() => plicFacePartitionGeometry3d(first, [1, 1, 1],
      second, [1, 1, 1], 2)).toThrow(/unresolved/);
  });

  it('refuses a nonzero strip whose crossing rounds to a square edge', () => {
    const second = { kind: 'partial' as const, plane: {
      normalUnit: [0, 1, 1e-20] as const,
      offsetMetres: 1,
    } };
    // The one-sided air triangle has area 5×10⁻²¹ on the shared x face,
    // but the crossing y=1−10⁻²⁰ rounds to the top edge in f64.
    expect(() => plicFacePartitionGeometry3d({ kind: 'full' },
      [1, 1, 1], second, [1, 1, 1], 0))
      .toThrow(/rounds to an endpoint/);
  });

  it('refuses a small patch with a quantized crossing displacement', () => {
    const second = { kind: 'partial' as const, plane: {
      normalUnit: [0, 1, 3e-16] as const,
      offsetMetres: 1,
    } };
    // The one-sided triangle has area 1.5×10⁻¹⁶, while rounding its
    // crossing near y=1 would overstate it by about eleven percent.
    expect(() => plicFacePartitionGeometry3d({ kind: 'full' },
      [1, 1, 1], second, [1, 1, 1], 0))
      .toThrow(/crossing displacement is unresolved/);
  });

  it('checks first moments after normalizing a tiny face capacity', () => {
    const widths = [1e-150, 1e-150, 1] as const;
    const result = plicFacePartitionGeometry3d({ kind: 'full' }, widths,
      { kind: 'full' }, widths, 2);
    expect(result.waterWater.areaSquareMetres / 1e-300)
      .toBeCloseTo(1, 12);
    const centroid = result.waterWater.centroidLocalMetres;
    if (!centroid) throw new Error('Full wet patch has no centroid');
    expect(centroid[0] / widths[0])
      .toBeCloseTo(0.5, 12);
    expect(centroid[1] / widths[1])
      .toBeCloseTo(0.5, 12);
  });

  it('keeps water-air aperture when the receiver is dry', () => {
    const half = { kind: 'partial' as const,
      plane: { normalUnit: [0, 1, 0] as const, offsetMetres: 0.4 } };
    expect(plicFacePartition3d(half, [1, 1, 2],
      { kind: 'dry' }, [3, 1, 2], 0)).toEqual({
      waterWaterSquareMetres: 0,
      waterAirSquareMetres: 0.8,
      airWaterSquareMetres: 0,
      airAirSquareMetres: 1.2,
    });
    expect(plicFacePartition3d({ kind: 'full' }, [1, 1, 2],
      half, [3, 1, 2], 0)).toEqual({
      waterWaterSquareMetres: 0.8,
      waterAirSquareMetres: 1.2,
      airWaterSquareMetres: 0,
      airAirSquareMetres: 0,
    });
  });

  it('exposes the free-surface area needed to close a uniform translation', () => {
    const horizontal = { normalUnit: [0, 1, 0] as const,
      offsetMetres: 0.5 };
    const boundary = plicLiquidBoundary3d(horizontal, [2, 1, 3]);
    expect(boundary.freeSurfaceAreaSquareMetres).toBe(6);
    expect(boundary.freeSurfaceAreaVectorSquareMetres).toEqual([0, 6, 0]);
    expect(boundary.wetFaceAreaSquareMetres).toEqual([
      [1.5, 1.5], [6, 0], [1, 1],
    ]);
    for (const velocity of [[0, 1, 0], [0.2, -3, 1]] as const) {
      const cartesianFlux = boundary.wetFaceAreaSquareMetres.reduce(
        (total, faces, axis) => total + velocity[axis]
          * (faces[1] - faces[0]), 0);
      const freeFacetFlux = boundary.freeSurfaceAreaVectorSquareMetres.reduce(
        (total, area, axis) => total + velocity[axis] * area, 0);
      expect(cartesianFlux + freeFacetFlux).toBeCloseTo(0, 12);
    }
  });

  it('closes an oblique facet and preserves its small transverse component', () => {
    const scale = 1 / Math.sqrt(3);
    const oblique = plicLiquidBoundary3d({
      normalUnit: [scale, scale, scale], offsetMetres: scale,
    }, [1, 1, 1]);
    expect(oblique.wetFaceAreaSquareMetres)
      .toEqual([[0.5, 0], [0.5, 0], [0.5, 0]]);
    expect(oblique.freeSurfaceAreaVectorSquareMetres)
      .toEqual([0.5, 0.5, 0.5]);
    expect(oblique.freeSurfaceAreaSquareMetres)
      .toBeCloseTo(Math.sqrt(3) / 2, 12);
    const almostAxial = plicLiquidBoundary3d({
      normalUnit: [1, 1e-20, 0], offsetMetres: 0.5,
    }, [1, 1, 1]);
    expect(almostAxial.freeSurfaceAreaVectorSquareMetres[0]).toBe(1);
    expect(almostAxial.freeSurfaceAreaVectorSquareMetres[1]).toBe(1e-20);
    expect(almostAxial.wetFaceAreaSquareMetres[1][0]
      - almostAxial.wetFaceAreaSquareMetres[1][1]).toBe(0);
    const roundedUnit = plicLiquidBoundary3d({
      normalUnit: [1 + 1e-11, 0, 0], offsetMetres: 0.5,
    }, [1, 1, 1]);
    expect(roundedUnit.freeSurfaceAreaSquareMetres).toBe(1);
    const reflected = plicLiquidBoundary3d({
      normalUnit: [-0.6, -0.8, 0], offsetMetres: -0.6,
    }, [1, 1, 2]);
    expect(reflected.freeSurfaceAreaVectorSquareMetres[0])
      .toBeCloseTo(-1.5, 12);
    expect(reflected.freeSurfaceAreaVectorSquareMetres[1])
      .toBeCloseTo(-2, 12);
    expect(reflected.freeSurfaceAreaSquareMetres)
      .toBeCloseTo(2.5, 12);
    const gap = 1.6e-8;
    const nearFullOffset = (3 - gap) * scale;
    const nearFull = plicLiquidBoundary3d({
      normalUnit: [scale, scale, scale], offsetMetres: nearFullOffset,
    }, [1, 1, 1]);
    const effectiveGap = 3 - nearFullOffset / scale;
    const independentArea = Math.sqrt(3) * effectiveGap ** 2 / 2;
    expect(nearFull.freeSurfaceAreaSquareMetres / independentArea)
      .toBeCloseTo(1, 5);
  });

  it('rejects a plane without an internal liquid facet', () => {
    expect(() => plicLiquidBoundary3d({ normalUnit: [0, 1, 0],
      offsetMetres: 2 }, [1, 1, 1])).toThrow(/unresolved/);
    expect(() => plicLiquidBoundary3d({
      normalUnit: [1, 1e-200, 0], offsetMetres: 0.5,
    }, [1, 1, 1e-200])).toThrow(/unresolved/);
  });

  it('locates the free facet for affine flux through a partial cell', () => {
    const horizontal = plicFreeFacet3d({ normalUnit: [0, 1, 0],
      offsetMetres: 0.5 }, [2, 1, 3]);
    expect(horizontal.areaSquareMetres).toBe(6);
    expect(horizontal.areaVectorSquareMetres).toEqual([0, 6, 0]);
    expect(horizontal.centroidLocalMetres).toEqual([1, 0.5, 1.5]);
    const scale = 1 / Math.sqrt(3);
    const oblique = plicFreeFacet3d({
      normalUnit: [scale, scale, scale], offsetMetres: scale,
    }, [1, 1, 1]);
    for (const coordinate of oblique.centroidLocalMetres)
      expect(coordinate).toBeCloseTo(1 / 3, 12);
    expect(oblique.areaSquareMetres)
      .toBeCloseTo(Math.sqrt(3) / 2, 12);
    expect(Math.hypot(...oblique.areaVectorSquareMetres))
      .toBe(oblique.areaSquareMetres);
    // u=(x,0,0) has divergence 1. The three box faces carry zero flux,
    // and the moving internal facet alone carries the tetrahedron volume.
    expect(oblique.centroidLocalMetres[0]
      * oblique.areaVectorSquareMetres[0]).toBeCloseTo(1 / 6, 12);
  });

  it('retains a facet passing through two whole box edges', () => {
    const scale = Math.SQRT1_2;
    const result = plicFreeFacet3d({
      normalUnit: [scale, scale, 0], offsetMetres: scale,
    }, [1, 1, 1]);
    expect(result.areaSquareMetres).toBeCloseTo(Math.SQRT2, 12);
    expect(result.centroidLocalMetres).toEqual([0.5, 0.5, 0.5]);
    expect(result.areaVectorSquareMetres[0]).toBeCloseTo(1, 12);
    expect(result.areaVectorSquareMetres[1]).toBeCloseTo(1, 12);
  });

  it('keeps an affine flux on a very thin but representable facet', () => {
    const width = 1e-150;
    const facet = plicFreeFacet3d({ normalUnit: [0, 1, 0],
      offsetMetres: 0.5 }, [width, 1, width]);
    expect(facet.areaSquareMetres / 1e-300).toBeCloseTo(1, 12);
    expect(facet.centroidLocalMetres[0] / width).toBeCloseTo(0.5, 12);
    expect(facet.centroidLocalMetres[2] / width).toBeCloseTo(0.5, 12);
    // For u_y=x/width, the internal-facet flux is half its area.
    expect((facet.centroidLocalMetres[0] / width)
      * facet.areaVectorSquareMetres[1] / 5e-301).toBeCloseTo(1, 12);
  });

  it('keeps the centroid finite across a wide aspect ratio', () => {
    const facet = plicFreeFacet3d({ normalUnit: [0, 1, 0],
      offsetMetres: 0.5 }, [1e308, 1, 1e-308]);
    expect(facet.areaSquareMetres).toBeCloseTo(1, 12);
    expect(facet.centroidLocalMetres[0] / 1e308).toBeCloseTo(0.5, 12);
    expect(facet.centroidLocalMetres[2] / 1e-308).toBeCloseTo(0.5, 12);
  });

  it('normalizes moments to the occupied facet span', () => {
    const tall = 1e307;
    const small = Number.MIN_VALUE * tall;
    const scale = Math.SQRT1_2;
    const facet = plicFreeFacet3d({ normalUnit: [scale, scale, 0],
      offsetMetres: small * scale }, [small, tall, 1]);
    expect(facet.centroidLocalMetres[0] / small).toBeCloseTo(0.5, 12);
    expect(facet.centroidLocalMetres[1] / small).toBeCloseTo(0.5, 12);
    // u_y=y/small is affine over the occupied sliver.
    const flux = facet.centroidLocalMetres[1] / small
      * facet.areaVectorSquareMetres[1];
    expect(flux / (small / 2)).toBeCloseTo(1, 12);
  });

  it('uses area-weighted triangles for an asymmetric pentagonal facet', () => {
    const scale = 1 / Math.sqrt(6);
    const facet = plicFreeFacet3d({
      normalUnit: [scale, scale, 2 * scale],
      offsetMetres: 1.5 * scale,
    }, [1, 1, 1]);
    expect(facet.areaSquareMetres).toBeCloseTo(7 * Math.sqrt(6) / 16, 12);
    expect(facet.areaVectorSquareMetres[0]).toBeCloseTo(7 / 16, 12);
    expect(facet.areaVectorSquareMetres[1]).toBeCloseTo(7 / 16, 12);
    expect(facet.areaVectorSquareMetres[2]).toBeCloseTo(7 / 8, 12);
    expect(facet.centroidLocalMetres[0]).toBeCloseTo(19 / 42, 12);
    expect(facet.centroidLocalMetres[1]).toBeCloseTo(19 / 42, 12);
    expect(facet.centroidLocalMetres[2]).toBeCloseTo(25 / 84, 12);
    // u=(0,0,z): the box faces carry zero flux, so the facet flux equals
    // the liquid volume 25/96 by the divergence theorem.
    expect(facet.centroidLocalMetres[2]
      * facet.areaVectorSquareMetres[2])
      .toBeCloseTo(25 / 96, 12);
  });

  it('swaps unilateral areas when the two face traces are exchanged', () => {
    const first = { kind: 'partial' as const,
      plane: { normalUnit: [0, 1, 0] as const,
        offsetMetres: 0.5 } };
    const second = { kind: 'partial' as const,
      plane: { normalUnit: [0, -1, 0] as const,
        offsetMetres: -0.25 } };
    const forward = plicFacePartition3d(first, [1, 1, 1],
      second, [1, 1, 1], 0);
    const reverse = plicFacePartition3d(second, [1, 1, 1],
      first, [1, 1, 1], 0);
    expect(forward.waterWaterSquareMetres)
      .toBe(reverse.waterWaterSquareMetres);
    expect(forward.waterAirSquareMetres)
      .toBe(reverse.airWaterSquareMetres);
    expect(forward.airWaterSquareMetres)
      .toBe(reverse.waterAirSquareMetres);
    expect(forward.airAirSquareMetres)
      .toBe(reverse.airAirSquareMetres);
  });

  it('rejects unmatched face patches and unrepresentable geometry', () => {
    const plane = { normalUnit: [0, 1, 0] as const,
      offsetMetres: 0.5 };
    expect(() => plicSharedWetFaceArea3d(plane, [1, 1, 1],
      plane, [1, 2, 1], 0)).toThrow(/do not coincide/);
    expect(() => plicWetFaceArea3d(plane,
      [1e308, 1e308, 1], 2, 'min')).toThrow(/capacity/);
    expect(() => plicWetFaceArea3d({ normalUnit: [1, 1e-300, 0],
      offsetMetres: 0 }, [1, 1e-30, 1], 0, 'min'))
      .toThrow(/unresolved/);
    expect(() => plicWetFaceArea3d({ normalUnit: [0,
      Math.SQRT1_2, Math.SQRT1_2],
      offsetMetres: 2e-162 * Math.SQRT1_2 },
    [1, 1e-161, 1e-161], 0, 'min')).toThrow(/unresolved/);
    expect(plicWetFaceArea3d({ normalUnit: [1, 1e-16, 0],
      offsetMetres: 1 }, [1, 1, 1], 0, 'max')).toBe(0);
    expect(() => plicWetFaceArea3d({ normalUnit: [1, 0, 0],
      offsetMetres: 1 }, [1, 1, 1], 0, 'max'))
      .toThrow(/coincides/);
  });

  it('retains a tiny triangle at the far face corner', () => {
    const leg = 2 ** -27;
    const plane = { normalUnit: [-Math.SQRT1_2, -Math.SQRT1_2, 0] as const,
      offsetMetres: -(2 - leg) * Math.SQRT1_2 };
    expect(plicWetFaceArea3d(plane, [1, 1, 1], 2, 'min'))
      .toBeCloseTo(2 ** -55, 20);
    const scale = 1 / Math.sqrt(3);
    expect(plicWetFaceArea3d({ normalUnit: [-scale, -scale, -scale],
      offsetMetres: -(2 - leg) * scale }, [1, 1, 1], 2, 'min'))
      .toBeCloseTo(2 ** -55, 20);
    const almostFull = { kind: 'partial' as const,
      plane: { normalUnit: [Math.SQRT1_2, Math.SQRT1_2, 0] as const,
        offsetMetres: (2 - leg) * Math.SQRT1_2 } };
    const fullVsPartial = plicFacePartition3d({ kind: 'full' }, [1, 1, 1],
      almostFull, [1, 1, 1], 2);
    expect(fullVsPartial.waterAirSquareMetres)
      .toBeCloseTo(2 ** -55, 20);
    const samePartial = plicFacePartition3d(almostFull, [1, 1, 1],
      almostFull, [1, 1, 1], 2);
    expect(samePartial.airAirSquareMetres)
      .toBeCloseTo(2 ** -55, 20);
  });

  it('keeps an extremely thin strip on both crossing edges', () => {
    const plane = { normalUnit: [0, 1, 0] as const,
      offsetMetres: 1e-20 };
    expect(plicWetFaceArea3d(plane, [1, 1, 1], 0, 'min'))
      .toBeCloseTo(1e-20, 30);
    expect(plicWetFaceArea3d(plane, [1, 1, 1], 0, 'max'))
      .toBeCloseTo(1e-20, 30);
  });
});
