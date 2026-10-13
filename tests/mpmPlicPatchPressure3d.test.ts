import { describe, expect, it } from 'vitest';
import { plicFacePartitionGeometry3d, plicFreeFacet3d,
  plicWetFaceGeometry3d } from '../src/next/mpm/plicWetFaceArea3d';
import { plicPatchIntegratedDivergence3d,
  plicPatchPressureTranspose3d, projectPlicPatches3d,
  type PlicPressurePatch3d } from './oracles/mpmPlicPatchPressure3d';

const widths = [1, 1, 1] as const;
const plane = { normalUnit: [0, 1, 0] as const,
  offsetMetres: 0.5 };
const phase = { kind: 'partial' as const, plane };

function layerPatches(internalVelocity = 0.4,
  density = 1000): PlicPressurePatch3d[] {
  const firstOuter = plicWetFaceGeometry3d(plane, widths, 0, 'min');
  const common = plicFacePartitionGeometry3d(phase, widths,
    phase, widths, 0);
  const secondOuter = plicWetFaceGeometry3d(plane, widths, 0, 'max');
  const facet = plicFreeFacet3d(plane, widths);
  const externalArea = firstOuter.areaSquareMetres;
  const internalArea = common.waterWater.areaSquareMetres;
  const outletArea = secondOuter.areaSquareMetres;
  const facetArea = facet.areaSquareMetres;
  expect([externalArea, internalArea, outletArea, facetArea])
    .toEqual([0.5, 0.5, 0.5, 1]);
  // The dual lengths are explicit hypotheses for this bounded oracle.
  return [
    { firstCell: null, secondCell: 0, areaSquareMetres: externalArea,
      massKg: density * externalArea * 0.5,
      velocityMetresPerSecond: 0.4 },
    { firstCell: 0, secondCell: 1, areaSquareMetres: internalArea,
      massKg: density * internalArea * 1,
      velocityMetresPerSecond: internalVelocity },
    { firstCell: 1, secondCell: null, areaSquareMetres: outletArea,
      massKg: density * outletArea * 0.5,
      velocityMetresPerSecond: 0.4 },
    { firstCell: 0, secondCell: null, areaSquareMetres: facetArea,
      massKg: density * facetArea * 0.25,
      velocityMetresPerSecond: 0 },
    { firstCell: 1, secondCell: null, areaSquareMetres: facetArea,
      massKg: density * facetArea * 0.25,
      velocityMetresPerSecond: 0 },
  ];
}

