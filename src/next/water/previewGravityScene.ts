import { refusal, success, type Result, type Vec3 } from '../contracts/common';
import { params } from '../params';
import { parseSceneDoc4, serializeSceneDoc4, validateSceneDoc4, type SceneDoc4 } from '../scene-v2';
import type { StoragePort } from '../workshop/library';
import { WATER_WORLD_RECIPE } from './interaction';
import { packPreviewGravityFields } from './radialGravity';

export const PREVIEW_GRAVITY_SCENE_KEY = 'water2d.next.water.gravity-scene.v4';
const scale = WATER_WORLD_RECIPE.legacyMetresPerWorldUnit;
const metres = (point: Vec3): Vec3 => point.map(value => value * scale) as unknown as Vec3;
const legacyDomain = { world: WATER_WORLD_RECIPE.vessel, tank: WATER_WORLD_RECIPE.vessel };
const bounds = { min: metres(WATER_WORLD_RECIPE.vessel.min), max: metres(WATER_WORLD_RECIPE.vessel.max) };

/** SceneDoc4 envelope for this preview's supported field state. Other scene
 * members describe its initial setup; the GPU preview does not restore them. */
export function freshPreviewGravityScene(): SceneDoc4 {
  return {
    schema: 'water2d.scene', version: 4, contractVersion: 2, units: 'si',
    id: 'next-water-preview', title: 'Eau et gravité', dimension: 3, seed: 1,
    extrusionDepthMetres: null, tank: { bounds, wallThicknessMetres: 0.04 },
    world: { bounds, boundary: 'closed', tankTopBoundary: 'open', exteriorColliderIds: [] },
    gravityMPerSecond2: [0, -14, 0], gravityFields: [], colliders: [], bodies: [],
    emitters: [], drains: [], lights: [{ id: 'sun', kind: 'directional',
      transform: { position: [0, 3, 0], orientation: [0, 0, 0, 1], scale: [1, 1, 1] },
      colorLinear: [1, 1, 1], illuminanceLux: 1000 }],
    cameras: [{ id: 'camera', position: [3, 2, 6], orientation: [0, 0, 0, 1],
      verticalFovRadians: 0.8726646259971648, nearMetres: 0.01, farMetres: 100 }],
    activeCameraId: 'camera', trajectories: [], pbrMaterials: [],
    fluidMaterials: [{ id: 'water', model: 'liquid', densityKgPerM3: 1000,
      viscosityPaSeconds: 0.001, surfaceTensionNewtonsPerMetre: 0.072,
      ior: 1.33, absorptionPerMetre: [0, 0, 0], dyeDiffusivityM2PerSecond: 0 }],
    dyeZones: [], parameters: {}, thumbnail: null, waterState: null,
    provenance: { legacyMetresPerWorldUnit: scale, sourceVersion: null },
  };
}

function supported(scene: SceneDoc4): Result<SceneDoc4> {
  if (scene.dimension !== 3 || scene.provenance.legacyMetresPerWorldUnit !== scale
    || JSON.stringify(scene.tank.bounds) !== JSON.stringify(bounds)
    || JSON.stringify(scene.world.bounds) !== JSON.stringify(bounds)) {
    return refusal('unsupported', 'The saved scene uses a domain or scale this preview cannot restore');
  }
  if (scene.initialFluidRegions?.length) {
    return refusal('unsupported', 'Initial fluid regions are not restored by this preview');
  }
  if (scene.world.exteriorColliderIds.length) {
    return refusal('unsupported', 'Exterior colliders are not simulated by this GPU preview');
  }
  try { packPreviewGravityFields(scene.gravityFields, legacyDomain); }
  catch (error) { return refusal('unsupported', error instanceof Error ? error.message : String(error)); }
  return success(scene);
}

/** A failed read never deletes or rewrites the saved document. */
export function readPreviewGravityScene(storage: Pick<StoragePort, 'getItem'>): Result<SceneDoc4> {
  let packet: string | null;
  try { packet = storage.getItem(PREVIEW_GRAVITY_SCENE_KEY); }
  catch (error) { return refusal('faulted', `Scene storage unavailable: ${String(error)}`); }
  const parsed = packet === null ? validateSceneDoc4(freshPreviewGravityScene(), params) : parseSceneDoc4(packet, params);
  return parsed.ok ? supported(parsed.value) : parsed;
}

/** Validate first, then write once. On quota or unavailable storage, the old
 * packet is left intact by this adapter and the caller can keep editing live. */
export function writePreviewGravityScene(storage: Pick<StoragePort, 'setItem'>, scene: SceneDoc4): Result<SceneDoc4> {
  const accepted = supported(scene);
  if (!accepted.ok) return accepted;
  const encoded = serializeSceneDoc4(scene, params);
  if (!encoded.ok) return encoded;
  try { storage.setItem(PREVIEW_GRAVITY_SCENE_KEY, encoded.value); }
  catch (error) { return refusal('faulted', `Scene storage unavailable: ${String(error)}`); }
  return parseSceneDoc4(encoded.value, params);
}
