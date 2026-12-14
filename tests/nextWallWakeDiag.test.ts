import { describe, expect, it } from 'vitest';
import {
  analyzeStageCapture,
  classifyBand,
  decomposeRelativeVelocity,
  interpolateFaceVelAt,
  makeFloorWallQuery,
  makeSphereBodyQuery,
} from '../src/next/dev/wallWakeDiag';
import type { StageCaptureSnapshot } from '../src/next/liquid/apic/ApicSim3d';

describe('wallWakeDiag (N3.1)', () => {
  it('classifies distance bands 0-1, 1-2, 2-4 cells cleanly', () => {
    expect(classifyBand(-0.01)).toBeNull();
    expect(classifyBand(0.0)).toBe('0-1');
    expect(classifyBand(0.99)).toBe('0-1');
    expect(classifyBand(1.0)).toBe('1-2');
    expect(classifyBand(1.99)).toBe('1-2');
    expect(classifyBand(2.0)).toBe('2-4');
    expect(classifyBand(3.99)).toBe('2-4');
    expect(classifyBand(4.0)).toBeNull();
  });

  it('subtracts translation and omega x (R n) for a rotating rigid sphere', () => {
    // Sphere at (10, 10, 10), radius 2 cells, v = (5, 0, 0) cells/s, omega = (0, 0, 3) rad/s.
    // Point directly above sphere: (10, 12.5, 10) -> n = (0, 1, 0), r = (0, 2, 0).
    // omega x r = (0, 0, 3) x (0, 2, 0) = (-6, 0, 0).
    // So solid surface velocity at top contact = (5 - 6, 0, 0) = (-1, 0, 0) cells/s.
    const q = makeSphereBodyQuery([10, 10, 10], 2, [5, 0, 0], [0, 0, 3], [1, 0, 0]);
    expect(q.distanceCells(10, 12.5, 10)).toBeCloseTo(0.5, 6);
    expect(q.normal(10, 12.5, 10)).toEqual([0, 1, 0]);
    const vs = q.solidVelocityCellsPerS(10, 12.5, 10);
    expect(vs[0]).toBeCloseTo(-1, 6);
    expect(vs[1]).toBeCloseTo(0, 6);
    expect(vs[2]).toBeCloseTo(0, 6);

    const rel = decomposeRelativeVelocity([4, 2, 0], vs, [0, 1, 0], 0.01, [1, 0, 0]);
    expect(rel.vn).toBeCloseTo(0.02, 6); // (2 - 0) * 0.01
    expect(rel.vt).toBeCloseTo(0.05, 6); // (4 - (-1)) * 0.01
    expect(rel.vtSigned).toBeCloseTo(0.05, 6);
  });

  it('isolates solid-face stencil drag between projectOpen and projectAll next to a floor wall', () => {
    const dims: [number, number, number] = [8, 8, 8];
    const fx = dims[0] + 1;
    const fy = dims[1] + 1;
    const fz = dims[2] + 1;
    const faceVel = new Float32Array(fx * fy * fz * 4);
    const faceWeight = new Float32Array(fx * fy * fz * 4);

    // Floor wall is at y = 3 cells: nodes with y < 3 are solid (v = 0, weight = 0, valid = 7);
    // fluid nodes y >= 3 carry uniform tangential flow vx = 100 cells/s (weight = 1, valid = 7).
    for (let z = 0; z < fz; z++) {
      for (let y = 0; y < fy; y++) {
        for (let x = 0; x < fx; x++) {
          const idx = (x + fx * (y + fy * z)) * 4;
          const solid = y < 3;
          faceVel[idx] = solid ? 0 : 100;
          faceVel[idx + 1] = 0;
          faceVel[idx + 2] = 0;
          faceVel[idx + 3] = 7;
          faceWeight[idx] = solid ? 0 : 1;
          faceWeight[idx + 1] = solid ? 0 : 1;
          faceWeight[idx + 2] = solid ? 0 : 1;
        }
      }
    }

    // Particle at y = 3.2 (0.2 cells above floor wall): open faces read 100, all valid faces drop due to solid y=2 node.
    const vOpen = interpolateFaceVelAt(faceVel, faceWeight, dims, 4.5, 3.2, 4.5, true);
    const vAll = interpolateFaceVelAt(faceVel, faceWeight, dims, 4.5, 3.2, 4.5, false);
    expect(vOpen[0]).toBeCloseTo(100, 4);
    expect(vAll[0]).toBeLessThan(85);
    expect(vAll[0]).toBeGreaterThan(50);

    // Build a synthetic capture with 3 particles in bands 0-1, 1-2, 2-4.
    const pre = new Float32Array(3 * 16);
    const g2p = new Float32Array(3 * 16);
    const shift = new Float32Array(3 * 16);
    const ys = [3.2, 4.5, 6.0];
    ys.forEach((y, i) => {
      pre.set([4.5, y, 4.5, 1, 100, 0, 0], i * 16);
      const interpolated = interpolateFaceVelAt(faceVel, faceWeight, dims, 4.5, y, 4.5, false);
      g2p.set([4.5, y, 4.5, 1, interpolated[0], 0, 0], i * 16);
      shift.set([4.5, y + 0.05, 4.5, 1, interpolated[0], 0, 0], i * 16);
    });

    const capture: StageCaptureSnapshot = {
      tick: 10,
      simSeconds: 10 / 120,
      quantumSeconds: 1 / 120,
      substepsPerQuantum: 2,
      count: 3,
      layout: {
        dxMetres: 0.01,
        dims,
        lo: [3, 3, 3],
        hi: [7, 7, 7],
        originMetres: [0, 0, 0],
        tank: { min: [0, 0, 0], max: [0.08, 0.08, 0.08] },
      },
      particlesPre: pre,
      faceVel,
      faceVelOld: faceVel,
      faceWeight,
      particlesAfterG2p: g2p,
      particlesAfterShift: shift,
      bodies: new Float32Array(8 * 20),
      poses: new Float32Array(8 * 20),
      bodyForceLast: new Float32Array(8 * 4),
    };

    const diag = analyzeStageCapture(capture, makeFloorWallQuery(3));
    expect(diag['0-1'].witnessCount).toBe(1);
    expect(diag['0-1'].sampleWitnessIndices).toEqual([0]);
    expect(diag['0-1'].projectOpen.meanVtMPerS).toBeCloseTo(1.0, 4);
    expect(diag['0-1'].solidStencilDropVtPct).toBeGreaterThan(15);
    expect(diag['0-1'].shiftDeltaVtMPerS).toBeCloseTo(0, 6);
    expect(diag['0-1'].meanShiftCells).toBeCloseTo(0.05, 5);
    expect(diag['2-4'].solidStencilDropVtPct).toBeCloseTo(0, 4);
  });
});
