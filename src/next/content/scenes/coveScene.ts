import type { WaveMakerSpec } from '../../liquid/api';
import type { SceneDoc4, SceneRock } from '../../scene-v2/types';
import { damBreakScene } from './flowScenes';

// « La crique » (27 December): waves from the piston on the left run into a basalt inlet, climb its narrow gully, fall back
// white, and top up a pool in the rock on the right. After Intertidal (jeantimex, MIT,
// https://github.com/jeantimex/Intertidal, consulted 2026-12-27) for the subject; its rock, its waves and its solver are
// not used. Everything here is authored, not surveyed: 1 m × 0.66 m, 13 cm of water, a wave every 1.25 s.
// Long waves in shallow water travel at √(g h), 1.1 m/s here: OpenStax / Rice University, University Physics Vol. 1, 2016,
// §16.2 gives wave speed, https://openstax.org/books/university-physics-volume-1/pages/16-2-mathematics-of-waves .
export const COVE_ID = 'crique';
export const COVE_DEPTH_METRES = 0.13;

/**
 * « Hautes, espacées » in the Forces menu (29 December): the piston's whole stroke pushed in 0.4 s, then a slow way back.
 * Each wave leaves twice the water on the rock that the steady ones do, and tops up the pool. Tried around it: a push of
 * 0.3 s whitens the water at the plate itself, and a wave every 2.2 s meets the backwash and brings half as much.
 */
export const COVE_SPACED_WAVES: WaveMakerSpec = { amplitudeMetres: 0.03, frequencyHz: 0.5, pushSeconds: 0.4 };

const block = (
  centerMetres: [number, number, number],
  halfExtentMetres: [number, number, number],
  yawRadians = 0,
  tiltRadians = 0,
  cornerMetres = 0.02,
) => ({ centerMetres, halfExtentMetres, yawRadians, tiltRadians, cornerMetres });

export const COVE_ROCK: SceneRock = {
  seed: 11,
  blendMetres: 0.05,
  roughnessMetres: 0.016,
  blocks: [
    block([0.14, -0.045, 0], [0.72, 0.08, 0.6], 0, 0.17), // the sea bed, rising to the shore
    block([-0.02, 0.08, -0.37], [0.34, 0.2, 0.13], 0.1, 0.1, 0.04), // the cliff at the back
    block([0.37, 0.08, -0.2], [0.17, 0.2, 0.13], -0.35, -0.06, 0.04), // the headland, back side of the gully
    block([0.42, 0.02, 0.22], [0.17, 0.15, 0.13], 0.32, 0.1, 0.035), // its front side, lower, with the pool
    block([0.46, 0.03, 0.02], [0.14, 0.07, 0.1], 0, 0.42, 0.02), // the gully's floor, climbing
    block([-0.06, 0.02, 0.05], [0.05, 0.13, 0.042], 0.6, 0.16, 0.02), // a stack off the shore
    block([0.02, 0.01, 0.11], [0.06, 0.07, 0.04], -0.4, -0.25, 0.02), // broken off its foot
    block([0.15, 0.02, 0.3], [0.06, 0.07, 0.08], 0.2, 0.3, 0.02), // through the front pane: no slot left behind it
    block([0.2, 0.0, -0.26], [0.08, 0.09, 0.09], 0, 0, 0.03), // fills the deep slot between the two cliffs
    block([0.14, 0.03, -0.14], [0.055, 0.09, 0.05], 0.3, -0.3, 0.02),
  ],
  pools: [{ centerMetres: [0.41, 0.175, 0.2], radiusMetres: [0.08, 0.045, 0.065] }],
};

const tank = { min: [-0.5, 0, -0.33], max: [0.5, 0.38, 0.33] };

export const coveScene = {
  ...damBreakScene,
  id: COVE_ID,
  title: 'La crique',
  tank: { bounds: tank, wallThicknessMetres: 0.008 },
  world: { ...damBreakScene.world, bounds: tank, tankTopBoundary: 'open', rock: COVE_ROCK },
  cameras: [{ ...damBreakScene.cameras[0], position: [-0.62, 0.66, 1.0] }],
  colliders: [],
  waveMaker: { amplitudeMetres: 0.026, frequencyHz: 0.8 },
  initialFluidRegions: [
    {
      id: 'mer',
      bounds: { min: tank.min, max: [tank.max[0], COVE_DEPTH_METRES, tank.max[2]] },
      fluidMaterialId: 'eau',
      velocityMPerSecond: [0, 0, 0],
      dyeConcentration: 0,
      colorLinear: [0, 0, 0, 0],
    },
  ],
} as unknown as SceneDoc4;
