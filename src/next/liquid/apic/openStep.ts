import type { SceneDoc4 } from '../../scene-v2/types';
import type { ApicTier } from './layout';

/**
 * 25 December: at Low and Standard, open water advances 1/60 s at a time in two substeps, as High and Ultra do, instead of
 * 1/120 s: half the work, with cells larger than High's. A particle keeps a share of its own velocity at every substep
 * (FLIP): over half as many of them the tier's 0.7 / 0.5 fed the slosh (1.06 times its height a period later); squared,
 * the loss per second is the same (0.97, where 1/120 s gave 0.91). journal/standard-60-2026-12.md.
 */
const OPEN_STEP = Object.freeze({ quantumSeconds: 1 / 60, flipRatio: 0.49, surfaceFlipRatio: 0.25 });

/**
 * Not where a particle crosses more of a cell or where the step itself is part of what was checked: fixed boxes and round
 * walls (they need the short substeps), jets that recirculate, capillarity, tide and planet fields, a turning tank,
 * several liquids, water filled to the brim.
 */
export function stepsLong(scene: SceneDoc4): boolean {
  return (
    !scene.colliders.length &&
    !scene.world.tankShape &&
    !scene.drains.length &&
    !scene.emitters.length &&
    !scene.surfaceTension &&
    !scene.gravityFields?.length &&
    !(scene.tankMotion?.rotationRadiansPerSecond ?? 0) &&
    !scene.world.overflow &&
    scene.fluidMaterials.length === 1
  );
}

/** The tier as this scene runs it; a tier that names its own quantum (High, Ultra) keeps it. */
export function tierForScene(tier: ApicTier, scene: SceneDoc4): ApicTier {
  return tier.quantumSeconds === undefined && stepsLong(scene) ? { ...tier, ...OPEN_STEP } : tier;
}
