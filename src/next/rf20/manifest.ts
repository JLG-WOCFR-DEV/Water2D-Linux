/** RF-20 SI fixtures, independent of any backend. Proposed until the gate protocol is frozen. */
export const RF20_MANIFEST = {
  schemaVersion: 1,
  protocolStatus: 'proposed',
  units: { length: 'm', time: 's', mass: 'kg', density: 'kg/m3', gravity: 'm/s2' },
  referenceLengthMetres: 1,
  referenceDensityKgPerCubicMetre: 1000,
  referenceGravityMetresPerSecondSquared: 9.81,
  twoDExtrusionDepthMetres: 1,
  basin: { min: [0, 0, 0], max: [1, 1, 0.5], topOpen: true },
  world: { min: [-0.25, -0.2, -0.25], max: [1.25, 1.25, 0.75] },
  particleSpacingMetres: { twoD: [1 / 32, 1 / 64], threeD: [1 / 16, 1 / 32] },
  cases: {
    rest: { seconds: 60, waterHeightMetres: 0.5, dimensions: [2, 3] },
    damBreak: { seconds: 10, columnWidthMetres: 0.25, columnHeightMetres: 0.5 },
    dropletImpact: { seconds: 10, radiusMetres: 0.1, bathHeightMetres: 0.5,
      initialBottomAboveBathMetres: 0.25 },
    sloshing: { depthsMetres: [0.1, 0.25, 0.5], gravityMultipliers: [0.5, 1, 2],
      initialAmplitudeAsDepthFraction: 0.01, theoreticalPeriods: 10 },
    floatingBlock: { seconds: 60, widthMetres: 0.2, heightMetres: 0.2,
      densityRatios: [0.45, 1, 2.8] },
    continuousPouring: { sourceSeconds: 10, restSeconds: 10,
      initialWaterHeightMetres: 0.5, volumeFractionOfInitialPerSecond: 0.01 },
    dyeColumn: { seconds: 60, initiallyDyedWidthFraction: 0.5,
      sourceAfterInitialisation: false },
  },
} as const;

/** Small-amplitude first longitudinal mode in a closed basin, without capillarity. */
export function rf20LinearWavePeriod(depthMetres: number, gravityMetresPerSecondSquared: number): number {
  const length = RF20_MANIFEST.referenceLengthMetres;
  if (!Number.isFinite(depthMetres) || depthMetres <= 0 || depthMetres > RF20_MANIFEST.basin.max[1]
    || !Number.isFinite(gravityMetresPerSecondSquared) || gravityMetresPerSecondSquared <= 0) {
    throw new RangeError('Invalid RF-20 wave depth or gravity');
  }
  const wavenumber = Math.PI / length;
  return 2 * Math.PI / Math.sqrt(gravityMetresPerSecondSquared * wavenumber
    * Math.tanh(wavenumber * depthMetres));
}
