import type { SceneDoc4 } from '../scene-v2/types';
import { EVERYTHING, ORDINARY, usesMask } from '../render/core/finalPicture';
import type { LightSpec } from './api';
import { isVerticalPour, materialCode } from './apic/materials';

type OpeningScene = Pick<
  SceneDoc4,
  | 'bodies'
  | 'colliders'
  | 'dyeZones'
  | 'emitters'
  | 'fluidMaterials'
  | 'initialFluidRegions'
  | 'waveMaker'
  | 'world'
>;
/** What the caller adds to the scene as soon as its water is ready. */
export interface OpeningAdditions {
  readonly light?: LightSpec;
  readonly bodies?: boolean;
  readonly jets?: boolean;
  readonly waves?: boolean;
  /** Too much to say: the picture is compiled whole. */
  readonly anything?: boolean;
}

/** Honey or oil from the start: each particle then carries its own liquid, drawn by a second program (compositeOil). */
export const opensWithOil = ({ emitters, fluidMaterials, initialFluidRegions }: OpeningScene): boolean =>
  [
    fluidMaterials[0]?.id ?? 'eau',
    ...(initialFluidRegions ?? []).map((region) => region.fluidMaterialId),
    ...emitters.filter((emitter) => emitter.enabled).map((emitter) => emitter.fluidMaterialId),
  ].some((id) => materialCode(id) >= 3);

const lit = (light: LightSpec | undefined): boolean =>
  !!light && (!!light.waterLights?.length || light.spot !== null || !!light.laser || (light.milk ?? 0) > 0);

/**
 * What the first pictures of a scene use (render/core/finalPicture.ts), known before the solver exists so that their
 * program is asked for with the others. Foreseeing too little costs a wait, too much a longer compilation: never an image.
 */
export function openingUses(scene: OpeningScene, light: LightSpec, more: OpeningAdditions = {}): number {
  const laser = light.laser || more.light?.laser;
  if (more.anything) return laser ? EVERYTHING : ORDINARY;
  const [first] = scene.fluidMaterials;
  return usesMask({
    bodies: more.bodies || scene.bodies.length,
    boxes: more.waves || scene.waveMaker || scene.colliders.some(({ shape }) => shape.kind === 'box'),
    lights: scene.world.glow || lit(light) || lit(more.light),
    jets:
      more.jets ||
      scene.emitters.some((emitter) => emitter.enabled && !isVerticalPour(emitter.velocityMPerSecond)),
    liquids:
      opensWithOil(scene) ||
      scene.dyeZones.length ||
      scene.initialFluidRegions?.some(
        (region) => region.dyeConcentration > 0 || region.fluidMaterialId !== first?.id,
      ),
    open: scene.world.surface === 'desk',
    laser,
  });
}