describe('PLIC patch pressure projection on two partial water cells', () => {
  it('uses one adjoint divergence/pressure pair on the same patches', () => {
    const patches = layerPatches();
    const velocity = [0.3, -0.2, 0.5, 0.1, -0.4];
    const impulse = [2, -3];
    const divergence = plicPatchIntegratedDivergence3d(2, patches,
      velocity);
    const transpose = plicPatchPressureTranspose3d(2, patches,
      impulse);
    const left = impulse.reduce((sum, value, cell) =>
      sum + value * divergence[cell], 0);
    const right = velocity.reduce((sum, value, patch) =>
      sum + value * transpose[patch], 0);
    expect(left).toBeCloseTo(right, 12);
  });

  it('preserves uniform translation along an aligned partial layer', () => {
    const result = projectPlicPatches3d({ cellCount: 2,
      patches: layerPatches(), dtSeconds: 1 / 120 });
    expect(Array.from(result.integratedDivergenceBeforeCubicMetresPerSecond))
      .toEqual([0, 0]);
    expect(Array.from(result.velocityMetresPerSecond))
      .toEqual([0.4, 0.4, 0.4, 0, 0]);
    expect(result.kineticEnergyAfterJ).toBe(result.kineticEnergyBeforeJ);
    expect(result.pinnedNeumannComponents).toBe(0);
  });

  it('removes a perturbed internal flux without gaining kinetic energy', () => {
    const result = projectPlicPatches3d({ cellCount: 2,
      patches: layerPatches(0.6), dtSeconds: 1 / 120 });
    expect(result.integratedDivergenceBeforeCubicMetresPerSecond[0])
      .toBeCloseTo(0.1, 12);
    expect(result.integratedDivergenceBeforeCubicMetresPerSecond[1])
      .toBeCloseTo(-0.1, 12);
    expect(result.maximumFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(result.kineticEnergyAfterJ)
      .toBeLessThan(result.kineticEnergyBeforeJ);
    expect(result.kineticEnergyBeforeJ - result.kineticEnergyAfterJ)
      .toBeCloseTo(result.pressureWorkJ, 10);
    expect(result.pressurePaByCell[0]).toBeCloseTo(-2000, 8);
    expect(result.pressurePaByCell[1]).toBeCloseTo(2000, 8);
    const again = projectPlicPatches3d({ cellCount: 2,
      patches: layerPatches(0.6).map((patch, index) => ({
        ...patch, velocityMetresPerSecond:
          result.velocityMetresPerSecond[index],
      })), dtSeconds: 1 / 120 });
    expect(Math.max(...again.velocityMetresPerSecond.map((value, index) =>
      Math.abs(value - result.velocityMetresPerSecond[index]))))
      .toBeLessThan(1e-12);
  });

  it('keeps velocity under density/time scaling while pressure follows SI', () => {
    const baseline = projectPlicPatches3d({ cellCount: 2,
      patches: layerPatches(0.6), dtSeconds: 1 / 120 });
    const doubleDensity = projectPlicPatches3d({ cellCount: 2,
      patches: layerPatches(0.6, 2000), dtSeconds: 1 / 120 });
    const doubleDt = projectPlicPatches3d({ cellCount: 2,
      patches: layerPatches(0.6), dtSeconds: 1 / 60 });
    for (let index = 0; index < 5; index++) {
      expect(doubleDensity.velocityMetresPerSecond[index])
        .toBeCloseTo(baseline.velocityMetresPerSecond[index], 12);
      expect(doubleDt.velocityMetresPerSecond[index])
        .toBeCloseTo(baseline.velocityMetresPerSecond[index], 12);
    }
    for (let cell = 0; cell < 2; cell++) {
      expect(doubleDensity.pressurePaByCell[cell])
        .toBeCloseTo(2 * baseline.pressurePaByCell[cell], 8);
      expect(doubleDt.pressurePaByCell[cell])
        .toBeCloseTo(baseline.pressurePaByCell[cell] / 2, 8);
    }
  });

  it('does not couple disjoint liquid traces through the air patches', () => {
    const upper = { kind: 'partial' as const, plane: {
      normalUnit: [0, -1, 0] as const, offsetMetres: -0.5,
    } };
    const face = plicFacePartitionGeometry3d(phase, widths,
      upper, widths, 0);
    expect(face.waterWater.areaSquareMetres).toBe(0);
    const patches: PlicPressurePatch3d[] = [
      { firstCell: 0, secondCell: null,
        areaSquareMetres: face.waterAir.areaSquareMetres,
        massKg: 250, velocityMetresPerSecond: 0.3 },
      { firstCell: null, secondCell: 1,
        areaSquareMetres: face.airWater.areaSquareMetres,
        massKg: 250, velocityMetresPerSecond: 0.2 },
    ];
    const baseline = projectPlicPatches3d({ cellCount: 2,
      patches, dtSeconds: 1 / 120 });
    const changed = projectPlicPatches3d({ cellCount: 2,
      patches: [{ ...patches[0], velocityMetresPerSecond: 0.4 },
        patches[1]], dtSeconds: 1 / 120 });
    expect(baseline.maximumFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(changed.pressurePaByCell[0])
      .not.toBe(baseline.pressurePaByCell[0]);
    expect(changed.pressurePaByCell[1])
      .toBe(baseline.pressurePaByCell[1]);
    expect(changed.velocityMetresPerSecond[1])
      .toBe(baseline.velocityMetresPerSecond[1]);
  });

  it('pins a closed pair and refuses unresolved face mass', () => {
    const closed: PlicPressurePatch3d[] = [{
      firstCell: 0, secondCell: 1, areaSquareMetres: 0.5,
      massKg: 500, velocityMetresPerSecond: 0.2,
    }];
    const result = projectPlicPatches3d({ cellCount: 2,
      patches: closed, dtSeconds: 1 / 120 });
    expect(result.pinnedNeumannComponents).toBe(1);
    expect(result.velocityMetresPerSecond[0]).toBeCloseTo(0, 12);
    expect(result.kineticEnergyAfterJ).toBeCloseTo(0, 12);
    expect(() => projectPlicPatches3d({ cellCount: 2,
      patches: [{ ...closed[0], massKg: 0 }], dtSeconds: 1 / 120 }))
      .toThrow(/Invalid PLIC pressure patch/);
  });
});
