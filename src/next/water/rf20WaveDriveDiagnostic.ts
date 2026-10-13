import { WavePiston } from './WavePiston';
import { waveCompression } from './interaction';
import { stepWavePiston } from './waveDrive';

/** CPU measurements of the actual preview drive, without a substitute wave solver. */
export const RF20_WAVE_DRIVE_MANIFEST = {
  protocol: 'rf20-wave-drive-precorrection-v1',
  backend: 'CPU WavePiston and stepWavePiston; no fluid or GPU evolution',
  units: { length: 'legacy world unit', time: 'second', disturbanceStrength: 'guide velocity increment in legacy world units/second',
    legacyMetresPerWorldUnit: null, mass: null },
  dtSeconds: 1 / 120,
  widthWorldUnits: 440,
  minXWorldUnits: -220,
  initialMaxXWorldUnits: 220,
  minZWorldUnits: -220,
  maxZWorldUnits: 220,
  amplitudePercent: 1,
  driveFrequencyHz: 0.4,
  forcedPeriods: 10,
  subsequentDriveOffPeriods: 10,
  durationSeconds: 50,
  steps: 6000,
  forcingEndsSeconds: 25,
  requestedDepthRatios: [0.1, 0.25, 0.5],
  requestedGravityRatios: [0.5, 1, 2],
  currentGuide: { source: 'src/heightfieldSurface3d.ts', waveSpeedWorldUnitsPerSecond: 42,
    dampingPerSecond: 0.85, boundary: 'height and vertical guide velocity forced to zero on all four grid edges',
    heightClampWorldUnits: [-32, 32], depthInput: false, gravityInput: false },
  piston: { maxSpeedWorldUnitsPerSecond: 300, minVesselWidthWorldUnits: 140,
    maxCompressionPercent: 20, footprintsPerMovingStep: 7,
    footprintRadiusWorldUnits: 45, footprintOffsetFromWallWorldUnits: 32,
    strengthPerTravelWorldUnits: 1.2 },
  externalActions: { piston: 'prescribed displacement and empirical guide increments', gravity: 'no fluid evolved',
    pointer: 'disabled', bodies: 'disabled', emittersAndDrains: 'disabled' },
} as const;

export function runRf20WaveDriveDiagnostic() {
  const manifest = RF20_WAVE_DRIVE_MANIFEST;
  const piston = new WavePiston();
  const bounds = { left: manifest.minXWorldUnits as number, right: manifest.initialMaxXWorldUnits as number };
  let stepStrengths: number[] = [];
  const surface = { minZ: manifest.minZWorldUnits, maxZ: manifest.maxZWorldUnits,
    disturbWorld: (disturbance: { strength: number }) => { stepStrengths.push(disturbance.strength); return true; } };
  const series = [];
  let absoluteWallTravel = 0, signedStrengthSum = 0, absoluteStrengthSum = 0, disturbanceCount = 0;
  let maxTargetPositionError = 0;
  for (let tick = 0; tick < manifest.steps; tick++) {
    const inputSeconds = tick * manifest.dtSeconds;
    const driveOn = inputSeconds < manifest.forcingEndsSeconds;
    const targetPercent = driveOn ? waveCompression(inputSeconds, manifest.amplitudePercent, manifest.driveFrequencyHz) : 0;
    const previousRight = bounds.right;
    stepStrengths = [];
    bounds.right = stepWavePiston(piston, bounds, targetPercent, manifest.dtSeconds, surface);
    const wallDisplacement = bounds.right - previousRight;
    const injectedStrength = stepStrengths.reduce((sum, strength) => sum + strength, 0);
    absoluteWallTravel += Math.abs(wallDisplacement);
    signedStrengthSum += injectedStrength;
    absoluteStrengthSum += stepStrengths.reduce((sum, strength) => sum + Math.abs(strength), 0);
    disturbanceCount += stepStrengths.length;
    maxTargetPositionError = Math.max(maxTargetPositionError,
      Math.abs(bounds.right - (manifest.initialMaxXWorldUnits - targetPercent * manifest.widthWorldUnits / 100)));
    series.push({ tick, inputSeconds, endSeconds: (tick + 1) * manifest.dtSeconds, driveOn,
      targetCompressionPercent: targetPercent, actualCompressionPercent: piston.percent,
      wallXWorldUnits: bounds.right, wallVelocityWorldUnitsPerSecond: wallDisplacement / manifest.dtSeconds,
      disturbanceCount: stepStrengths.length, signedDisturbanceStrengthSum: injectedStrength });
  }
  const maxCompression = Math.max(...series.map(sample => sample.actualCompressionPercent));
  const driveOff = series.filter(sample => !sample.driveOn);
  const finite = series.every(sample => [sample.wallXWorldUnits, sample.wallVelocityWorldUnitsPerSecond,
    sample.signedDisturbanceStrengthSum].every(Number.isFinite));
  return { schemaVersion: 1, measurementStatus: finite ? 'preliminary' : 'invalid', physicsVerdict: 'not-assessed', manifest,
    kinematics: { measurementStatus: 'measured', maxCompressionPercent: maxCompression,
      maxAbsWallVelocityWorldUnitsPerSecond: Math.max(...series.map(sample => Math.abs(sample.wallVelocityWorldUnitsPerSecond))),
      maxTargetPositionErrorWorldUnits: maxTargetPositionError, absoluteWallTravelWorldUnits: absoluteWallTravel,
      initialWallXWorldUnits: manifest.initialMaxXWorldUnits, finalWallXWorldUnits: bounds.right,
      disturbanceCount, signedDisturbanceStrengthSum: signedStrengthSum, absoluteDisturbanceStrengthSum: absoluteStrengthSum,
      driveOffDisturbanceCount: driveOff.reduce((sum, sample) => sum + sample.disturbanceCount, 0),
      firstDriveOffWallVelocityWorldUnitsPerSecond: driveOff[0].wallVelocityWorldUnitsPerSecond },
    unavailable: [
      { metric: 'water period, propagation and reflection', status: 'not-measured', value: null,
        reason: 'The workshop wave field is evolved only on GPU; this CPU diagnostic has no wave-state samples or probes.' },
      { metric: 'nine depth/gravity cases', status: 'unsupported', value: null,
        reason: 'The current guide hardcodes wave speed independently of fluid depth and gravity; it has no inputs for this matrix.' },
      { metric: 'piston force and physical work', status: 'not-measured', value: null,
        reason: 'WavePiston and stepWavePiston expose travel and empirical velocity increments, with no reaction force or mass mapping.' },
      { metric: 'fluid kinetic, potential and total energy change', status: 'not-measured', value: null,
        reason: 'No fluid is evolved or assigned masses in this CPU drive observation; empirical increments are not a physical energy or impulse budget.' },
      { metric: 'forcing frequency outside resonance', status: 'not-assessed', value: null,
        reason: 'The drive frequency is fixed as a diagnostic input; no water mode is measured here to establish detuning.' },
    ],
    limits: [
      'The series measures existing CPU drive code, not water motion; it cannot qualify RF-20 period, propagation, reflection or piston-work cases.',
      'The callback accepts every prescribed footprint and counts its raw strength; GPU normalization, queued capacity, Gaussian weights and height clamp are not executed.',
      'Summed footprint strengths are empirical source values, not summed fluid momentum or work.',
      'The target becomes zero after ten drive periods; any return travel at the first off step remains recorded, rather than treating it as a force-free water state.',
      'SI conversion, fluid mass, wave-energy normalization and accepted tolerances remain open; no physical verdict or RF-23 correction is supplied.',
    ], series };
}
