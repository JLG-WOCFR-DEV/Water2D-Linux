import { describe, expect, it } from 'vitest';
import { aquariumTableScene } from '../src/next/content/scenes/aquariumTableScene';
import type { Vec3 } from '../src/next/contracts/common';
import { landingTimeSeconds, stepBallisticFlight } from '../src/next/liquid/spill/flight';
import { firstHit, spillGeometry } from '../src/next/liquid/spill/impacts';
import { createLedger, move, residualOf } from '../src/next/liquid/spill/ledger';
import { createSurfaceState, deposit, surfaceUnits, tableSurface } from '../src/next/liquid/spill/surface';
import { UNITS_PER_PARTICLE } from '../src/next/liquid/spill/units';
import { arrival, DX } from './spillHarness';

const value = <T>(result: { ok: boolean; value?: T; detail?: string }): T => {
  if (!result.ok) throw new Error(result.detail);
  return result.value as T;
};

describe('A2 · Ballistic flight beyond the tray rim onto the wooden desk', () => {
  const pilot = aquariumTableScene('large');
  const surface = value(tableSurface(pilot, { cellMetres: DX / 2, marginMetres: 0.25, edge: 'open' }));
  const layout = { originMetres: [-0.2376, -0.0216, -0.2016] as Vec3, dxMetres: DX };
  const g = value(spillGeometry(pilot, layout));
  const toCells = (p: [number, number, number]): Vec3 =>
    p.map((v, a) => (v - layout.originMetres[a]) / DX) as unknown as Vec3;

  it('distinguishes a drop intercepted by the rim from one clearing it into flight then landing on wood', () => {
    // Same origin inside the tray, near the +x rim (x = 0.1942..0.2086, top y = 0.029).
    // Trajectory 1: low, intercepted by the rim side.
    const lowHit = firstHit(g, toCells([0.19, 0.02, 0.01]), toCells([0.205, 0.018, 0.01]));
    expect(lowHit).toMatchObject({ kind: 'rim', face: 'side' });

    // Trajectory 2: high enough to clear the rim -> EXIT into ballistic flight!
    const highHit = firstHit(g, toCells([0.203, 0.06, 0.01]), toCells([0.214, 0.058, 0.01]));
    expect(highHit).toMatchObject({ kind: 'exit', surface: 1 });

    // Simulate ballistic flight from exit point (x = 0.2086, y = 0.059, z = 0.01) with v = (0.8, 0.1, 0.05).
    const gy = -9.81;
    const dt = 1 / 240;
    const x0 = 0.209,
      y0 = 0.059,
      z0 = 0.01;
    const vx0 = 0.8,
      vy0 = 0.1,
      vz0 = 0.05;
    const tAnalytic = landingTimeSeconds(y0, vy0, gy, 10);
    const xAnalytic = x0 + vx0 * tAnalytic;
    const zAnalytic = z0 + vz0 * tAnalytic;

    const ledger = createLedger(UNITS_PER_PARTICLE);
    expect(move(ledger, 'active', 'flight', UNITS_PER_PARTICLE)).toBe(true);

    let drop = {
      positionMetres: [x0, y0, z0] as Vec3,
      velocityMPerSecond: [vx0, vy0, vz0] as Vec3,
      units: UNITS_PER_PARTICLE,
      ageSeconds: 0,
    };
    let landed: ReturnType<typeof stepBallisticFlight> | null = null;
    for (let s = 0; s < 200; s++) {
      const out = stepBallisticFlight(drop, surface, gy, dt);
      if (out.kind === 'flying') {
        drop = out.drop;
        continue;
      }
      landed = out;
      break;
    }
    expect(landed?.kind).toBe('landed');
    if (landed?.kind === 'landed') {
      // Exact analytical intercept: position error << half a surface cell (1.8 mm).
      expect(Math.hypot(landed.hitMetres[0] - xAnalytic, landed.hitMetres[1] - zAnalytic)).toBeLessThan(1e-5);
      expect(Math.abs(landed.timeOfImpactSeconds - tAnalytic)).toBeLessThan(1e-6);
      // Must land strictly outside the tray rim (x > 0.2086) on the open wooden desk!
      expect(landed.hitMetres[0]).toBeGreaterThan(0.209);
      expect(surface.blocked[landed.cell]).toBe(0);

      // Deposit into surface state and verify exact ledger conservation.
      const state = createSurfaceState(surface);
      expect(move(ledger, 'flight', 'pending', UNITS_PER_PARTICLE)).toBe(true);
      const cellU = landed.cell % surface.dims[0];
      const cellV = Math.floor(landed.cell / surface.dims[0]);
      expect(deposit(surface, state, ledger, arrival(UNITS_PER_PARTICLE, [cellU + 0.5, cellV + 0.5])).ok).toBe(
        true,
      );
      expect(surfaceUnits(state)).toBe(UNITS_PER_PARTICLE);
      expect(residualOf(ledger)).toBe(0);
    }
  });

  it('refuses a blocked landing cell and marks a drop past the outer desk edge as exited', () => {
    const gy = -9.81;
    const dt = 1 / 240;
    // Drop landing directly on the blocked rim footprint (x = 0.202, z = 0) -> blocked!
    const blocked = stepBallisticFlight(
      { positionMetres: [0.202, 0.0001, 0], velocityMPerSecond: [0, -1, 0], units: 1024, ageSeconds: 0 },
      surface,
      gy,
      dt,
    );
    expect(blocked.kind).toBe('blocked');

    // Fast drop flying past the outer desk margin (x = 0.6 m) -> exited!
    const exited = stepBallisticFlight(
      { positionMetres: [0.6, 0.0001, 0], velocityMPerSecond: [1, -1, 0], units: 1024, ageSeconds: 0 },
      surface,
      gy,
      dt,
    );
    expect(exited).toMatchObject({ kind: 'exited', units: 1024 });
  });
});
