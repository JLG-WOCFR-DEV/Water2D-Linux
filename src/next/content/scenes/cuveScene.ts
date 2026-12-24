import type { SceneDoc4 } from '../../scene-v2/types';
import { bocalScene } from './bocalScene';

/**
 * K4, the round open vessel of the « cuve lumineuse » (roadmap-cuve-lumineuse-2026-12.md): inner diameter 18 cm, height
 * 10 cm, 8 cm of water (2.04 L). The solver's domain is the inside of the vessel: a fixed upright cylinder for the wall,
 * the tank's own floor and rim. Development builds only, until K7 makes an experience of it.
 */
export const CUVE_ID = 'cuve-ronde';
export const CUVE_RADIUS_METRES = 0.09;
export const CUVE_HEIGHT_METRES = 0.1;
export const CUVE_WATER_METRES = 0.08;
const R = CUVE_RADIUS_METRES;
const bounds = { min: [-R, 0, -R], max: [R, CUVE_HEIGHT_METRES, R] } as const;
const [water] = bocalScene.initialFluidRegions!;
export const cuveScene: SceneDoc4 = {
  ...bocalScene,
  id: CUVE_ID,
  title: 'Cuve ronde',
  tank: { bounds, wallThicknessMetres: 0.003 },
  world: {
    bounds,
    boundary: 'closed',
    tankTopBoundary: 'open',
    exteriorColliderIds: [],
    tankShape: 'cylinder',
  },
  initialFluidRegions: [
    {
      ...water,
      id: 'cuve',
      bounds: { min: [-R, 0, -R], max: [R, CUVE_WATER_METRES, R] },
    },
  ],
};
