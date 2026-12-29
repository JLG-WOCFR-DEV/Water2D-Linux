import type { WaveMakerSpec } from '../../liquid/api';
import type { SceneDoc4, SceneRock } from '../../scene-v2/types';
import { damBreakScene } from './flowScenes';

// « Le souffleur » (29 December): a blowhole. Waves from the piston run into a cave open to the sea, whose floor of water
// is pushed to the back and up a chimney in the roof. The front pane cuts the cave and the chimney in half, so the water is
// seen on its way. A blowhole is a sea cave with an opening in its roof through which waves send water and air: Woodroffe,
// « Blowhole », Encyclopedia of Modern Coral Reefs, Springer 2011, https://doi.org/10.1007/978-90-481-2639-2_189 . No real
// one is copied, and the air a wave traps and compresses in the cave is not simulated: the water alone makes the jet.
// The rhythm makes it: near 0.88 Hz the tank's own sloshing adds to each wave and the jet leaves the rock by 20 cm and more;
// under 0.3 Hz nothing comes out. Short pushes (the cove's spaced waves) gave weak jets.
export const BLOWHOLE_ID = 'souffleur';
export const BLOWHOLE_DEPTH_METRES = 0.14;
export const BLOWHOLE_WAVES: WaveMakerSpec = { amplitudeMetres: 0.03, frequencyHz: 0.88 };

const block = (
  centerMetres: [number, number, number],
  halfExtentMetres: [number, number, number],
  yawRadians = 0,
  tiltRadians = 0,
  cornerMetres = 0.02,
) => ({ centerMetres, halfExtentMetres, yawRadians, tiltRadians, cornerMetres });

export const BLOWHOLE_ROCK: SceneRock = {
  seed: 5,
  blendMetres: 0.04,
  roughnessMetres: 0.008,
  blocks: [
    block([0.1, -0.06, 0], [0.75, 0.08, 0.6], 0, 0.06), // the sea bed
    block([0.37, 0.05, 0.05], [0.24, 0.15, 0.4], 0, 0.04, 0.03), // the headland, its top falling back to the sea
    block([0.17, 0.17, 0.05], [0.05, 0.05, 0.4], 0.1, 0, 0.03), // its nose, that turns the crest up
    block([0.36, 0.14, -0.24], [0.26, 0.16, 0.1], 0.12, 0.05, 0.04), // the cliff behind
  ],
  // Round at the back: a flatter bowl left a slit there thinner than a solver cell, that no water could fill.
  pools: [
    { centerMetres: [0.1, 0.09, 0.25], radiusMetres: [0.24, 0.075, 0.2] }, // the cave: a bowl that gathers the wave
    { centerMetres: [0.28, 0.085, 0.25], radiusMetres: [0.1, 0.055, 0.09] }, // its throat
    { centerMetres: [0.335, 0.17, 0.25], radiusMetres: [0.048, 0.145, 0.055] }, // the chimney
  ],
};

const tank = { min: [-0.5, 0, -0.25], max: [0.5, 0.48, 0.25] };

export const blowholeScene = {
  ...damBreakScene,
  id: BLOWHOLE_ID,
  title: 'Le souffleur',
  tank: { bounds: tank, wallThicknessMetres: 0.008 },
  world: { ...damBreakScene.world, bounds: tank, tankTopBoundary: 'open', rock: BLOWHOLE_ROCK },
  cameras: [{ ...damBreakScene.cameras[0], position: [-0.4, 0.55, 1.1] }],
  colliders: [],
  waveMaker: BLOWHOLE_WAVES,
  initialFluidRegions: [
    {
      id: 'mer',
      bounds: { min: tank.min, max: [tank.max[0], BLOWHOLE_DEPTH_METRES, tank.max[2]] },
      fluidMaterialId: 'eau',
      velocityMPerSecond: [0, 0, 0],
      dyeConcentration: 0,
      colorLinear: [0, 0, 0, 0],
    },
  ],
} as unknown as SceneDoc4;
