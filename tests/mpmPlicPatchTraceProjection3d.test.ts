import { describe, expect, it } from 'vitest';
import { plicFacePartitionGeometry3d, plicFreeFacet3d,
  plicWetFaceGeometry3d } from '../src/next/mpm/plicWetFaceArea3d';
import { plicWaterVolumeInBox3d } from './oracles/mpmPlicBox3d';
import { projectPlicPatchTrace3d,
  type PlicTracedPressurePatch3d } from
  './oracles/mpmPlicPatchTraceProjection3d';

const widths = [1, 1, 1] as const;
const plane = { normalUnit: [0, 1, 0] as const,
  offsetMetres: 0.5 };
const phase = { kind: 'partial' as const, plane };
const density = 1000;
const liquidMass = density * plicWaterVolumeInBox3d([0, 1, 0],
  0.5, [0, 0, 0], widths);

function layerPatches(): PlicTracedPressurePatch3d[] {
  const left = plicWetFaceGeometry3d(plane, widths, 0, 'min');
  const shared = plicFacePartitionGeometry3d(phase, widths,
    phase, widths, 0);
  const right = plicWetFaceGeometry3d(plane, widths, 0, 'max');
  const bottom = plicWetFaceGeometry3d(plane, widths, 1, 'min');
  const facet = plicFreeFacet3d(plane, widths);
  return [
    { firstCell: null, secondCell: 0,
      areaSquareMetres: left.areaSquareMetres,
      trace: [{ dof: 0, weight: 1 }] },
    { firstCell: 0, secondCell: 1,
      areaSquareMetres: shared.waterWater.areaSquareMetres,
      trace: [{ dof: 0, weight: 0.5 }, { dof: 2, weight: 0.5 }] },
    { firstCell: 1, secondCell: null,
      areaSquareMetres: right.areaSquareMetres,
      trace: [{ dof: 2, weight: 1 }] },
    { firstCell: null, secondCell: 0,
      areaSquareMetres: bottom.areaSquareMetres,
      trace: [{ dof: 1, weight: 1 }] },
    { firstCell: null, secondCell: 1,
      areaSquareMetres: bottom.areaSquareMetres,
      trace: [{ dof: 3, weight: 1 }] },
    { firstCell: 0, secondCell: null,
      areaSquareMetres: facet.areaSquareMetres,
      trace: [{ dof: 1, weight: 1 }] },
    { firstCell: 1, secondCell: null,
      areaSquareMetres: facet.areaSquareMetres,
      trace: [{ dof: 3, weight: 1 }] },
  ];
}

const project = (velocity: readonly number[],
  patches = layerPatches()) => projectPlicPatchTrace3d({
  cellCount: 2, dofMassKg: new Float64Array(4).fill(liquidMass),
  dofVelocityMetresPerSecond: Float64Array.from(velocity),
  patches, dtSeconds: 1 / 120,
});

