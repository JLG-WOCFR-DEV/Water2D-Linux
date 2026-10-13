import { describe, expect, it } from 'vitest';
import { CellKind, projectMacPressure, type MacProjectionInput } from './oracles/macPressureProjection';

function fixture(width = 10, height = 8): MacProjectionInput {
  return { width, height, dx: 0.1, dt: 0.01, density: 1000,
    cells: new Uint8Array(width * height),
    u: new Float64Array((width + 1) * height),
    v: new Float64Array(width * (height + 1)),
    targetDivergence: new Float64Array(width * height) };
}

function fill(pool: MacProjectionInput, left: number, right: number, bottom: number, top: number) {
  for (let y = bottom; y <= top; y++) for (let x = left; x <= right; x++) {
    pool.cells[y * pool.width + x] = CellKind.Fluid;
  }
}

describe('RF-21 f64 MAC pressure projection contract', () => {
  it('preserves a divergence-free translating free-surface patch', () => {
    const pool = fixture();
    fill(pool, 2, 5, 2, 5);
    for (let y = 2; y <= 5; y++) for (let x = 2; x <= 6; x++) {
      pool.u[y * (pool.width + 1) + x] = 0.4;
    }
    const original = Float64Array.from(pool.u);
    const result = projectMacPressure(pool);
    expect(result.iterations).toBe(0);
    expect(result.pressure.every(value => value === 0)).toBe(true);
    expect(result.u[3 * (pool.width + 1) + 3]).toBeCloseTo(0.4, 12);
    expect(result.maxDivergenceError).toBeCloseTo(0, 12);
    expect(result.freeSurfaceFlux).toBeCloseTo(0, 12);
    expect(pool.u).toEqual(original);
  });

  it('turns a positive density target into expansion through the free surface', () => {
    const pool = fixture();
    fill(pool, 3, 5, 2, 4);
    pool.targetDivergence[3 * pool.width + 4] = 1;
    const result = projectMacPressure(pool);
    expect(result.iterations).toBeGreaterThan(0);
    expect(result.relativeResidual).toBeLessThan(1e-10);
    expect(result.maxDivergenceError).toBeLessThan(1e-9);
    expect(result.pressure[3 * pool.width + 4]).toBeGreaterThan(0);
    expect(result.targetVolumeRate).toBeCloseTo(0.01, 12);
    expect(result.freeSurfaceFlux).toBeCloseTo(result.targetVolumeRate, 10);
    expect(pool.u.every(value => value === 0)).toBe(true);
  });

  it('keeps pressure and velocity separate across a solid divider', () => {
    const pool = fixture(12, 8);
    fill(pool, 1, 3, 2, 4);
    fill(pool, 7, 9, 2, 4);
    for (let y = 0; y < pool.height; y++) pool.cells[y * pool.width + 5] = CellKind.Solid;
    pool.targetDivergence[3 * pool.width + 2] = 1;
    const result = projectMacPressure(pool);
    for (let y = 2; y <= 4; y++) for (let x = 7; x <= 9; x++) {
      expect(result.pressure[y * pool.width + x]).toBe(0);
      expect(result.u[y * (pool.width + 1) + x]).toBe(0);
    }
    for (let y = 0; y < pool.height; y++) {
      expect(result.u[y * (pool.width + 1) + 5]).toBe(0);
      expect(result.u[y * (pool.width + 1) + 6]).toBe(0);
    }
    expect(result.maxDivergenceError).toBeLessThan(1e-9);
  });

  it('connects pressure around an open rim without leaking through the wall', () => {
    const pool = fixture(12, 10);
    fill(pool, 3, 4, 3, 8);
    fill(pool, 6, 7, 3, 8);
    fill(pool, 5, 5, 6, 8);
    for (let y = 0; y <= 5; y++) pool.cells[y * pool.width + 5] = CellKind.Solid;
    pool.targetDivergence[4 * pool.width + 3] = 1;
    const result = projectMacPressure(pool);
    expect(result.pressure[7 * pool.width + 7]).toBeGreaterThan(0);
    for (let y = 0; y <= 5; y++) {
      expect(result.u[y * (pool.width + 1) + 5]).toBe(0);
      expect(result.u[y * (pool.width + 1) + 6]).toBe(0);
    }
    expect(result.maxDivergenceError).toBeLessThan(1e-9);
    expect(result.freeSurfaceFlux).toBeCloseTo(result.targetVolumeRate, 10);
  });

  it('recovers a manufactured pressure field on a larger free-surface grid', () => {
    const pool = fixture(32, 32);
    fill(pool, 5, 26, 5, 26);
    const known = new Float64Array(pool.width * pool.height);
    for (let y = 5; y <= 26; y++) for (let x = 5; x <= 26; x++) {
      known[y * pool.width + x] = Math.sin(Math.PI * (x - 4) / 23)
        * Math.sin(Math.PI * (y - 4) / 23);
    }
    const scale = pool.dt / (pool.density * pool.dx);
    for (let y = 0; y < pool.height; y++) for (let x = 1; x < pool.width; x++) {
      pool.u[y * (pool.width + 1) + x] = scale
        * (known[y * pool.width + x] - known[y * pool.width + x - 1]);
    }
    for (let y = 1; y < pool.height; y++) for (let x = 0; x < pool.width; x++) {
      pool.v[y * pool.width + x] = scale
        * (known[y * pool.width + x] - known[(y - 1) * pool.width + x]);
    }
    const result = projectMacPressure(pool);
    expect(result.iterations).toBeLessThan(200);
    expect(result.relativeResidual).toBeLessThan(1e-10);
    expect(result.maxDivergenceError).toBeLessThan(1e-10);
    for (let y = 5; y <= 26; y++) for (let x = 5; x <= 26; x++) {
      expect(result.pressure[y * pool.width + x]).toBeCloseTo(known[y * pool.width + x], 8);
    }
    expect(Math.max(...result.u.map(Math.abs), ...result.v.map(Math.abs))).toBeLessThan(1e-10);
  });

  it('rejects a closed component until its pressure gauge is defined', () => {
    const pool = fixture();
    pool.cells.fill(CellKind.Fluid);
    expect(() => projectMacPressure(pool)).toThrow(/Closed fluid component/);
  });

  it('rejects a non-fluid source or unaccounted solid-face inflow', () => {
    const pool = fixture();
    fill(pool, 2, 4, 2, 4);
    pool.targetDivergence[0] = 1;
    expect(() => projectMacPressure(pool)).toThrow(/target on non-fluid/);
    pool.targetDivergence[0] = 0;
    pool.u[0] = 0.1;
    expect(() => projectMacPressure(pool)).toThrow(/through solid face/);
  });
});
