import type { LightSpec, ObstacleMaterialId, RainMode } from '../liquid/api';
import type { GestureTape } from '../liquid/apic/gestureLoop';
import type { SceneDoc4 } from '../scene-v2/types';
import type { LiquidRuntime } from '../liquid/runtime';
import { isDefaultStyle, type WaterStyle } from '../liquid/waterStyle';
import type { ForcesState, JetRate, Nozzle } from './forces';
import type { SharedObject } from './share';
import type { AtmosphereId } from './atmosphere';

/**
 * U4: what the visitor added to an experience, put back when it starts again (« Recommencer », another quality). The
 * experience itself starts as authored, its own objects at their first place; on top of it come the visitor's objects
 * where they are, the changes made to the experience's own ones, the light and the forces. It lives as long as the
 * workshop is on the page: an experience opened again is the authored one (the user's decision of 25 December).
 */
export type BodyPlacement = ReturnType<LiquidRuntime['bodyPlacements']>[number];

/** The forces that differ from those the experience starts with; a part left out has not been touched. */
export interface ForcesChange {
  readonly gravity?: ForcesState['gravity'];
  readonly waves?: ForcesState['waves'];
  readonly jets?: {
    /** The experience's own nozzles still as authored, by place in its list: they are never stopped. */
    readonly authored: readonly number[];
    readonly added: readonly { readonly nozzle: Nozzle; readonly rate: JetRate }[];
  };
  readonly attractor?: ForcesState['attractor'];
}
export interface BodyEdit {
  readonly id: string;
  readonly densityKgPerM3: number;
  /** Only when it changed. */
  readonly materialId?: string;
}
export interface Composition {
  readonly light: LightSpec | null;
  readonly forces: ForcesChange;
  /** The open rim, when the visitor switched it. */
  readonly overflowOpen: boolean | null;
  /** Lot 7: the gesture being repeated. */
  readonly repeat: GestureTape | null;
  /** K8: the stops the sluice gates were sent to, when the visitor moved one. */
  readonly valves: readonly number[] | null;
  readonly obstacleMaterial?: ObstacleMaterialId | null;
  readonly rain?: RainMode | null;
  /** Look of the water, when any of it was changed, and the sun left to walk by itself. */
  readonly waterStyle?: WaterStyle | null;
  readonly dayCycle?: boolean;
  /** Lot 5: whose sounds are heard round the tank; its light and its rain are kept with the others. */
  readonly atmosphere?: AtmosphereId | null;
  readonly objects: readonly SharedObject[];
  readonly edits: readonly BodyEdit[];
  readonly removed: readonly string[];
}

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-3 * Math.max(Math.abs(a), Math.abs(b));

/** The solver's objects at the start of a scene: its spheres in order, one slot each. */
export function sceneBodies(
  scene: Pick<SceneDoc4, 'bodies'>,
): Pick<BodyPlacement, 'id' | 'sizeMetres' | 'densityKgPerM3' | 'materialId'>[] {
  return scene.bodies
    .flatMap((body) =>
      body.shape.kind === 'sphere'
        ? [{ radius: body.shape.radiusMetres, massKg: body.massKg, materialId: body.pbrMaterialId }]
        : [],
    )
    .map(({ radius, massKg, materialId }, slot) => ({
      id: `body-${slot}`,
      sizeMetres: radius,
      densityKgPerM3: massKg / ((4 / 3) * Math.PI * radius ** 3),
      ...(materialId ? { materialId } : {}),
    }));
}

/**
 * The visitor's objects told from the experience's own. A slot freed by a removal is used again by the next object, so
 * the number alone does not name one: the size does, which nothing changes. (An object put back exactly like the one
 * taken away counts as that one.)
 */
export function bodyChanges(
  authored: ReturnType<typeof sceneBodies>,
  current: readonly BodyPlacement[],
): Pick<Composition, 'objects' | 'edits' | 'removed'> {
  const own = new Map(authored.map((body) => [body.id, body])),
    objects: SharedObject[] = [],
    edits: BodyEdit[] = [],
    found = new Set<string>();
  for (const body of current) {
    const first = own.get(body.id);
    if (!first || !near(first.sizeMetres, body.sizeMetres)) {
      objects.push({
        kind: body.kind,
        position: body.centerMetres,
        sizeMetres: body.sizeMetres,
        densityKgPerM3: body.densityKgPerM3,
        ...(body.materialId ? { materialId: body.materialId } : {}),
      });
      continue;
    }
    found.add(body.id);
    const material = body.materialId !== first.materialId && body.materialId;
    if (material || !near(first.densityKgPerM3, body.densityKgPerM3))
      edits.push({
        id: body.id,
        densityKgPerM3: body.densityKgPerM3,
        ...(material ? { materialId: material } : {}),
      });
  }
  return { objects, edits, removed: authored.map((body) => body.id).filter((id) => !found.has(id)) };
}

/** Each part of the state that is no longer the starting one: the interface replaces what it changes, never edits it. */
export function forcesChange(start: ForcesState, state: ForcesState): ForcesChange {
  const authored = start.jets.flatMap((jet, index) => (state.jets.includes(jet) ? [index] : []));
  return {
    ...(state.gravity !== start.gravity ? { gravity: state.gravity } : {}),
    ...(state.waves !== start.waves ? { waves: state.waves } : {}),
    ...(state.jets.length !== start.jets.length || authored.length !== start.jets.length
      ? {
          jets: {
            authored,
            added: state.jets
              .filter((jet) => !start.jets.includes(jet))
              .map(({ nozzle, rate }) => ({ nozzle, rate })),
          },
        }
      : {}),
    ...(state.attractor !== start.attractor ? { attractor: state.attractor } : {}),
  };
}

/** The light, unless it is the one the experience opens with. */
export const lightChange = (start: LightSpec, light: LightSpec): LightSpec | null =>
  JSON.stringify(light) === JSON.stringify(start) ? null : light;

export const isUntouched = (composition: Composition): boolean =>
  !composition.light &&
  Object.keys(composition.forces).length === 0 &&
  composition.overflowOpen === null &&
  !composition.repeat &&
  composition.valves === null &&
  !composition.obstacleMaterial &&
  !composition.rain &&
  (!composition.waterStyle || isDefaultStyle(composition.waterStyle)) &&
  !composition.dayCycle &&
  !composition.atmosphere &&
  !composition.objects.length &&
  !composition.edits.length &&
  !composition.removed.length;
