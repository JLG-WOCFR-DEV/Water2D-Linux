import type { SceneDoc4 } from '../../scene-v2/types';
import { cuveScene } from './cuveScene';

/**
 * « Le verre d'eau » (E5, roadmap-environnements-2026-12.md): a straight drinking glass on a thick clear foot, inner radius
 * 32 mm, filled from a small tap on the table behind it. A finger of water lies at the bottom, for the solver has no empty
 * vessel; the tap adds `GLASS_POURED_LITRES` and stops by itself. The workshop opens it four times slower than life
 * (play/openings.ts): the whole pour takes five seconds.
 */
export const GLASS_ID = 'verre-eau';
export const GLASS_RADIUS_METRES = 0.032;
export const GLASS_HEIGHT_METRES = 0.095;
export const GLASS_FOOT_METRES = 0.012;
export const GLASS_FIRST_METRES = 0.01;
export const GLASS_POURED_LITRES = 0.2;
export const GLASS_FLOW_LPS = 0.042;
/** The mouth of the tap, over the rim and a little behind the axis: the jet strikes off centre and sets the water turning. */
const MOUTH = [0.004, 0.128, -0.006] as const;
const R = GLASS_RADIUS_METRES;
const bounds = { min: [-R, 0, -R], max: [R, GLASS_HEIGHT_METRES, R] } as const;
const [water] = cuveScene.initialFluidRegions!;
export const glassScene: SceneDoc4 = {
  ...cuveScene,
  id: GLASS_ID,
  title: 'Le verre d’eau',
  tank: { bounds, wallThicknessMetres: 0.002 },
  world: {
    ...cuveScene.world,
    bounds,
    footMetres: GLASS_FOOT_METRES,
    pouredLitres: GLASS_POURED_LITRES,
  },
  emitters: [
    {
      id: 'robinet',
      bounds: {
        min: [MOUTH[0] - 0.001, MOUTH[1] - 0.001, MOUTH[2] - 0.001],
        max: [MOUTH[0] + 0.001, MOUTH[1] + 0.001, MOUTH[2] + 0.001],
      },
      fluidMaterialId: 'eau',
      massKgPerSecond: 0.9982 * GLASS_FLOW_LPS,
      velocityMPerSecond: [0, -0.7, 0],
      dyeConcentration: 0,
      colorLinear: [0, 0, 0, 0],
      enabled: true,
    },
  ],
  initialFluidRegions: [
    { ...water, id: 'fond', bounds: { min: [-R, 0, -R], max: [R, GLASS_FIRST_METRES, R] } },
  ],
};
