import { describe, expect, it } from 'vitest';
import { projectCutCellBody2d } from '../src/next/mpm/cutCellBodyProjection2d';
import { scatterCutCellsToMacFaces2d, type CutCellMacTransfer2dInput }
  from '../src/next/mpm/cutCellMacTransfer2d';

const rho = 1000, dx = 0.1, dt = 1 / 120, g = 9.81;

function squareCells(velocity: readonly [number, number] = [0, 0]): CutCellMacTransfer2dInput {
  const width = 8, height = 8, count = width * height, mass = rho * dx * dx;
  const cellMass = new Float64Array(count), leftMass = new Float64Array(count);
  const rightMass = new Float64Array(count), bottomMass = new Float64Array(count);
  const topMass = new Float64Array(count), cellVelocity = new Float64Array(count * 2);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    const water = (x === 3 || x === 4) && (y === 3 || y === 4) ? 0 : mass;
    cellMass[i] = water;
    leftMass[i] = rightMass[i] = bottomMass[i] = topMass[i] = water / 2;
    cellVelocity[2 * i] = velocity[0];
    cellVelocity[2 * i + 1] = velocity[1];
  }
  return { cellWidth: width, cellHeight: height, cellMass, leftMass,
    rightMass, bottomMass, topMass, cellVelocity };
}

const step = (ratio: number, cellVelocity: readonly [number, number] = [0, 0],
  bodyVelocity: readonly [number, number] = [0, 0]) =>
  projectCutCellBody2d({ cells: squareCells(cellVelocity), cellSize: dx,
    timeStep: dt, waterDensity: rho, gravity: g, bodyMass: ratio * rho * 4 * dx * dx,
    bodyVelocity });

describe('cut-cell water/body pressure projection', () => {
  it('holds a neutrally dense body at hydrostatic rest and closes whole-step momentum', () => {
    const result = step(1);
    expect(Math.abs(result.bodyVelocity[0])).toBeLessThan(1e-10);
    expect(Math.abs(result.bodyVelocity[1])).toBeLessThan(1e-10);
    expect(result.relativeResidual).toBeLessThan(1e-8);
    expect(Math.max(...result.momentumResidual.map(Math.abs))).toBeLessThan(1e-9);
    expect(Math.max(...result.gatherMomentumResidual.map(Math.abs))).toBeLessThan(1e-9);
    expect(result.waterMass).toBeCloseTo(600, 10);
    expect(result.bottomGravitySupportImpulse).toBeCloseTo(40 * g * dt, 10);
  });

  it('moves light and heavy bodies in opposite directions under the same water pressure', () => {
    const light = step(0.5), heavy = step(2);
    expect(light.bodyVelocity[1]).toBeGreaterThan(0);
    expect(heavy.bodyVelocity[1]).toBeLessThan(0);
    for (const result of [light, heavy]) {
      expect(result.relativeResidual).toBeLessThan(1e-7);
      expect(Math.max(...result.momentumResidual.map(Math.abs))).toBeLessThan(1e-9);
    }
  });

  it('returns a moving-body impulse through the same water face masses', () => {
    const result = step(1, [0.08, -0.03], [0.2, 0.1]);
    expect(result.bodyVelocity[0]).toBeLessThan(0.2);
    expect(result.bodyVelocity[0]).toBeGreaterThan(0);
    expect(Math.max(...result.momentumResidual.map(Math.abs))).toBeLessThan(1e-9);
    expect(Math.max(...result.gatherMomentumResidual.map(Math.abs))).toBeLessThan(1e-9);
    expect(result.wallClampImpulse[0]).toBeLessThan(0);
    expect(result.wallClampImpulse[1]).toBeGreaterThan(0);
  });


  it('projects externally remapped face velocities without replacing their momentum by cell velocity', () => {
    const moving = squareCells([0.08, -0.03]);
    const faces = scatterCutCellsToMacFaces2d(moving);
    const stationary = squareCells();
    const initialX = Float64Array.from(faces.xFaceVelocity);
    const initialY = Float64Array.from(faces.yFaceVelocity);
    const projected = projectCutCellBody2d({ cells: stationary, cellSize: dx,
      timeStep: dt, waterDensity: rho, gravity: g, bodyMass: 40,
      bodyVelocity: [0.2, 0.1], xFaceVelocity: initialX, yFaceVelocity: initialY });
    const baseline = step(1, [0.08, -0.03], [0.2, 0.1]);
    expect(projected.bodyVelocity[0]).toBeCloseTo(baseline.bodyVelocity[0], 12);
    expect(projected.bodyVelocity[1]).toBeCloseTo(baseline.bodyVelocity[1], 12);
    expect(Math.max(...projected.momentumResidual.map(Math.abs))).toBeLessThan(1e-9);
    expect([...initialX]).toEqual([...faces.xFaceVelocity]);
    expect([...initialY]).toEqual([...faces.yFaceVelocity]);
    expect(() => projectCutCellBody2d({ cells: stationary, cellSize: dx,
      timeStep: dt, waterDensity: rho, gravity: g, bodyMass: 40,
      bodyVelocity: [0, 0], xFaceVelocity: initialX })).toThrow(/remapped MAC/);
  });

  it('rejects a geometry whose face mass exceeds its dual volume', () => {
    const cells = squareCells();
    cells.cellMass[0] = 2 * rho * dx * dx;
    cells.leftMass[0] = cells.rightMass[0] = rho * dx * dx;
    cells.bottomMass[0] = cells.topMass[0] = rho * dx * dx;
    expect(() => projectCutCellBody2d({ cells, cellSize: dx, timeStep: dt,
      waterDensity: rho, gravity: g, bodyMass: 40, bodyVelocity: [0, 0] }))
      .toThrow(/dual volume/);
  });
});
