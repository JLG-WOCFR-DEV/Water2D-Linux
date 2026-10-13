import { expect, it } from 'vitest';
import { RF20_DRY_COLLISION_MANIFEST, runRf20DryCollision } from '../src/next/water/rf20DryCollision';

it('repeats all six isolated two-second fixtures exactly and exposes unsupported restitution requests', () => {
  const first = runRf20DryCollision();
  expect(first).toEqual(runRf20DryCollision());
  expect(first.measurementStatus).toBe('preliminary');
  expect(first.physicsVerdict).toBe('not-assessed');
  expect(first.cases).toHaveLength(6);
  expect(first.requestedRestitutionCoverage).toEqual([0, 1].map(requestedRestitution => ({ requestedRestitution,
    measurementStatus: 'unsupported', reason: 'resolveDisks2 has no restitution parameter; no replacement resolver is used.' })));
  expect(first.manifest.externalActions).toEqual({ gravity: 'disabled', water: 'disabled', walls: 'disabled',
    drag: 'disabled', grab: 'disabled', emittersAndDrains: 'disabled' });
  for (const result of first.cases) {
    expect(result.measurementStatus).toBe('measured');
    expect(result.series).toHaveLength(241);
    expect(result.final.seconds).toBe(2);
    expect(result.contactResolutionCount).toBe(1);
    expect(result.firstContact?.beforeContact.seconds).toBeLessThanOrEqual(0.5);
    expect(result.firstContact?.beforeResolution.seconds).toBeGreaterThanOrEqual(0.5 - 1e-12);
    expect(result.firstContact?.beforeResolution.seconds).toBeLessThanOrEqual(0.5 + 1 / 120 + 1e-12);
    expect(result.firstContact?.observedNormalRestitution).toBeCloseTo(0.04, 12);
    expect(result.afterSeparation?.seconds).toBeGreaterThan(result.firstContact?.afterResolution.seconds ?? Infinity);
  }
});

it('records independent mass-weighted momentum and energy, exposing the unequal-mass defect', () => {
  const cases = runRf20DryCollision().cases;
  const axial = cases.filter(result => result.geometry === 'axial');
  for (const result of axial) {
    const ratio = result.massRatio[1];
    // The actual legacy normal response is va=9.6, vb=10.4 for initial va=20, vb=0.
    const expectedMomentum = 9.6 + ratio * 10.4;
    const expectedEnergy = 0.5 * (9.6 ** 2 + ratio * 10.4 ** 2);
    expect(result.afterSeparation?.linearMomentumDiagnosticMassWorldUnitsPerSecond[0]).toBeCloseTo(expectedMomentum, 12);
    expect(result.afterSeparation?.translationalKineticEnergyDiagnosticMassWorldUnitsSquaredPerSecondSquared).toBeCloseTo(expectedEnergy, 12);
    expect(result.residuals.relativeLinearMomentumNorm).toBeCloseTo((ratio - 1) * 0.52, 12);
  }
  expect(axial[0].residuals.linearMomentum).toEqual([0, 0]);
  expect(axial[2].residuals.relativeTranslationalKineticEnergyChange).toBeGreaterThan(0);
  // Changing mass metadata does not change any trajectory in the unmodified resolver.
  for (const geometry of ['axial', 'oblique']) {
    const group = cases.filter(result => result.geometry === geometry);
    const trajectories = group.map(result => result.series.map(sample => sample.bodies.map(body => ({
      position: body.position, velocity: body.velocity }))));
    expect(trajectories[0]).toEqual(trajectories[1]);
    expect(trajectories[0]).toEqual(trajectories[2]);
  }
});

it('publishes orbital angular momentum for oblique contact without inventing spin or an energy closure', () => {
  const result = runRf20DryCollision();
  const oblique = result.cases.filter(sample => sample.geometry === 'oblique');
  expect(oblique[0].initial.orbitalAngularMomentumDiagnosticMassWorldUnitsSquaredPerSecond).not.toBe(0);
  expect(Math.abs(oblique[0].residuals.orbitalAngularMomentumChange)).toBeGreaterThan(1);
  expect(RF20_DRY_COLLISION_MANIFEST.resolver.relativeTangentialRetention).toBeCloseTo(0.706);
  expect(result.manifest.units.legacyMetresPerWorldUnit).toBeNull();
  expect(result.manifest.units.kilogramsPerDiagnosticMassUnit).toBeNull();
  expect(result.limits.some(limit => limit.includes('total rigid-body angular momentum is not measured'))).toBe(true);
});
