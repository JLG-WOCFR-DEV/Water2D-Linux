import { describe, expect, it } from 'vitest';
import {
  compareSphereCurvature,
  measureDropState,
  rayleighDropPeriodSeconds,
} from '../src/next/dev/capillaryDiag';
import { levelSetCurvature } from '../src/next/liquid/apic/surfaceTension';
import { SNAPSHOT_PARTICLE_STRIDE_BYTES } from '../src/next/liquid/apic/particleLayout';

describe('capillaryDiag (N3.2)', () => {
  it('computes Rayleigh fundamental period for a 6 cm water drop', () => {
    // R = 0.06 m, rho = 998.2, sigma = 0.07274 -> omega = sqrt(8 * 0.07274 / (998.2 * 0.06^3)) = 1.643 rad/s, T ~ 3.82 s
    const T = rayleighDropPeriodSeconds(0.06, 998.2, 0.07274);
    expect(T).toBeCloseTo(3.823, 2);
  });

  it('matches analytic curvature 2/R and discrete CPU oracle on an exact sphere level set', () => {
    const dims: [number, number, number] = [28, 28, 28];
    const dx = 0.01;
    const layout = {
      dxMetres: dx,
      dims,
      lo: [2, 2, 2] as const,
      hi: [26, 26, 26] as const,
      originMetres: [0, 0, 0] as const,
      tank: { min: [0, 0, 0] as const, max: [0.28, 0.28, 0.28] as const },
    };
    const center: [number, number, number] = [0.14, 0.14, 0.14];
    const R = 0.07; // R/dx = 7 cells
    const phi = new Float32Array(28 * 28 * 28);
    const gpuK = new Float32Array(28 * 28 * 28);
    const analyticPhi = (x: number, y: number, z: number) =>
      Math.hypot(x - center[0], y - center[1], z - center[2]) - R;

    for (let z = 0; z < 28; z++) {
      for (let y = 0; y < 28; y++) {
        for (let x = 0; x < 28; x++) {
          const i = x + 28 * (y + 28 * z);
          const px = (x + 0.5) * dx;
          const py = (y + 0.5) * dx;
          const pz = (z + 0.5) * dx;
          phi[i] = analyticPhi(px, py, pz) / dx;
          gpuK[i] = levelSetCurvature(analyticPhi, [px, py, pz], dx) * dx;
        }
      }
    }

    const cmp = compareSphereCurvature(phi, gpuK, layout, center, R, 1.0);
    expect(cmp.interfaceCells).toBeGreaterThan(200);
    expect(cmp.rmseVsOraclePerM).toBeCloseTo(0, 4);
    expect(Math.abs(cmp.relativeBiasPct)).toBeLessThan(2);
  });

  it('recovers ellipsoid semi-axes and Young-Laplace core pressure jump accurately', () => {
    const dims: [number, number, number] = [20, 20, 20];
    const dx = 0.01;
    const layout = {
      dxMetres: dx,
      dims,
      lo: [1, 1, 1] as const,
      hi: [19, 19, 19] as const,
      originMetres: [0, 0, 0] as const,
      tank: { min: [0, 0, 0] as const, max: [0.2, 0.2, 0.2] as const },
    };
    const a = 0.06,
      b = 0.04,
      c = 0.04;
    const pts: number[] = [];
    for (let iz = -12; iz <= 12; iz++) {
      for (let iy = -12; iy <= 12; iy++) {
        for (let ix = -12; ix <= 12; ix++) {
          const x = (ix / 12) * a;
          const y = (iy / 12) * b;
          const z = (iz / 12) * c;
          if ((x / a) ** 2 + (y / b) ** 2 + (z / c) ** 2 <= 1) {
            pts.push((0.1 + x) / dx, (0.1 + y) / dx, (0.1 + z) / dx);
          }
        }
      }
    }
    const count = pts.length / 3;
    const stride = SNAPSHOT_PARTICLE_STRIDE_BYTES / 4;
    const pBuf = new ArrayBuffer(count * SNAPSHOT_PARTICLE_STRIDE_BYTES);
    const f = new Float32Array(pBuf);
    for (let i = 0; i < count; i++) {
      f[i * stride] = pts[i * 3];
      f[i * stride + 1] = pts[i * 3 + 1];
      f[i * stride + 2] = pts[i * 3 + 2];
    }
    const eqR = Math.cbrt(a * b * c);
    const expectedPa = (2 * 0.0728) / eqR;
    const rho = 998.2;
    const phi = new Float32Array(20 * 20 * 20).fill(5);
    const press = new Float32Array(20 * 20 * 20);
    for (let z = 0; z < 20; z++)
      for (let y = 0; y < 20; y++)
        for (let x = 0; x < 20; x++) {
          const i = x + 20 * (y + 20 * z);
          const d = Math.hypot((x + 0.5) * dx - 0.1, (y + 0.5) * dx - 0.1, (z + 0.5) * dx - 0.1) - eqR;
          phi[i] = d / dx;
          if (d < -0.015) press[i] = expectedPa / (rho * dx * dx);
        }

    const m = measureDropState(pBuf, press.buffer, phi, count, layout, [0.1, 0.1, 0.1], rho, 0.0728);
    expect(m.semiAxesMetres[0]).toBeCloseTo(a, 2);
    expect(m.semiAxesMetres[1]).toBeCloseTo(b, 2);
    expect(m.axisRatio).toBeCloseTo(1.5, 1);
    expect(m.centerDriftMm).toBeCloseTo(0, 3);
    expect(Math.abs(m.laplaceRelativeErrorPct)).toBeLessThan(0.5);
  });
});
