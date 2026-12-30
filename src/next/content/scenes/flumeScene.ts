import type { WaveMakerPulseSpec } from '../../liquid/api';
import type { SceneDoc4, SceneRock } from '../../scene-v2/types';
import { damBreakScene } from './flowScenes';

// « Le canal d'essai » (30 December): one wave of the piston breaks on a bar lying across a narrow canal, and the push of the
// water on the bar is read as it strikes. The subject is the « Impact flume » of three-waterworks
// (https://github.com/voyager-so/three-waterworks); nothing of its code is used. The bar is a rock like the cove's, as round as
// it is thick, so neither the solver nor the picture has a shape to add.
export const FLUME_ID = 'canal-essai';
/** In 11 cm the strong wave broke on its way and its crest was crushed into a few cells. */
export const FLUME_DEPTH_METRES = 0.14;
/** Just over the water at rest: the crest meets it full on. */
export const FLUME_BAR = { x: 0.15, y: 0.2, radiusMetres: 0.05 };
/** Three waves; the piston holds while the wave strikes, then draws back, slowly: in three seconds it sent a wave of its own. */
export const FLUME_PULSES = {
  small: { strokeMetres: 0.16, durationSeconds: 0.5, holdSeconds: 1.5, returnSeconds: 5 },
  medium: { strokeMetres: 0.23, durationSeconds: 0.5, holdSeconds: 1.5, returnSeconds: 5 },
  strong: { strokeMetres: 0.3, durationSeconds: 0.5, holdSeconds: 1.5, returnSeconds: 5 },
} as const satisfies Readonly<Record<string, WaveMakerPulseSpec>>;

/** The far end is a slope the wave dies on, as in a real flume: against a wall it came back for tens of seconds. */
export const FLUME_SLOPE = { toeMetres: 0.3, topMetres: 0.24 };
export const FLUME_END_METRES = 1.1;

const tank = { min: [-0.6, 0, -0.06], max: [FLUME_END_METRES, 0.45, 0.06] };
/** A slab under the line that rises from the toe, on the floor, to the top, against the far pane. */
function slab({ toeMetres, topMetres }: typeof FLUME_SLOPE): SceneRock['blocks'][number] {
  const run = tank.max[0] - toeMetres,
    tilt = Math.atan2(topMetres, run),
    thick = 0.15,
    middle = [toeMetres + run / 2, topMetres / 2];
  return {
    centerMetres: [middle[0] + thick * Math.sin(tilt), middle[1] - thick * Math.cos(tilt), 0],
    halfExtentMetres: [Math.hypot(run, topMetres) / 2 + 0.3, thick, 0.16],
    yawRadians: 0,
    tiltRadians: tilt,
    cornerMetres: 0,
  };
}

export const FLUME_ROCK: SceneRock = {
  seed: 1,
  blendMetres: 0.01,
  roughnessMetres: 0,
  blocks: [
    // Rounded as much as it is thick: a cylinder. Its round ends are beyond the panes.
    {
      centerMetres: [FLUME_BAR.x, FLUME_BAR.y, 0],
      halfExtentMetres: [FLUME_BAR.radiusMetres, FLUME_BAR.radiusMetres, 0.16],
      yawRadians: 0,
      tiltRadians: 0,
      cornerMetres: FLUME_BAR.radiusMetres,
    },
    slab(FLUME_SLOPE),
  ],
  painted: true,
  gauge: true,
};

export const flumeScene = {
  ...damBreakScene,
  id: FLUME_ID,
  title: 'Le canal d’essai',
  tank: { bounds: tank, wallThicknessMetres: 0.008 },
  world: {
    ...damBreakScene.world,
    bounds: tank,
    tankTopBoundary: 'open',
    rock: FLUME_ROCK,
    // Every two centimetres, numbered every ten, near the bar: the height of the splash is read on the glass.
    levelMarks: { stepMetres: 0.02, majorEvery: 5, scales: [{ xMetres: 0.32, labelSide: 'right' }] },
  },
  cameras: [{ ...damBreakScene.cameras[0], position: [0, 0.4, 1.3] }],
  colliders: [],
  initialFluidRegions: [
    {
      id: 'canal',
      bounds: { min: tank.min, max: [tank.max[0], FLUME_DEPTH_METRES, tank.max[2]] },
      fluidMaterialId: 'eau',
      velocityMPerSecond: [0, 0, 0],
      dyeConcentration: 0,
      colorLinear: [0, 0, 0, 0],
    },
  ],
} as unknown as SceneDoc4;
