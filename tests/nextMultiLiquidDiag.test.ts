import { describe, expect, it } from 'vitest';
import { censusMaterialVolumes, measureInterfaceThickness } from '../src/next/dev/multiLiquidDiag';
import { SNAPSHOT_PARTICLE_STRIDE_BYTES } from '../src/next/liquid/apic/particleLayout';

describe('multiLiquidDiag (N3.4)', () => {
  it('accounts for seeded, injected, active, overflowed, and retired volumes per material', () => {
    const codes = new Uint32Array([1, 1, 1, 3, 3, 4, 4, 4, 0, 0]);
    const overflow = new Uint32Array([1, 0, 0, 1, 8, 0, 0, 0]);
    // seeded: 4 water, 0 salt, 2 honey, 3 oil; injected: 0 water, 0 salt, 1 honey, 1 oil
    const rows = censusMaterialVolumes([4, 0, 2, 3], [0, 0, 1, 1], codes, overflow, 0.01);
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));

    expect(byId.eau.activeCount).toBe(3);
    expect(byId.eau.overflowedCount).toBe(1);
    expect(byId.eau.retiredCount).toBe(0);
    expect(byId.eau.conservationDiffParticles).toBe(0);

    expect(byId.miel.activeCount).toBe(2);
    expect(byId.miel.retiredCount).toBe(1);
    expect(byId.miel.conservationDiffParticles).toBe(-1);

    expect(byId['huile-tournesol'].activeCount).toBe(3);
    expect(byId['huile-tournesol'].overflowedCount).toBe(1);
    expect(byId['huile-tournesol'].conservationDiffParticles).toBe(0);
  });

  it('measures 10-90% transition thickness on particle profile, material grid, and oil renderer height', () => {
    const dims: [number, number, number] = [4, 10, 4];
    const dx = 0.01;
    const layout = {
      dxMetres: dx,
      dims,
      lo: [1, 1, 1] as const,
      hi: [3, 9, 3] as const,
      originMetres: [0, 0, 0] as const,
      tank: { min: [0.01, 0.01, 0.01] as const, max: [0.03, 0.09, 0.03] as const },
    };

    // Sharp water-below / oil-above interface at y = 5.0 cells in column (2, 2):
    // cells y = 1..4 are 100% water (code 1), cells y = 5..8 are 100% oil (code 4).
    const particles: Array<[number, number, number, number]> = [];
    const fractions = new Float32Array(4 * 10 * 4 * 4);
    for (let y = 1; y <= 8; y++) {
      const oil = y >= 5 ? 1 : 0;
      const code = oil ? 4 : 1;
      for (let sub = 0; sub < 2; sub++) {
        particles.push([2.5, y + 0.25 + sub * 0.5, 2.5, code]);
      }
      fractions[((2 * 10 + y) * 4 + 2) * 4] = oil;
      fractions[((2 * 10 + y) * 4 + 2) * 4 + 3] = 1;
    }

    const stride = SNAPSHOT_PARTICLE_STRIDE_BYTES / 4;
    const pBuf = new ArrayBuffer(particles.length * SNAPSHOT_PARTICLE_STRIDE_BYTES);
    const f = new Float32Array(pBuf);
    const codes = new Uint32Array(particles.length);
    particles.forEach(([x, y, z, code], i) => {
      f[i * stride] = x;
      f[i * stride + 1] = y;
      f[i * stride + 2] = z;
      codes[i] = code;
    });

    const summary = measureInterfaceThickness(
      pBuf,
      codes,
      fractions,
      layout,
      [[2, 2]],
      'huile-tournesol',
      'rising',
    );
    expect(summary.validColumns).toBe(1);
    // Sharp step across 0.5-cell bins -> 10-90% width = 0.8 * 0.5 dx = 0.4 dx = 4 mm
    expect(summary.meanParticleThicknessCells).toBeCloseTo(0.4, 4);
    // Sharp step across 1-cell grid centres -> 10-90% width = 0.8 * 1.0 dx = 0.8 dx = 8 mm
    expect(summary.meanFieldThicknessCells).toBeCloseTo(0.8, 4);
    expect(summary.columns[0].oilRendererHeightMetres).toBeCloseTo(0.05, 5);
  });

  it('measures falling salt-water interface from continuous salinity and channel 2 of fractions', () => {
    const dims: [number, number, number] = [4, 10, 4];
    const dx = 0.01;
    const layout = {
      dxMetres: dx,
      dims,
      lo: [1, 1, 1] as const,
      hi: [3, 9, 3] as const,
      originMetres: [0, 0, 0] as const,
      tank: { min: [0.01, 0.01, 0.01] as const, max: [0.03, 0.09, 0.03] as const },
    };

    const stride = SNAPSHOT_PARTICLE_STRIDE_BYTES / 4;
    const particles: Array<[number, number, number, number, number]> = [];
    const fractions = new Float32Array(4 * 10 * 4 * 4);
    for (let y = 1; y <= 8; y++) {
      const salt = y <= 3 ? 1 : 0;
      const code = salt ? 2 : 1;
      for (let sub = 0; sub < 2; sub++) {
        particles.push([2.5, y + 0.25 + sub * 0.5, 2.5, code, salt]);
      }
      fractions[((2 * 10 + y) * 4 + 2) * 4 + 2] = salt;
    }

    const pBuf = new ArrayBuffer(particles.length * SNAPSHOT_PARTICLE_STRIDE_BYTES);
    const f = new Float32Array(pBuf);
    const codes = new Uint32Array(particles.length);
    particles.forEach(([x, y, z, code, salt], i) => {
      f[i * stride] = x;
      f[i * stride + 1] = y;
      f[i * stride + 2] = z;
      f[i * stride + 19] = salt;
      codes[i] = code;
    });

    const summary = measureInterfaceThickness(
      pBuf,
      codes,
      fractions,
      layout,
      [[2, 2]],
      'eau-salee',
      'falling',
    );
    expect(summary.validColumns).toBe(1);
    expect(summary.meanParticleThicknessCells).toBeCloseTo(0.4, 4);
    expect(summary.meanFieldThicknessCells).toBeCloseTo(0.8, 4);
    expect(summary.columns[0].oilRendererHeightMetres).toBeNull();
  });

  it('ignores 1-cell voids inside the oil sheet (R6 buildOilColumns fix)', () => {
    const dims: [number, number, number] = [4, 12, 4];
    const dx = 0.01;
    const layout = {
      dxMetres: dx,
      dims,
      lo: [1, 1, 1] as const,
      hi: [3, 11, 3] as const,
      originMetres: [0, 0, 0] as const,
      tank: { min: [0.01, 0.01, 0.01] as const, max: [0.03, 0.11, 0.03] as const },
    };

    // Water in y = 1..4, oil in y = 5..6, EMPTY VOID in y = 7 (a = 0), oil in y = 8..9.
    const particles: Array<[number, number, number, number]> = [];
    const fractions = new Float32Array(4 * 12 * 4 * 4);
    for (let y = 1; y <= 9; y++) {
      if (y === 7) continue; // unoccupied void inside oil sheet
      const oil = y >= 5 ? 1 : 0;
      const code = oil ? 4 : 1;
      for (let sub = 0; sub < 2; sub++) {
        particles.push([2.5, y + 0.25 + sub * 0.5, 2.5, code]);
      }
      const idx = ((2 * 12 + y) * 4 + 2) * 4;
      fractions[idx] = oil;
      fractions[idx + 3] = 1;
    }

    const stride = SNAPSHOT_PARTICLE_STRIDE_BYTES / 4;
    const pBuf = new ArrayBuffer(particles.length * SNAPSHOT_PARTICLE_STRIDE_BYTES);
    const f = new Float32Array(pBuf);
    const codes = new Uint32Array(particles.length);
    particles.forEach(([x, y, z, code], i) => {
      f[i * stride] = x;
      f[i * stride + 1] = y;
      f[i * stride + 2] = z;
      codes[i] = code;
    });

    const summary = measureInterfaceThickness(
      pBuf,
      codes,
      fractions,
      layout,
      [[2, 2]],
      'huile-tournesol',
      'rising',
    );
    expect(summary.validColumns).toBe(1);
    // Must stay at the true water-oil interface y = 5.0 cells (0.05 m), NOT jump to y = 8.0 cells (0.08 m).
    expect(summary.columns[0].oilRendererHeightMetres).toBeCloseTo(0.05, 5);
  });
});
