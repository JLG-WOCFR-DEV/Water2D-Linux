import { expect, it } from 'vitest';
import { runRf20WaveDriveDiagnostic } from '../src/next/water/rf20WaveDriveDiagnostic';

it('repeats fifty seconds of actual CPU piston drive and records all 120 Hz steps', () => {
  const result = runRf20WaveDriveDiagnostic();
  expect(result).toEqual(runRf20WaveDriveDiagnostic());
  expect(result.measurementStatus).toBe('preliminary');
  expect(result.physicsVerdict).toBe('not-assessed');
  expect(result.series).toHaveLength(6000);
  expect(result.series.at(-1)?.endSeconds).toBe(50);
  expect(result.kinematics.maxCompressionPercent).toBeCloseTo(1, 12);
  expect(result.kinematics.finalWallXWorldUnits).toBe(220);
  expect(result.kinematics.absoluteWallTravelWorldUnits).toBeCloseTo(88, 10);
  expect(result.kinematics.maxTargetPositionErrorWorldUnits).toBeCloseTo(0, 12);
  expect(result.kinematics.maxAbsWallVelocityWorldUnitsPerSecond).toBeLessThan(6);
});

it('accounts for actual wall travel and signed empirical footprints, including the off-step return', () => {
  const result = runRf20WaveDriveDiagnostic();
  const samples = result.series;
  let previous = 220;
  for (const sample of samples) {
    const travel = previous - sample.wallXWorldUnits;
    expect(sample.signedDisturbanceStrengthSum).toBeCloseTo(Math.abs(travel) > 1e-6 ? travel * 1.2 * 7 : 0, 12);
    expect(sample.wallVelocityWorldUnitsPerSecond).toBeCloseTo(-travel * 120, 12);
    previous = sample.wallXWorldUnits;
  }
  expect(result.kinematics.absoluteDisturbanceStrengthSum).toBeCloseTo(88 * 1.2 * 7, 9);
  expect(result.kinematics.signedDisturbanceStrengthSum).toBeCloseTo(0, 9);
  expect(result.kinematics.driveOffDisturbanceCount).toBe(7);
  expect(result.kinematics.firstDriveOffWallVelocityWorldUnitsPerSecond).toBeGreaterThan(0);
  expect(samples.filter(sample => !sample.driveOn).slice(1).every(sample => sample.disturbanceCount === 0)).toBe(true);
});

it('keeps wave measurements and physical work unavailable instead of relabeling forcing as water physics', () => {
  const result = runRf20WaveDriveDiagnostic();
  expect(result.unavailable.find(metric => metric.metric === 'water period, propagation and reflection')).toMatchObject({
    status: 'not-measured', value: null });
  expect(result.unavailable.find(metric => metric.metric === 'nine depth/gravity cases')).toMatchObject({
    status: 'unsupported', value: null });
  expect(result.unavailable.find(metric => metric.metric === 'piston force and physical work')).toMatchObject({
    status: 'not-measured', value: null });
  expect(result.manifest.currentGuide.depthInput).toBe(false);
  expect(result.manifest.currentGuide.gravityInput).toBe(false);
  expect(result.manifest.units.legacyMetresPerWorldUnit).toBeNull();
});