describe('PLIC pressure acting on traced kinetic degrees of freedom', () => {
  it('derives its mass from liquid volume and leaves translation unchanged', () => {
    expect(liquidMass).toBe(500);
    const patches = layerPatches();
    expect(patches.map(patch => patch.areaSquareMetres))
      .toEqual([0.5, 0.5, 0.5, 1, 1, 1, 1]);
    const result = project([0.4, 0, 0.4, 0], patches);
    expect(Array.from(result.divergenceBeforeCubicMetresPerSecond))
      .toEqual([0, 0]);
    expect(Array.from(result.dofVelocityMetresPerSecond))
      .toEqual([0.4, 0, 0.4, 0]);
    expect(Array.from(result.patchVelocityMetresPerSecond))
      .toEqual([0.4, 0.4, 0.4, 0, 0, 0, 0]);
    expect(result.energyAfterJ).toBe(result.energyBeforeJ);
  });

  it('projects a shared-face perturbation in the material mass metric', () => {
    const result = project([0.4, 0, 0.6, 0]);
    expect(result.divergenceBeforeCubicMetresPerSecond[0])
      .toBeCloseTo(0.05, 12);
    expect(result.divergenceBeforeCubicMetresPerSecond[1])
      .toBeCloseTo(0.05, 12);
    expect(result.maximumFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(result.pressureRank).toBe(1);
    expect(result.energyBeforeJ).toBeCloseTo(130, 12);
    expect(result.energyAfterJ).toBeCloseTo(125, 12);
    expect(result.energyBeforeJ - result.energyAfterJ)
      .toBeCloseTo(result.pressureWorkJ, 10);
    expect(result.pressurePaByCell[0]).toBeCloseTo(-12000, 8);
    expect(result.pressurePaByCell[1]).toBeCloseTo(-12000, 8);
    expect(result.dofVelocityMetresPerSecond[0]).toBeCloseTo(0.5, 12);
    expect(result.dofVelocityMetresPerSecond[2]).toBeCloseTo(0.5, 12);
    expect(result.dofVelocityMetresPerSecond[1]).toBeCloseTo(0, 12);
    expect(result.dofVelocityMetresPerSecond[3]).toBeCloseTo(0, 12);
    const again = project(Array.from(result.dofVelocityMetresPerSecond));
    expect(Math.max(...again.dofVelocityMetresPerSecond.map((value, dof) =>
      Math.abs(value - result.dofVelocityMetresPerSecond[dof]))))
      .toBeLessThan(1e-12);
  });

  it('closes an oblique two-cell liquid boundary with unequal material masses', () => {
    const scale = 1 / Math.sqrt(3);
    const firstPlane = { normalUnit: [scale, scale, scale] as const,
      offsetMetres: 1.25 * scale };
    const secondPlane = { normalUnit: [scale, scale, scale] as const,
      offsetMetres: 1.25 * scale - scale };
    const planes = [firstPlane, secondPlane] as const;
    const overlap = plicFacePartitionGeometry3d(
      { kind: 'partial', plane: firstPlane }, widths,
      { kind: 'partial', plane: secondPlane }, widths, 0);
    expect(overlap.waterWater.areaSquareMetres)
      .toBeCloseTo(1 / 32, 12);
    const patches: PlicTracedPressurePatch3d[] = [{
      firstCell: 0, secondCell: 1,
      areaSquareMetres: overlap.waterWater.areaSquareMetres,
      trace: [{ dof: 0, weight: 0.5 }, { dof: 3, weight: 0.5 }],
    }];
    const masses: number[] = [];
    for (let cell = 0; cell < 2; cell++) {
      const candidate = planes[cell];
      const volume = plicWaterVolumeInBox3d(candidate.normalUnit,
        candidate.offsetMetres, [0, 0, 0], widths);
      for (let axis = 0; axis < 3; axis++) masses.push(density * volume);
      for (let axis = 0; axis < 3; axis++) for (const side of
        ['min', 'max'] as const) {
        if (axis === 0 && (cell === 0 && side === 'max'
          || cell === 1 && side === 'min')) continue;
        const area = plicWetFaceGeometry3d(candidate, widths,
          axis as 0 | 1 | 2, side).areaSquareMetres;
        if (area === 0) continue;
        patches.push({ firstCell: side === 'max' ? cell : null,
          secondCell: side === 'min' ? cell : null,
          areaSquareMetres: area,
          trace: [{ dof: 3 * cell + axis, weight: 1 }] });
      }
      const facet = plicFreeFacet3d(candidate, widths);
      patches.push({ firstCell: cell, secondCell: null,
        areaSquareMetres: facet.areaSquareMetres,
        trace: [0, 1, 2].map(axis => ({ dof: 3 * cell + axis,
          weight: facet.areaVectorSquareMetres[axis]
            / facet.areaSquareMetres })) });
    }
    expect(masses[0] / masses[3]).toBeGreaterThan(100);
    const rest = projectPlicPatchTrace3d({ cellCount: 2,
      dofMassKg: Float64Array.from(masses),
      dofVelocityMetresPerSecond:
        Float64Array.from([0.4, 0, 0, 0.4, 0, 0]),
      patches, dtSeconds: 1 / 120 });
    expect(rest.maximumFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(rest.pressureRank).toBe(1);
    for (const cell of [0, 1])
      expect(rest.dofVelocityMetresPerSecond[3 * cell])
        .toBeCloseTo(0.4, 12);
    const disturbed = projectPlicPatchTrace3d({ cellCount: 2,
      dofMassKg: Float64Array.from(masses),
      dofVelocityMetresPerSecond:
        Float64Array.from([0.5, 0, 0, 0.4, 0, 0]),
      patches, dtSeconds: 1 / 120 });
    expect(disturbed.maximumFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(disturbed.energyAfterJ).toBeLessThan(disturbed.energyBeforeJ);
  });

  it('keeps disjoint liquid components independent and rejects a shared slot', () => {
    const upper = { kind: 'partial' as const, plane: {
      normalUnit: [0, -1, 0] as const, offsetMetres: -0.5,
    } };
    const face = plicFacePartitionGeometry3d(phase, widths,
      upper, widths, 0);
    expect(face.waterWater.areaSquareMetres).toBe(0);
    const patches: PlicTracedPressurePatch3d[] = [
      { firstCell: 0, secondCell: null,
        areaSquareMetres: face.waterAir.areaSquareMetres,
        trace: [{ dof: 0, weight: 1 }] },
      { firstCell: null, secondCell: 1,
        areaSquareMetres: face.airWater.areaSquareMetres,
        trace: [{ dof: 2, weight: 1 }] },
    ];
    const first = project([0.3, 0, 0.2, 0], patches);
    const changed = project([0.4, 0, 0.2, 0], patches);
    expect(changed.pressurePaByCell[0])
      .not.toBe(first.pressurePaByCell[0]);
    expect(changed.pressurePaByCell[1])
      .toBe(first.pressurePaByCell[1]);
    expect(changed.dofVelocityMetresPerSecond[2])
      .toBe(first.dofVelocityMetresPerSecond[2]);
    const alias = [patches[0], { ...patches[1],
      trace: [{ dof: 0, weight: 1 }] }];
    expect(() => project([0.3, 0, 0.2, 0], alias))
      .toThrow(/aliases disconnected liquids/);
  });

  it('keeps a heavy disconnected liquid resolvable beside a light one', () => {
    const patches: PlicTracedPressurePatch3d[] = [
      { firstCell: 0, secondCell: null, areaSquareMetres: 1,
        trace: [{ dof: 0, weight: 1 }] },
      { firstCell: 1, secondCell: null, areaSquareMetres: 1,
        trace: [{ dof: 1, weight: 1 }] },
    ];
    const result = projectPlicPatchTrace3d({ cellCount: 2,
      dofMassKg: Float64Array.from([1, 1e14]),
      dofVelocityMetresPerSecond: Float64Array.from([0, 1]),
      patches, dtSeconds: 1 });
    expect(result.pressureRank).toBe(2);
    expect(result.dofVelocityMetresPerSecond[0]).toBe(0);
    expect(result.dofVelocityMetresPerSecond[1]).toBeCloseTo(0, 12);
    expect(result.maximumFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
  });

  it('refuses connected trace directions lost by Gram roundoff', () => {
    for (const areaSquareMetres of [1e-14, 1e-16]) {
      const patches: PlicTracedPressurePatch3d[] = [
        { firstCell: 0, secondCell: 1, areaSquareMetres: 1,
          trace: [{ dof: 0, weight: 1 }] },
        { firstCell: 1, secondCell: null, areaSquareMetres,
          trace: [{ dof: 1, weight: 1 }] },
      ];
      expect(() => projectPlicPatchTrace3d({ cellCount: 2,
        dofMassKg: Float64Array.from([1, 1]),
        dofVelocityMetresPerSecond: Float64Array.from([1, 1]),
        patches, dtSeconds: 1 }))
        .toThrow(/rank is unresolved/);
    }
  });

  it('refuses a singular or invalid kinetic metric', () => {
    expect(() => projectPlicPatchTrace3d({ cellCount: 2,
      dofMassKg: Float64Array.from([liquidMass, 0, liquidMass,
        liquidMass]),
      dofVelocityMetresPerSecond: Float64Array.from([0.4, 0, 0.6, 0]),
      patches: layerPatches(), dtSeconds: 1 / 120 }))
      .toThrow(/Invalid PLIC patch trace state/);
    const singular = layerPatches().filter((_, index) => index < 3)
      .map(patch => ({ ...patch,
        trace: [{ dof: 0, weight: 1 }] }));
    const rankZero = project([0.4, 0, 0.6, 0], singular);
    expect(rankZero.pressureRank).toBe(0);
    expect(rankZero.maximumFluxResidualCubicMetresPerSecond).toBe(0);
  });
});
