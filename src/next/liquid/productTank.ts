import type { Aabb } from '../contracts/common';
import type { SceneDoc4 } from '../scene-v2/types';

/**
 * Product tank of the APIC backend (plan V2, T1): a tabletop glass aquarium in SI units,
 * centred on the origin in x/z with its floor at y = 0. Earth gravity, fresh water.
 * Content scenes (`content/scenes/*.json`) must use exactly these tank and world bounds.
 */
export const PRODUCT_TANK = Object.freeze({
  bounds: Object.freeze({ min: [-0.3, 0, -0.2] as const, max: [0.3, 0.4, 0.2] as const }) as Aabb,
  wallThicknessMetres: 0.008,
  defaultWaterDepthMetres: 0.18,
  gravityMPerSecond2: [0, -9.81, 0] as const,
});

/** Base scene every T1 content scene derives from: calm water, no bodies. */
export function productBaseScene(): SceneDoc4 {
  const { bounds } = PRODUCT_TANK;
  return {
    schema: 'water2d.scene',
    version: 4,
    contractVersion: 2,
    units: 'si',
    id: 'calme',
    title: 'Le bac au repos',
    dimension: 3,
    seed: 1,
    extrusionDepthMetres: null,
    tank: { bounds, wallThicknessMetres: PRODUCT_TANK.wallThicknessMetres },
    world: { bounds, boundary: 'closed', tankTopBoundary: 'open', exteriorColliderIds: [] },
    gravityMPerSecond2: PRODUCT_TANK.gravityMPerSecond2,
    gravityFields: [],
    colliders: [],
    bodies: [],
    emitters: [],
    drains: [],
    lights: [
      {
        id: 'sun',
        kind: 'directional',
        transform: { position: [0.4, 1.2, 0.6], orientation: [0, 0, 0, 1], scale: [1, 1, 1] },
        colorLinear: [1, 0.98, 0.94],
        illuminanceLux: 1000,
      },
    ],
    cameras: [
      {
        id: 'camera',
        position: [0.55, 0.42, 0.75],
        orientation: [0, 0, 0, 1],
        verticalFovRadians: 0.7853981633974483,
        nearMetres: 0.01,
        farMetres: 20,
      },
    ],
    activeCameraId: 'camera',
    trajectories: [],
    pbrMaterials: [],
    fluidMaterials: [
      {
        id: 'water',
        model: 'liquid',
        densityKgPerM3: 998.2,
        viscosityPaSeconds: 0.001002,
        surfaceTensionNewtonsPerMetre: 0.0728,
        ior: 1.333,
        absorptionPerMetre: [0.34, 0.057, 0.0092],
        dyeDiffusivityM2PerSecond: 0,
      },
    ],
    dyeZones: [],
    parameters: {},
    thumbnail: null,
    waterState: null,
    provenance: { legacyMetresPerWorldUnit: null, sourceVersion: null },
    initialFluidRegions: [
      {
        id: 'water-initial',
        bounds: {
          min: bounds.min,
          max: [bounds.max[0], PRODUCT_TANK.defaultWaterDepthMetres, bounds.max[2]],
        },
        fluidMaterialId: 'water',
        velocityMPerSecond: [0, 0, 0],
        dyeConcentration: 0,
        colorLinear: [0, 0, 0, 0],
      },
    ],
  };
}
