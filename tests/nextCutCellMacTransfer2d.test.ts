import { describe, expect, it } from 'vitest';
import { gatherMacFacesToCutCells2d, scatterCutCellsToMacFaces2d,
  type CutCellMacTransfer2dInput } from '../src/next/mpm/cutCellMacTransfer2d';

const fixture = (): CutCellMacTransfer2dInput => ({
  cellWidth: 2, cellHeight: 2,
  cellMass: new Float64Array([2, 3, 4, 0]),
  leftMass: new Float64Array([0.5, 1, 1.2, 0]),
  rightMass: new Float64Array([1.5, 2, 2.8, 0]),
  bottomMass: new Float64Array([1.2, 0.5, 3, 0]),
  topMass: new Float64Array([0.8, 2.5, 1, 0]),
  cellVelocity: new Float64Array([0.4, -0.2, -0.3, 0.7, 0.6, 0.1, 0, 0]),
});

describe('cut-cell MAC mass transfer', () => {
  it('includes both boundary half volumes and conserves each component', () => {
    const input = fixture();
    const p2g = scatterCutCellsToMacFaces2d(input);
    expect([...p2g.xFaceMass]).toEqual([0.5, 2.5, 2, 1.2, 2.8, 0]);
    expect([...p2g.yFaceMass]).toEqual([1.2, 0.5, 3.8, 2.5, 1, 0]);
    expect(p2g.waterMass).toBe(9);
    expect(Math.max(...p2g.massResidual.map(Math.abs))).toBeLessThan(1e-12);
    expect(Math.max(...p2g.momentumResidual.map(Math.abs))).toBeLessThan(1e-12);
    expect(p2g.xFaceVelocity[1]).toBeCloseTo((1.5 * 0.4 - 1 * 0.3) / 2.5, 12);
  });

  it('reproduces uniform motion and returns face reactions to cells', () => {
    const input = fixture();
    input.cellVelocity.fill(0);
    for (let i = 0; i < 3; i++) {
      input.cellVelocity[2 * i] = 1.25;
      input.cellVelocity[2 * i + 1] = -0.4;
    }
    const p2g = scatterCutCellsToMacFaces2d(input);
    for (let i = 0; i < p2g.xFaceMass.length; i++) {
      if (p2g.xFaceMass[i] > 0) expect(p2g.xFaceVelocity[i]).toBeCloseTo(1.25, 12);
    }
    const unchanged = gatherMacFacesToCutCells2d(input, p2g,
      p2g.xFaceVelocity, p2g.yFaceVelocity);
    for (let i = 0; i < 3; i++) {
      expect(unchanged.cellVelocity[2 * i]).toBeCloseTo(1.25, 12);
      expect(unchanged.cellVelocity[2 * i + 1]).toBeCloseTo(-0.4, 12);
    }
    const wallX = Float64Array.from(p2g.xFaceVelocity);
    const wallY = Float64Array.from(p2g.yFaceVelocity);
    for (let y = 0; y < 2; y++) {
      wallX[y * 3] = 0; wallX[y * 3 + 2] = 0;
    }
    wallY[0] = wallY[1] = 0;
    const gathered = gatherMacFacesToCutCells2d(input, p2g, wallX, wallY);
    expect(Math.max(...gathered.momentumResidual.map(Math.abs))).toBeLessThan(1e-12);
    const oldPx = 9 * 1.25, oldPy = 9 * -0.4;
    const newPx = input.cellMass.reduce((sum, mass, i) =>
      sum + mass * gathered.cellVelocity[2 * i], 0);
    const newPy = input.cellMass.reduce((sum, mass, i) =>
      sum + mass * gathered.cellVelocity[2 * i + 1], 0);
    const wallImpulseX = -(p2g.xFaceMass[0] + p2g.xFaceMass[2]
      + p2g.xFaceMass[3] + p2g.xFaceMass[5]) * 1.25;
    const wallImpulseY = -(p2g.yFaceMass[0] + p2g.yFaceMass[1]) * -0.4;
    expect(newPx - oldPx).toBeCloseTo(wallImpulseX, 12);
    expect(newPy - oldPy).toBeCloseTo(wallImpulseY, 12);
  });

  it('rejects a gather with masses from a different cut-cell geometry', () => {
    const input = fixture();
    const transfer = scatterCutCellsToMacFaces2d(input);
    input.leftMass[0] += 0.1;
    input.rightMass[0] -= 0.1;
    expect(() => gatherMacFacesToCutCells2d(input, transfer,
      transfer.xFaceVelocity, transfer.yFaceVelocity)).toThrow(/different x-face mass/);
  });

  it('rejects a half-cell mass partition that differs from physical water mass', () => {
    const input = fixture();
    input.leftMass[0] = 0.6;
    expect(() => scatterCutCellsToMacFaces2d(input)).toThrow(/partition/);
  });
});
