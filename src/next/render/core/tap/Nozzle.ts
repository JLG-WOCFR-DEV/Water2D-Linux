/**
 * P10 jet nozzle, metres: a chrome tube leaving the wall on a round flange. Traced in the composite with the objects
 * (it sits inside the glass, where the tap's rasterised layer, shown only in front of the first surface, cannot reach),
 * and shaded as chrome like the tap.
 */
export const NOZZLE_GEOMETRY = Object.freeze({
  lengthMetres: 0.035,
  radiusMetres: 0.006,
  flangeRadiusMetres: 0.011,
  flangeMetres: 0.004,
});
/** The open mouth against the tube (04-bodies.wgsl `NOZZLE_BORE`): the jet fills it at most. */
export const NOZZLE_BORE = 0.8;
export interface NozzleView {
  /** Where the nozzle meets the wall, tank frame. */
  readonly baseMetres: readonly [number, number, number];
  /** Unit vector of the tube and the jet. */
  readonly direction: readonly [number, number, number];
  /** Inward unit normal of its wall. */
  readonly wallNormal: readonly [number, number, number];
  /** Tube length from the wall to its tip, where the jet leaves (NOZZLE_GEOMETRY.lengthMetres when omitted). */
  readonly lengthMetres?: number;
  /** Tube radius, for a jet wider than the usual tube (NOZZLE_GEOMETRY.radiusMetres when omitted). */
  readonly radiusMetres?: number;
  /** Size of the flange against NOZZLE_GEOMETRY's (1 when omitted, 0: none). */
  readonly flange?: number;
}
