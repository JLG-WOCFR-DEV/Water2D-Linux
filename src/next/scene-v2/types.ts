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
  /** Bocal rond: the water lives in the sphere inscribed in the (cubic) tank bounds, closed; omitted: the box itself. */
  readonly tankShape?: 'sphere';
  /** O3: graduations on the front and back panes, shown at load (View menu); omitted: hidden until asked for. */
  readonly levelMarks?: LevelMarks;
  /** Desk: the world's floor is the table and no tank is drawn around the world; the aquarium is made of colliders. */
  readonly surface?: 'desk';
  /** Colliders drawn as glass walls (the desk aquarium) instead of opaque blocks. */
  readonly glassColliderIds?: readonly string[];
  /** SI colliders describing exterior floor, rim or platform; geometry lives in colliders. */
  readonly exteriorColliderIds: readonly string[];
  /** R19: chrome tubes drawn where the scene's emitters pour (presentation only, the physics is in `emitters`); four
   * at most, with the Forces menu's nozzles after them. */
  readonly pipes?: readonly ScenePipe[];
}

/** R19: a capped chrome tube leaving a wall on a round flange, tank frame (as a Forces nozzle, `NozzleView`). */
export interface ScenePipe {
  /** The emitter it pours. The solver spreads a time step's water ahead of the nozzle, then moves it over that step: the
   * water shows one step of flight past the emitter's position, and the tube is drawn that far along with it. */
  readonly emitterId: string;
  /** Where the tube meets the wall, for water appearing at the emitter's position. */
  readonly baseMetres: Vec3;
  /** Unit vector of the tube. */
  readonly direction: Vec3;
  /** Inward unit normal of its wall. */
  readonly wallNormal: Vec3;
  readonly lengthMetres: number;
  readonly radiusMetres: number;
  /** Size of the flange against a Forces nozzle's (1); 0: none. */
  readonly flange: number;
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
