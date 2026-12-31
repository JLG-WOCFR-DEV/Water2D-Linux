import type { Aabb, Vec3, Vec4 } from '../contracts/common';
import type { Camera, SceneDoc3 } from '../contracts/scene';
import type { WaveMakerSpec } from '../liquid/api';

/** Preparatory document contract only. SimBackend v1 still accepts SceneDoc3 exclusively. */
export const SCENE_DOCUMENT_CONTRACT_VERSION = 2 as const;
export const SCENE_DOCUMENT_GPU_SUPPORT = 'not-connected' as const;

export interface SceneWorld {
  /** Simulation domain in SI; includes tank.bounds. Cameras/lights can be outside it. */
  readonly bounds: Aabb;
  /** Intended closed outer boundary; the tank remains separate collision geometry. */
  readonly boundary: 'closed';
  /** Tank lid policy, independent of the world's outer boundary. */
  readonly tankTopBoundary: 'open' | 'closed';
  /** Enable counted particle exits at the open rim; omitted retains the pre-P7 closed solver boundary. */
  readonly overflow?: boolean;
  /** Bocal rond: the water lives in the sphere inscribed in the (cubic) tank bounds, closed; omitted: the box itself.
   * K4: 'cylinder' is a round vessel with a flat floor and an open rim, inscribed in the bounds. */
  readonly tankShape?: 'sphere' | 'cylinder';
  /** Le verre d'eau: from the inside's floor down to the table, the clear foot of a round vessel; omitted: 2.5 walls. */
  readonly footMetres?: number;
  /** Le verre d'eau: what the scene's taps add before they run dry. The cells are then sized for the vessel once filled. */
  readonly pouredLitres?: number;
  /** K7: water that lights up where it moves, as seawater full of plankton does; seen in a dark room only. */
  readonly glow?: 'plankton';
  /** O3: graduations on the front and back panes, shown at load (View menu); omitted: hidden until asked for. */
  readonly levelMarks?: LevelMarks;
  /** Desk: the world's floor is the table and no tank is drawn around the world; the aquarium is made of colliders. */
  readonly surface?: 'desk';
  /** Colliders drawn as glass walls (the desk aquarium) instead of opaque blocks. */
  readonly glassColliderIds?: readonly string[];
  /** K8: the colliders that slide straight up as sluice gates; their own transform is the closed place. */
  readonly valves?: readonly SceneValve[];
  /** La crique: a rock of any shape, cut by the panes where it meets them (liquid/rock.ts). */
  readonly rock?: SceneRock;
  /** Le siphon: air shut in by water is not at the pressure of the sky, so a full pipe can pull (apic/SealedAir.ts). */
  readonly sealedAir?: true;
  /** SI colliders describing exterior floor, rim or platform; geometry lives in colliders. */
  readonly exteriorColliderIds: readonly string[];
}

/** K8: the height of the gap at each of the gate's stops, from shut (0) to wide open; the scene begins at `startStop`. */
export interface SceneValve {
  readonly colliderId: string;
  readonly openingsMetres: readonly number[];
  readonly startStop: number;
}

/** La crique: rounded blocks melted together, pools carved out of them, and the size of the relief on top. Tank frame, SI. */
export interface SceneRock {
  readonly seed: number;
  readonly blendMetres: number;
  readonly roughnessMetres: number;
  /** Tilted about z first (radians, counter-clockwise seen from +z), then turned about the vertical. */
  readonly blocks: readonly {
    readonly centerMetres: Vec3;
    readonly halfExtentMetres: Vec3;
    readonly yawRadians: number;
    readonly tiltRadians: number;
    readonly cornerMetres: number;
  }[];
  readonly pools?: readonly { readonly centerMetres: Vec3; readonly radiusMetres: Vec3 }[];
  /** Le canal d'essai: a smooth painted bar along z instead of stone. */
  readonly painted?: true;
  /** The push of the water on its first block is measured and shown (apic/RockPush.ts). */
  readonly gauge?: true;
}

/** O3: one tick per step from the tank floor, numbered in centimetres every `majorEvery` steps, on up to four scales. */
export interface LevelMarks {
  readonly stepMetres: number;
  readonly majorEvery: number;
  /** Where each scale's ticks stand along the pane (tank frame, x) and on which side its numbers go. */
  readonly scales: readonly { readonly xMetres: number; readonly labelSide: 'left' | 'right' }[];
}

/** Persistent prescribed external force, independent of the gesture or display frame rate. */
export interface GravityField {
  readonly id: string;
  readonly kind: 'attractor' | 'repulsor';
  readonly centerMetres: Vec3;
  readonly rangeMetres: number;
  readonly softeningMetres: number;
  /** Upper bound on acceleration magnitude; force on mass m is m*a in newtons. */
  readonly maxAccelerationMPerSecond2: number;
  readonly profile: 'softened-quadratic-v1';
  readonly contribution: 'external';
  readonly affectOutsideTank: boolean;
  readonly affectFluid: boolean;
  readonly affectBodies: boolean;
  readonly enabled: boolean;
}

/** XY view with no physical camera distance. Its span is independent of display FPS. */
export interface OrthographicCameraV2 {
  readonly id: string;
  readonly projection: 'orthographic-xy';
  readonly centerMetres: Vec3;
  readonly verticalSpanMetres: number;
}

/** Continuum initial condition. Particle resolution belongs to the backend tier. */
export interface InitialFluidRegion {
  readonly id: string;
  readonly bounds: Aabb;
  readonly fluidMaterialId: string;
  readonly velocityMPerSecond: Vec3;
  readonly dyeConcentration: number;
  readonly colorLinear: Vec4;
  /** Sine displacement of the lower horizontal interface with its adjacent region. No change to the free surface. */
  readonly interfacePerturbation?: { readonly amplitudeMetres: number; readonly wavelengthMetres: number };
}

/** Version 4 deliberately cannot be passed to the frozen simulation/tools v1 interfaces. */
export interface SceneDoc4 extends Omit<SceneDoc3, 'version' | 'contractVersion' | 'cameras'> {
  readonly cameras: readonly (Camera | OrthographicCameraV2)[];
  readonly version: 4;
  readonly contractVersion: 2;
  readonly world: SceneWorld;
  readonly gravityFields: readonly GravityField[];
  /** Opt-in liquid/air CSF; absent preserves the established gravity-wave solver bit for bit. */
  readonly surfaceTension?: boolean;
  /** Initial sinusoidal left-wall piston at phase zero. Absent leaves the historical solver path unchanged. */
  readonly waveMaker?: WaveMakerSpec;
  /** Absent in existing v4 files; no initial fluid is implied. */
  readonly initialFluidRegions?: readonly InitialFluidRegion[];
  /** Initial tank-frame motion. Zero relative velocity means initial solid rotation in the inertial frame. */
  readonly tankMotion?: {
    readonly shake: {
      readonly axis: 'x' | 'y';
      readonly amplitudeMetres: number;
      readonly frequencyHz: number;
    } | null;
    readonly rotationRadiansPerSecond: number;
  };
}
