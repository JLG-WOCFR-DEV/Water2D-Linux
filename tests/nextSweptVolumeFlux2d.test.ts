import { describe, expect, it } from 'vitest';
import { sweptVolumeFluxRemap2d } from '../src/next/mpm/sweptVolumeFlux2d';

const dx = 0.01;
const input = (width = 4, height = 4) => ({
  oldArea: new Float64Array(width * height).fill(dx * dx),
  newArea: new Float64Array(width * height).fill(dx * dx),
  oldVelocity: new Float64Array(width * height).fill(0.15),
  width, height, origin: [-0.02, -0.02] as const,
  dx, dt: 1 / 240, radius: 0.01,
  oldCenter: [1, 1] as const, newCenter: [1, 1] as const,
  axis: 'x' as const,
});

describe('swept volume flux on MAC dual cells', () => {
  it('keeps a uniform face field and its area-weighted momentum', () => {
    const result = sweptVolumeFluxRemap2d(input());
    expect([...result.velocity]).toEqual(Array(16).fill(0.15));
    expect(result.maximumVolumeResidual).toBe(0);
    expect(result.momentumResidual).toBe(0);
    expect(result.ignoredDustArea).toBe(0);
    expect(result.newEnergy).toBeCloseTo(result.oldEnergy, 14);
  });

  it('records a subthreshold source absent from the graph without chasing an impossible equation', () => {
    const state = input();
    state.oldArea[0] = 5e-14;
    state.newArea[0] = 1e-14;
    state.oldVelocity.fill(0);
    const result = sweptVolumeFluxRemap2d(state);
    expect(result.ignoredDustArea).toBeCloseTo(4e-14, 24);
    expect(result.maximumVolumeResidual).toBeCloseTo(4e-14, 24);
    expect(result.momentumResidual).toBe(0);
  });

  it('refuses excessive unresolved volume and a disconnected mass change', () => {
    const dust = input(20, 20);
    dust.oldArea.fill(5e-14);
    dust.newArea.fill(0);
    expect(() => sweptVolumeFluxRemap2d(dust)).toThrow(/dust budget/);
    const incompatible = input();
    incompatible.newArea[0] = 0;
    expect(() => sweptVolumeFluxRemap2d(incompatible)).toThrow(/cannot exchange water/);
  });

  it('rejects overfilled or non-finite dual cells', () => {
    const state = input();
    state.oldArea[0] = 2 * dx * dx;
    expect(() => sweptVolumeFluxRemap2d(state)).toThrow(/exceeds/);
    state.oldArea[0] = dx * dx;
    state.oldVelocity[0] = Number.NaN;
    expect(() => sweptVolumeFluxRemap2d(state)).toThrow(/Non-finite/);
  });
});
