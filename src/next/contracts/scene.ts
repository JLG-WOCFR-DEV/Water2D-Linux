import type { ParamValues } from '../params/types';
import type { Aabb, Dimension, JsonValue, Quat, Vec3, Vec4 } from './common';

/** SI, right-handed/Y-up; 2D is XY at z=0. Camera and directional/spot light forward is local -Z. */
export interface Transform {
  readonly position: Vec3;
  readonly orientation: Quat;
  readonly scale: Vec3;
}
export type Shape =
  | { readonly kind: 'sphere'; readonly radiusMetres: number }
  | { readonly kind: 'box'; readonly halfExtentMetres: Vec3 }
  | { readonly kind: 'asset'; readonly assetId: string; readonly colliderAssetId: string };
export interface PbrMaterial {
  readonly id: string;
  readonly baseColorLinear: Vec4;
  readonly roughness: number;
  readonly metalness: number;
  readonly ior: number;
  readonly transmission: number;
}
export interface FluidMaterial {
  readonly id: string;
  readonly model: 'liquid' | 'viscous' | 'granular';
  readonly densityKgPerM3: number;
  readonly viscosityPaSeconds: number;
  readonly surfaceTensionNewtonsPerMetre: number;
  readonly ior: number;
  readonly absorptionPerMetre: Vec3;
  readonly dyeDiffusivityM2PerSecond: number;
}
export interface Collider {
  readonly id: string;
  readonly shape: Shape;
  readonly transform: Transform;
  readonly friction: number;
}
export interface Body extends Collider {
  readonly massKg: number;
  readonly pbrMaterialId: string;
  readonly velocityMPerSecond: Vec3;
  readonly angularVelocityRadPerSecond: Vec3;
}
export interface Emitter {
  readonly id: string;
  readonly bounds: Aabb;
  readonly fluidMaterialId: string;
  readonly massKgPerSecond: number;
  readonly velocityMPerSecond: Vec3;
  readonly dyeConcentration: number;
  readonly colorLinear: Vec4;
  readonly enabled: boolean;
}
export interface Drain {
  readonly id: string;
  readonly bounds: Aabb;
  readonly enabled: boolean;
}
interface LightBase {
  readonly id: string;
  readonly transform: Transform;
  readonly colorLinear: Vec3;
}
export type Light = LightBase &
  (
    | { readonly kind: 'directional'; readonly illuminanceLux: number }
    | { readonly kind: 'point'; readonly intensityCandela: number }
    | {
        readonly kind: 'spot';
        readonly intensityCandela: number;
        readonly innerConeRadians: number;
        readonly outerConeRadians: number;
      }
  );
export interface Camera {
  readonly id: string;
  readonly position: Vec3;
  readonly orientation: Quat;
  readonly verticalFovRadians: number;
  readonly nearMetres: number;
  readonly farMetres: number;
}
export interface Trajectory {
  readonly targetId: string;
  readonly keys: readonly { readonly seconds: number; readonly transform: Transform }[];
}
export interface DyeZone {
  readonly id: string;
  readonly bounds: Aabb;
  readonly concentration: number;
  readonly colorLinear: Vec4;
}
export interface WaterStateAttachment {
  readonly format: 'quantized-f16-v1';
  readonly byteLength: number;
  readonly sha256: string;
  readonly reference: string;
  readonly backendKind: 'mpm' | 'pbf';
  readonly approximate: true;
}
export interface SceneDoc3 {
  readonly schema: 'water2d.scene';
  readonly version: 3;
  readonly contractVersion: 1;
  readonly units: 'si';
  readonly id: string;
  readonly title: string;
  readonly dimension: Dimension;
  readonly seed: number;
  readonly extrusionDepthMetres: number | null; // positive in 2D: area * depth = volume; null in 3D
  readonly tank: { readonly bounds: Aabb; readonly wallThicknessMetres: number };
  readonly gravityMPerSecond2: Vec3;
  readonly colliders: readonly Collider[];
  readonly bodies: readonly Body[];
  readonly emitters: readonly Emitter[];
  readonly drains: readonly Drain[];
  readonly lights: readonly Light[];
  readonly cameras: readonly Camera[];
  readonly activeCameraId: string;
  readonly trajectories: readonly Trajectory[];
  readonly pbrMaterials: readonly PbrMaterial[];
  readonly fluidMaterials: readonly FluidMaterial[];
  readonly dyeZones: readonly DyeZone[];
  readonly parameters: ParamValues; // ParamDef IDs; legacy-control values require an explicit adapter
  readonly thumbnail: string | null;
  readonly waterState: WaterStateAttachment | null;
  readonly provenance: {
    readonly legacyMetresPerWorldUnit: number | null;
    readonly sourceVersion: number | null;
  };
}
/** A complete solver snapshot is separate from the approximate scene attachment above. */
export interface BodyState {
  readonly id: string;
  readonly transform: Transform;
  readonly velocityMPerSecond: Vec3;
  readonly angularVelocityRadPerSecond: Vec3;
}
export interface EmitterState {
  readonly id: string;
  readonly unspentMassKg: number;
  readonly randomState: readonly number[];
}
export interface BackendState {
  readonly schema: string;
  readonly version: number;
  readonly values: Readonly<Record<string, JsonValue>>;
}
