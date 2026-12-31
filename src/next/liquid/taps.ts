import type { Aabb, Vec3 } from '../contracts/common';
import type { SceneDoc4 } from '../scene-v2/types';
import {
  TAP_STREAM_RADIUS_METRES,
  tapMouth,
  tapShapes,
  type TapShape,
  type TapStand,
} from '../render/core/tap/Tap';
import { isVerticalPour } from './apic/materials';
import type { JetDescriptor } from './api';
import { footMetres } from './roundTank';
import { shownBoxes } from './shownGlass';

/**
 * Which taps are drawn, and where: one over every stream that falls straight down, its mouth where the solver lets the
 * water out. The scene's own streams keep theirs once closed; the visitor's follows its stream, a rewound one included.
 */
type TapScene = Pick<SceneDoc4, 'tank' | 'world' | 'colliders' | 'emitters' | 'fluidMaterials'>;
interface Mouth {
  readonly positionMetres: Vec3;
  readonly streamRadiusMetres: number;
}
const MAX_TAPS = 4; // LIQUID_LIMITS.pour.maxEmitters
const SAME_MOUTH_METRES = 0.002;

/** The glass the taps stand on: the tank (its movable sides where they are), or the aquarium on the desk. */
export function tapStand(scene: TapScene, tank: Aabb = scene.tank.bounds): TapStand {
  const panes = shownBoxes(scene).boxes.filter((box) => box.glass);
  if (panes.length === 0)
    return {
      bounds: tank,
      glassMetres: scene.tank.wallThicknessMetres,
      ceilingMetres: tank.max[1],
      ...(scene.world.tankShape === 'cylinder' ? { tableMetres: tank.min[1] - footMetres(scene) } : {}),
    };
  const min = [...tank.min] as [number, number, number],
    max = [...tank.max] as [number, number, number];
  let glassMetres = 0;
  for (const { centreMetres: c, halfExtentMetres: h } of panes) {
    const across = h[0] < h[2] ? 0 : 2; // a pane is thin along the axis it closes
    glassMetres = 2 * h[across];
    if (c[across] < 0) min[across] = Math.max(min[across], c[across] + h[across]);
    else max[across] = Math.min(max[across], c[across] - h[across]);
    max[1] = Math.min(max[1], c[1] + h[1]);
  }
  return { bounds: { min, max }, glassMetres, ceilingMetres: tank.max[1] };
}
/** The scene's streams that fall straight down, flowing or not. */
export function authoredMouths(scene: TapScene): Mouth[] {
  return scene.emitters
    .filter((e) => e.enabled && e.massKgPerSecond > 0 && e.velocityMPerSecond[1] < 0)
    .filter((e) => isVerticalPour(e.velocityMPerSecond))
    .map((e) => {
      const density = scene.fluidMaterials.find((m) => m.id === e.fluidMaterialId)?.densityKgPerM3 ?? 1000;
      return {
        positionMetres: e.bounds.min.map((v, a) => (v + e.bounds.max[a]) / 2) as unknown as Vec3,
        streamRadiusMetres: Math.sqrt(
          e.massKgPerSecond / density / (Math.PI * Math.hypot(...e.velocityMPerSecond)),
        ),
      };
    });
}
export function visitorMouth(scene: TapScene, tank: Aabb, fraction: number, levelMetres: number): Vec3 {
  return tapMouth(tapStand(scene, tank), fraction, levelMetres) as unknown as Vec3;
}
export function drawnTaps(
  scene: TapScene,
  tank: Aabb,
  jets: readonly JetDescriptor[],
  /** Where the visitor's tap waits, null without one. */
  waiting: Vec3 | null,
): TapShape[] {
  const mouths = authoredMouths(scene),
    known = (p: Vec3) =>
      mouths.some((m) => Math.hypot(...m.positionMetres.map((v, a) => v - p[a])) < SAME_MOUTH_METRES);
  let pouring = false;
  for (const jet of jets) {
    if (!jet.active || !isVerticalPour(jet.velocityMPerSecond) || known(jet.positionMetres)) continue;
    pouring = true;
    mouths.push({ positionMetres: jet.positionMetres, streamRadiusMetres: TAP_STREAM_RADIUS_METRES });
  }
  if (waiting && !pouring && !known(waiting))
    mouths.push({ positionMetres: waiting, streamRadiusMetres: TAP_STREAM_RADIUS_METRES });
  return mouths.length === 0
    ? []
    : tapShapes(tapStand(scene, tank), mouths.slice(0, MAX_TAPS) as Parameters<typeof tapShapes>[1]);
}
