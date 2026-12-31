import shader from './apic3d.wgsl?raw';
import particleShader from './particleLayout.wgsl?raw';
import { spillModeOf } from '../spill/mode';
import { deviceThrough, StepQueue, type StepPiece } from './stepQueue';
import { NarrowBand, NARROW_BAND_FLAG } from './NarrowBand';
import {
  packParticles,
  unpackParticles,
  PARTICLE_STRIDE_BYTES,
  SNAPSHOT_PARTICLE_STRIDE_BYTES,
} from './particleLayout';
import type { DeskWaterView } from '../../render/core/deskWater';
import type { SpillObserver, SpillReading, SpillTransfer, SpillTransferReading } from './spillObserver';
import shapeContactsShader from './shapeContacts.wgsl?raw';
import fixedObstaclesShader from './fixedObstacles.wgsl?raw';
import {
  fixedGeometry,
  glassBoxMask,
  LIVELY_METRES_PER_SECOND,
  ROUND_DAMPING_PER_SECOND,
  SLOW_VISCOSITY_M2_PER_SECOND,
  fixedDistance,
  fixedFractions,
  fixedFluidVolume,
  encodeFixedBoxes,
  FIXED_BOX_BYTES,
  FIXED_BOX_HEADER_BYTES,
  FIXED_BOX_STRIDE_BYTES,
  type FixedBox,
} from './fixedObstacles';
import type { RockField } from './rockField';
import multigridShader from './pressureMg.wgsl?raw';
import { refusal, success, type Aabb, type Result, type Vec3 } from '../../contracts/common';
import type { GravityField, SceneDoc4 } from '../../scene-v2/types';
import { encodeGravityFields, fieldCenterUpdate, GRAVITY_FIELDS_BYTES } from './gravityFields';
import {
  BrushClock,
  BRUSH_BYTES,
  checkBrush,
  encodeBrush,
  type BrushSpec,
  type BrushState,
} from './brush';
import {
  clampStop,
  FIXED_CUTS_OFFSET,
  ValveClock,
  regionsMeet,
  valveStops,
  type ValveState,
  type ValveStops,
} from './valve';
import { checkTape, GestureLoop, type GestureLoopState, type GestureTape } from './gestureLoop';
import { encodeWaveMaker, WaveMakerClock, WAVE_MAKER_BYTES, type WaveMakerState } from './waveMaker';
import { encodeTankMotion, TankMotionClock, TANK_MOTION_BYTES, type TankMotionState } from './tankMotion';
import {
  checkDye,
  type DyeRequest,
  type JetDescriptor,
  type PourRequest,
  type ShakeSpec,
  type TankMotion,
  type WaveMakerSpec,
  type WaveMakerPulseSpec,
} from '../api';
import { isVerticalPour, jetDescriptor } from './materials';
import { MAX_DRAINS, MaterialSystem } from './MaterialSystem';
import { GpuObjectives } from '../objectives/GpuObjectives';
import { checkObjective, type ObjectiveSpec, type ObjectiveReading } from '../objectives/model';
import { materialCode } from './materials';
import {
  checkpointAdmissible,
  checkpointBefore,
  checkpointBeforeCursor,
  compareCursors,
  REWIND_JOURNAL_BUDGET,
  rewindPlan,
  REWIND_SECONDS,
  TickJournal,
  type TimelineCursor,
} from './rewind';
import { capillarySubsteps } from './surfaceTension';
import { SurfaceTension } from './CapillaryForce';
import { gaugedCells, pushRegion, RockPush, type RockPushRegion } from './RockPush';
import { SealedAir } from './SealedAir';
import { VorticityConfinement } from './VorticityConfinement';
import { TileCompaction, type TileStats } from './TileCompaction';
import { GLOW_RANGES, GLOW_RISE_SECONDS, GlowField, type GlowFieldSpec, type GlowView } from './GlowField';
import { MatterTransport, type DyeVolumeView } from './MatterTransport';
import { diffusionCoefficients, matterConfig, seedMatter } from './matter';
import { shapeTractionQuadrature } from './shapeQuadrature';
import {
  clampBoxFractions,
  fitBoxToWater,
  DEFAULT_BOX_FRACTIONS,
  stepResizableBox,
  type BoxFractions,
  type BoxStepOutput,
} from './resizableBox';
import { calmFactors, LIVE, type CalmFactors } from './calm';
import { patchTuning, tuningFromTier, type SolverTuning, type SolverTuningPatch } from './tuning';
import {
  DEFAULT_TIER,
  PARTICLES_PER_CELL,
  apicLayout,
  multigridLevels,
  seedParticles,
  toCells,
  type ApicLayout,
  type ApicTier,
} from './layout';
import type { SurfaceHeightView } from '../../render/core/surfaceMetrics';
import {
  GRAVITY_ENTRIES,
  MATTER_ENTRIES,
  SHAPE_ENTRIES,
  UNIT_MG_ENTRIES,
  WAVE_ENTRIES,
  compileOrder,
  materialVariants,
  openingPipelines,
  readsUnitFractions,
  variantSuffix,
  type SolverShape,
  type VariantState,
} from './pipelineVariants';
import { PressureExport } from './pressureExport';
import { WaterCounter } from './WaterCounter';
import { invert3, visualForMaterial, type BakedBodies } from '../../render/core/bodies/visuals';
export type { SurfaceHeightView } from '../../render/core/surfaceMetrics';
export type { DyeVolumeView } from './MatterTransport';

/**
 * APIC + MAC projection core (V2-10a). Owns its GPU buffers and encodes fixed quanta into a caller's
 * encoder. No leases or revisions here: the SimBackendV2 adapter (V2-10b) wraps this core.
 * Physics never depends on display rate: one call to `encodeQuantum` advances exactly QUANTUM seconds.
 */
export const QUANTUM_SECONDS = 1 / 120;
export { PARTICLE_STRIDE_BYTES } from './particleLayout';
const PARAM_BYTES = 10 * 16;
/** O3: quanta whose calm factors one batch can upload (calm.ts); the emission batch has the same bound. */
const MAX_CALM_QUANTA = 8192;
const CALM_OFFSET_BYTES = 9 * 16;
/** The box's walls in Params (lo, hi, wallVel), one record per quantum: a replay moves them as the first run did. */
const BOX_BYTES = 3 * 16;
const MAX_MOTION_SUBSTEPS = 16384;
/** Kernels compiled at once behind the first images (compileRest). */
const REST_BATCH = 4;
const POSE_BYTES = 128;
/**
 * Centre of mass relative to each shape's centroid (radius units, product axes): a bath duck is ballasted low so that
 * it floats upright, as the toy is; the cube and the pebble are uniform. Shape 0 is the sphere.
 */
export const SHAPE_MASS_OFFSET: readonly (readonly [number, number, number])[] = [
  [0, 0, 0],
  [0, -0.3, 0],
  [0, 0, 0],
  [0, 0, 0],
  [0, 0, 0],
  [0, 0, 0],
  [0, -0.4, 0],
  [0, 0, 0],
]; // sphere, duck, cube, pebble, cylinder (M4), prism, buoy, paddlewheel
/** Surface samples per shape in the solver (bodies.sdf ships the same count); shape 0 is the analytic sphere. */
const SHAPE_SAMPLES = 256;
const MAX_IMPULSES = 16;
const GESTURE_BYTES = MAX_IMPULSES * 32 + BRUSH_BYTES;
const FIXED_POINT_SCALE = 2 ** 16;
/** Jacobi eikonal passes after the interface initialisation: the signed distance is exact-ish over about 4 cells. */
const REDISTANCE_PASSES = 4;
/** S4: the density projection is a correction renewed every quantum; two preconditioned CG iterations suffice. */
const DENSITY_PCG_ITERATIONS = 2;
const SOR_OMEGA = 1.6;
/** Cells per block edge of the P1 particle sort; must match BLOCK in apic3d.wgsl. */
const SORT_BLOCK = 4;
const MG_LEVEL_BYTES = 64;
/** Default size limit of the levels run in the fused single-workgroup tail of the V-cycle (S1). */
const MG_TAIL_MAX_CELLS = 512;
const MG_TAIL_SHARED_CELLS = 956; // pressureMg.wgsl TAIL_SHARED_CELLS
const MG_TAIL_BYTES = 8 * 16 + 32;
type BufferView = GPUBuffer | GPUBufferBinding;
/** Red-black Gauss-Seidel sweeps before and after each coarse correction, and on the coarsest level. */
const MG_SMOOTHING_SWEEPS = 2;
const MG_COARSEST_SWEEPS = 8;
const FIXED_ENTRIES = [
  'massLevel',
  'p2g',
  'p2gTiled',
  'densityMean',
  'densityRhs',
  'densityResidualRhs',
  'applyShift',
  'g2p',
  'integrateBodies',
];

export const MAX_BODIES = 8;
export const BODY_STRIDE_BYTES = 80;
export const BODY_SURFACE_SAMPLES = SHAPE_SAMPLES;
const VESSEL_TABLE_CELL_METRES = 0.003; // K5, at least: finer, the whole table would cost more than it shows
const BODY_RESTITUTION = 0.25;
/** How fast a poured stream comes down on the water: no more than a cell in a substep. */
const POURED_METRES_PER_SECOND = 1.7;
/**
 * Substeps per quantum in a scene with fixed boxes (journal/convergence-2026-12.md): never longer, in cells crossed,
 * than Standard's 1/240 s. The cell shrinks as the cube root of the particle budget.
 */
export function fixedBoxSubsteps(tier: ApicTier, quantumSeconds: number): number {
  const reference = DEFAULT_TIER.substepsPerQuantum / QUANTUM_SECONDS;
  const cells = Math.cbrt(tier.targetParticles / DEFAULT_TIER.targetParticles);
  return Math.max(tier.substepsPerQuantum, Math.ceil(quantumSeconds * reference * cells - 1e-6));
}
/**
 * Only fixed-box scenes with a round wall (bowl, vessel), active emitters/drains, or split hydrostatic levels
 * (`bocal-rond`, `fontaine-vasques`, `jets-torricelli`, `debordement`, `vases-communicants`) sustain the high-speed
 * wall pinching that needs the short CFL substep at High/Ultra. Open terrain (`ile`, `plage`) keeps the tier's
 * substeps (3× faster with identical level and compaction under rest, wave and body impact).
 */
export function needsFixedBoxSubsteps(scene: SceneDoc4, boxes: readonly FixedBox[]): boolean {
  if (!boxes.length) return false;
  if (boxes.some((b) => b.cavity || b.vessel)) return true;
  if (scene.drains.some((d) => d.enabled) || scene.emitters.some((e) => e.enabled && e.massKgPerSecond > 0))
    return true;
  return (scene.initialFluidRegions?.length ?? 0) > 1;
}

export interface BodySpec {
  readonly centerMetres: Vec3;
  readonly radiusMetres: number;
  readonly densityKgPerM3: number;
  readonly colourLinear: Vec3;
  readonly velocityMPerSecond?: Vec3;
  /** Visual id; also selects the physical shape when the corresponding baked SDF is loaded (otherwise a sphere). */
  readonly visual?: number;
  /** Catalogue or scene material: how the object is drawn (M1). Kept with the spec, so time travel restores it. */
  readonly materialId?: string;
  /** Optional localized display name carried with the spec across rewinds. */
  readonly label?: Readonly<Record<'fr' | 'en', string>>;
}
export interface BodyState {
  readonly slot: number;
  readonly centerMetres: Vec3;
  readonly velocityMPerSecond: Vec3;
  readonly radiusMetres: number;
  readonly densityKgPerM3: number;
  readonly massKg: number;
  readonly held: boolean;
  /** Drawn shape id (props.w), echoed for the interface. */
  readonly visual: number;
  readonly materialId?: string;
  readonly label?: Readonly<Record<'fr' | 'en', string>>;
}
export interface BodyBufferView {
  readonly buffer: GPUBuffer;
  readonly slots: number;
  /** S2 orientations (Pose, POSE_BYTES each). */ readonly poses: GPUBuffer;
}

export interface ParticleBufferView {
  readonly buffer: GPUBuffer;
  /** Used slots, including retired particles parked above the grid with pos.w < 0; status uses activeCount. */
  readonly count: number;
  readonly strideBytes: number; // 64 bytes: position xyz at 0, velocity xyz at 16; C is contiguous f32, scalars separate
  readonly originMetres: Vec3;
  readonly dxMetres: number;
}

type BodyMutation = {
  kind: 'body';
  slot: number;
  spec: (BodySpec & { held: boolean }) | null;
  record: number[];
  pose?: number[];
};
type PhysicsCommand =
  | BodyMutation
  | { kind: 'grab'; slot: number; target: Vec3 }
  | { kind: 'release'; slot: number }
  | { kind: 'impulse'; center: Vec3; radius: number; delta: Vec3 }
  | { kind: 'brush'; value: BrushSpec | null }
  | { kind: 'repeat'; value: GestureTape | null }
  | { kind: 'valve'; gate: number; value: number }
  | { kind: 'gravity'; value: Vec3 }
  | { kind: 'fields'; value: readonly GravityField[] }
  | { kind: 'shake'; value: ShakeSpec | null }
  | { kind: 'moveField'; id: string; centerMetres: Vec3 }
  | { kind: 'waveMaker'; value: WaveMakerSpec | null }
  | { kind: 'waveMakerPulse'; value: WaveMakerPulseSpec }
  | { kind: 'overflow'; value: boolean }
  | { kind: 'box'; value: BoxControl }
  | { kind: 'rotation'; value: number }
  | { kind: 'dye'; value: DyeRequest }
  | { kind: 'pour'; value: PourRequest }
  | { kind: 'stopPour'; id: string }
  | { kind: 'tuning'; value: SolverTuning };
/** The resizable box as commanded: where the walls go, and the water it was fitted to (particles, used slots). */
type BoxControl = { target: BoxFractions; water: number; slots: number };
type ControlState = {
  bodySpecs: ((BodySpec & { held: boolean }) | null)[];
  bodySlots: number;
  gravityCells: Vec3;
  fields: number[];
  fieldDescriptors: readonly GravityField[];
  impulses: { centerCells: Vec3; radiusCells: number; deltaCells: Vec3 }[];
  waveMaker: WaveMakerState | null;
  /** K3: the held gesture; absent when there is none. */
  brush?: BrushState;
  /** Lot 7: the gesture being repeated; absent when there is none. */
  gestureLoop?: GestureLoopState;
  /** K8: the sluice gates; absent in a scene without one. */
  valves?: readonly ValveState[];
  band?: { active: boolean; disabled: boolean };
  /** O3: tick of the last action on the water (calm.ts); absent in older snapshots. */
  lastActivityTick?: number;
  /** O3: live solver settings (tuning.ts, expert mode); absent in older snapshots. */
  tuning?: SolverTuning;
  /** The resizable box and where its walls are on their way; absent in older snapshots. */
  box?: BoxControl & { current: BoxFractions };
};
type RewindState = {
  control: ControlState;
  motion: TankMotionState;
  deltaOmega: number;
  matter: ReturnType<MatterTransport['save']>;
  materials: ReturnType<MaterialSystem['saveControls']>;
};
type Checkpoint = { tick: number; sequence: number; buffers: GPUBuffer[]; state: RewindState };

interface StageCaptureBuffers {
  readonly particlesPre: GPUBuffer;
  readonly faceVel: GPUBuffer;
  readonly faceVelOld: GPUBuffer;
  readonly faceWeight: GPUBuffer;
  readonly particlesAfterG2p: GPUBuffer;
  readonly particlesAfterShift: GPUBuffer;
  readonly bodies: GPUBuffer;
  readonly poses: GPUBuffer;
  readonly bodyForceLast: GPUBuffer;
}

export interface StageCaptureSnapshot {
  readonly tick: number;
  readonly simSeconds: number;
  readonly quantumSeconds: number;
  readonly substepsPerQuantum: number;
  readonly count: number;
  readonly layout: ApicLayout;
  /** Packed 64-byte particle records (pos.xyzw, vel.xyzw, C) before g2p on the last substep. */
  readonly particlesPre: Float32Array;
  /** Face velocities (vec4f: vx, vy, vz, validBits) immediately after project on the last substep. */
  readonly faceVel: Float32Array;
  /** Pre-force face velocities (vec4f: vx, vy, vz, validBits) for FLIP interpolation diagnostics. */
  readonly faceVelOld: Float32Array;
  /** Face open fractions (vec4f: wx, wy, wz, 0) immediately after project on the last substep. */
  readonly faceWeight: Float32Array;
  /** Packed 64-byte particle records immediately after g2p (before applyShift) on the last substep. */
  readonly particlesAfterG2p: Float32Array;
  /** Packed 64-byte particle records immediately after applyShift on the last substep. */
  readonly particlesAfterShift: Float32Array;
  /** Raw body buffer (MAX_BODIES x 20 f32) at the end of the captured substep. */
  readonly bodies: Float32Array;
  /** Raw pose buffer (MAX_BODIES x 20 f32) at the end of the captured substep. */
  readonly poses: Float32Array;
  /** Fluid pressure forces on bodies (MAX_BODIES x 4 f32) at the captured substep. */
  readonly bodyForceLast: Float32Array;
}

type Run = (entry: string, key: string, groups: number, groupsY?: number, groupsZ?: number) => void;
/** Workgroups of 4 x 4 x 4 cells over a level of the multigrid; `oneColour`: over its cells of one colour, half as many along x. */
const blocks = ([x, y, z]: readonly [number, number, number]): [number, number, number] => [
  Math.ceil(x / 4),
  Math.ceil(y / 4),
  Math.ceil(z / 4),
];
const oneColour = ([x, y, z]: readonly [number, number, number]) => blocks([Math.ceil(x / 2), y, z]);

export class ApicSim3d {
  readonly layout: ApicLayout;
  /** High-water mark in the fixed-capacity buffer, not the number of active particles after overflow. */
  get count(): number {
    return this.materials.clock.highWater;
  }
  get activeCount(): number {
    return this.materials.activeCount;
  }
  readonly tier: ApicTier;
  private readonly cells: number;
  private readonly faceNodes: number;
  private readonly particles: GPUBuffer;
  private readonly matter: MatterTransport;
  private readonly materials: MaterialSystem;
  private readonly geometryWeights: GPUBuffer;
  private readonly surfaceTension: SurfaceTension | null;
  private readonly vorticity: VorticityConfinement | null;
  private readonly sealedAir: SealedAir | null;
  /** Le canal d'essai: the push of the water on the rock, measured only (`world.rock.gauge`). */
  readonly rockPush: RockPush | null;
  private readonly buffers: Record<
    | 'faceAcc'
    | 'cellCount'
    | 'faceVel'
    | 'faceVelOld'
    | 'pressure'
    | 'rhs'
    | 'cellType'
    | 'phi'
    | 'phiNext'
    | 'phiSum'
    | 'densityPressure'
    | 'densityRhs'
    | 'densityMean'
    | 'faceShift',
    GPUBuffer
  >;
  private readonly params: [GPUBuffer, GPUBuffer, GPUBuffer];
  private readonly impulseBuffer: GPUBuffer;
  private readonly gravityFieldBuffer: GPUBuffer;
  private readonly motionBuffer: GPUBuffer;
  private readonly motionUpload: GPUBuffer;
  private readonly motion: TankMotionClock;
  private readonly waveMakerClock: WaveMakerClock;
  private readonly brushClock: BrushClock;
  private readonly gestureLoop: GestureLoop;
  /** Impulses and brush of each quantum of a batch, while a gesture is repeated. */
  private gestureUpload: GPUBuffer | null = null;
  private readonly brushBuffer: GPUBuffer;
  private boxTarget: BoxFractions = DEFAULT_BOX_FRACTIONS;
  private boxWater = { particles: 0, slots: 0 };
  private boxUpload: GPUBuffer | null = null;
  private boxCurrent: BoxFractions = DEFAULT_BOX_FRACTIONS;
  private liveLo: Vec3;
  private liveHi: Vec3;
  private liveWallVel: readonly [number, number, number, number] = [0, 0, 0, 0];
  private liveTank: Aabb;
  private readonly waveMakerBuffer: GPUBuffer;
  private readonly waveMakerUpload: GPUBuffer;
  /** O3 (calm.ts): per-quantum calm factors of a batch, copied into the params before each quantum. */
  private readonly calmUpload: GPUBuffer;
  private lastActivityTick = 0;
  /**
   * O3 (tuning.ts): live solver settings, from the tier after the scene's adjustments. The calm is off by default: the
   * validation benches measure free decay; the product runtime turns it on (runtime.ts).
   */
  private tuning: SolverTuning;
  private calmNow: CalmFactors = LIVE;
  private pendingDeltaOmega = 0;
  private readonly bodyBuffer: GPUBuffer;
  private readonly bodyForceBuffer: GPUBuffer;
  private readonly surfaceTexture: GPUTexture;
  /** O3, display only: each column's water level at rest density and its open area (apic3d.wgsl massLevel). */
  private readonly massLevelTexture: GPUTexture;
  private readonly bodyForceLast: GPUBuffer;
  private readonly pressureExt: [GPUBuffer, GPUBuffer];
  private readonly bodySurfaceForce: GPUBuffer;
  // S2: rigid shapes with rotation and cut-cell faces
  private readonly poseBuffer: GPUBuffer;
  private readonly shapeField: GPUTexture;
  private readonly shapeSampler: GPUSampler;
  private readonly shapeSamples: GPUBuffer;
  private readonly shapeTraction: GPUBuffer;
  private readonly faceWeight: GPUBuffer;
  private readonly faceSolid: GPUBuffer;
  private readonly fixedUniform: GPUBuffer | null;
  /** Bound in place of the box descriptors when the scene has none (the shader then never reads it); sized like them. */
  private readonly fixedPlaceholder: GPUBuffer | null;
  /** La crique: distances to the rock, solver cells, two nodes per cell (rockField.ts). */
  private readonly rockTexture: GPUTexture | null;
  private readonly fixedTexture: GPUTexture | null;
  /** O2: nearest fixed box at every MAC face position, filled once on the GPU (fixedNearInit). */
  private readonly fixedNear: GPUTexture | null;
  private fixedNearReady = false;
  /** O2: free-slip ghost velocities at the face nodes inside the obstacles, refilled every substep (fixedGhostFaces). */
  private readonly fixedGhost: readonly GPUTexture[] | null;
  /** O2: g2p can read particles in block order (needs a ninth storage buffer in its stage). */
  private readonly sortedG2p: boolean;
  /** The fixed boxes as the solver has them now: each sluice gate at its stop. */
  private get fixedGeometry(): readonly FixedBox[] {
    if (!this.valves.length) return this.fixedBoxes;
    const boxes = [...this.fixedBoxes];
    for (const { clock, stops } of this.valves) boxes[stops.gate] = stops.boxes[clock.stop][stops.gate];
    return boxes;
  }
  private readonly fixedBoxes: readonly FixedBox[];
  /** La crique: the rock as the water meets it, for the picture; null without one. */
  readonly rock: RockField | null;
  /** K8: the scene's sluice gates, their boxes and cut cells at every stop, and the stop the GPU has (valve.ts). */
  private readonly valves: readonly {
    readonly clock: ValveClock;
    readonly stops: ValveStops;
    readonly upload: GPUBuffer;
    placed: number;
  }[];
  /** The round bowl: the water lies inside the one fixed obstacle. */
  private readonly cavity: boolean;
  /** The water stands against a curved wall: the bowl's sphere or the round vessel's cylinder (K4). */
  private readonly roundWall: boolean;
  /** S1: the upright glass panes among them, one bit each. */
  private readonly glassBoxes: number;
  private readonly shapes: BakedBodies | null;
  private readonly divergenceBuffer: GPUBuffer;
  private readonly sortBuffers: Record<
    'blockCount' | 'blockStart' | 'particleBin' | 'sortedIndex',
    GPUBuffer
  >;
  private readonly blockDims: readonly [number, number, number];
  private readonly mgLevels: [number, number, number][];
  private readonly mgBuffers: {
    type: BufferView;
    value: BufferView;
    rhs: BufferView;
    residual: BufferView;
    fill: BufferView;
    params: [GPUBuffer, GPUBuffer];
  }[] = [];
  /** Levels 1.. in packed buffers (offsets aligned to 256 bytes); the tail kernel reads them all at once. */
  private readonly mgPacked: Record<'type' | 'value' | 'rhs' | 'residual' | 'fill', GPUBuffer>;
  private readonly mgOwned: GPUBuffer[] = [];
  private readonly mgTail: { first: number; uniform: GPUBuffer };
  private readonly cgBuffers: Record<'r' | 'z' | 'zPrev' | 'p' | 'q' | 'partials' | 'scalars', GPUBuffer>;
  /** Independent density CG scalars; pressure diagnostics stay in cgBuffers.scalars. */
  private readonly pcgStatus: GPUBuffer;
  /** Bench only (dev/pressureCost.ts): the CG state after each solve, 32 bytes apiece, pressure and density in order. */
  solveLog: { readonly buffer: GPUBuffer; readonly kinds: ('pressure' | 'density')[] } | null = null;
  private readonly particleMatter: GPUBuffer;
  private band: NarrowBand | null = null;
  private tileCompaction: TileCompaction | null = null;
  private readonly bodySpecs: (BodySpec & { held: boolean })[] = [];
  private readonly sceneHeldSlots = new Set<number>();
  private readonly liquidDensity: number;
  private bodySlots = 0;
  /** Every kernel this scene could run; `pipelines` holds the ones compiled so far (pipelineVariants.ts). */
  private readonly descriptors = new Map<string, GPUComputePipelineDescriptor>();
  private readonly pipelines = new Map<string, GPUComputePipeline>();
  /** What each group binds, made at its first use: its layout is the one of the pipeline kept. */
  private readonly bindings = new Map<string, { readonly pipeline: string; readonly entries: GPUBindGroupEntry[] }>();
  private readonly groups = new Map<string, GPUBindGroup>();
  /** Pipelines a quantum asked for before they were compiled, each a picture held for a moment (scripts/opening-check.mjs). */
  readonly lateCompiles: string[] = [];
  private gravityCells: Vec3;
  private hasGravityFields: boolean;
  private pendingImpulses: { centerCells: Vec3; radiusCells: number; deltaCells: Vec3 }[] = [];
  private disposed = false;
  private ticks = 0;
  private fieldState: number[];
  private liveFields: readonly GravityField[];
  private replaying = false;
  private mutationEpoch = 0;
  private objectives: GpuObjectives | null = null;
  private history: {
    points: Checkpoint[];
    journal: TickJournal<PhysicsCommand>;
    plan: { intervalTicks: number; slots: number; bytes: number };
    head: TimelineCursor;
    bound: TimelineCursor | null;
    onBranch?: () => void;
    onPrune?: () => void;
  } | null = null;
  /** Diagnostic GPU timing: one compute pass per dispatch with timestamps (same results, slower encoding). */
  private profiler: {
    querySet: GPUQuerySet;
    resolve: GPUBuffer;
    staging: GPUBuffer;
    capacity: number;
    labels: string[];
    pending: string[];
  } | null = null;

  private spill: {
    /** Null in a round vessel, whose spill needs no record of the particles' paths. */
    readonly observer: SpillObserver | null;
    readonly transfer: SpillTransfer | null;
    readonly traceShader: ((solver: string) => string) | null;
  } | null = null;

  /** The order of everything sent to the card, a batch in pieces included (stepQueue.ts). */
  private steps: StepQueue | null = null;
  /** The pieces of the batch being encoded, when it is asked in pieces. */
  private pieces: StepPiece[] | null = null;

  private constructor(
    private readonly device: GPUDevice,
    private readonly scene: SceneDoc4,
    layout: ApicLayout,
    tier: ApicTier,
    seed: Float32Array,
    shapes: BakedBodies | null,
    fields: ArrayBuffer,
    boxes: readonly FixedBox[],
  ) {
    this.layout = layout;
    this.fixedBoxes = boxes;
    this.cavity = boxes.some((box) => box.cavity === true);
    this.roundWall = this.cavity || boxes.some((box) => box.vessel === true);
    this.glassBoxes = glassBoxMask(scene, boxes);
    this.tier = tier;
    this.tuning = tuningFromTier(tier);
    this.cells = layout.dims[0] * layout.dims[1] * layout.dims[2];
    this.faceNodes = (layout.dims[0] + 1) * (layout.dims[1] + 1) * (layout.dims[2] + 1);
    this.gravityCells = scene.gravityMPerSecond2.map((g) => g / layout.dxMetres) as unknown as Vec3;
    this.hasGravityFields = new Uint32Array(fields)[0] > 0;
    this.fieldState = Array.from(new Uint8Array(fields));
    this.liveFields = structuredClone(scene.gravityFields);
    this.liquidDensity = scene.fluidMaterials[0]?.densityKgPerM3 ?? 1000;
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    this.fixedUniform = boxes.length
      ? device.createBuffer({
          label: 'fixed OBB descriptors',
          size: FIXED_BOX_BYTES,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        })
      : null;
    this.fixedPlaceholder = boxes.length
      ? null
      : device.createBuffer({
          label: 'no fixed boxes',
          size: FIXED_BOX_BYTES,
          usage: GPUBufferUsage.UNIFORM,
        });
    this.fixedTexture = boxes.length
      ? device.createTexture({
          label: 'fixed open face areas and cell volumes',
          dimension: '3d',
          size: layout.dims.map((v) => v + 1),
          format: 'rgba32float',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
        })
      : null;
    const rock = boxes.find((box) => box.rock)?.rock?.();
    this.rockTexture = rock
      ? device.createTexture({
          label: 'distance to the rock',
          dimension: '3d',
          size: [...rock.nodes],
          format: 'r32float',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
        })
      : null;
    if (rock)
      device.queue.writeTexture(
        { texture: this.rockTexture! },
        rock.distances as Float32Array<ArrayBuffer>,
        { bytesPerRow: rock.nodes[0] * 4, rowsPerImage: rock.nodes[1] },
        [...rock.nodes],
      );
    this.rock = rock ?? null;
    this.sortedG2p =
      device.limits.maxStorageBuffersPerShaderStage >= 9 && (tier.transfer ?? 'scatter') === 'tiled';
    this.fixedNear = boxes.length
      ? device.createTexture({
          label: 'fixed nearest box per face node',
          dimension: '3d',
          size: layout.dims.map((v) => v + 1),
          format: 'rgba32float',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
        })
      : null;
    this.fixedGhost = boxes.length
      ? ['projected', 'transferred'].map((field) =>
          device.createTexture({
            label: `fixed ghost velocity (${field})`,
            dimension: '3d',
            size: layout.dims.map((v) => v + 1),
            format: 'rgba32float',
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
          }),
        )
      : null;
    let gauged: RockPushRegion | null = null;
    if (this.fixedUniform && this.fixedTexture) {
      const fractions = fixedFractions(boxes, layout);
      if (scene.world.rock?.gauge) gauged = pushRegion(fractions, layout.dims, gaugedCells(scene.world.rock, layout));
      device.queue.writeBuffer(this.fixedUniform, 0, encodeFixedBoxes(boxes));
      device.queue.writeTexture(
        { texture: this.fixedTexture },
        fractions.buffer as ArrayBuffer,
        { bytesPerRow: (layout.dims[0] + 1) * 16, rowsPerImage: layout.dims[1] + 1 },
        layout.dims.map((v) => v + 1),
      );
    }
    const gates = (boxes.length ? (scene.world.valves ?? []) : []).map((valve) => ({
      valve,
      stops: valveStops(
        valve,
        scene.colliders.findIndex((c) => c.id === valve.colliderId),
        boxes,
        layout,
      ),
    }));
    if (gates.length > 1 && regionsMeet(gates[0].stops.region, gates[1].stops.region))
      throw new Error('Two sluice gates cut the same cells');
    this.valves = gates.map(({ valve, stops }) => {
      const upload = device.createBuffer({
        label: `sluice gate ${valve.colliderId} at every stop`,
        size: stops.data.byteLength,
        usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(upload, 0, stops.data);
      return {
        clock: new ValveClock(this.quantumSeconds, valve.openingsMetres.length - 1, valve.startStop),
        stops,
        upload,
        placed: 0, // the textures above are filled with the gates closed
      };
    });
    this.motion = new TankMotionClock(this.quantumSeconds);
    this.waveMakerClock = new WaveMakerClock(this.quantumSeconds);
    this.brushClock = new BrushClock(this.quantumSeconds);
    this.gestureLoop = new GestureLoop(this.quantumSeconds);
    this.liveLo = [...layout.lo] as Vec3;
    this.liveHi = [...layout.hi] as Vec3;
    this.liveTank = layout.tank;
    this.materials = new MaterialSystem(
      device,
      layout,
      scene,
      seed,
      tier.targetParticles,
      this.dtSubstep,
      this.faceNodes * 16,
      this.quantumSeconds,
    );
    const initial = new Float32Array(((seed.length / 3) * SNAPSHOT_PARTICLE_STRIDE_BYTES) / 4);
    for (let i = 0; i < seed.length / 3; i++)
      initial.set(
        [seed[i * 3], seed[i * 3 + 1], seed[i * 3 + 2], 1],
        (i * SNAPSHOT_PARTICLE_STRIDE_BYTES) / 4,
      );
    const matterActive = seedMatter(scene, layout, seed, initial);
    this.matter = new MatterTransport(
      device,
      layout,
      this.count,
      scene,
      this.quantumSeconds,
      matterActive,
      initial.some((v, i) => i % 20 === 19 && v > 0),
    );
    this.particles = device.createBuffer({
      label: 'apic particles with reservoir',
      size: this.materials.capacity * PARTICLE_STRIDE_BYTES,
      usage: storage | GPUBufferUsage.VERTEX,
    });
    const packed = packParticles(initial.buffer);
    this.particleMatter = device.createBuffer({
      label: 'particle CMY and salt f32',
      size: this.materials.capacity * 16,
      usage: storage,
    });
    device.queue.writeBuffer(this.particles, 0, packed.particles);
    device.queue.writeBuffer(this.particleMatter, 0, packed.scalars);
    const make = (label: string, bytes: number) =>
      device.createBuffer({ label: `apic ${label}`, size: Math.max(16, bytes), usage: storage });
    this.geometryWeights = make('geometric face weights before pressure coefficients', this.faceNodes * 16);
    this.buffers = {
      faceAcc: make('faceAcc', this.faceNodes * 24),
      cellCount: make('cellCount', this.cells * 4),
      faceVel: make('faceVel', this.faceNodes * 16),
      faceVelOld: make('faceVelOld', this.faceNodes * 16),
      pressure: make('pressure', this.cells * 4),
      rhs: make('rhs', this.cells * 4),
      cellType: make('cellType', this.cells * 4),
      phi: make('phi', this.cells * 4),
      phiNext: make('phi next', this.cells * 4),
      phiSum: make('phi sums', this.cells * 16),
      densityPressure: make('density pressure', this.cells * 4),
      densityRhs: make('density rhs', this.cells * 4),
      densityMean: make('density mean', 8),
      faceShift: make('face shift', this.faceNodes * 16),
    };
    this.surfaceTension = scene.surfaceTension
      ? new SurfaceTension(
          device,
          layout,
          scene.fluidMaterials[0].surfaceTensionNewtonsPerMetre,
          this.liquidDensity,
          this.dtSubstep,
          tier.surfaceTensionNormalSmoothing === true,
          tier.surfaceTensionBalanced === true,
        )
      : null;
    this.vorticity = tier.vorticityConfinement
      ? new VorticityConfinement(device, layout, tier.vorticityConfinement, this.dtSubstep)
      : null;
    this.sealedAir = scene.world.sealedAir ? new SealedAir(device, layout) : null;
    this.rockPush = gauged ? new RockPush(device, layout, gauged) : null;
    this.params = [0, 1, 2].map((colour) =>
      device.createBuffer({
        label: `apic params ${colour}`,
        size: PARAM_BYTES,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      }),
    ) as [GPUBuffer, GPUBuffer, GPUBuffer];
    this.impulseBuffer = device.createBuffer({
      label: 'apic impulses',
      size: MAX_IMPULSES * 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.brushBuffer = device.createBuffer({
      label: 'apic held gesture',
      size: BRUSH_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.gravityFieldBuffer = device.createBuffer({
      label: 'apic gravity fields',
      size: GRAVITY_FIELDS_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(this.gravityFieldBuffer, 0, fields);
    this.motionBuffer = device.createBuffer({
      label: 'apic tank motion',
      size: TANK_MOTION_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.motionUpload = device.createBuffer({
      label: 'apic tank motion substeps',
      size: MAX_MOTION_SUBSTEPS * TANK_MOTION_BYTES,
      usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    this.waveMakerBuffer = device.createBuffer({
      label: 'apic piston substep',
      size: WAVE_MAKER_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.waveMakerUpload = device.createBuffer({
      label: 'apic piston substeps',
      size: MAX_MOTION_SUBSTEPS * WAVE_MAKER_BYTES,
      usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    this.calmUpload = device.createBuffer({
      label: 'apic calm per quantum',
      size: MAX_CALM_QUANTA * 16,
      usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    this.bodyBuffer = device.createBuffer({
      label: 'apic bodies',
      size: MAX_BODIES * BODY_STRIDE_BYTES,
      usage: storage,
    });
    this.bodyForceBuffer = device.createBuffer({
      label: 'apic body forces',
      size: MAX_BODIES * 16,
      usage: storage,
    });
    this.surfaceTexture = device.createTexture({
      label: 'apic surface height SI',
      size: [layout.dims[0], layout.dims[2]],
      format: 'r32float',
      usage:
        GPUTextureUsage.STORAGE_BINDING |
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_SRC |
        GPUTextureUsage.COPY_DST,
    });
    this.massLevelTexture = device.createTexture({
      label: 'apic column mass level SI',
      size: [layout.dims[0], layout.dims[2]],
      format: 'rg32float',
      usage:
        GPUTextureUsage.STORAGE_BINDING |
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_SRC |
        GPUTextureUsage.COPY_DST,
    });
    this.clearSurface();
    this.bodyForceLast = make('body force last', MAX_BODIES * 16);
    this.pressureExt = [
      make('pressure extension A', this.cells * 4),
      make('pressure extension B', this.cells * 4),
    ];
    this.bodySurfaceForce = make('body surface force and torque', MAX_BODIES * 32);
    this.shapes = shapes && shapes.samplesPerShape === SHAPE_SAMPLES ? shapes : null;
    this.poseBuffer = make('body poses', MAX_BODIES * POSE_BYTES);
    this.faceWeight = make('face open fraction', this.faceNodes * 16);
    this.faceSolid = make('face solid velocity', this.faceNodes * 16);
    this.pcgStatus = make('density cg scalars', 32);
    const baked = this.shapes,
      fieldSize: [number, number, number] = baked ? [baked.n, baked.n, baked.n * baked.count] : [1, 1, 1];
    this.shapeField = device.createTexture({
      label: 'apic shape distances',
      dimension: '3d',
      size: fieldSize,
      format: 'r16float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    if (baked)
      device.queue.writeTexture(
        { texture: this.shapeField },
        baked.distances,
        { bytesPerRow: baked.n * 2, rowsPerImage: baked.n },
        fieldSize,
      );
    this.shapeSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const samples = new Float32Array((1 + (baked?.count ?? 0)) * SHAPE_SAMPLES * 8);
    for (let k = 0; k < SHAPE_SAMPLES; k++) {
      // unit sphere, Fibonacci points of equal area
      const y = 1 - (2 * (k + 0.5)) / SHAPE_SAMPLES,
        radial = Math.sqrt(Math.max(0, 1 - y * y)),
        angle = k * 2.399963229728653;
      const point = [Math.cos(angle) * radial, y, Math.sin(angle) * radial];
      samples.set([...point, (4 * Math.PI) / SHAPE_SAMPLES, ...point, 0], k * 8);
    }
    if (baked) samples.set(baked.samples, SHAPE_SAMPLES * 8);
    this.shapeSamples = device.createBuffer({
      label: 'apic shape surface samples',
      size: samples.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(this.shapeSamples, 0, samples);
    const traction = baked ? shapeTractionQuadrature(baked) : new Float32Array(8);
    this.shapeTraction = device.createBuffer({
      label: 'apic dense shape traction quadrature',
      size: traction.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(this.shapeTraction, 0, traction);
    this.divergenceBuffer = make('divergence diagnostic blocks', Math.ceil(this.cells / 64) * 16);
    this.blockDims = layout.dims.map((d) => Math.ceil(d / SORT_BLOCK)) as unknown as [number, number, number];
    const blocks = this.blockDims[0] * this.blockDims[1] * this.blockDims[2];
    this.sortBuffers = {
      blockCount: make('sort block count', blocks * 4),
      blockStart: make('sort block start', blocks * 4),
      particleBin: make('sort particle bin', this.materials.capacity * 8),
      sortedIndex: make('sort index', this.materials.capacity * 4),
    };
    this.mgLevels = multigridLevels(layout.dims);
    const pcg = tier.pressureSolver === 'mgpcg';
    this.cgBuffers = {
      r: make('cg r', this.cells * 4),
      z: make('cg z', this.cells * 4),
      zPrev: make('cg z previous', this.cells * 4),
      p: make('cg p', this.cells * 4),
      q: make('cg q', this.cells * 4),
      partials: make('cg partials', Math.ceil(this.cells / 256) * 8),
      scalars: make('cg scalars', 32),
    };
    const flagsFor = (level: number) =>
      (pcg ? 1 : 0) | (level === 0 && !pcg ? 2 : 0) | (tier.multigridCoarsening === 'fraction' ? 4 : 0);
    const offsets: number[] = [0];
    let packedCells = 0;
    for (let l = 1; l < this.mgLevels.length; l++) {
      offsets[l] = packedCells;
      packedCells += Math.ceil((this.mgLevels[l][0] * this.mgLevels[l][1] * this.mgLevels[l][2]) / 64) * 64;
    }
    this.mgPacked = {
      type: make('mg packed type', packedCells * 4),
      value: make('mg packed value', packedCells * 4),
      rhs: make('mg packed rhs', packedCells * 4),
      residual: make('mg packed residual', packedCells * 4),
      fill: make('mg packed fill', packedCells * 4),
    };
    const tailCells = tier.multigridTailCells ?? MG_TAIL_MAX_CELLS;
    const fused = this.mgLevels.findIndex((dims) => dims[0] * dims[1] * dims[2] <= tailCells);
    let first = tailCells > 0 && fused >= 0 ? Math.max(1, fused) : this.mgLevels.length;
    // P11: the tail runs in workgroup memory (pressureMg.wgsl TAIL_SHARED_CELLS); start it deeper if it would not fit.
    const cellsFrom = (level: number) =>
      this.mgLevels.slice(level).reduce((sum, dims) => sum + dims[0] * dims[1] * dims[2], 0);
    while (first < this.mgLevels.length && cellsFrom(first) > MG_TAIL_SHARED_CELLS) first++;
    const tailData = new ArrayBuffer(MG_TAIL_BYTES),
      tailU = new Uint32Array(tailData);
    this.mgLevels.forEach((dims, l) => {
      if (l > 0 && l < 8) tailU.set([...dims, offsets[l]], 4 * l);
    });
    tailU.set(
      [Math.min(first, this.mgLevels.length - 1), this.mgLevels.length - 1, flagsFor(1), MG_SMOOTHING_SWEEPS],
      32,
    );
    tailU.set([MG_COARSEST_SWEEPS / 2, 0, 0, 0], 36);
    this.mgTail = {
      first,
      uniform: device.createBuffer({
        label: 'apic mg tail',
        size: MG_TAIL_BYTES,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      }),
    };
    device.queue.writeBuffer(this.mgTail.uniform, 0, tailData);
    this.mgLevels.forEach((dims, level) => {
      const cells = dims[0] * dims[1] * dims[2];
      const view = (buffer: GPUBuffer): GPUBufferBinding => ({
        buffer,
        offset: offsets[level] * 4,
        size: cells * 4,
      });
      const params = [0, 1].map((colour) => {
        const buffer = device.createBuffer({
          label: `apic mg level ${level} colour ${colour}`,
          size: MG_LEVEL_BYTES,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        const data = new ArrayBuffer(MG_LEVEL_BYTES),
          u = new Uint32Array(data),
          f = new Float32Array(data),
          coarse = this.mgLevels[level + 1] ?? dims;
        // flags: 1 = skip once the CG has converged (preconditioner use), 2 = level-0 right-hand side is -rhs (standalone)
        const flags = flagsFor(level);
        u.set([...dims, colour], 0);
        u.set([...coarse, flags], 4);
        f.set([4 ** -level, 4 ** -(level + 1), 0, level === 0 ? 1 : 0], 8);
        f.set([this.tuning.pressureTolerance, 0, 0, 0], 12);
        device.queue.writeBuffer(buffer, 0, data);
        return buffer;
      }) as [GPUBuffer, GPUBuffer];
      if (level === 0) this.mgOwned.push(make('mg residual 0', cells * 4), make('mg fill 0', cells * 4));
      const P = this.mgPacked;
      this.mgBuffers.push(
        level === 0
          ? {
              type: this.buffers.cellType,
              value: pcg ? this.cgBuffers.z : this.buffers.pressure,
              rhs: pcg ? this.cgBuffers.r : this.buffers.rhs,
              residual: this.mgOwned[0],
              fill: this.mgOwned[1],
              params,
            }
          : {
              type: view(P.type),
              value: view(P.value),
              rhs: view(P.rhs),
              residual: view(P.residual),
              fill: view(P.fill),
              params,
            },
      );
    });
    this.writeParams(0);
  }

  /** Validates the scene, lays out the grid, seeds the fluid and compiles pipelines asynchronously. */
  /** `shapes`: baked duck, cube and pebble (render/core/bodies); without them every body couples as its sphere. */
  static async create(
    device: GPUDevice,
    scene: SceneDoc4,
    tier: ApicTier = DEFAULT_TIER,
    shapes: BakedBodies | null = null,
    /** E1b: scene bodies that start held at their place (a hand above the water), until a recorded release. */
    heldBodyIds: ReadonlySet<string> = new Set(),
    /** The opening sets the piston going right after the first images: its kernels are compiled with the first ones. */
    strokeSoon = false,
  ): Promise<Result<ApicSim3d>> {
    const steps = new StepQueue(device.queue);
    device = deviceThrough(device, steps);
    let layout = apicLayout(scene, tier);
    if (!layout.ok) return layout;
    let boxes = fixedGeometry(scene, layout.value, false);
    if (!boxes.ok) return boxes;
    if (boxes.value.length) {
      layout = apicLayout(scene, tier, fixedFluidVolume(scene, boxes.value, layout.value));
      if (!layout.ok) return layout;
      boxes = fixedGeometry(scene, layout.value);
      if (!boxes.ok) return boxes;
    }
    if (scene.trajectories.some((t) => scene.colliders.some((c) => c.id === t.targetId)))
      return refusal('unsupported', 'Fixed colliders cannot have trajectories');
    if (boxes.value.length && tier.narrowBand)
      return refusal('unsupported', 'Fixed colliders are not supported by the research narrow band');
    const densityMode = tier.densityMode ?? 'baseline';
    if (densityMode !== 'baseline' && densityMode !== 'pressure' && densityMode !== 'residual')
      return refusal('invalid-input', `Unknown densityMode: ${String(densityMode)}`);
    if (densityMode !== 'baseline') {
      const rate = tier.pressureDensityRate ?? 0;
      if (!Number.isFinite(rate) || rate < 0)
        return refusal('invalid-input', 'pressureDensityRate must be a finite non-negative rate in s^-1');
      if (tier.pressureSolver !== 'mgpcg')
        return refusal('unsupported', `densityMode '${densityMode}' requires the mgpcg pressure solver`);
      if (tier.narrowBand)
        return refusal('unsupported', `densityMode '${densityMode}' is not supported with narrowBand`);
      if (scene.fluidMaterials.length > 1)
        return refusal('unsupported', `densityMode '${densityMode}' is currently single-fluid only`);
      if (scene.bodies.length > 0)
        return refusal('unsupported', `densityMode '${densityMode}' is not enabled with rigid bodies yet`);
      if (densityMode === 'residual') {
        const threshold = tier.densityResidualThreshold ?? 0;
        const cadence = tier.densityResidualCadence ?? 1;
        if (!Number.isFinite(threshold) || threshold < 0)
          return refusal('invalid-input', 'densityResidualThreshold must be finite and >= 0');
        if (!Number.isSafeInteger(cadence) || cadence < 1)
          return refusal('invalid-input', 'densityResidualCadence must be a positive integer');
      }
    }
    const quantumSeconds = tier.quantumSeconds ?? QUANTUM_SECONDS;
    if (Math.max(...diffusionCoefficients(scene, layout.value.dxMetres, quantumSeconds)) > 1 / 6) {
      return refusal(
        'unsupported',
        'Matter diffusion exceeds the explicit six-neighbour stability bound at this resolution',
      );
    }
    const fields = encodeGravityFields(scene.gravityFields, scene, layout.value);
    if (!fields.ok) return fields;
    if (scene.drains.filter((drain) => drain.enabled).length > MAX_DRAINS)
      return refusal('unsupported', `APIC supports at most ${MAX_DRAINS} drains`);
    let seed = seedParticles(scene, layout.value);
    if (boxes.value.length) {
      const kept: number[] = [];
      for (let i = 0; i < seed.length; i += 3)
        if (fixedDistance(boxes.value, seed.subarray(i, i + 3)) >= 0.001)
          kept.push(seed[i], seed[i + 1], seed[i + 2]);
      seed = new Float32Array(kept);
    }
    if (seed.length === 0) return refusal('invalid-input', 'The seed produced no particle');
    // Fontaine: a recirculating scene runs pure APIC. With a FLIP share, the particles of a jet keep their own speed when
    // they enter a basin and pile up under it: on the fountain the pool then loses 0.2 L in 36 s, and empties in 25 s
    // without the density correction next to the boxes as well (journal/fontaine.md). Scenes without a drain keep the
    // tier's ratios.
    if (scene.drains.some((drain) => drain.enabled)) tier = { ...tier, flipRatio: 0, surfaceFlipRatio: 0 };
    // Lot 1: no vorticity confinement where the vorticity is the measured physics. Newton's bucket (a rotating tank) lost
    // two thirds of its paraboloid (0.137 to 0.042 m), the density current 12 % of its run (2.16 to 1.91 m): the force
    // reads their large smooth shear as eddies to sharpen (journal/hydrofx-lots-1-3.md).
    if ((scene.tankMotion?.rotationRadiansPerSecond ?? 0) !== 0 || matterConfig(scene).salinity)
      tier = { ...tier, vorticityConfinement: 0 };
    // Convergence study (12 December, journal/convergence-2026-12.md): against a fixed box, a particle crossing more cells
    // per substep than at Standard piles up on the face: at High (1/60 s in two substeps) 48 to 97 % of the water of the
    // vessels, the bowl, the fountain, the overflowing aquarium and Torricelli stood in cells over twice the rest
    // density, and the vessels kept 46 mm of their 108. Scenes without a fixed box keep the tier's substeps (four would
    // cost them 1.9 times as much); every Standard scene keeps its two.
    const boxSubsteps = needsFixedBoxSubsteps(scene, boxes.value)
      ? fixedBoxSubsteps(tier, quantumSeconds)
      : tier.substepsPerQuantum;
    // Le verre d'eau: its cells are 3 mm where a tank's are 11, and the stream falls 12 cm into it: more than a cell a substep.
    const pourSubsteps = scene.world.pouredLitres
      ? Math.ceil((POURED_METRES_PER_SECOND * quantumSeconds) / layout.value.dxMetres)
      : 0;
    const substeps = Math.max(boxSubsteps, pourSubsteps);
    if (substeps !== tier.substepsPerQuantum) tier = { ...tier, substepsPerQuantum: substeps };
    // Refine physical substeps only in scenes explicitly using capillarity; QUANTUM_SECONDS never changes.
    if (scene.surfaceTension)
      tier = {
        ...tier,
        substepsPerQuantum: Math.max(
          tier.substepsPerQuantum,
          capillarySubsteps(
            scene.fluidMaterials[0].densityKgPerM3,
            layout.value.dxMetres,
            scene.fluidMaterials[0].surfaceTensionNewtonsPerMetre,
            quantumSeconds,
          ),
        ),
      };
    const sim = new ApicSim3d(device, scene, layout.value, tier, seed, shapes, fields.value, boxes.value);
    sim.steps = steps;
    const shake = sim.motion.setShake(scene.tankMotion?.shake ?? null, 0),
      rotation = sim.motion.setRotation(scene.tankMotion?.rotationRadiansPerSecond ?? 0, 0);
    if (!shake.ok) {
      sim.dispose();
      return shake;
    }
    if (!rotation.ok) {
      sim.dispose();
      return rotation;
    }
    for (const body of scene.bodies) {
      if (body.shape.kind !== 'sphere') continue;
      const r = body.shape.radiusMetres,
        density = body.massKg / ((4 / 3) * Math.PI * r ** 3);
      const material = scene.pbrMaterials.find((item) => item.id === body.pbrMaterialId);
      const added = sim.addBody(
        {
          centerMetres: body.transform.position,
          radiusMetres: r,
          densityKgPerM3: density,
          colourLinear: material
            ? [material.baseColorLinear[0], material.baseColorLinear[1], material.baseColorLinear[2]]
            : [0.6, 0.45, 0.3],
          velocityMPerSecond: body.velocityMPerSecond,
          visual: visualForMaterial(body.pbrMaterialId),
          ...(body.pbrMaterialId ? { materialId: body.pbrMaterialId } : {}),
        },
        heldBodyIds.has(body.id),
      );
      if (!added.ok) {
        sim.dispose();
        return added;
      }
      if (heldBodyIds.has(body.id)) sim.sceneHeldSlots.add(added.value);
    }
    // Lot 2 / A1: spilled water, only in the scenes spill/mode.ts names; nothing exists elsewhere.
    if (scene.world.tankShape === 'cylinder') {
      const spilling = await sim.installVesselSpill();
      if (!spilling.ok) {
        sim.dispose();
        return spilling;
      }
    }
    const spill = spillModeOf(scene.id);
    if (spill !== 'off') {
      const observer = await sim.installSpillObserver(spill);
      if (!observer.ok) {
        sim.dispose();
        return observer;
      }
    }
    const compiled = await sim.compile(strokeSoon);
    if (!compiled.ok) {
      sim.dispose();
      return compiled;
    }
    if (
      tier.narrowBand &&
      !sim.materials.population &&
      !sim.materials.physics &&
      !sim.materials.openTop &&
      !sim.matter.active &&
      !sim.surfaceTension &&
      !scene.emitters.some((e) => e.enabled && e.massKgPerSecond > 0)
    ) {
      sim.band = new NarrowBand(
        device,
        sim.count,
        sim.cells,
        sim.faceNodes,
        {
          params: sim.params,
          particles: sim.particles,
          velocity: sim.buffers.faceVel,
          oldVelocity: sim.buffers.faceVelOld,
          phi: sim.buffers.phi,
          rhs: sim.buffers.densityRhs,
          cells: sim.buffers.cellType,
          counts: sim.buffers.cellCount,
          bodies: sim.bodyBuffer,
          motion: sim.motionBuffer,
          impulses: sim.impulseBuffer,
        },
        tier.bodyForceModel === 'surface' ? 1 : 0,
      );
      try {
        await sim.band.compile();
      } catch (error) {
        sim.dispose();
        return refusal('faulted', String(error));
      }
      const display = device.createCommandEncoder();
      sim.band.copyDisplay(display);
      device.queue.submit([display.finish()]);
    }
    if (tier.tileCompactRedistance && !sim.band) {
      sim.tileCompaction = new TileCompaction(device, sim.layout.dims, {
        phi: sim.buffers.phiNext,
        phiB: sim.buffers.phi,
        cellType: sim.buffers.cellType,
      });
      try {
        await sim.tileCompaction.compile();
      } catch (error) {
        sim.dispose();
        return refusal('faulted', String(error));
      }
    }
    if (sim.surfaceTension)
      await sim.surfaceTension.compile(sim.buffers.phi, sim.buffers.faceVel, sim.faceWeight);
    if (sim.sealedAir) await sim.sealedAir.compile(sim.buffers);
    if (sim.rockPush)
      await sim.rockPush.compile(sim.buffers.pressure, sim.buffers.cellType, sim.fixedTexture!);
    if (sim.vorticity)
      await sim.vorticity.compile(
        sim.buffers.phi,
        sim.buffers.faceVel,
        sim.faceWeight,
        sim.buffers.faceVelOld,
      );
    if (scene.waveMaker !== undefined) {
      const waveMaker = sim.setWaveMaker(scene.waveMaker);
      if (!waveMaker.ok) {
        sim.dispose();
        return waveMaker;
      }
    }
    const initialMatter = device.createCommandEncoder({ label: 'initial matter volume' });
    sim.matter.gather(initialMatter);
    device.queue.submit([initialMatter.finish()]);
    const initialMaterials = device.createCommandEncoder({ label: 'initial material volume' });
    sim.materials.gather(initialMaterials);
    device.queue.submit([initialMaterials.finish()]);
    for (const emitter of scene.emitters)
      if (emitter.enabled && emitter.massKgPerSecond > 0) {
        const material = scene.fluidMaterials.find((m) => m.id === emitter.fluidMaterialId)!;
        const poured = sim.pour({
          materialId: emitter.fluidMaterialId,
          positionMetres: emitter.bounds.min.map(
            (v, a) => (v + emitter.bounds.max[a]) / 2,
          ) as unknown as Vec3,
          rateLitresPerSecond: (emitter.massKgPerSecond / material.densityKgPerM3) * 1000,
          ...(Math.hypot(...emitter.velocityMPerSecond) > 0
            ? { velocityMPerSecond: emitter.velocityMPerSecond }
            : {}),
        });
        if (!poured.ok) {
          sim.dispose();
          return poured;
        }
      }
    return success(sim);
  }

  get quantumSeconds(): number {
    return this.tier.quantumSeconds ?? QUANTUM_SECONDS;
  }
  get dtSubstep(): number {
    return this.quantumSeconds / this.tier.substepsPerQuantum;
  }
  get completedTicks(): number {
    return this.ticks;
  }

  checkObjective(objective: ObjectiveSpec): Result<ObjectiveSpec> {
    const checked = checkObjective(objective);
    if (!checked.ok) return checked;
    const p = checked.value.parameters;
    if ('materialId' in p && p.materialId !== null && !materialCode(p.materialId))
      return refusal('unsupported', 'Unknown APIC objective material');
    // Retired particles no longer retain their position/material. The canonical rim counter is exact only for this tank.
    if (
      checked.value.kind === 'max-spill' &&
      this.materials.openTop &&
      !(['min', 'max'] as const).every(
        (k) =>
          checked.value.kind === 'max-spill' &&
          checked.value.parameters.tankBoundsMetres[k].every((v, a) => v === this.layout.tank[k][a]),
      )
    ) {
      return refusal('unsupported', 'Open-rim spill requires the scene tank bounds');
    }
    return checked;
  }
  /** Explicit asynchronous GPU measurement; zero allocation/dispatch until first request. */
  async readObjective(objective: ObjectiveSpec): Promise<Result<ObjectiveReading>> {
    if (this.disposed) return refusal('disposed', 'Simulation disposed');
    const checked = this.checkObjective(objective);
    if (!checked.ok) return checked;
    const epoch = this.mutationEpoch;
    this.objectives ??= new GpuObjectives(this.device, {
      particles: this.particleView().buffer,
      codes: this.materials.codes,
      bodies: this.bodyBuffer,
      overflow: this.materials.overflow,
      capacity: this.materials.capacity,
      origin: this.layout.originMetres,
      dx: this.layout.dxMetres,
      open: this.materials.openTop,
    });
    try {
      const reading = await this.objectives.read(structuredClone(checked.value), () => ({
        count: this.count,
        tick: this.ticks,
        simSeconds: this.ticks * this.quantumSeconds,
      }));
      return this.disposed
        ? refusal('disposed', 'Simulation disposed')
        : epoch !== this.mutationEpoch
          ? refusal('busy', 'Objective superseded by time travel')
          : success(reading);
    } catch (error) {
      return refusal(this.disposed ? 'disposed' : 'busy', String(error));
    }
  }
  gravity(): Vec3 {
    return this.gravityCells.map((g) => g * this.layout.dxMetres) as unknown as Vec3;
  }
  gravityFields(): readonly GravityField[] {
    // Presentation uses only active field centres/ranges; keep the accepted SI descriptors in the command state.
    return this.liveFields;
  }
  setBox(spec: Partial<BoxFractions>): void {
    const target = fitBoxToWater(
      this.layout,
      clampBoxFractions({
        widthFraction: spec.widthFraction ?? this.boxTarget.widthFraction,
        depthFraction: spec.depthFraction ?? this.boxTarget.depthFraction,
      }),
      this.activeCount / PARTICLES_PER_CELL,
      this.materials.openTop,
    );
    // The fitted walls are journaled, not the request: the count they were fitted to is read back, never replayed.
    const value: BoxControl = { target, water: this.activeCount, slots: this.count };
    if (this.record({ kind: 'box', value }).ok) this.applyBox(value);
  }
  private applyBox(value: BoxControl): void {
    this.boxTarget = { ...value.target };
    this.boxWater = { particles: value.water, slots: value.slots };
  }
  private useBoxStep(step: BoxStepOutput): void {
    this.boxCurrent = step.current;
    this.liveLo = step.lo;
    this.liveHi = step.hi;
    this.liveWallVel = step.wallVel;
    this.liveTank = step.tankBounds;
  }
  box(): BoxFractions {
    return this.boxTarget;
  }
  liveTankBounds(): Aabb {
    return this.liveTank;
  }

  private writeParams(impulseCount: number): void {
    const { dims, dxMetres } = this.layout;
    const lo = this.liveLo,
      hi = this.liveHi;
    for (const colour of [0, 1, 2]) {
      const data = new ArrayBuffer(PARAM_BYTES),
        u = new Uint32Array(data),
        f = new Float32Array(data);
      u.set([dims[0], dims[1], dims[2], this.count], 0);
      f.set([lo[0], lo[1], lo[2], this.layout.originMetres[1]], 4);
      f.set([hi[0], hi[1], hi[2], dxMetres], 8);
      f.set([this.dtSubstep, FIXED_POINT_SCALE, PARTICLES_PER_CELL, this.tuning.surfaceRadiusCells], 12);
      const densities = matterConfig(this.scene);
      f.set(
        [
          ...this.gravityCells,
          (densities.saltDensity - densities.referenceDensity) / densities.referenceDensity,
        ],
        16,
      );
      f.set(
        [SOR_OMEGA, this.tuning.maxSpeed / dxMetres, this.tuning.flipRatio, this.tuning.surfaceFlipRatio],
        20,
      );
      u.set(
        [
          colour,
          impulseCount,
          this.bodySlots,
          (this.tuning.bodyForces === 'surface' ? 1 : 0) | (this.band?.active ? NARROW_BAND_FLAG : 0),
        ],
        24,
      );
      f.set(this.shapes ? [this.shapes.n, this.shapes.count, this.shapes.extent, 1] : [1, 1, 1, 0], 28);
      f.set(this.liveWallVel, 32);
      const wallSlip = Math.min(1, Math.max(0, this.tier.wallSlipFactor ?? 0));
      f.set([1, 1, 0, wallSlip], 36); // O3: live water; R10: wallSlipFactor in calm.w
      this.device.queue.writeBuffer(this.params[colour], 0, data);
    }
    if (this.scene.world.tankShape === 'cylinder') this.spill?.transfer?.setGravity(this.gravity()); // K5: the dial leans it
  }

  /** Lot 2 / A1: see spillObserver.ts. Before `compile`, which builds its kernels. */
  private async installSpillObserver(mode: 'observe' | 'transfer'): Promise<Result<void>> {
    const [
      { SpillObserver, SpillTransfer, SPILL_TRANSFER_BUFFERS, spillTraceShader },
      { spillGeometry },
      { tableSurface },
      { glassSurface },
    ] = await Promise.all([
        import('./spillObserver'),
        import('../spill/impacts'),
        import('../spill/surface'),
        import('../spill/glass'),
      ]);
    const geometry = spillGeometry(this.scene, this.layout);
    if (!geometry.ok) return geometry;
    let transfer: SpillTransfer | null = null;
    if (mode === 'transfer') {
      // A card without room for its buffers keeps the water on the tray, as in `debordement`: no puddle, same experience.
      if (this.device.limits.maxStorageBuffersPerShaderStage < SPILL_TRANSFER_BUFFERS) return success(undefined);
      const g = this.scene.gravityMPerSecond2;
      if (
        this.materials.physics ||
        this.matter.salinity ||
        this.scene.emitters.length > 0 ||
        this.scene.drains.length > 0 ||
        g[0] !== 0 ||
        g[2] !== 0 ||
        g[1] >= 0
      ) {
        return refusal('unsupported', 'A1 spill transfer requires fresh water, vertical gravity, and no pumps');
      }
      // A2: extend the desk surface 25 cm beyond the tray outer rim so ballistic drops land on open wood.
      const surface = tableSurface(this.scene, {
        cellMetres: this.layout.dxMetres / 2,
        marginMetres: 0.25,
        edge: 'open',
      });
      if (!surface.ok) return surface;
      this.materials.population = true; // enables USE_POPULATION so retired particles (pos.w < 0) stay inactive
      const o = this.layout.originMetres;
      const dx = this.layout.dxMetres;
      const trayBounds: [number, number, number, number] = [
        o[0] + geometry.value.exitLo[0] * dx,
        o[2] + geometry.value.exitLo[1] * dx,
        o[0] + geometry.value.exitHi[0] * dx,
        o[2] + geometry.value.exitHi[1] * dx,
      ];
      const glass = glassSurface(this.scene, surface.value);
      transfer = new SpillTransfer(
        this.device,
        surface.value,
        this.count,
        this.dtSubstep,
        this.quantumSeconds,
        this.scene.gravityMPerSecond2,
        trayBounds,
        undefined,
        glass ? { surface: glass, grid: this.layout } : null,
      );
    }
    this.spill = {
      observer: new SpillObserver(
        this.device,
        this.particles,
        this.materials.capacity,
        geometry.value,
        this.layout,
      ),
      transfer,
      traceShader: spillTraceShader,
    };
    return success(undefined);
  }
  /** K5: the water that goes over a round vessel's rim leaves as drops, falls on the table and spreads there. */
  private async installVesselSpill(): Promise<Result<void>> {
    const [{ SpillTransfer }, { vesselTable }] = await Promise.all([
        import('./spillObserver'),
        import('../spill/surface'),
      ]),
      { bounds, wallThicknessMetres } = this.scene.tank,
      g = this.scene.gravityMPerSecond2;
    if (this.materials.physics || this.matter.salinity || g[0] !== 0 || g[2] !== 0 || g[1] >= 0)
      return refusal('unsupported', 'A round vessel holds fresh water under a vertical gravity');
    this.materials.population = true; // retired particles (pos.w < 0) stay inactive
    const middle = (axis: 0 | 2) => (bounds.min[axis] + bounds.max[axis]) / 2;
    const transfer = new SpillTransfer(
      this.device,
      vesselTable(this.scene, {
        cellMetres: Math.max(this.layout.dxMetres / 2, VESSEL_TABLE_CELL_METRES),
      }),
      this.count,
      this.dtSubstep,
      this.quantumSeconds,
      g,
      [1e9, 1e9, -1e9, -1e9], // no tray: every drop lands on the wood
      {
        centreMetres: [middle(0), middle(2)],
        outerRadiusMetres: (bounds.max[0] - bounds.min[0]) / 2 + wallThicknessMetres,
        rimMetres: bounds.max[1],
        grid: this.layout,
      },
    );
    this.spill = { observer: null, transfer, traceShader: null };
    return success(undefined);
  }
  /** Lot 2: what the particles met in the last substep, and the totals; null in a scene that does not observe. */
  async readSpill(): Promise<SpillReading | null> {
    return this.spill?.observer && !this.disposed
      ? this.spill.observer.read(this.ticks, this.tier.substepsPerQuantum)
      : null;
  }
  /** G1a: the water on the desk to draw; null in a scene whose water stays in its tank. */
  deskWaterView(): DeskWaterView | null {
    return this.spill?.transfer?.deskWater() ?? null;
  }
  /** A1 (Lot 3): integer table surface stock, momentum, and transfer/refusal counters; null unless in `transfer` mode. */
  /**
   * Lot 7: water gone over the glass since the start (L), `landed` on the table or, with the drops still flying and those
   * past the desk, `left`; 0 where there is no table.
   */
  async readSpilledLitres(): Promise<{ readonly landed: number; readonly left: number }> {
    if (!this.spill?.transfer || this.disposed) return { landed: 0, left: 0 };
    const { landed, left } = await this.spill.transfer.readTransferred(),
      litres = (1000 * this.layout.dxMetres ** 3) / PARTICLES_PER_CELL;
    return { landed: landed * litres, left: left * litres };
  }
  async readSpillTransfer(): Promise<SpillTransferReading | null> {
    return this.spill?.transfer && !this.disposed ? this.spill.transfer.read() : null;
  }
  private async compile(strokeSoon: boolean): Promise<Result<void>> {
    const module = this.device.createShaderModule({
      label: 'apic3d',
      code: particleShader + '\n' + shader + '\n' + shapeContactsShader + '\n' + fixedObstaclesShader,
    });
    // A scene is immutable; one specialization per existing variant, no per-tick choice or extra dispatch.
    // Here they are only described; the ones the scene opens with are then requested together, so that the browser
    // compiles them side by side (A4: awaited one by one, they were most of the loading wait), and `compileRest` follows.
    const g2pConstants = new Map<string, Record<string, number>>();
    const request = (name: string, descriptor: GPUComputePipelineDescriptor) => {
      this.descriptors.set(name, descriptor);
    };
    const computePipeline = (name: string, descriptor: GPUComputePipelineDescriptor) => {
      const constants = {
        ...descriptor.compute.constants,
        USE_FIXED_OBSTACLES: Number(this.fixedUniform !== null),
        CORRECT_DENSITY_AT_FIXED: Number(this.fixedUniform !== null),
        FIXED_CAVITY: Number(this.cavity),
        HAS_ROCK: Number(this.rockTexture !== null),
        GLASS_BOXES: this.glassBoxes,
        LIVELY_SPEED: this.glassBoxes ? LIVELY_METRES_PER_SECOND / this.layout.dxMetres : 0,
        ROUND_DAMPING: this.roundWall ? ROUND_DAMPING_PER_SECOND : 0,
        VESSEL_BRIM: Number(this.roundWall && !this.cavity),
        LIVELY_FLIP_GAIN: this.fixedUniform ? 1 : (this.tier.livelyFlipGain ?? 1),
        SURFACE_DENSITY_SHARE: this.fixedUniform ? 1 : (this.tier.surfaceDensityShare ?? 1),
        CELL_METRES: this.layout.dxMetres,
        SLOW_VISCOSITY: this.glassBoxes ? SLOW_VISCOSITY_M2_PER_SECOND / this.layout.dxMetres ** 2 : 0,
      };
      const ghosts: Record<string, number> =
        descriptor.compute.entryPoint === 'g2p'
          ? { FIXED_GHOST_GRID: Number(this.fixedUniform !== null) }
          : descriptor.compute.entryPoint === 'addDensityDivergence'
            ? { PRESSURE_DENSITY_RATE: this.tier.pressureDensityRate ?? 0 }
            : descriptor.compute.entryPoint === 'densityResidualRhs'
              ? {
                  PRESSURE_DENSITY_RATE: this.tier.pressureDensityRate ?? 0,
                  DENSITY_RESIDUAL_THRESHOLD: this.tier.densityResidualThreshold ?? 0,
                }
              : {};
      if (descriptor.compute.entryPoint === 'g2p') g2pConstants.set(name, { ...constants, ...ghosts });
      request(name, {
        ...descriptor,
        compute: { ...descriptor.compute, constants: { ...constants, ...ghosts } },
      });
    };
    // The sources are checked while the pipelines compile: awaited here, they held back every request that follows.
    const sourceFaults = async (source: GPUShaderModule) =>
      (await source.getCompilationInfo()).messages
        .filter((message) => message.type === 'error')
        .map((m) => `${m.lineNum}:${m.linePos} ${m.message}`)
        .join('\n');
    const faults = [sourceFaults(module)];
    if (this.fixedUniform)
      computePipeline('fixedNearInit', {
        label: 'fixed nearest box per face node',
        layout: 'auto',
        compute: { module, entryPoint: 'fixedNearInit' },
      });
    if (this.fixedUniform)
      computePipeline('fixedGhostFaces', {
        label: 'fixed wall ghost velocities',
        layout: 'auto',
        compute: { module, entryPoint: 'fixedGhostFaces' },
      });
    if (this.fixedUniform)
      computePipeline('fixedGhostP2g', {
        label: 'fixed wall reflected momentum',
        layout: 'auto',
        compute: { module, entryPoint: 'fixedGhostP2g' },
      });
    for (const entryPoint of [
      'reframeParticles',
      'reframeBodies',
      'applyImpulses',
      'applyBrush',
      'p2g',
      'binParticles',
      'scanBlocks',
      'scatterIndices',
      'p2gTiled',
      'levelSet',
      'redistanceInit',
      'redistance',
      'densityMean',
      'densityRhs',
      ...((this.tier.densityMode ?? 'baseline') !== 'baseline' ? ['addDensityDivergence'] : []),
      ...(this.tier.densityMode === 'residual' ? ['densityResidualRhs'] : []),
      'densityShift',
      'applyShift',
      'faces',
      'cells',
      'pressureSweep',
      'project',
      'diagnoseDivergence',
      'accumulateBodyForces',
      'extendPressure',
      'bodySurfaceForces',
      'integrateBodies',
      'g2p',
      'classifySurface',
      'surfaceHeight',
      'massLevel',
    ]) {
      computePipeline(entryPoint, {
        label: `apic ${entryPoint}`,
        layout: 'auto',
        compute: { module, entryPoint },
      });
      if (GRAVITY_ENTRIES.includes(entryPoint))
        computePipeline(`${entryPoint}.fields`, {
          label: `apic ${entryPoint} with fields`,
          layout: 'auto',
          compute: { module, entryPoint, constants: { USE_GRAVITY_FIELDS: 1 } },
        });
      if (GRAVITY_ENTRIES.includes(entryPoint))
        for (const fields of [false, true]) {
          const suffix = fields ? '.fields.motion' : '.motion';
          computePipeline(entryPoint + suffix, {
            label: `apic ${entryPoint}${suffix}`,
            layout: 'auto',
            compute: {
              module,
              entryPoint,
              constants: { USE_GRAVITY_FIELDS: fields ? 1 : 0, USE_TANK_MOTION: 1 },
            },
          });
        }
      if (SHAPE_ENTRIES.includes(entryPoint))
        for (const fields of GRAVITY_ENTRIES.includes(entryPoint) ? [false, true] : [false]) {
          for (const motion of GRAVITY_ENTRIES.includes(entryPoint) ? [false, true] : [false]) {
            const suffix = (fields ? '.fields' : '') + (motion ? '.motion' : '') + '.shapes';
            computePipeline(entryPoint + suffix, {
              label: `apic ${entryPoint}${suffix}`,
              layout: 'auto',
              compute: {
                module,
                entryPoint,
                constants: {
                  USE_GRAVITY_FIELDS: Number(fields),
                  USE_TANK_MOTION: Number(motion),
                  USE_SHAPE_DYNAMICS: 1,
                },
              },
            });
          }
        }
    }
    for (const entryPoint of MATTER_ENTRIES)
      computePipeline(`${entryPoint}.matter`, {
        label: `apic ${entryPoint} with matter`,
        layout: 'auto',
        compute: { module, entryPoint, constants: { USE_MATTER: 1 } },
      });
    for (const fields of [false, true])
      for (const motion of [false, true]) {
        const suffix = (fields ? '.fields' : '') + (motion ? '.motion' : '') + '.salinity';
        computePipeline('faces' + suffix, {
          label: `apic faces${suffix}`,
          layout: 'auto',
          compute: {
            module,
            entryPoint: 'faces',
            constants: {
              USE_SALINITY: 1,
              USE_GRAVITY_FIELDS: Number(fields),
              USE_TANK_MOTION: Number(motion),
            },
          },
        });
      }
    for (const name of [...this.descriptors.keys()]) {
      const entryPoint = name.split('.')[0];
      for (const variant of materialVariants(entryPoint))
        if (variant.suffix) {
          const constants = {
            USE_GRAVITY_FIELDS: Number(name.includes('.fields')),
            USE_TANK_MOTION: Number(name.includes('.motion')),
            USE_SHAPE_DYNAMICS: Number(name.includes('.shapes')),
            USE_MATTER: Number(name.includes('.matter')),
            USE_SALINITY: Number(name.includes('.salinity')),
            ...variant.constants,
          };
          computePipeline(name + variant.suffix, {
            label: `apic ${name}${variant.suffix}`,
            layout: 'auto',
            compute: { module, entryPoint, constants },
          });
        }
    }
    for (const name of [...this.descriptors.keys()]) {
      const entryPoint = name.split('.')[0];
      if (!WAVE_ENTRIES.includes(entryPoint)) continue;
      computePipeline(name + '.wave', {
        label: `apic ${name} with piston`,
        layout: 'auto',
        compute: {
          module,
          entryPoint,
          constants: {
            USE_WAVE_MAKER: 1,
            USE_GRAVITY_FIELDS: Number(name.includes('.fields')),
            USE_TANK_MOTION: Number(name.includes('.motion')),
            USE_SHAPE_DYNAMICS: Number(name.includes('.shapes')),
            USE_MATTER: Number(name.includes('.matter')),
            USE_SALINITY: Number(name.includes('.salinity')),
            USE_POPULATION: Number(name.includes('.population')),
            USE_OPEN_TOP: Number(name.includes('.open')),
            USE_MATERIAL_DENSITY: Number(name.includes('.materials')),
          },
        },
      });
    }
    // O2: every g2p variant gets a block-ordered twin when the device allows its ninth storage buffer (sortedIndex).
    if (this.sortedG2p)
      for (const name of [...this.descriptors.keys()]) {
        const constants = name.split('.')[0] === 'g2p' ? g2pConstants.get(name) : undefined;
        if (constants)
          request('g2pSorted' + name.slice(3), {
            label: `apic ${name} in block order`,
            layout: 'auto',
            compute: { module, entryPoint: 'g2pSorted', constants },
          });
      }
    if (this.spill?.traceShader) {
      const traceModule = this.device.createShaderModule({
        label: 'apic3d with the spill trace',
        code: this.spill.traceShader(
          particleShader + '\n' + shader + '\n' + shapeContactsShader + '\n' + fixedObstaclesShader,
        ),
      });
      for (const [name, constants] of g2pConstants)
        if (!name.includes('.wave'))
          request('spillTrace' + name.slice(3), {
            label: `apic spill trace ${name}`,
            layout: 'auto',
            compute: { module: traceModule, entryPoint: 'spillTrace', constants },
          });
    }
    computePipeline('weightPressure', {
      label: 'variable density coefficients',
      layout: 'auto',
      compute: { module, entryPoint: 'weightPressure' },
    });
    const parts = Promise.all([
      this.matter.compile(this.particles, this.materials.codes, this.particleMatter),
      this.materials.compile(
        this.particles,
        this.buffers.faceVel,
        this.faceWeight,
        this.buffers.cellType,
        this.particleMatter,
      ),
    ]);
    parts.catch(() => {}); // awaited below, after the source of the solver itself
    const mgModule = this.device.createShaderModule({
      label: 'apic pressure multigrid',
      code: multigridShader,
    });
    faults.push(sourceFaults(mgModule));
    for (const entryPoint of [
      'smoothLevel',
      'residual',
      'coarsenType',
      'fineFillFromPhi',
      'tailCycle',
      'restrictResidual',
      'prolongCorrect',
      'cgInit',
      'cgInitMax',
      'partialMax',
      'partialRZ',
      'partialPQ',
      'reduceInit',
      'reduceRZ',
      'reducePQ',
      'reduceResidual',
      'cgUpdateP',
      'cgApply',
      'cgApplyPQ',
      'cgUpdateXR',
      'cgUpdateXRMax',
    ]) {
      request(`mg.${entryPoint}`, {
        label: `apic mg ${entryPoint}`,
        layout: 'auto',
        compute: { module: mgModule, entryPoint },
      });
      if (UNIT_MG_ENTRIES.includes(`mg.${entryPoint}`))
        request(`mg.${entryPoint}.unit`, {
          label: `apic mg ${entryPoint} unit fractions`,
          layout: 'auto',
          compute: { module: mgModule, entryPoint, constants: { UNIT_FINE_WEIGHTS: 1 } },
        });
    }
    const opening = this.compileNow(openingPipelines(this.solverShape(), this.openingState(), strokeSoon));
    opening.catch(() => {}); // awaited below, after the sources
    // A refusal leaves no request behind unobserved.
    const refuse = async (detail: string): Promise<Result<void>> => {
      await Promise.allSettled([opening]);
      return refusal('faulted', detail);
    };
    for (const fault of await Promise.all(faults)) if (fault) return refuse(fault);
    try {
      await parts;
    } catch (error) {
      return refuse(error instanceof Error ? error.message : String(error));
    }
    await opening;
    const b = this.buffers,
      P = this.params[0];
    const bind = (
      entry: string,
      key: string,
      slots: Record<number, BufferView | GPUTextureView | GPUSampler>,
      pipelineBase = entry,
    ): void => {
      // Independent scalar state keeps the pressure diagnostic without a copy/pass boundary before density CG.
      if (entry.startsWith('mg.') && slots[14] === this.cgBuffers.scalars && !key.endsWith('.density')) {
        bind(entry, key + '.density', { ...slots, 14: this.pcgStatus });
      }
      if (entry.startsWith('mg.') && key.endsWith('.density') && slots[14] === this.cgBuffers.scalars)
        slots = { ...slots, 14: this.pcgStatus };
      let baseSuffixes = GRAVITY_ENTRIES.includes(entry)
        ? ['', '.fields', '.motion', '.fields.motion']
        : UNIT_MG_ENTRIES.includes(entry)
          ? ['', '.unit']
          : [''];
      if (entry === 'faces') baseSuffixes = [...baseSuffixes, ...baseSuffixes.map((s) => s + '.salinity')];
      if (MATTER_ENTRIES.includes(entry)) baseSuffixes.push('.matter');
      const suffixes = SHAPE_ENTRIES.includes(entry)
        ? [...baseSuffixes, ...baseSuffixes.map((s) => s + '.shapes')]
        : baseSuffixes;
      const allSuffixes = suffixes.flatMap((base) => materialVariants(entry).map((v) => base + v.suffix));
      for (const suffix of WAVE_ENTRIES.includes(entry)
        ? [...allSuffixes, ...allSuffixes.map((s) => s + '.wave')]
        : allSuffixes) {
        const pipeline = pipelineBase + suffix;
        if (!this.descriptors.has(pipeline) && pipelineBase !== entry) continue; // twins exist per variant
        const resources = {
          ...slots,
          ...(GRAVITY_ENTRIES.includes(entry) ? { 33: this.motionBuffer } : {}),
          ...(entry === 'scatterIndices' ? { 1: this.particles } : {}),
          ...(WAVE_ENTRIES.includes(entry) ? { 40: this.waveMakerBuffer } : {}),
          ...(FIXED_ENTRIES.includes(entry) ? { 41: this.fixedUniform ?? this.fixedPlaceholder!, 52: (this.rockTexture ?? this.shapeField).createView() } : {}),
          ...(entry === 'faces' || entry === 'densityMean' || entry === 'densityRhs' || entry === 'densityResidualRhs' || entry === 'classifySurface' || entry === 'levelSet'
            ? { 42: (this.fixedTexture ?? this.shapeField).createView() }
            : {}),
          ...(entry === 'g2p'
            ? {
                43: (this.fixedNear ?? this.shapeField).createView(),
                45: (this.fixedGhost?.[0] ?? this.shapeField).createView(),
                46: (this.fixedGhost?.[1] ?? this.shapeField).createView(),
              }
            : {}),
          ...(entry === 'project' || entry === 'weightPressure' ? { 38: this.sealedAir?.matter ?? this.materials.grid } : {}),
        };
        this.bindings.set(key + suffix, {
          pipeline,
          entries: Object.entries(resources).map(([binding, resource]) => ({
            binding: Number(binding),
            resource: resource instanceof GPUBuffer ? { buffer: resource } : (resource as GPUBindingResource),
          })),
        });
      }
    };
    bind('reframeParticles', 'reframeParticles', { 0: P, 1: this.particles, 33: this.motionBuffer });
    bind('reframeBodies', 'reframeBodies', {
      0: P,
      10: this.bodyBuffer,
      23: this.poseBuffer,
      33: this.motionBuffer,
    });
    bind('applyImpulses', 'applyImpulses', { 0: P, 1: this.particles, 9: this.impulseBuffer });
    bind('applyBrush', 'applyBrush', { 0: P, 1: this.particles, 51: this.brushBuffer });
    bind('p2g', 'p2g', { 0: P, 1: this.particles, 2: b.faceAcc, 3: b.cellCount, 29: b.phiSum });
    const S = this.sortBuffers;
    bind('binParticles', 'binParticles', { 0: P, 1: this.particles, 19: S.blockCount, 21: S.particleBin });
    bind('scanBlocks', 'scanBlocks', { 0: P, 19: S.blockCount, 20: S.blockStart });
    bind('scatterIndices', 'scatterIndices', {
      0: P,
      19: S.blockCount,
      20: S.blockStart,
      21: S.particleBin,
      22: S.sortedIndex,
    });
    bind('p2gTiled', 'p2gTiled', {
      0: P,
      1: this.particles,
      2: b.faceAcc,
      3: b.cellCount,
      29: b.phiSum,
      19: S.blockCount,
      20: S.blockStart,
      22: S.sortedIndex,
    });
    if (this.fixedUniform && this.fixedNear)
      bind('fixedNearInit', 'fixedNearInit', {
        0: P,
        41: this.fixedUniform,
        44: this.fixedNear.createView(),
        52: (this.rockTexture ?? this.shapeField).createView(),
      });
    if (this.fixedUniform && this.fixedNear && this.fixedGhost)
      bind('fixedGhostFaces', 'fixedGhostFaces', {
        0: P,
        4: b.faceVel,
        12: b.faceVelOld,
        40: this.waveMakerBuffer,
        41: this.fixedUniform,
        43: this.fixedNear.createView(),
        47: this.fixedGhost[0].createView(),
        48: this.fixedGhost[1].createView(),
        52: (this.rockTexture ?? this.shapeField).createView(),
      });
    if (this.fixedUniform)
      bind('fixedGhostP2g', 'fixedGhostP2g', {
        0: P,
        1: this.particles,
        2: b.faceAcc,
        41: this.fixedUniform,
        52: (this.rockTexture ?? this.shapeField).createView(),
      });
    bind('levelSet', 'levelSet', {
      0: P,
      3: b.cellCount,
      7: b.cellType,
      10: this.bodyBuffer,
      23: this.poseBuffer,
      24: this.shapeField.createView(),
      25: this.shapeSampler,
      29: b.phiSum,
      30: b.phiNext,
      39: b.densityRhs,
    });
    bind('redistanceInit', 'redistanceInit', { 0: P, 7: b.cellType, 8: b.phiNext, 30: b.phi });
    bind('redistance', 'redistanceAB', { 0: P, 7: b.cellType, 8: b.phi, 30: b.phiNext });
    bind('redistance', 'redistanceBA', { 0: P, 7: b.cellType, 8: b.phiNext, 30: b.phi });
    bind('classifySurface', 'classifySurface', { 0: P, 7: b.cellType, 8: b.phi });
    const densityCells = {
      0: P,
      2: b.faceAcc,
      7: b.cellType,
      8: b.phi,
      10: this.bodyBuffer,
      // O3: the open part of the kernels beside a body comes from its shape.
      23: this.poseBuffer,
      24: this.shapeField.createView(),
      25: this.shapeSampler,
      // O3: the mean error of the bulk, summed by densityMean and corrected by densityRhs in the same quantum.
      49: b.densityMean,
      // O3: calming water reads its density from the particle count of each cell (apic3d.wgsl cellDensity).
      3: b.cellCount,
    };
    bind('densityMean', 'densityMean', densityCells);
    bind('densityRhs', 'densityRhs', { ...densityCells, 6: b.densityRhs });
    if ((this.tier.densityMode ?? 'baseline') !== 'baseline') {
      bind('addDensityDivergence', 'addDensityDivergence', {
        0: P,
        6: b.rhs,
        7: b.cellType,
        37: b.densityRhs,
      });
    }
    if (this.tier.densityMode === 'residual') {
      bind('densityResidualRhs', 'densityResidualRhs', { ...densityCells, 6: b.densityRhs });
    }
    bind('massLevel', 'massLevel', {
      0: P,
      3: b.cellCount,
      7: b.cellType,
      10: this.bodyBuffer,
      23: this.poseBuffer,
      24: this.shapeField.createView(),
      25: this.shapeSampler,
      50: this.massLevelTexture.createView(),
    });
    bind('densityShift', 'densityShift', {
      6: b.densityRhs,
      0: P,
      5: b.densityPressure,
      7: b.cellType,
      8: b.phi,
      27: this.faceWeight,
      31: b.faceShift,
    });
    const B = this.bodyBuffer,
      BF = this.bodyForceBuffer;
    const shape = { 23: this.poseBuffer, 24: this.shapeField.createView(), 25: this.shapeSampler };
    bind('applyShift', 'applyShift', {
      0: P,
      1: this.particles,
      3: b.cellCount,
      10: B,
      31: b.faceShift,
      ...shape,
    });
    const cut = { 27: this.faceWeight, 28: this.faceSolid };
    bind('faces', 'faces', {
      0: P,
      2: b.faceAcc,
      4: b.faceVel,
      7: b.cellType,
      10: B,
      12: b.faceVelOld,
      32: this.gravityFieldBuffer,
      35: this.matter.view().view,
      36: this.matter.occupancyView,
      ...shape,
      ...cut,
    });
    bind('cells', 'cells', { 0: P, 4: b.faceVel, 5: b.pressure, 6: b.rhs, 7: b.cellType, 8: b.phi, ...cut });
    for (const colour of [0, 1])
      bind('pressureSweep', `pressure${colour}`, {
        0: this.params[colour],
        5: b.pressure,
        6: b.rhs,
        7: b.cellType,
        8: b.phi,
        27: this.faceWeight,
      });
    bind('project', 'project', {
      0: P,
      4: b.faceVel,
      5: b.pressure,
      7: b.cellType,
      8: b.phi,
      27: this.faceWeight,
    });
    bind('weightPressure', 'weightPressure', { 0: P, 27: this.faceWeight });
    bind('diagnoseDivergence', 'diagnoseDivergence', {
      0: P,
      4: b.faceVel,
      6: b.rhs,
      7: b.cellType,
      18: this.divergenceBuffer,
      ...cut,
    });
    bind('accumulateBodyForces', 'accumulateBodyForces', {
      0: P,
      5: b.pressure,
      7: b.cellType,
      10: B,
      11: BF,
      ...shape,
    });
    const [EA, EB] = this.pressureExt;
    bind('extendPressure', 'extendInit', {
      0: this.params[2],
      5: b.pressure,
      7: b.cellType,
      8: b.phi,
      10: B,
      ...shape,
      14: EB,
      15: EA,
      32: this.gravityFieldBuffer,
    });
    bind('extendPressure', 'extendAB', {
      0: P,
      5: b.pressure,
      7: b.cellType,
      8: b.phi,
      10: B,
      ...shape,
      14: EA,
      15: EB,
      32: this.gravityFieldBuffer,
    });
    bind('extendPressure', 'extendBA', {
      0: P,
      5: b.pressure,
      7: b.cellType,
      8: b.phi,
      10: B,
      ...shape,
      14: EB,
      15: EA,
      32: this.gravityFieldBuffer,
    });
    for (const [key, buffer] of [
      ['surfaceA', EA],
      ['surfaceB', EB],
    ] as const) {
      bind('bodySurfaceForces', key, {
        0: P,
        4: b.faceVel,
        10: B,
        14: buffer,
        16: this.bodySurfaceForce,
        23: this.poseBuffer,
        26: this.shapeSamples,
        34: this.shapeTraction,
      });
    }
    const C = this.cgBuffers;
    this.mgBuffers.forEach((level, l) => {
      const coarse = this.mgBuffers[l + 1],
        phi = b.phi;
      for (const colour of [0, 1] as const)
        bind('mg.smoothLevel', `mg.smooth.${l}.${colour}`, {
          0: level.params[colour],
          1: level.type,
          2: level.value,
          3: level.rhs,
          8: phi,
          14: C.scalars,
          16: level.fill,
          24: this.faceWeight,
        });
      if (l === 0)
        bind('mg.fineFillFromPhi', 'mg.fill.0', {
          0: level.params[0],
          1: level.type,
          8: phi,
          16: level.fill,
        });
      if (!coarse) return;
      bind('mg.residual', `mg.residual.${l}`, {
        0: level.params[0],
        1: level.type,
        2: level.value,
        3: level.rhs,
        4: level.residual,
        8: phi,
        14: C.scalars,
        16: level.fill,
        24: this.faceWeight,
      });
      bind('mg.coarsenType', `mg.coarsenType.${l}`, {
        0: level.params[0],
        1: level.type,
        5: coarse.type,
        16: level.fill,
        17: coarse.fill,
      });
      bind('mg.restrictResidual', `mg.restrictResidual.${l}`, {
        0: level.params[0],
        1: level.type,
        4: level.residual,
        5: coarse.type,
        6: coarse.value,
        7: coarse.rhs,
        14: C.scalars,
      });
      bind('mg.prolongCorrect', `mg.prolongCorrect.${l}`, {
        0: level.params[0],
        1: level.type,
        2: level.value,
        5: coarse.type,
        6: coarse.value,
        14: C.scalars,
      });
    });
    const M = this.mgPacked;
    bind('mg.tailCycle', 'mg.tail', {
      14: C.scalars,
      18: this.mgTail.uniform,
      19: M.type,
      20: M.value,
      21: M.rhs,
      22: M.residual,
      23: M.fill,
    });
    const G0 = this.mgBuffers[0].params[0];
    bind('mg.cgInit', 'cg.init', {
      0: G0,
      1: b.cellType,
      2: b.pressure,
      3: b.rhs,
      8: b.phi,
      9: C.r,
      10: C.z,
      24: this.faceWeight,
    });
    for (const entry of ['partialMax', 'partialRZ', 'partialPQ'])
      bind(`mg.${entry}`, `cg.${entry}`, {
        0: G0,
        1: b.cellType,
        3: b.rhs,
        9: C.r,
        10: C.z,
        11: C.p,
        12: C.q,
        13: C.partials,
        15: C.zPrev,
      });
    for (const entry of ['reduceInit', 'reduceRZ', 'reducePQ', 'reduceResidual']) {
      const slots: Record<number, BufferView> = { 0: G0, 13: C.partials, 14: C.scalars };
      bind(`mg.${entry}`, `cg.${entry}`, slots);
    }
    bind('mg.cgUpdateP', 'cg.updateP', { 0: G0, 10: C.z, 11: C.p, 14: C.scalars, 15: C.zPrev });
    bind('mg.cgApply', 'cg.apply', {
      0: G0,
      1: b.cellType,
      2: b.pressure,
      8: b.phi,
      11: C.p,
      12: C.q,
      14: C.scalars,
      24: this.faceWeight,
    });
    bind('mg.cgUpdateXR', 'cg.updateXR', { 0: G0, 2: b.pressure, 9: C.r, 11: C.p, 12: C.q, 14: C.scalars });
    // S4: the density projection runs the same CG on its own unknown and right-hand side.
    bind('mg.cgInit', 'cg.init.density', {
      0: G0,
      1: b.cellType,
      2: b.densityPressure,
      3: b.densityRhs,
      8: b.phi,
      9: C.r,
      10: C.z,
      24: this.faceWeight,
    });
    for (const entry of ['partialMax', 'partialRZ', 'partialPQ'])
      bind(`mg.${entry}`, `cg.${entry}.density`, {
        0: G0,
        1: b.cellType,
        3: b.densityRhs,
        9: C.r,
        10: C.z,
        11: C.p,
        12: C.q,
        13: C.partials,
        15: C.zPrev,
      });
    bind('mg.cgApply', 'cg.apply.density', {
      0: G0,
      1: b.cellType,
      2: b.densityPressure,
      8: b.phi,
      11: C.p,
      12: C.q,
      14: C.scalars,
      24: this.faceWeight,
    });
    bind('mg.cgUpdateXR', 'cg.updateXR.density', {
      0: G0,
      2: b.densityPressure,
      9: C.r,
      11: C.p,
      12: C.q,
      14: C.scalars,
    });
    for (const [suffix, value, rhs] of [
      ['', b.pressure, b.rhs],
      ['.density', b.densityPressure, b.densityRhs],
    ] as const) {
      bind('mg.cgInitMax', `cg.initMax${suffix}`, {
        0: G0,
        1: b.cellType,
        2: value,
        3: rhs,
        8: b.phi,
        9: C.r,
        10: C.z,
        13: C.partials,
        24: this.faceWeight,
      });
      bind('mg.cgApplyPQ', `cg.applyPQ${suffix}`, {
        0: G0,
        1: b.cellType,
        2: value,
        8: b.phi,
        11: C.p,
        12: C.q,
        13: C.partials,
        14: C.scalars,
        24: this.faceWeight,
      });
      bind('mg.cgUpdateXRMax', `cg.updateXRMax${suffix}`, {
        0: G0,
        1: b.cellType,
        2: value,
        3: rhs,
        9: C.r,
        11: C.p,
        12: C.q,
        13: C.partials,
        14: C.scalars,
      });
    }
    bind('integrateBodies', 'integrateBodies', {
      0: P,
      4: b.faceVel,
      10: B,
      11: BF,
      17: this.bodyForceLast,
      16: this.bodySurfaceForce,
      ...shape,
      26: this.shapeSamples,
      32: this.gravityFieldBuffer,
    });
    bind('g2p', 'g2p', {
      0: P,
      1: this.particles,
      3: b.cellCount,
      4: b.faceVel,
      7: b.cellType,
      8: b.phi,
      10: B,
      12: b.faceVelOld,
      ...shape,
    });
    if (this.sortedG2p)
      bind(
        'g2p',
        'g2pSorted',
        {
          0: P,
          1: this.particles,
          3: b.cellCount,
          4: b.faceVel,
          7: b.cellType,
          8: b.phi,
          10: B,
          12: b.faceVelOld,
          22: S.sortedIndex,
          ...shape,
        },
        'g2pSorted',
      );
    if (this.spill?.observer) {
      bind(
        'g2p',
        'spillTrace',
        {
          0: P,
          1: this.spill.observer.traced,
          3: b.cellCount,
          4: b.faceVel,
          7: b.cellType,
          8: b.phi,
          10: B,
          12: b.faceVelOld,
          ...shape,
        },
        'spillTrace',
      );
      await this.spill.observer.compile();
    }
    await this.spill?.transfer?.compile(
      this.particles,
      this.spill.observer?.records ?? null,
      this.materials.codes,
      this.materials.overflow,
    );
    this.bindings.set('surfaceHeight', {
      pipeline: 'surfaceHeight',
      entries: [
        { binding: 0, resource: { buffer: P } },
        { binding: 7, resource: { buffer: b.cellType } },
        { binding: 8, resource: { buffer: b.phi } },
        { binding: 13, resource: this.surfaceTexture.createView() },
      ],
    });
    return success(undefined);
  }

  private solverShape(): SolverShape {
    return {
      tiled: (this.tier.transfer ?? 'scatter') === 'tiled',
      sortedG2p: this.sortedG2p,
      fixedBoxes: this.fixedUniform !== null,
      spillTrace: this.spill?.traceShader != null,
      pressureSolver: this.tier.pressureSolver ?? 'sor',
      fusedCg: this.tier.fusedCg === true,
      unitFineWeights: this.tier.unitFineWeights === true,
      surfaceForces: this.tuning.bodyForces === 'surface',
    };
  }
  private get shapedBodies(): boolean {
    return (
      this.shapes !== null &&
      this.bodySpecs.some(
        (body) => body && (body.visual ?? 0) >= 1 && (body.visual ?? 0) <= this.shapes!.count,
      )
    );
  }
  private variantState(motion: boolean, shaped: boolean, piston: boolean): VariantState {
    return {
      gravityFields: this.hasGravityFields,
      motion,
      bodies: this.bodySlots > 0,
      shaped,
      matter: this.matter.active,
      salinity: this.matter.salinity,
      population: this.materials.population,
      openTop: this.materials.openTop,
      physics: this.materials.physics,
      sealedAir: this.sealedAir !== null,
      piston,
    };
  }
  /** The first quantum's state; the scene's piston and its taps are only set up once the solver is compiled. */
  private openingState(): VariantState {
    const state = this.variantState(
        this.motion.active(this.ticks),
        this.shapedBodies,
        this.waveMakerClock.active || this.scene.waveMaker !== undefined,
      ),
      poured = this.scene.emitters.filter((e) => e.enabled && e.massKgPerSecond > 0).map((e) => e.fluidMaterialId);
    return {
      ...state,
      population: state.population || (poured.length > 0 && !this.materials.recirculating),
      physics: state.physics || poured.some((id) => (materialCode(id) ?? 0) >= 3 || id === 'eau-salee'),
    };
  }
  /** Compiles the missing ones among these pipelines, side by side. */
  private async compileNow(names: readonly string[]): Promise<void> {
    await Promise.all(
      names.map(async (name) => {
        const descriptor = this.descriptors.get(name);
        if (!descriptor || this.pipelines.has(name)) return;
        const pipeline = await this.device.createComputePipelineAsync(descriptor);
        // One asked for meanwhile by a quantum is kept: its groups are made from its own layout.
        if (!this.pipelines.has(name)) this.pipelines.set(name, pipeline);
      }),
    );
  }
  /**
   * The kernels the scene did not open with, once its first image is shown: a few at a time, so that pictures pass in
   * between, and first the ones the visitor's next action calls for. A solver nobody asks this of compiles them on demand.
   */
  async compileRest(): Promise<void> {
    const names = compileOrder([...this.descriptors.keys()], this.solverShape(), this.openingState());
    for (let i = 0; i < names.length && !this.disposed; i += REST_BATCH)
      try {
        await this.compileNow(names.slice(i, i + REST_BATCH));
      } catch (error) {
        if (!this.disposed) throw error;
      }
  }
  private pipelineOf(name: string): GPUComputePipeline {
    const ready = this.pipelines.get(name);
    if (ready) return ready;
    const descriptor = this.descriptors.get(name);
    if (!descriptor) throw new Error(`No solver kernel is named ${name}`);
    const pipeline = this.device.createComputePipeline(descriptor);
    this.pipelines.set(name, pipeline);
    this.lateCompiles.push(name);
    return pipeline;
  }
  private groupOf(key: string): GPUBindGroup {
    const ready = this.groups.get(key);
    if (ready) return ready;
    const binding = this.bindings.get(key);
    if (!binding) throw new Error(`No solver bindings are named ${key}`);
    const group = this.device.createBindGroup({
      label: `apic ${key}`,
      layout: this.pipelineOf(binding.pipeline).getBindGroupLayout(0),
      entries: binding.entries,
    });
    this.groups.set(key, group);
    return group;
  }

  /** Queues a smooth velocity kick (SI). Consumed by the next encoded quantum; at most 16 per quantum. */
  impulse(centerMetres: Vec3, radiusMetres: number, deltaVelocityMPerSecond: Vec3): Result<void> {
    if (
      ![...centerMetres, radiusMetres, ...deltaVelocityMPerSecond].every(Number.isFinite) ||
      radiusMetres <= 0
    )
      return refusal('invalid-input', 'Impulse must be finite with a positive radius');
    if (this.pendingImpulses.length >= MAX_IMPULSES)
      return refusal('busy', 'Too many impulses for one quantum');
    const logged = this.record({
      kind: 'impulse',
      center: centerMetres,
      radius: radiusMetres,
      delta: deltaVelocityMPerSecond,
    });
    if (!logged.ok) return logged;
    const dx = this.layout.dxMetres;
    this.pendingImpulses.push({
      centerCells: toCells(this.layout, centerMetres),
      radiusCells: radiusMetres / dx,
      deltaCells: deltaVelocityMPerSecond.map((v) => v / dx) as unknown as Vec3,
    });
    return success(undefined);
  }

  /** K3: starts, moves or lets go (null) the held gesture; it acts on every quantum until then. */
  setBrush(spec: BrushSpec | null): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    if (spec) {
      if (this.band) return refusal('unsupported', 'Held gestures are not supported with the narrow band');
      const checked = checkBrush(spec);
      if (!checked.ok) return checked;
    } else if (!this.brushClock.held) return success(undefined);
    const logged = this.record({ kind: 'brush', value: spec });
    if (!logged.ok) return logged;
    this.brushClock.set(spec, this.ticks);
    return success(undefined);
  }
  /** Lot 7: plays a gesture again and again from now on, until null; the hand can act meanwhile. */
  repeatGesture(tape: GestureTape | null): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    if (tape) {
      if (this.band) return refusal('unsupported', 'Repeated gestures are not supported with the narrow band');
      const checked = checkTape(tape);
      if (!checked.ok) return checked;
    } else if (!this.gestureLoop.active) return success(undefined);
    const logged = this.record({ kind: 'repeat', value: tape });
    if (!logged.ok) return logged;
    this.gestureLoop.set(tape && structuredClone(tape), this.ticks);
    return success(undefined);
  }
  /** K8: sends a sluice gate to a stop (0: closed); it gets there one stop at a time. */
  setValve(stop: number, gate = 0): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    const clock = this.valves[gate]?.clock;
    if (!clock) return refusal('unsupported', 'This scene has no such sluice gate');
    const target = clampStop(stop, clock.stops);
    if (target === clock.target) return success(undefined);
    const logged = this.record({ kind: 'valve', gate, value: target });
    if (!logged.ok) return logged;
    clock.set(target);
    return success(undefined);
  }
  /** A gate: the stop it was sent to, and where it is drawn, in stops. */
  valveNow(gate = 0, ticks = this.ticks): { readonly target: number; readonly shown: number } | null {
    const clock = this.valves[gate]?.clock;
    return clock ? { target: clock.target, shown: clock.shown(ticks) } : null;
  }
  /** Puts a gate where the solver's clock has it: its box, the cells it cuts, then the nearest box of every face. */
  private placeValve(encoder: GPUCommandEncoder, gate: number, stop: number): void {
    const valve = this.valves[gate];
    if (valve.placed === stop) return;
    const { region, bytesPerRow, stride } = valve.stops,
      box = FIXED_BOX_HEADER_BYTES + valve.stops.gate * FIXED_BOX_STRIDE_BYTES;
    // Its own box only: another gate may stand elsewhere than in this table.
    encoder.copyBufferToBuffer(valve.upload, stop * stride + box, this.fixedUniform!, box, FIXED_BOX_STRIDE_BYTES);
    encoder.copyBufferToTexture(
      {
        buffer: valve.upload,
        offset: stop * stride + FIXED_CUTS_OFFSET,
        bytesPerRow,
        rowsPerImage: region.size[1],
      },
      { texture: this.fixedTexture!, origin: [...region.origin] },
      [...region.size],
    );
    valve.placed = stop;
    this.fixedNearReady = false;
  }
  private findNearestFixed(encoder: GPUCommandEncoder): void {
    if (!this.fixedNear || this.fixedNearReady) return;
    const pass = encoder.beginComputePass({ label: 'fixed nearest box per face node' }),
      d = this.layout.dims;
    pass.setPipeline(this.pipelineOf('fixedNearInit'));
    pass.setBindGroup(0, this.groupOf('fixedNearInit'));
    pass.dispatchWorkgroups(
      Math.ceil((d[0] + 1) / 4),
      Math.ceil((d[1] + 1) / 4),
      Math.ceil((d[2] + 1) / 4),
    );
    pass.end();
    this.fixedNearReady = true;
  }
  get repeatingGesture(): boolean {
    return this.gestureLoop.active;
  }
  get repeatedTape(): GestureTape | null {
    return this.gestureLoop.save()?.tape ?? null;
  }

  /** Queue-ordered replacement; no simulation step, partial update or caller-owned memory is retained. */
  setFields(fields: readonly GravityField[]): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    const encoded = encodeGravityFields(fields, this.scene, this.layout);
    if (!encoded.ok) return encoded;
    const logged = this.record({ kind: 'fields', value: fields });
    if (!logged.ok) return logged;
    this.fieldState = Array.from(new Uint8Array(encoded.value));
    this.liveFields = structuredClone(fields);
    this.device.queue.writeBuffer(this.gravityFieldBuffer, 0, encoded.value);
    this.hasGravityFields = new Uint32Array(encoded.value)[0] > 0;
    return success(undefined);
  }

  /** Only the centre's three f32 values are uploaded. Order and all other field parameters are retained. */
  moveField(id: string, centerMetres: Vec3): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    const update = fieldCenterUpdate(this.liveFields, id, centerMetres, this.scene, this.layout);
    if (!update.ok) return update;
    const logged = this.record({ kind: 'moveField', id, centerMetres });
    if (!logged.ok) return logged;
    this.liveFields = this.liveFields.map((field, i) =>
      i === update.value.index ? { ...field, centerMetres: [...centerMetres] } : field,
    );
    const { byteOffset, cells } = update.value;
    if (byteOffset !== null) {
      const bytes = new Uint8Array(cells.buffer);
      bytes.forEach((b, i) => {
        this.fieldState[byteOffset + i] = b;
      });
      this.device.queue.writeBuffer(this.gravityFieldBuffer, byteOffset, cells);
    }
    return success(undefined);
  }

  setWaveMaker(spec: WaveMakerSpec | null): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    const checked = this.waveMakerClock.checkSet(spec, this.ticks);
    if (!checked.ok) return checked;
    if (
      spec &&
      2 * spec.amplitudeMetres + this.layout.dxMetres > this.layout.tank.max[0] - this.layout.tank.min[0]
    )
      return refusal('invalid-input', 'Piston stroke must leave at least one fluid grid cell');
    const logged = this.record({ kind: 'waveMaker', value: spec });
    if (!logged.ok) return logged;
    if (spec) this.leaveBand();
    this.waveMakerClock.set(spec, this.ticks);
    return success(undefined);
  }
  pulseWaveMaker(spec: WaveMakerPulseSpec): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    const checked = this.waveMakerClock.checkPulse(spec, this.ticks);
    if (!checked.ok) return checked;
    if (spec.strokeMetres + this.layout.dxMetres > this.layout.tank.max[0] - this.layout.tank.min[0])
      return refusal('invalid-input', 'Piston stroke must leave at least one fluid grid cell');
    const logged = this.record({ kind: 'waveMakerPulse', value: spec });
    if (!logged.ok) return logged;
    this.leaveBand();
    return this.waveMakerClock.pulse(spec, this.ticks);
  }
  /** `ticks` may fall between two states, for a picture of slow motion; so may those of the tank and the gates. */
  waveMaker(ticks = this.ticks) {
    return this.waveMakerClock.at(ticks);
  }
  /** From a value of `rockPush` to newtons: p_SI = p rho dx^2 over dx^2 of face. */
  get pushNewtonsPerUnit(): number {
    return this.liquidDensity * this.layout.dxMetres ** 4;
  }
  /** Opens the tank's rim (water going over it leaves and is counted) or closes it again; journaled for the rewind. */
  setOverflow(open: boolean): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    if (open && !this.materials.canOpenTop) return refusal('unsupported', 'The tank has no open top');
    const logged = this.record({ kind: 'overflow', value: open });
    if (!logged.ok) return logged;
    if (open) this.leaveBand();
    this.materials.setOpenTop(open);
    // Closed again: the box may no longer be smaller than its water. A replay reads this from its own `box` command.
    if (!open && !this.replaying && this.boxTarget !== DEFAULT_BOX_FRACTIONS) this.setBox({});
    return success(undefined);
  }
  get overflowOpen(): boolean {
    return this.materials.openTop;
  }

  /** Any direction, including zero (weightlessness). SI m/s². */
  setGravity(gravityMPerSecond2: Vec3): Result<void> {
    if (!gravityMPerSecond2.every(Number.isFinite) || Math.hypot(...gravityMPerSecond2) > 100)
      return refusal('invalid-input', 'Gravity must be finite and at most 100 m/s²');
    const logged = this.record({ kind: 'gravity', value: gravityMPerSecond2 });
    if (!logged.ok) return logged;
    this.gravityCells = gravityMPerSecond2.map((g) => g / this.layout.dxMetres) as unknown as Vec3;
    this.writeParams(0);
    return success(undefined);
  }

  setShake(shake: ShakeSpec | null): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    const previous = this.motion.save(),
      result = this.motion.setShake(shake, this.ticks);
    if (!result.ok) return result;
    const logged = this.record({ kind: 'shake', value: shake });
    if (!logged.ok) this.motion.restore(previous);
    return logged;
  }
  setRotation(omega: number): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    const previous = this.motion.save(),
      old = this.motion.omega,
      result = this.motion.setRotation(omega, this.ticks);
    if (!result.ok) return result;
    const logged = this.record({ kind: 'rotation', value: omega });
    if (!logged.ok) {
      this.motion.restore(previous);
      return logged;
    }
    if (result.ok) this.pendingDeltaOmega += omega - old;
    return result;
  }
  tankMotion(ticks = this.ticks): TankMotion {
    return this.motion.at(ticks);
  }
  get tankMotionActive(): boolean {
    return this.motion.omega !== 0 || this.motion.active(this.ticks);
  }

  /** Queue a bounded additive pigment fraction in an SI sphere; applied once in the next quantum. */
  paintDye(request: DyeRequest): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    const checked = checkDye(request);
    if (!checked.ok) return checked;
    if (request.amount === 0) return success(undefined);
    if (this.matter.pendingCount >= 16) return refusal('busy', 'At most 16 dye spheres per quantum');
    const logged = this.record({ kind: 'dye', value: request });
    if (!logged.ok) return logged;
    this.leaveBand();
    this.matter.queuePaint(checked.value);
    return success(undefined);
  }
  dyeView(): DyeVolumeView {
    return this.matter.view();
  }
  /** True once a scene carries pigment or salt, or ink was painted: the renderer then reads the dye volume. */
  get dyeActive(): boolean {
    return this.matter.active;
  }
  private glow: GlowField | null = null;
  /**
   * K2: water that lights up where it moves (GlowField.ts), for the display only. Asked for once, before the rewind starts
   * recording. The narrow band keeps its particles in another order: not supported there.
   */
  async enableGlow(spec: GlowFieldSpec): Promise<Result<void>> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    if (this.glow || this.history) return refusal('busy', 'The glow must be enabled once, before the rewind');
    if (this.band) return refusal('unsupported', 'The glow is not supported with the narrow band');
    const glow = new GlowField(this.device, this.layout, this.materials.capacity, this.quantumSeconds, spec);
    try {
      await glow.compile(this.particles, this.materials.codes);
    } catch (error) {
      glow.dispose();
      return refusal('faulted', String(error));
    }
    if (this.disposed) {
      glow.dispose();
      return refusal('disposed', 'APIC solver is disposed');
    }
    glow.timings = this.timing;
    this.spill?.transfer?.enableGlow({
      keptPerQuantum: Math.exp(-this.quantumSeconds / spec.decaySeconds),
      risePerQuantum: 1 - Math.exp(-this.quantumSeconds / (spec.riseSeconds ?? GLOW_RISE_SECONDS)),
      speeds: spec.trigger === 'speed' ? spec.range : GLOW_RANGES.speed, // one cell deep, it has no strain to read
    });
    this.glow = glow;
    const encoder = this.device.createCommandEncoder({ label: 'initial glow volume' });
    glow.publish(encoder);
    this.device.queue.submit([encoder.finish()]);
    return success(undefined);
  }
  glowView(): GlowView | null {
    return this.glow?.view() ?? null;
  }
  readMatterCells(withSums = false) {
    return this.matter.readCells(withSums);
  }
  private waterCounter: WaterCounter | null = null;
  /** Expert mode: the particles found in the tank, one by one; `count` says how many were ever made. */
  readWaterFound(): Promise<number> {
    this.waterCounter ??= new WaterCounter(this.device, this.layout.dims, this.particles);
    return this.waterCounter.read(this.count);
  }
  private pressureOut: PressureExport | null = null;
  /** Lot 1: the solver pressure in pascals (gauge), refreshed by encodePressureExport; created on first use. */
  pressureView(): DyeVolumeView {
    return this.pressureExport().view();
  }
  /** Copies the last projected pressure into the pressure texture (after the quanta of a frame). */
  encodePressureExport(encoder: GPUCommandEncoder): void {
    this.pressureExport().encode(encoder);
  }
  /** The texture behind pressureView, for a probe readback. */
  pressureTexture(): GPUTexture {
    return this.pressureExport().source;
  }
  private pressureExport(): PressureExport {
    this.pressureOut ??= new PressureExport(
      this.device,
      this.layout.dims,
      this.layout.originMetres,
      this.layout.dxMetres,
      this.scene.fluidMaterials[0]?.densityKgPerM3 ?? 998.2,
      { ...this.buffers, faceWeight: this.faceWeight, faceSolid: this.faceSolid },
    );
    return this.pressureOut;
  }
  materialView(): DyeVolumeView {
    return this.materials.view();
  }
  /** True when the scene holds oil or honey, or the tap poured some: the renderer then reads the material volume. */
  get materialsActive(): boolean {
    return this.materials.present;
  }
  readMaterialCells() {
    return this.materials.readCells();
  }
  overflowedLitres() {
    return this.materials.overflowedLitres();
  }
  readOverflow() {
    return this.materials.readOverflow();
  }
  drainEvents() {
    return this.materials.drainEvents();
  }
  pour(request: PourRequest): Result<string> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    const previous = this.materials.saveControls(),
      result = this.materials.start(request, this.ticks);
    if (result.ok) {
      const logged = this.record({ kind: 'pour', value: request });
      if (!logged.ok) {
        this.materials.restoreControls(previous);
        return logged;
      }
      this.leaveBand();
      if (!this.materials.recirculating) this.matter.enablePopulation(this.materials.capacity, this.count); // a pump creates no particle
      if (request.materialId === 'eau-salee') {
        this.matter.salinity = true;
        this.matter.active = true;
      }
    }
    return result;
  }
  stopPour(id: string): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    if (!this.materials.clock.emitters.some((emitter) => emitter.id === id))
      return refusal('invalid-input', 'Unknown tap');
    const logged = this.record({ kind: 'stopPour', id });
    return logged.ok ? this.materials.clock.stop(id) : logged;
  }
  /** Fontaine, diagnostics: particles the recirculation pump moved and was asked for since creation (replays count again). */
  readPump() {
    return this.materials.readPump();
  }
  /** Fontaine: the scene's drains feed its emitters; no reservoir is used. */
  get recirculating(): boolean {
    return this.materials.recirculating;
  }
  pourState() {
    return {
      activeEmitterId: this.materials.clock.emitter?.id ?? null,
      tapEmitterId: this.jets().find((jet) => isVerticalPour(jet.velocityMPerSecond))?.id ?? null,
      remainingParticles: this.materials.capacity - this.count,
      capacity: this.materials.capacity,
      ...(this.materials.recirculating ? { recirculating: true } : {}),
    };
  }
  jets(): readonly JetDescriptor[] {
    return this.materials.clock.emitters.map((e) => jetDescriptor(e.id, e));
  }
  jet(): JetDescriptor | null {
    const last = this.materials.lastJet,
      emitter = last?.request;
    if (!emitter?.velocityMPerSecond) return null;
    return jetDescriptor(
      last!.id,
      emitter,
      this.materials.clock.emitters.some((e) => e.id === last!.id),
    );
  }

  /** Encodes exactly `quanta` fixed quanta. Submit this encoder before the next encodeQuanta (queue uploads). */
  encodeQuanta(encoder: GPUCommandEncoder, quanta: number): void {
    this.encodeTimeline(encoder, quanta);
  }
  /**
   * The same quanta, held in pieces that `submitPieces` sends over the next pictures (liquid/smoothView.ts). The solver
   * counts them as done: what is asked of it meanwhile applies after them, in order (stepQueue.ts). Their buffers are
   * worked in place, so that until the last piece is sent only the renderer's held view may be drawn.
   */
  holdQuanta(quanta: number): void {
    this.finishPieces();
    const pieces: StepPiece[] = [];
    this.pieces = pieces;
    try {
      const last = this.encodeTimeline(this.device.createCommandEncoder({ label: 'apic piece' }), quanta);
      pieces.push({ commands: last.finish(), kind: 'end' });
    } finally {
      this.pieces = null;
    }
    this.steps?.hold(pieces);
  }
  /** What the pieces not sent yet hold, in order (`StepPiece.kind`). */
  get waitingPieces(): readonly string[] {
    return this.steps?.waiting.map((piece) => piece.kind) ?? [];
  }
  submitPieces(count: number): void {
    this.steps?.advance(count);
  }
  finishPieces(): void {
    this.steps?.finish();
  }

  /** Returns the encoder the batch ends in: the given one, unless it was cut in pieces. */
  private encodeTimeline(encoder: GPUCommandEncoder, quanta: number): GPUCommandEncoder {
    if (quanta > 0) this.finishPieces();
    if (this.history && !this.replaying && quanta > 0) {
      if (this.history.bound) {
        // N4: resuming playback after an undo commits the cut rather than replaying undone commands.
        this.truncateTo(this.history.bound);
        this.history.onBranch?.();
      } else if (this.ticks < this.history.head.tick) {
        // Replay is the only slow path: submit at command boundaries so queue uploads stay ordered.
        const pieces = this.pieces;
        this.pieces = null; // the replay submits its own encoders, whole
        this.replayToCursor({ tick: this.ticks + quanta, nextSequence: this.history.journal.sequence });
        this.pieces = pieces;
        return encoder;
      }
    }
    encoder = this.encodeBatch(encoder, quanta);
    if (quanta > 0 && this.history && !this.replaying) {
      this.history.head = { tick: this.ticks, nextSequence: this.history.journal.sequence };
      this.replaySequence = this.history.journal.sequence;
      const latest = this.history.points.at(-1)!;
      if (this.ticks - latest.tick >= this.history.plan.intervalTicks) this.captureCheckpoint(encoder);
    }
    return encoder;
  }
  /**
   * O3 (calm.ts): the calm of each quantum of a batch. A quantum where something drives the water (a pour or pump, the
   * tank shaking or spinning, the piston moving, a held object, a wall on its way) counts as an action; the factors
   * follow from the ticks since the last one. Evaluated per quantum, so batch sizes never change the result.
   */
  private calmSchedule(
    quanta: number,
    emissions: readonly number[],
    boxMoving: readonly boolean[],
  ): CalmFactors[] {
    const held = this.bodySpecs.some((body) => body?.held === true);
    const out: CalmFactors[] = [];
    for (let q = 0; q < quanta; q++) {
      const tick = this.ticks + q,
        piston = this.waveMakerClock.at(tick);
      const driven =
        held ||
        this.gestureLoop.active ||
        this.brushClock.active(tick) ||
        boxMoving[q] ||
        (emissions[q] ?? 0) > 0 ||
        this.motion.omega !== 0 ||
        this.motion.active(tick) ||
        (q === 0 && this.pendingDeltaOmega !== 0) ||
        (piston !== null &&
          (piston.mode !== 'pulse' || piston.phase === 'advancing' || piston.phase === 'returning'));
      if (driven) this.lastActivityTick = tick;
      out.push(
        this.tuning.calm.enabled
          ? calmFactors(tick - this.lastActivityTick, this.quantumSeconds, this.dtSubstep, this.tuning.calm)
          : LIVE,
      );
    }
    return out;
  }
  /** O3: lets water left alone settle (the product) or keeps it live forever (default, as validation benches need). */
  setCalm(enabled: boolean): void {
    const effective = enabled && (this.tier.densityMode ?? 'baseline') === 'baseline';
    this.tuning = { ...this.tuning, calm: { ...this.tuning.calm, enabled: effective } };
  }
  /** O3 expert mode: the live solver settings, and which of them this solver can change. */
  get solverTuning(): {
    readonly tuning: SolverTuning;
    readonly vorticityAvailable: boolean;
    readonly densityAvailable: boolean;
  } {
    return {
      tuning: this.tuning,
      vorticityAvailable: this.vorticity !== null,
      densityAvailable: this.tier.pressureSolver === 'mgpcg',
    };
  }
  /**
   * O3 expert mode (tuning.ts): changes live solver settings between two quanta; journaled for the rewind, and an action
   * on the water like any other (the calm clock restarts). Vorticity cannot be turned on where the scene compiled none.
   */
  setTuning(patch: SolverTuningPatch): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    const next = patchTuning(this.tuning, patch);
    if (!next.ok) return next;
    if (next.value.vorticity > 0 && !this.vorticity)
      return refusal('unsupported', 'This scene runs without vorticity confinement');
    const logged = this.record({ kind: 'tuning', value: next.value });
    if (!logged.ok) return logged;
    this.applyTuning(next.value);
    return success(undefined);
  }
  private applyTuning(tuning: SolverTuning): void {
    const tolerance = tuning.pressureTolerance !== this.tuning.pressureTolerance;
    this.tuning = tuning;
    this.vorticity?.setEpsilon(tuning.vorticity);
    if (tolerance)
      for (const level of this.mgBuffers)
        for (const buffer of level.params)
          this.device.queue.writeBuffer(buffer, 48, new Float32Array([tuning.pressureTolerance, 0, 0, 0]));
    this.writeParams(0);
  }
  /** O3: how calm the water is at the last simulated quantum, 0 (live) to 1 (fully calmed). */
  get calmAmount(): number {
    return this.calmNow.amount;
  }

  /**
   * Lot 7: the kicks and the brush of every quantum of a batch, since a repeated gesture moves within it. The hand's own
   * kicks go with the first quantum; while it holds a gesture, that one takes the place of the repeated one.
   */
  private uploadRepeatedGesture(
    quanta: number,
    queued: readonly { centerCells: Vec3; radiusCells: number; deltaCells: Vec3 }[],
  ): { readonly impulses: boolean; readonly brush: boolean }[] {
    const size = quanta * GESTURE_BYTES,
      dx = this.layout.dxMetres;
    if (!this.gestureUpload || this.gestureUpload.size < size) {
      this.gestureUpload?.destroy();
      this.gestureUpload = this.device.createBuffer({
        label: 'repeated gesture',
        size,
        usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
      });
    }
    const data = new Float32Array(size / 4),
      out: { impulses: boolean; brush: boolean }[] = [];
    for (let q = 0; q < quanta; q++) {
      const step = this.gestureLoop.advance(this.ticks + q),
        at = (q * GESTURE_BYTES) / 4;
      const kicks = [
        ...(q === 0 ? queued : []),
        ...step.impulses.map(({ center, radius, delta }) => ({
          centerCells: toCells(this.layout, center),
          radiusCells: radius / dx,
          deltaCells: delta.map((v) => v / dx),
        })),
      ].slice(0, MAX_IMPULSES);
      kicks.forEach((item, i) =>
        data.set([...item.centerCells, item.radiusCells, ...item.deltaCells, 0], at + i * 8),
      );
      const brush = this.brushClock.spec(this.ticks + q) ?? step.brush;
      if (brush) data.set(encodeBrush(brush, this.layout, this.quantumSeconds), at + MAX_IMPULSES * 8);
      out.push({ impulses: kicks.length > 0, brush: brush !== null });
    }
    this.device.queue.writeBuffer(this.gestureUpload, 0, data);
    return out;
  }

  private encodeBatch(
    encoder: GPUCommandEncoder,
    quanta: number,
    stageCapture?: StageCaptureBuffers,
  ): GPUCommandEncoder {
    if (this.disposed) throw new Error('ApicSim3d disposed');
    if (quanta === 0) return encoder; // no completed time: keep queued impulses and the pending change of frame
    // One step of the walls per quantum, whatever the batch: the replay of a moving wall gives back the same water.
    const boxSteps: BoxStepOutput[] = [];
    let slots = this.count;
    const stepBox = (poured: number): BoxStepOutput => {
      slots += poured;
      // Water poured in a squeezed box pushes its walls back: closed, it never gets smaller than its water.
      if (poured > 0 && (this.boxTarget.widthFraction < 1 || this.boxTarget.depthFraction < 1))
        this.boxTarget = fitBoxToWater(
          this.layout,
          this.boxTarget,
          (this.boxWater.particles + slots - this.boxWater.slots) / PARTICLES_PER_CELL,
          this.materials.openTop,
        );
      const step = stepResizableBox(
        this.layout,
        boxSteps.at(-1)?.current ?? this.boxCurrent,
        this.boxTarget,
        this.quantumSeconds,
      );
      boxSteps.push(step);
      return step;
    };
    if (this.scene.world.pouredLitres) this.materials.streamFall = this.gravityCells;
    const emissions = this.materials.prepare(this.ticks, quanta, stepBox);
    while (boxSteps.length < quanta) stepBox(0);
    if (this.materials.population) this.matter.enablePopulation(this.materials.capacity, this.count);
    const paint = this.matter.uploadPaint();
    const moving = this.motion.active(this.ticks) || this.pendingDeltaOmega !== 0;
    const steps = this.tier.substepsPerQuantum;
    const waving = this.waveMakerClock.active;
    if (waving) {
      if (quanta * steps > MAX_MOTION_SUBSTEPS) throw new Error('Piston batch exceeds 16384 substeps');
      const data = new Float32Array((quanta * steps * WAVE_MAKER_BYTES) / 4);
      for (let q = 0; q < quanta; q++)
        for (let s = 0; s < steps; s++)
          data.set(
            encodeWaveMaker(this.waveMakerClock, this.layout, this.ticks + q, s, steps),
            ((q * steps + s) * WAVE_MAKER_BYTES) / 4,
          );
      this.device.queue.writeBuffer(this.waveMakerUpload, 0, data);
    }
    if (moving && quanta * steps > MAX_MOTION_SUBSTEPS)
      throw new Error('Tank motion batch exceeds 16384 substeps');
    if (moving) {
      const data = new Float32Array((quanta * steps * TANK_MOTION_BYTES) / 4);
      for (let q = 0; q < quanta; q++)
        for (let s = 0; s < steps; s++)
          data.set(
            encodeTankMotion(
              this.motion,
              this.layout,
              this.ticks + q,
              s,
              steps,
              q === 0 && s === 0 ? this.pendingDeltaOmega : 0,
            ),
            ((q * steps + s) * TANK_MOTION_BYTES) / 4,
          );
      this.device.queue.writeBuffer(this.motionUpload, 0, data);
    }
    const particleGroups = Math.ceil(this.count / 64),
      cellGroups = Math.ceil(this.cells / 64),
      faceGroups = Math.ceil(this.faceNodes / 64);
    const looping = this.gestureLoop.active;
    const impulses = this.pendingImpulses.splice(0, MAX_IMPULSES),
      tiled = (this.tier.transfer ?? 'scatter') === 'tiled';
    const density = this.tuning.densityCorrection && this.tier.pressureSolver === 'mgpcg';
    const shaped = this.shapedBodies;
    const repeated = looping ? this.uploadRepeatedGesture(quanta, impulses) : null;
    if (impulses.length && !looping) {
      const data = new Float32Array(MAX_IMPULSES * 8);
      impulses.forEach((item, i) =>
        data.set([...item.centerCells, item.radiusCells, ...item.deltaCells, 0], i * 8),
      );
      this.device.queue.writeBuffer(this.impulseBuffer, 0, data);
    }
    const held = this.brushClock.spec(this.ticks);
    if (held && !looping)
      this.device.queue.writeBuffer(this.brushBuffer, 0, encodeBrush(held, this.layout, this.quantumSeconds));
    const gateStops = this.valves.map(({ clock }) =>
      boxSteps.map((_, q) => [clock.advance(this.ticks + q), clock.moving(this.ticks + q)] as const),
    );
    const boxMoving = boxSteps.map(
      (step, q) => step.wallVel.slice(0, 3).some((v) => v !== 0) || gateStops.some((stops) => stops[q][1]),
    );
    const boxChanges = boxSteps.some((step) => step.active);
    if (boxChanges) {
      const size = quanta * BOX_BYTES;
      if (!this.boxUpload || this.boxUpload.size < size) {
        this.boxUpload?.destroy();
        this.boxUpload = this.device.createBuffer({
          label: 'resizable box walls',
          size,
          usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
        });
      }
      const data = new Float32Array(size / 4);
      boxSteps.forEach((step, q) =>
        data.set(
          [...step.lo, this.layout.originMetres[1], ...step.hi, this.layout.dxMetres, ...step.wallVel],
          (q * BOX_BYTES) / 4,
        ),
      );
      this.device.queue.writeBuffer(this.boxUpload, 0, data);
    }
    this.useBoxStep(boxSteps[quanta - 1]);
    this.writeParams(looping ? MAX_IMPULSES : impulses.length); // unused places hold no kick
    const calm = this.calmSchedule(quanta, emissions, boxMoving);
    const calming = calm.some((factors) => factors.amount > 0);
    if (calming) {
      if (quanta > MAX_CALM_QUANTA) throw new Error('Calm batch exceeds 8192 quanta');
      const data = new Float32Array(quanta * 4);
      const wallSlip = Math.min(1, Math.max(0, this.tier.wallSlipFactor ?? 0));
      calm.forEach((factors, q) => data.set([factors.keep, factors.flipScale, factors.amount, wallSlip], q * 4));
      this.device.queue.writeBuffer(this.calmUpload, 0, data);
    }
    this.calmNow = calm[quanta - 1];
    this.spill?.observer?.prepare(this.ticks, quanta, steps, this.count);
    for (let q = 0; q < quanta; q++) {
      gateStops.forEach((stops, gate) => this.placeValve(encoder, gate, stops[q][0]));
      this.findNearestFixed(encoder);
      const bandStart = !!this.band && !this.band.active && !this.band.disabled && this.ticks >= 1;
      if (bandStart) this.band!.setMode(encoder, true);
      if (q === 0 && paint) {
        this.matter.paint(encoder);
        if (this.matter.salinity) this.matter.gather(encoder);
      }
      const motionActive = this.motion.active(this.ticks) || (q === 0 && this.pendingDeltaOmega !== 0);
      if (calming)
        for (const params of this.params)
          encoder.copyBufferToBuffer(this.calmUpload, q * 16, params, CALM_OFFSET_BYTES, 16);
      if (boxChanges)
        for (const params of this.params) {
          encoder.copyBufferToBuffer(this.boxUpload!, q * BOX_BYTES, params, 16, 32); // lo, hi
          encoder.copyBufferToBuffer(this.boxUpload!, q * BOX_BYTES + 32, params, 128, 16); // wallVel
        }
      const variant = this.variantState(motionActive, shaped, waving);
      const gesture = repeated?.[q];
      if (gesture?.impulses)
        encoder.copyBufferToBuffer(this.gestureUpload!, q * GESTURE_BYTES, this.impulseBuffer, 0, MAX_IMPULSES * 32);
      if (gesture?.brush)
        encoder.copyBufferToBuffer(
          this.gestureUpload!,
          q * GESTURE_BYTES + MAX_IMPULSES * 32,
          this.brushBuffer,
          0,
          BRUSH_BYTES,
        );
      for (let s = 0; s < this.tier.substepsPerQuantum; s++) {
        if (this.materials.physics) this.materials.gather(encoder);
        if (s > 0 && this.matter.salinity) this.matter.gather(encoder);
        if (moving)
          encoder.copyBufferToBuffer(
            this.motionUpload,
            (q * steps + s) * TANK_MOTION_BYTES,
            this.motionBuffer,
            0,
            TANK_MOTION_BYTES,
          );
        if (waving)
          encoder.copyBufferToBuffer(
            this.waveMakerUpload,
            (q * steps + s) * WAVE_MAKER_BYTES,
            this.waveMakerBuffer,
            0,
            WAVE_MAKER_BYTES,
          );
        encoder.clearBuffer(this.buffers.faceAcc);
        encoder.clearBuffer(this.buffers.cellCount);
        encoder.clearBuffer(this.buffers.phiSum);
        const densityMode = this.tier.densityMode ?? 'baseline';
        const pressureDensity =
          density && densityMode !== 'baseline' && (this.tier.pressureDensityRate ?? 0) > 0;
        const residualCadence = this.tier.densityResidualCadence ?? 1;
        const runShift =
          density &&
          s === this.tier.substepsPerQuantum - 1 &&
          (densityMode === 'baseline' || (densityMode === 'residual' && this.ticks % residualCadence === 0));
        if (runShift) {
          encoder.clearBuffer(this.buffers.densityPressure); // cold start: nothing to carry in snapshots
          encoder.clearBuffer(this.buffers.densityMean);
        }
        if (tiled) encoder.clearBuffer(this.sortBuffers.blockCount);
        const shared: { pass: GPUComputePassEncoder | null } = { pass: null };
        // A batch asked in pieces ends one here: the same dispatches in the same order, in several command buffers.
        const cut = (kind: string): void => {
          if (!this.pieces) return;
          shared.pass?.end();
          shared.pass = null;
          this.pieces.push({ commands: encoder.finish(), kind });
          encoder = this.device.createCommandEncoder({ label: 'apic piece' });
        };
        const logSolve = (kind: 'pressure' | 'density'): void => {
          const log = this.solveLog;
          if (!log || (log.kinds.length + 1) * 32 > log.buffer.size) return;
          shared.pass?.end();
          shared.pass = null;
          const scalars = kind === 'density' ? this.pcgStatus : this.cgBuffers.scalars;
          encoder.copyBufferToBuffer(scalars, 0, log.buffer, log.kinds.length * 32, 32);
          log.kinds.push(kind);
        };
        const dispatch = (
          label: string,
          pipeline: GPUComputePipeline,
          group: GPUBindGroup,
          groups: number,
          groupsY = 1,
          groupsZ = 1,
        ): void => {
          const profiler = this.profiler;
          let pass: GPUComputePassEncoder;
          if (profiler && profiler.labels.length * 2 + 2 <= profiler.capacity) {
            shared.pass?.end();
            shared.pass = null;
            const index = profiler.labels.length;
            profiler.labels.push(label);
            pass = encoder.beginComputePass({
              label,
              timestampWrites: {
                querySet: profiler.querySet,
                beginningOfPassWriteIndex: 2 * index,
                endOfPassWriteIndex: 2 * index + 1,
              },
            });
          } else pass = shared.pass ??= encoder.beginComputePass({ label: 'apic substep' });
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, group);
          pass.dispatchWorkgroups(groups, groupsY, groupsZ);
          if (pass !== shared.pass) pass.end();
        };
        const run = (entry: string, key: string, groups: number, groupsY = 1, groupsZ = 1, pipelineBase = entry) => {
          const suffix = variantSuffix(entry, variant);
          dispatch(
            entry.startsWith('mg.') || key === 'spillTrace' ? key : entry,
            this.pipelineOf(pipelineBase + suffix),
            this.groupOf(key + suffix),
            groups,
            groupsY,
            groupsZ,
          );
        };
        if (q === 0 && s === 0 && this.pendingDeltaOmega !== 0) {
          run('reframeParticles', 'reframeParticles', particleGroups);
          if (this.bodySlots) run('reframeBodies', 'reframeBodies', 1);
        }
        if (s === 0 && (gesture ? gesture.impulses : q === 0 && impulses.length))
          run('applyImpulses', 'applyImpulses', particleGroups);
        if (s === 0 && (gesture ? gesture.brush : this.brushClock.active(this.ticks)))
          run('applyBrush', 'applyBrush', particleGroups);
        if (this.band?.active) {
          if (bandStart && s === 0) this.band.initialize(dispatch);
          this.band.prepare(
            dispatch,
            q === 0 && s === 0 && impulses.length > 0,
            q === 0 && s === 0 && this.pendingDeltaOmega !== 0,
          );
        }
        if (tiled) {
          run('binParticles', 'binParticles', particleGroups);
          run('scanBlocks', 'scanBlocks', 1);
          run('scatterIndices', 'scatterIndices', particleGroups);
          run('p2gTiled', 'p2gTiled', this.blockDims[0] * this.blockDims[1], this.blockDims[2]);
        } else run('p2g', 'p2g', particleGroups);
        if (this.fixedUniform) run('fixedGhostP2g', 'fixedGhostP2g', particleGroups);
        cut('transfer');
        run('levelSet', 'levelSet', cellGroups);
        if (this.tileCompaction) {
          shared.pass?.end();
          shared.pass = null;
          this.tileCompaction.encode(encoder, REDISTANCE_PASSES, this.timing);
        } else {
          run('redistanceInit', 'redistanceInit', cellGroups);
          for (let i = 0; i < REDISTANCE_PASSES; i++)
            run('redistance', i % 2 === 0 ? 'redistanceAB' : 'redistanceBA', cellGroups);
        }
        if (this.band?.active) this.band.couple(dispatch, s === steps - 1);
        cut('level set');
        run('faces', 'faces', faceGroups);
        if (this.surfaceTension) {
          shared.pass?.end();
          shared.pass = null;
          this.surfaceTension.encode(encoder);
        }
        // Not in a tank set spinning or salted after loading either (the scene-level opt-out in `create` covers the rest).
        // Nor in calming water: confinement feeds the very eddies the calm is there to let die (calm.ts).
        if (
          this.motion.omega === 0 &&
          !this.matter.salinity &&
          calm[q].amount === 0 &&
          this.tuning.vorticity > 0
        )
          this.vorticity?.encode(dispatch);
        if (this.materials.physics) {
          run('cells', 'cells', cellGroups);
        // N2: density error carried by this substep's pressure solve (after the final cells classification).
        if (pressureDensity) {
          run('densityRhs', 'densityRhs', cellGroups);
          run('addDensityDivergence', 'addDensityDivergence', cellGroups);
        } // viscosity needs the liquid mask; faces just reset it
          shared.pass?.end();
          shared.pass = null;
          this.materials.viscosity(encoder, this.buffers.faceVel);
        }
        this.sealedAir?.close(dispatch);
        run('cells', 'cells', cellGroups);
        // N2: density error carried by this substep's pressure solve (after the final cells classification).
        if (pressureDensity) {
          run('densityRhs', 'densityRhs', cellGroups);
          run('addDensityDivergence', 'addDensityDivergence', cellGroups);
        }
        const weighted = this.materials.physics || this.sealedAir !== null;
        if (weighted) {
          shared.pass?.end();
          shared.pass = null;
          encoder.copyBufferToBuffer(this.faceWeight, 0, this.geometryWeights, 0, this.faceWeight.size);
          run('weightPressure', 'weightPressure', faceGroups);
        }
        if (this.tier.pressureSolver === 'mgpcg') {
          this.encodePcg(run, cellGroups, cut);
          logSolve('pressure');
        } else if (this.tier.pressureSolver === 'multigrid') {
          this.encodeMultigrid(run);
          for (let i = 0; i < (this.tier.multigridPostSweeps ?? 0); i++) {
            run('pressureSweep', 'pressure0', cellGroups);
            run('pressureSweep', 'pressure1', cellGroups);
          }
        } else
          for (let i = 0; i < this.tier.pressureSweeps; i++) {
            run('pressureSweep', 'pressure0', cellGroups);
            run('pressureSweep', 'pressure1', cellGroups);
          }
        run('project', 'project', faceGroups);
        const captureSubstep = stageCapture && q === quanta - 1 && s === steps - 1;
        this.rockPush?.measure(dispatch, s === steps - 1);
        this.sealedAir?.reopen(dispatch);
        if (weighted) {
          shared.pass?.end();
          shared.pass = null;
          encoder.copyBufferToBuffer(this.geometryWeights, 0, this.faceWeight, 0, this.faceWeight.size);
        }
        if (captureSubstep) {
          shared.pass?.end();
          shared.pass = null;
          encoder.copyBufferToBuffer(this.buffers.faceVel, 0, stageCapture.faceVel, 0, this.buffers.faceVel.size);
          encoder.copyBufferToBuffer(
            this.buffers.faceVelOld,
            0,
            stageCapture.faceVelOld,
            0,
            this.buffers.faceVelOld.size,
          );
          encoder.copyBufferToBuffer(this.faceWeight, 0, stageCapture.faceWeight, 0, this.faceWeight.size);
          encoder.copyBufferToBuffer(
            this.particles,
            0,
            stageCapture.particlesPre,
            0,
            this.count * PARTICLE_STRIDE_BYTES,
          );
        }
        if (this.bodySlots) {
          if (this.tuning.bodyForces === 'surface') {
            run('extendPressure', 'extendInit', cellGroups);
            const maxRadius =
              this.bodySpecs.reduce((radius, body) => Math.max(radius, body?.radiusMetres ?? 0), 0) /
              this.layout.dxMetres;
            const passes = Math.min(16, Math.ceil((shaped ? 1.8 : 1) * maxRadius) + (shaped ? 2 : 1));
            for (let i = 0; i < passes; i++)
              run('extendPressure', i % 2 === 0 ? 'extendAB' : 'extendBA', cellGroups);
            run('bodySurfaceForces', passes % 2 === 0 ? 'surfaceA' : 'surfaceB', this.bodySlots);
          } else run('accumulateBodyForces', 'accumulateBodyForces', cellGroups);
          if (!this.materials.openTop) run('integrateBodies', 'integrateBodies', 1);
        }
        if (runShift) {
          if (calm[q].amount > 0) run('densityMean', 'densityMean', cellGroups); // calming water only
          if (densityMode === 'residual') run('densityResidualRhs', 'densityResidualRhs', cellGroups);
          else run('densityRhs', 'densityRhs', cellGroups);
          this.encodePcg(run, cellGroups, cut, '.density');
          logSolve('density');
          run('densityShift', 'densityShift', faceGroups);
        }
        cut('project');
        // O2: block order needs this substep's binning (tiled transfer, no narrow band); with a reserve only the
        // active particles are binned (9 December: the overflow scene lost 4x on G2P as its water mixed).
        const sorted = this.sortedG2p && tiled && !this.band?.active;
        if (this.fixedGhost) {
          const ghosts = waving ? 'fixedGhostFaces.wave' : 'fixedGhostFaces'; // the piston's clamps to its plate
          const d = this.layout.dims;
          dispatch(
            'fixedGhostFaces',
            this.pipelineOf(ghosts),
            this.groupOf(ghosts),
            Math.ceil((d[0] + 1) / 4),
            Math.ceil((d[1] + 1) / 4),
            Math.ceil((d[2] + 1) / 4),
          );
        }
        if (this.spill?.observer) {
          shared.pass?.end();
          shared.pass = null;
          this.spill.observer.copyBefore(encoder, q * steps + s, this.count);
        }
        // The density shift is read where the particles are now, so in the round bowl and the round vessel it goes before they move. After the
        // transfer (11 December, for the bodies of Eureka) it missed the fast water of a hard slosh, which gathered up to
        // 1 720 particles in one point. The other scenes keep the order they were qualified with.
        if (runShift && this.roundWall) run('applyShift', 'applyShift', particleGroups);
        if (sorted) run('g2p', 'g2pSorted', particleGroups, 1, 1, 'g2pSorted');
        else run('g2p', 'g2p', particleGroups);
        if (this.spill?.observer) {
          run('g2p', 'spillTrace', particleGroups, 1, 1, 'spillTrace');
          this.spill.observer.observe(dispatch, this.count);
        }
        if (captureSubstep) {
          shared.pass?.end();
          shared.pass = null;
          encoder.copyBufferToBuffer(
            this.particles,
            0,
            stageCapture.particlesAfterG2p,
            0,
            this.count * PARTICLE_STRIDE_BYTES,
          );
        }
        // Keep the moving cut geometry and particle contact at the same substep on an open rim.
        // Advancing the body before G2P adds a second outward position correction to the wall flux.
        if (this.bodySlots && this.materials.openTop) run('integrateBodies', 'integrateBodies', 1);
        if (runShift && !this.roundWall) run('applyShift', 'applyShift', particleGroups);
        if (captureSubstep) {
          shared.pass?.end();
          shared.pass = null;
          encoder.copyBufferToBuffer(
            this.particles,
            0,
            stageCapture.particlesAfterShift,
            0,
            this.count * PARTICLE_STRIDE_BYTES,
          );
          encoder.copyBufferToBuffer(this.bodyBuffer, 0, stageCapture.bodies, 0, this.bodyBuffer.size);
          encoder.copyBufferToBuffer(this.poseBuffer, 0, stageCapture.poses, 0, this.poseBuffer.size);
          encoder.copyBufferToBuffer(
            this.bodyForceLast,
            0,
            stageCapture.bodyForceLast,
            0,
            this.bodyForceLast.size,
          );
        }
        // Height depends only on phi and cell types; later material gathers/overflow do not modify either.
        if (s === steps - 1) {
          const columns = [Math.ceil(this.layout.dims[0] / 8), Math.ceil(this.layout.dims[2] / 8)] as const;
          run('surfaceHeight', 'surfaceHeight', ...columns);
          // O3: display only, read while calm water is drawn flat; after this quantum's last p2g counts.
          if (calm[q].amount > 0) run('massLevel', 'massLevel', ...columns);
        }
        shared.pass?.end();
        shared.pass = null;
        this.spill?.transfer?.commit(encoder, this.count);
        this.materials.removeOverflow(encoder);
        cut('particles');
      }
      if (this.matter.active) {
        this.matter.gather(encoder);
        this.matter.diffuse(encoder);
        this.matter.gather(encoder);
      }
      // The water poured during this quantum, spread from the nozzle over the quantum's travel: placed once the rest has
      // moved, so that the stream starts at the nozzle. Placed before the substeps (until 16 December 2026) it moved
      // again with them, and every stream was seen one quantum of flight away from its nozzle.
      this.materials.emit(encoder, q, emissions[q]);
      if (emissions[q] && this.matter.salinity) this.matter.gather(encoder);
      // The mixtures' densities and colours: plain water has none, however many of its particles come and go.
      if (this.materials.physics || this.matter.salinity) this.materials.gather(encoder);
      this.glow?.advance(encoder);
      this.spill?.transfer?.remember(encoder);
      this.ticks++;
    }
    this.brushClock.settle(this.ticks);
    this.glow?.publish(encoder);
    this.updateBandDisplay(encoder);
    this.pendingDeltaOmega = 0;
    const profiler = this.profiler;
    if (
      profiler &&
      profiler.labels.length &&
      !profiler.pending.length &&
      profiler.staging.mapState === 'unmapped'
    ) {
      encoder.resolveQuerySet(profiler.querySet, 0, profiler.labels.length * 2, profiler.resolve, 0);
      encoder.copyBufferToBuffer(profiler.resolve, 0, profiler.staging, 0, profiler.labels.length * 16);
      profiler.pending = profiler.labels;
      profiler.labels = [];
    }
    return encoder;
  }

  /** Starts per-dispatch GPU timing; needs a device created with the `timestamp-query` feature. */
  enableProfiling(capacity = 4096): Result<void> {
    if (!this.device.features.has('timestamp-query'))
      return refusal('unsupported', 'timestamp-query is not enabled on this device');
    if (this.profiler) return success(undefined);
    this.profiler = {
      querySet: this.device.createQuerySet({ type: 'timestamp', count: capacity }),
      capacity,
      labels: [],
      pending: [],
      resolve: this.device.createBuffer({
        size: capacity * 8,
        usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
      }),
      staging: this.device.createBuffer({
        size: capacity * 8,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      }),
    };
    const timing = (label: string): GPUComputePassTimestampWrites | undefined => {
      const p = this.profiler!;
      if (p.labels.length * 2 + 2 > p.capacity) return;
      const index = p.labels.length;
      p.labels.push(label);
      return {
        querySet: p.querySet,
        beginningOfPassWriteIndex: index * 2,
        endOfPassWriteIndex: index * 2 + 1,
      };
    };
    this.matter.timings = timing;
    this.materials.timings = timing;
    if (this.glow) this.glow.timings = timing;
    this.timing = timing;
    return success(undefined);
  }
  /** Back to whole passes: the measure itself costs time. */
  disableProfiling(): void {
    const { profiler } = this;
    if (!profiler) return;
    this.profiler = null;
    this.timing = this.matter.timings = this.materials.timings = undefined;
    if (this.glow) this.glow.timings = undefined;
    profiler.querySet.destroy();
    profiler.resolve.destroy();
    profiler.staging.destroy();
  }
  /** Once profiling is on: timestamps for one more pass (the renderer's), read back with the solver's. */
  timing: ((label: string) => GPUComputePassTimestampWrites | undefined) | undefined;

  /** GPU durations (ms) of the dispatches of the last profiled `encodeQuanta`, in encoding order. Submit first. */
  async readProfile(): Promise<{ label: string; ms: number }[]> {
    const profiler = this.profiler;
    if (!profiler?.pending.length) return [];
    const labels = profiler.pending;
    await profiler.staging.mapAsync(GPUMapMode.READ, 0, labels.length * 16);
    const times = new BigInt64Array(profiler.staging.getMappedRange(0, labels.length * 16).slice(0));
    profiler.staging.unmap();
    profiler.pending = [];
    return labels.map((label, i) => ({ label, ms: Number(times[2 * i + 1] - times[2 * i]) / 1e6 }));
  }

  /** P2: one symmetric V-cycle on z = M r (red then black going down, black then red coming up). */
  private encodeVCycle(run: Run): void {
    const levels = this.mgLevels,
      last = levels.length - 1;
    const groups = (l: number) => blocks(levels[l]);
    const sweep = (l: number, count: number, reverse: boolean) => {
      for (let i = 0; i < count; i++)
        for (const colour of reverse ? [1, 0] : [0, 1])
          run('mg.smoothLevel', `mg.smooth.${l}.${colour}`, ...oneColour(levels[l]));
    };
    const tail = this.mgTail.first;
    sweep(0, MG_SMOOTHING_SWEEPS, false);
    for (let l = 0; l < last; l++) {
      run('mg.residual', `mg.residual.${l}`, ...groups(l));
      run('mg.restrictResidual', `mg.restrictResidual.${l}`, ...groups(l + 1));
      if (l + 1 === tail) {
        run('mg.tailCycle', 'mg.tail', 1);
        break;
      }
      if (l + 1 === last) {
        sweep(last, MG_COARSEST_SWEEPS / 2, false);
        sweep(last, MG_COARSEST_SWEEPS / 2, true);
      } else sweep(l + 1, MG_SMOOTHING_SWEEPS, false);
    }
    for (let l = Math.min(tail, last) - 1; l >= 0; l--) {
      run('mg.prolongCorrect', `mg.prolongCorrect.${l}`, ...groups(l));
      sweep(l, MG_SMOOTHING_SWEEPS, true);
    }
  }

  /** P2: MGPCG on the warm-started pressure; every kernel becomes a no-op once the GPU-side test has converged. */
  private encodePcg(
    run: Run,
    cellGroups: number,
    cut: (kind: string) => void,
    unknown: '' | '.density' = '',
  ): void {
    const levels = this.mgLevels,
      partialGroups = Math.ceil(this.cells / 256),
      u = unknown;
    const pressureRun = run;
    const unit = readsUnitFractions(
      this.solverShape(),
      this.variantState(false, false, this.waveMakerClock.active),
    );
    run = (entry, key, ...groups) => {
      const suffix = unit && UNIT_MG_ENTRIES.includes(entry) ? '.unit' : '';
      pressureRun(entry + suffix, (u && !key.endsWith(u) ? key + u : key) + suffix, ...groups);
    };
    if (!u) {
      // the density solve reuses the cell types and fills of the pressure solve of the same substep
      if (this.tier.multigridCoarsening === 'fraction') run('mg.fineFillFromPhi', 'mg.fill.0', cellGroups);
      for (let l = 0; l + 1 < levels.length; l++)
        run(
          'mg.coarsenType',
          `mg.coarsenType.${l}`,
          Math.ceil((levels[l + 1][0] * levels[l + 1][1] * levels[l + 1][2]) / 64),
        );
    }
    const fused = this.tier.fusedCg === true;
    if (fused) run('mg.cgInitMax', `cg.initMax${u}`, partialGroups);
    else {
      run('mg.cgInit', `cg.init${u}`, cellGroups);
      run('mg.partialMax', `cg.partialMax${u}`, partialGroups);
    }
    run('mg.reduceInit', 'cg.reduceInit', 1);
    const iterations = u
      ? Math.min(DENSITY_PCG_ITERATIONS, this.tuning.pressureIterations)
      : this.tuning.pressureIterations;
    for (let iteration = 0; iteration < iterations; iteration++) {
      this.encodeVCycle(run);
      run('mg.partialRZ', `cg.partialRZ${u}`, partialGroups);
      run('mg.reduceRZ', 'cg.reduceRZ', 1);
      run('mg.cgUpdateP', 'cg.updateP', cellGroups);
      if (fused) run('mg.cgApplyPQ', `cg.applyPQ${u}`, partialGroups);
      else {
        run('mg.cgApply', `cg.apply${u}`, cellGroups);
        run('mg.partialPQ', `cg.partialPQ${u}`, partialGroups);
      }
      run('mg.reducePQ', 'cg.reducePQ', 1);
      if (fused) run('mg.cgUpdateXRMax', `cg.updateXRMax${u}`, partialGroups);
      else {
        run('mg.cgUpdateXR', `cg.updateXR${u}`, cellGroups);
        run('mg.partialMax', `cg.partialMax${u}`, partialGroups);
      }
      run('mg.reduceResidual', 'cg.reduceResidual', 1);
      // By rank: the last iterations are often no-ops, the solve having converged.
      cut(`pressure${u} ${iteration}`);
    }
  }

  /** CG state after the last solve: iterations, max residual relative to max right-hand side, converged flag. */
  async readPcgStatus(): Promise<{ iterations: number; relativeResidual: number; converged: boolean }> {
    const staging = this.device.createBuffer({
      size: 32,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    try {
      const encoder = this.device.createCommandEncoder();
      encoder.copyBufferToBuffer(this.cgBuffers.scalars, 0, staging, 0, 32);
      this.device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const s = new Float32Array(staging.getMappedRange().slice(0));
      staging.unmap();
      return { iterations: s[6], relativeResidual: s[4] > 0 ? s[5] / s[4] : 0, converged: s[0] > 0.5 };
    } finally {
      staging.destroy();
    }
  }

  /** P2: V-cycles on the warm-started pressure, after `cells` has set the level-0 types and divergence. */
  private encodeMultigrid(run: Run): void {
    const levels = this.mgLevels,
      last = levels.length - 1;
    const groups = (l: number) => Math.ceil((levels[l][0] * levels[l][1] * levels[l][2]) / 64);
    const smooth = (l: number, sweeps: number) => {
      for (let i = 0; i < sweeps; i++) {
        run('mg.smoothLevel', `mg.smooth.${l}.0`, ...oneColour(levels[l]));
        run('mg.smoothLevel', `mg.smooth.${l}.1`, ...oneColour(levels[l]));
      }
    };
    if (this.tier.multigridCoarsening === 'fraction') run('mg.fineFillFromPhi', 'mg.fill.0', groups(0));
    for (let l = 0; l < last; l++) run('mg.coarsenType', `mg.coarsenType.${l}`, groups(l + 1));
    for (let cycle = 0; cycle < this.tuning.pressureIterations; cycle++) {
      smooth(0, MG_SMOOTHING_SWEEPS);
      for (let l = 0; l < last; l++) {
        run('mg.residual', `mg.residual.${l}`, ...blocks(levels[l]));
        run('mg.restrictResidual', `mg.restrictResidual.${l}`, ...blocks(levels[l + 1]));
        smooth(l + 1, l + 1 === last ? MG_COARSEST_SWEEPS : MG_SMOOTHING_SWEEPS);
      }
      for (let l = last - 1; l >= 0; l--) {
        run('mg.prolongCorrect', `mg.prolongCorrect.${l}`, ...blocks(levels[l]));
        smooth(l, MG_SMOOTHING_SWEEPS);
      }
    }
  }

  // ---------- rigid spheres (V2-12) ----------
  private bodyRecord(spec: BodySpec, held: boolean, target: Vec3 | null): Float32Array {
    const dx = this.layout.dxMetres,
      r = spec.radiusMetres;
    const mass = ((spec.densityKgPerM3 * 4) / 3) * Math.PI * r ** 3,
      k = (this.liquidDensity * dx ** 3) / mass;
    const center = toCells(this.layout, spec.centerMetres),
      velocity = (spec.velocityMPerSecond ?? [0, 0, 0]).map((v) => v / dx);
    const t = target ? toCells(this.layout, target) : center;
    return new Float32Array([
      ...center,
      r / dx,
      ...velocity,
      1,
      k,
      BODY_RESTITUTION,
      held ? 1 : 0,
      spec.visual ?? 0,
      ...t,
      12,
      ...spec.colourLinear,
      spec.densityKgPerM3,
    ]);
  }
  /** Upright pose at rest; shape id = drawn shape when its baked field is loaded, else the sphere. */
  private poseRecord(visual: number): Float32Array {
    const shape = this.shapes && visual >= 1 && visual <= this.shapes.count ? visual : 0;
    const offset = SHAPE_MASS_OFFSET[shape] ?? [0, 0, 0];
    const centroid = shape
      ? Array.from(this.shapes!.inertia.slice((shape - 1) * 9, shape * 9))
      : [0.4, 0, 0, 0, 0.4, 0, 0, 0, 0.4];
    // Parallel axis: inertia per unit mass about the centre of mass, displaced by `offset` from the centroid.
    const d2 = offset[0] ** 2 + offset[1] ** 2 + offset[2] ** 2;
    const inertia = centroid.map(
      (value, index) =>
        value + (index % 4 === 0 ? d2 : 0) - offset[Math.floor(index / 3)] * offset[index % 3],
    );
    const inverse = invert3(inertia);
    return new Float32Array([
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      shape,
      ...inverse.slice(0, 3),
      offset[0],
      ...inverse.slice(3, 6),
      offset[1],
      ...inverse.slice(6, 9),
      offset[2],
      ...Array<number>(12).fill(0), // not flattened
    ]);
  }
  private writeSlot(slot: number, record: Float32Array): void {
    this.device.queue.writeBuffer(this.bodyBuffer, slot * BODY_STRIDE_BYTES, record);
  }

  /** `held`: the body starts held where it is (grab target = its centre), as after a grab; no fall until released. */
  addBody(spec: BodySpec, held = false): Result<number> {
    if ((this.tier.densityMode ?? 'baseline') !== 'baseline') {
      return refusal('unsupported', `densityMode '${this.tier.densityMode}' is not enabled with rigid bodies yet`);
    }
    if (
      ![...spec.centerMetres, spec.radiusMetres, spec.densityKgPerM3].every(Number.isFinite) ||
      spec.radiusMetres <= 0 ||
      spec.densityKgPerM3 <= 0
    ) {
      return refusal('invalid-input', 'Body needs a finite centre, positive radius and density');
    }
    if (spec.radiusMetres < 0.75 * this.layout.dxMetres)
      return refusal('unsupported', 'Body is smaller than the fluid grid can resolve');
    if (this.fixedUniform) {
      const reach =
        (spec.radiusMetres * (this.shapes && (spec.visual ?? 0) > 0 ? 1.8 : 1)) / this.layout.dxMetres;
      if (fixedDistance(this.fixedGeometry, toCells(this.layout, spec.centerMetres)) < reach + 0.001)
        return refusal(
          'invalid-input',
          'Body overlaps a fixed collider (including its conservative shape envelope)',
        );
    }
    let slot = this.bodySpecs.findIndex((item, index) => !item && index < MAX_BODIES);
    if (slot < 0) slot = this.bodySpecs.length;
    if (slot >= MAX_BODIES) return refusal('budget', `At most ${MAX_BODIES} bodies`);
    const command: BodyMutation = {
      kind: 'body',
      slot,
      spec: structuredClone({ ...spec, held }),
      record: Array.from(this.bodyRecord(spec, held, null)),
      pose: Array.from(this.poseRecord(spec.visual ?? 0)),
    };
    const logged = this.record(command);
    if (!logged.ok) return logged;
    this.applyBody(command);
    return success(slot);
  }

  /** Density, removal, grab and lift act on the latest GPU state read by `readBodies`. */
  async updateBody(
    slot: number,
    change: {
      densityKgPerM3?: number;
      material?: { readonly id: string; readonly colourLinear: Vec3 };
      remove?: boolean;
      grabMetres?: Vec3 | null;
      lift?: boolean;
    },
  ): Promise<Result<void>> {
    const spec = this.bodySpecs[slot];
    if (!spec) return refusal('invalid-input', 'Unknown body');
    if (change.remove) {
      const command: BodyMutation = {
        kind: 'body',
        slot,
        spec: null,
        record: Array<number>(BODY_STRIDE_BYTES / 4).fill(0),
        pose: Array<number>(POSE_BYTES / 4).fill(0),
      };
      const logged = this.record(command);
      if (!logged.ok) return logged;
      this.applyBody(command);
      return success(undefined);
    }
    const epoch = this.mutationEpoch;
    const current = (await this.readBodies()).find((body) => body.slot === slot);
    if (epoch !== this.mutationEpoch || this.disposed)
      return refusal('busy', 'Body command superseded by time travel');
    if (!current) return refusal('invalid-input', 'Unknown body');
    let center = current.centerMetres,
      velocity = current.velocityMPerSecond;
    if (change.lift) {
      const level = this.layout.tank.min[1] + 0.18;
      center = [
        center[0],
        Math.min(this.layout.tank.max[1] - spec.radiusMetres, level + spec.radiusMetres * 1.2),
        center[2],
      ];
      velocity = [0, 0, 0];
      if (this.fixedUniform) {
        const reach =
          (spec.radiusMetres * (this.shapes && (spec.visual ?? 0) > 0 ? 1.8 : 1)) / this.layout.dxMetres;
        if (fixedDistance(this.fixedGeometry, toCells(this.layout, center)) < reach + 0.001)
          return refusal('invalid-input', 'Lift would overlap a fixed collider');
      }
    }
    const density = change.densityKgPerM3 ?? spec.densityKgPerM3;
    if (!(density > 0) || !Number.isFinite(density))
      return refusal('invalid-input', 'Density must be positive');
    const held = change.grabMetres === undefined ? spec.held : change.grabMetres !== null;
    const look = change.material
      ? { materialId: change.material.id, colourLinear: change.material.colourLinear }
      : {};
    const next = {
      ...spec,
      ...look,
      centerMetres: center,
      velocityMPerSecond: velocity,
      densityKgPerM3: density,
      held,
    };
    const command: BodyMutation = {
      kind: 'body',
      slot,
      spec: next,
      record: Array.from(this.bodyRecord(next, held, change.grabMetres ?? null)),
    };
    const logged = this.record(command);
    if (!logged.ok) return logged;
    this.applyBody(command);
    return success(undefined);
  }

  /** Moves the grab target of a held body without reading back (pointer move). */
  moveGrab(slot: number, targetMetres: Vec3): Result<void> {
    const spec = this.bodySpecs[slot];
    if (!spec?.held) return refusal('invalid-input', 'Body is not held');
    if (!targetMetres.every(Number.isFinite)) return refusal('invalid-input', 'Invalid grab target');
    const logged = this.record({ kind: 'grab', slot, target: targetMetres });
    if (!logged.ok) return logged;
    const t = toCells(this.layout, targetMetres);
    this.device.queue.writeBuffer(
      this.bodyBuffer,
      slot * BODY_STRIDE_BYTES + 48,
      new Float32Array([...t, 12]),
    );
    return success(undefined);
  }

  /**
   * E1b: lets a held body go where it is, with the velocity its grab gives it (a carry throws it). Only the held flag
   * changes on the GPU, so no read-back is awaited: it falls on the next quantum, and a replay lets it go at the same
   * tick.
   */
  releaseGrab(slot: number): Result<void> {
    const spec = this.bodySpecs[slot];
    if (!spec?.held) return refusal('invalid-input', 'Body is not held');
    const logged = this.record({ kind: 'release', slot });
    if (!logged.ok) return logged;
    this.bodySpecs[slot] = { ...spec, held: false };
    this.device.queue.writeBuffer(this.bodyBuffer, slot * BODY_STRIDE_BYTES + 40, new Float32Array([0])); // props.z
    return success(undefined);
  }

  /** Whether a body is held, from the command state (no read-back). */
  isHeld(slot: number): boolean {
    return this.bodySpecs[slot]?.held === true;
  }

  private applyBody(command: BodyMutation): void {
    const { slot, spec } = command;
    if (spec) this.bodySpecs[slot] = structuredClone(spec);
    else delete this.bodySpecs[slot];
    this.bodySlots = Math.max(this.bodySlots, slot + 1);
    this.writeSlot(slot, new Float32Array(command.record));
    if (command.pose)
      this.device.queue.writeBuffer(this.poseBuffer, slot * POSE_BYTES, new Float32Array(command.pose));
    this.writeParams(0);
  }

  async readBodies(): Promise<BodyState[]> {
    if (!this.bodySlots) return [];
    const staging = this.device.createBuffer({
      size: this.bodySlots * BODY_STRIDE_BYTES,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.bodyBuffer, 0, staging, 0, staging.size);
    this.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const data = new Float32Array(staging.getMappedRange().slice(0));
    staging.unmap();
    staging.destroy();
    const dx = this.layout.dxMetres,
      out: BodyState[] = [];
    for (let slot = 0; slot < this.bodySlots; slot++) {
      const o = (slot * BODY_STRIDE_BYTES) / 4,
        spec = this.bodySpecs[slot];
      if (!spec || data[o + 7] < 0.5) continue;
      const radius = data[o + 3] * dx;
      out.push({
        slot,
        centerMetres: [data[o], data[o + 1], data[o + 2]].map(
          (c, i) => this.layout.originMetres[i] + c * dx,
        ) as unknown as Vec3,
        velocityMPerSecond: [data[o + 4] * dx, data[o + 5] * dx, data[o + 6] * dx],
        radiusMetres: radius,
        densityKgPerM3: data[o + 19],
        massKg: ((data[o + 19] * 4) / 3) * Math.PI * radius ** 3,
        held: data[o + 10] > 0.5,
        visual: Math.round(data[o + 11]),
        ...(spec.materialId ? { materialId: spec.materialId } : {}),
        ...(spec.label ? { label: spec.label } : {}),
      });
    }
    return out;
  }

  /** Whether the slot holds an object as of the current (possibly rewound) state, known before any read-back. */
  hasBody(slot: number): boolean {
    return !!this.bodySpecs[slot];
  }

  /** Whether any object is in the scene. */
  get hasBodies(): boolean {
    return this.bodySpecs.some(Boolean);
  }
  /** Material of each slot as of the current (possibly rewound) state; null for an empty slot or no material. */
  bodyMaterials(): (string | null)[] {
    return Array.from({ length: MAX_BODIES }, (_, slot) => this.bodySpecs[slot]?.materialId ?? null);
  }

  /** Orientation (quaternion xyzw) and angular velocity (rad/s) of each active slot, read back from the GPU. */
  async readPoses(): Promise<
    {
      readonly slot: number;
      readonly orientation: readonly [number, number, number, number];
      readonly angularRadPerSecond: Vec3;
      readonly shape: number;
    }[]
  > {
    if (!this.bodySlots) return [];
    const staging = this.device.createBuffer({
      size: this.bodySlots * POSE_BYTES,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    try {
      const encoder = this.device.createCommandEncoder();
      encoder.copyBufferToBuffer(this.poseBuffer, 0, staging, 0, staging.size);
      this.device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const data = new Float32Array(staging.getMappedRange().slice(0));
      staging.unmap();
      return Array.from({ length: this.bodySlots }, (_, slot) => slot)
        .filter((slot) => this.bodySpecs[slot])
        .map((slot) => {
          const o = (slot * POSE_BYTES) / 4;
          return {
            slot,
            orientation: [data[o], data[o + 1], data[o + 2], data[o + 3]] as const,
            angularRadPerSecond: [data[o + 4], data[o + 5], data[o + 6]] as Vec3,
            shape: data[o + 7],
          };
        });
    } finally {
      staging.destroy();
    }
  }

  bodyView(): BodyBufferView {
    return { buffer: this.bodyBuffer, slots: this.bodySlots, poses: this.poseBuffer };
  }

  /** Fixed-order max divergence after projection; optional CPU oracle, never encoded in the product's timestep. */
  async readDivergenceResidual(withCpuOracle = false) {
    const sources = [
      this.divergenceBuffer,
      ...(withCpuOracle
        ? [this.buffers.faceVel, this.buffers.rhs, this.buffers.cellType, this.faceWeight, this.faceSolid]
        : []),
    ];
    const staging = sources.map((source) =>
      this.device.createBuffer({
        size: source.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      }),
    );
    try {
      const encoder = this.device.createCommandEncoder(),
        pass = encoder.beginComputePass({ label: 'read-only divergence diagnostic' });
      pass.setPipeline(this.pipelineOf('diagnoseDivergence'));
      pass.setBindGroup(0, this.groupOf('diagnoseDivergence'));
      pass.dispatchWorkgroups(Math.ceil(this.cells / 64));
      pass.end();
      sources.forEach((source, i) => encoder.copyBufferToBuffer(source, 0, staging[i], 0, source.size));
      this.device.queue.submit([encoder.finish()]);
      await Promise.all(staging.map((buffer) => buffer.mapAsync(GPUMapMode.READ)));
      const data = staging.map((buffer) => buffer.getMappedRange().slice(0));
      const blocks = new Float32Array(data[0]);
      let maxAfter = 0,
        maxBefore = 0;
      for (let i = 0; i < blocks.length; i += 4) {
        maxAfter = Math.max(maxAfter, blocks[i]);
        maxBefore = Math.max(maxBefore, blocks[i + 1]);
      }
      if (![maxAfter, maxBefore].every(Number.isFinite)) throw new Error('Non-finite divergence diagnostic');
      let cpuOracleError: number | null = null;
      if (withCpuOracle) {
        const velocities = new Float32Array(data[1]),
          rhs = new Float32Array(data[2]),
          types = new Uint32Array(data[3]);
        const weights = new Float32Array(data[4]),
          solids = new Float32Array(data[5]);
        // Same cut-face divergence as cutDivergence() in apic3d.wgsl: mix(solid, fluid, open fraction).
        const cut = (index: number) =>
          Math.fround(
            solids[index] + Math.fround(weights[index] * Math.fround(velocities[index] - solids[index])),
          );
        const [nx, ny] = this.layout.dims,
          fx = nx + 1,
          fy = ny + 1,
          strides = [1, fx, fx * fy];
        let cpuAfter = 0,
          cpuBefore = 0;
        for (let i = 0; i < this.cells; i++)
          if (types[i] === 1) {
            const x = i % nx,
              y = Math.floor(i / nx) % ny,
              z = Math.floor(i / (nx * ny)),
              face = x + fx * (y + fy * z);
            let divergence = 0;
            for (let a = 0; a < 3; a++)
              divergence = Math.fround(
                divergence + Math.fround(cut(4 * (face + strides[a]) + a) - cut(4 * face + a)),
              );
            cpuAfter = Math.max(cpuAfter, Math.abs(divergence));
            cpuBefore = Math.max(cpuBefore, Math.fround(Math.abs(rhs[i]) * Math.fround(this.dtSubstep)));
          }
        cpuOracleError = Math.max(Math.abs(maxAfter - cpuAfter), Math.abs(maxBefore - cpuBefore));
      }
      return {
        maxAfter,
        maxBefore,
        relative: maxBefore > 0 ? maxAfter / maxBefore : maxAfter === 0 ? 0 : null,
        cpuOracleError,
      };
    } finally {
      for (const buffer of staging) {
        if (buffer.mapState === 'mapped') buffer.unmap();
        buffer.destroy();
      }
    }
  }

  /** Diagnostic: post-projection divergence of every fluid cell (cells/s), with the cell types, for hotspot analysis. */
  async readCellDivergence(): Promise<{
    divergence: Float32Array;
    before: Float32Array;
    types: Uint32Array;
  }> {
    const sources = [this.buffers.faceVel, this.buffers.rhs, this.buffers.cellType];
    const staging = sources.map((source) =>
      this.device.createBuffer({
        size: source.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      }),
    );
    try {
      const encoder = this.device.createCommandEncoder();
      sources.forEach((source, i) => encoder.copyBufferToBuffer(source, 0, staging[i], 0, source.size));
      this.device.queue.submit([encoder.finish()]);
      await Promise.all(staging.map((buffer) => buffer.mapAsync(GPUMapMode.READ)));
      const velocities = new Float32Array(staging[0].getMappedRange().slice(0)),
        rhs = new Float32Array(staging[1].getMappedRange().slice(0));
      const types = new Uint32Array(staging[2].getMappedRange().slice(0));
      const [nx, ny] = this.layout.dims,
        fx = nx + 1,
        fy = ny + 1,
        strides = [1, fx, fx * fy];
      const divergence = new Float32Array(this.cells),
        before = new Float32Array(this.cells);
      for (let i = 0; i < this.cells; i++)
        if (types[i] === 1) {
          const x = i % nx,
            y = Math.floor(i / nx) % ny,
            z = Math.floor(i / (nx * ny)),
            face = x + fx * (y + fy * z);
          let value = 0;
          for (let a = 0; a < 3; a++)
            value += velocities[4 * (face + strides[a]) + a] - velocities[4 * face + a];
          divergence[i] = value;
          before[i] = rhs[i] * this.dtSubstep;
        }
      return { divergence, before, types };
    } finally {
      for (const buffer of staging) {
        if (buffer.mapState === 'mapped') buffer.unmap();
        buffer.destroy();
      }
    }
  }

  /** Diagnostic copy of the S4 density right-hand side of the last substep (-excess density; > 0 where it contracts). */
  async readDensityRhs(): Promise<Float32Array> {
    const source = this.buffers.densityRhs;
    const staging = this.device.createBuffer({
      size: source.size,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    try {
      const encoder = this.device.createCommandEncoder();
      encoder.copyBufferToBuffer(source, 0, staging, 0, source.size);
      this.device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const values = new Float32Array(staging.getMappedRange().slice(0));
      staging.unmap();
      return values;
    } finally {
      staging.destroy();
    }
  }

  /** Diagnostic copy of the level set used by ghostTheta, independent of the pressure field. */
  async readCellPhi(): Promise<Float32Array> {
    const source = this.buffers.phi;
    const staging = this.device.createBuffer({
      size: source.size,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    try {
      const encoder = this.device.createCommandEncoder();
      encoder.copyBufferToBuffer(source, 0, staging, 0, source.size);
      this.device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const phi = new Float32Array(staging.getMappedRange().slice(0));
      staging.unmap();
      return phi;
    } finally {
      staging.destroy();
    }
  }

  /** N3.3 diagnostic: reads projection masks (`cellType`, `phi`, `faceWeight`) in one encoder submit. */
  async readProjectionMasks(): Promise<{
    readonly tick: number;
    readonly simSeconds: number;
    readonly layout: ApicLayout;
    readonly cellType: Uint32Array;
    readonly phi: Float32Array;
    readonly faceWeight: Float32Array;
  }> {
    if (this.disposed) throw new Error('ApicSim3d disposed');
    const make = (label: string, size: number) =>
      this.device.createBuffer({
        label: `air mask ${label}`,
        size: Math.max(16, size),
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
    const stType = make('cellType', this.buffers.cellType.size);
    const stPhi = make('phi', this.buffers.phi.size);
    const stWeight = make('faceWeight', this.faceWeight.size);
    try {
      const encoder = this.device.createCommandEncoder({ label: 'read projection masks' });
      encoder.copyBufferToBuffer(this.buffers.cellType, 0, stType, 0, this.buffers.cellType.size);
      encoder.copyBufferToBuffer(this.buffers.phi, 0, stPhi, 0, this.buffers.phi.size);
      encoder.copyBufferToBuffer(this.faceWeight, 0, stWeight, 0, this.faceWeight.size);
      this.device.queue.submit([encoder.finish()]);
      await Promise.all([
        stType.mapAsync(GPUMapMode.READ),
        stPhi.mapAsync(GPUMapMode.READ),
        stWeight.mapAsync(GPUMapMode.READ),
      ]);
      const cellType = new Uint32Array(stType.getMappedRange().slice(0));
      const phi = new Float32Array(stPhi.getMappedRange().slice(0));
      const faceWeight = new Float32Array(stWeight.getMappedRange().slice(0));
      stType.unmap();
      stPhi.unmap();
      stWeight.unmap();
      return {
        tick: this.ticks,
        simSeconds: this.ticks * this.quantumSeconds,
        layout: this.layout,
        cellType,
        phi,
        faceWeight,
      };
    } finally {
      stType.destroy();
      stPhi.destroy();
      stWeight.destroy();
    }
  }

  /** Last substep's pressure force, sampled before clearing, including for held bodies. SI newtons. */
  async readBodyPressureForces(): Promise<Vec3[]> {
    const staging = this.device.createBuffer({
      size: MAX_BODIES * 16,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    try {
      const encoder = this.device.createCommandEncoder();
      encoder.copyBufferToBuffer(this.bodyForceLast, 0, staging, 0, staging.size);
      this.device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const data = new Float32Array(staging.getMappedRange().slice(0));
      staging.unmap();
      // p_grid = p_SI/(rho*dx^2), area_grid = area_SI/dx^2, so F_SI = rho*dx^4 * F_grid.
      const scale = this.liquidDensity * this.layout.dxMetres ** 4;
      return Array.from(
        { length: this.bodySlots },
        (_, i) => [data[4 * i] * scale, data[4 * i + 1] * scale, data[4 * i + 2] * scale] as Vec3,
      );
    } finally {
      staging.destroy();
    }
  }

  particleView(): ParticleBufferView {
    return {
      buffer: this.band?.display ?? this.particles,
      count: this.count,
      strideBytes: PARTICLE_STRIDE_BYTES,
      originMetres: this.layout.originMetres,
      dxMetres: this.layout.dxMetres,
    };
  }
  /** Diagnostic state buffers including the scalar sidecar and reserve slots; also copied losslessly by rewind. */
  particleStateBuffers(): readonly GPUBuffer[] {
    return [this.particles, this.particleMatter, ...(this.band?.active ? this.band.physicalBuffers() : [])];
  }
  /** Development: the confinement's vorticity field (null when the tier has none). */
  readVorticity(): Promise<Float32Array> | null {
    return this.vorticity?.read() ?? null;
  }
  narrowBandStatus() {
    return this.band?.active ? this.band.status() : Promise.resolve(null);
  }
  private updateBandDisplay(encoder: GPUCommandEncoder): void {
    if (!this.band) return;
    if (!this.band.active) {
      this.band.copyDisplay(encoder);
      return;
    }
    const profiler = this.profiler,
      index = profiler?.labels.length ?? 0;
    const timing = profiler && 2 * index + 2 <= profiler.capacity;
    if (timing) profiler.labels.push('nb.display');
    const pass = encoder.beginComputePass({
      label: 'NB derived display',
      ...(timing
        ? {
            timestampWrites: {
              querySet: profiler.querySet,
              beginningOfPassWriteIndex: 2 * index,
              endOfPassWriteIndex: 2 * index + 1,
            },
          }
        : {}),
    });
    this.band.render((_label, pipeline, group, x, y = 1) => {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(x, y);
    });
    pass.end();
  }
  /** Material transport needs full Lagrangian history. Reconstruct its core once, before accepting that command. */
  private leaveBand(): void {
    if (!this.band || this.band.disabled) return;
    const encoder = this.device.createCommandEncoder({ label: 'NB return to full APIC' });
    if (this.band.active) {
      const pass = encoder.beginComputePass();
      this.band.fallback((_label, pipeline, group, x, y = 1) => {
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(x, y);
      });
      pass.end();
      this.band.setMode(encoder, false);
    }
    this.band.disabled = true;
    this.updateBandDisplay(encoder);
    this.device.queue.submit([encoder.finish()]);
  }

  surfaceView(): SurfaceHeightView {
    return {
      texture: this.surfaceTexture,
      massTexture: this.massLevelTexture,
      dims: [this.layout.dims[0], this.layout.dims[2]],
      originMetres: this.layout.originMetres,
      dxMetres: this.layout.dxMetres,
    };
  }

  private clearSurface(): void {
    const [nx, , nz] = this.layout.dims;
    this.device.queue.writeTexture(
      { texture: this.surfaceTexture },
      new Float32Array(nx * nz).fill(-1),
      { bytesPerRow: nx * 4 },
      [nx, nz],
    );
    this.device.queue.writeTexture(
      { texture: this.massLevelTexture },
      new Float32Array(nx * nz * 2).map((_, i) => (i % 2 === 0 ? -1 : 0)),
      { bytesPerRow: nx * 8 },
      [nx, nz],
    );
  }
  /** Rebuild display-only phi/height from restored positions while paused; never integrates forces or time. */
  private rebuildSurface(): void {
    if (this.waveMakerClock.active) {
      const x = this.layout.lo[0] + this.waveMakerClock.at(this.ticks)!.positionMetres / this.layout.dxMetres;
      this.device.queue.writeBuffer(this.waveMakerBuffer, 0, new Float32Array([x, 0, x, x]));
    }
    this.writeParams(0);
    const encoder = this.device.createCommandEncoder({ label: 'restored free surface' });
    this.valves.forEach(({ clock }, gate) => this.placeValve(encoder, gate, clock.stop));
    this.findNearestFixed(encoder);
    encoder.clearBuffer(this.buffers.faceAcc);
    encoder.clearBuffer(this.buffers.cellCount);
    encoder.clearBuffer(this.buffers.phiSum);
    const pass = encoder.beginComputePass();
    const run = (entry: string, key: string, groups: number, y = 1) => {
      const suffix =
        entry === 'p2g'
          ? (this.materials.population ? '.population' : '') +
            (this.materials.openTop ? '.open' : '') +
            (this.waveMakerClock.active ? '.wave' : '')
          : entry === 'classifySurface' && this.waveMakerClock.active
            ? '.wave'
            : '';
      pass.setPipeline(this.pipelineOf(entry + suffix));
      pass.setBindGroup(0, this.groupOf(key + suffix));
      pass.dispatchWorkgroups(groups, y);
    };
    const cells = Math.ceil(this.cells / 64);
    if (!this.band?.active) {
      run('p2g', 'p2g', Math.ceil(this.count / 64));
      run('levelSet', 'levelSet', cells);
      run('redistanceInit', 'redistanceInit', cells);
      for (let i = 0; i < REDISTANCE_PASSES; i++)
        run('redistance', i % 2 === 0 ? 'redistanceAB' : 'redistanceBA', cells);
      run('classifySurface', 'classifySurface', cells);
    }
    run(
      'surfaceHeight',
      'surfaceHeight',
      Math.ceil(this.layout.dims[0] / 8),
      Math.ceil(this.layout.dims[2] / 8),
    );
    if (!this.band?.active)
      run('massLevel', 'massLevel', Math.ceil(this.layout.dims[0] / 8), Math.ceil(this.layout.dims[2] / 8));
    pass.end();
    this.updateBandDisplay(encoder);
    this.device.queue.submit([encoder.finish()]);
  }

  private controls(): ControlState {
    const brush = this.brushClock.save(),
      gestureLoop = this.gestureLoop.save();
    return structuredClone({
      bodySpecs: Array.from({ length: this.bodySlots }, (_, i) => this.bodySpecs[i] ?? null),
      bodySlots: this.bodySlots,
      gravityCells: this.gravityCells,
      fields: this.fieldState,
      fieldDescriptors: this.liveFields,
      impulses: this.pendingImpulses,
      waveMaker: this.waveMakerClock.save(),
      ...(brush ? { brush } : {}),
      ...(gestureLoop ? { gestureLoop } : {}),
      ...(this.valves.length ? { valves: this.valves.map(({ clock }) => clock.save()) } : {}),
      ...(this.band ? { band: this.band.state() } : {}),
      lastActivityTick: this.lastActivityTick,
      tuning: this.tuning,
      box: {
        target: this.boxTarget,
        water: this.boxWater.particles,
        slots: this.boxWater.slots,
        current: this.boxCurrent,
      },
    });
  }
  private restoreControls(control: ControlState): void {
    this.bodySpecs.length = 0;
    control.bodySpecs.forEach((spec, i) => {
      if (spec) this.bodySpecs[i] = structuredClone(spec);
    });
    this.bodySlots = control.bodySlots;
    this.gravityCells = [...control.gravityCells];
    this.fieldState = [...control.fields];
    this.liveFields = structuredClone(control.fieldDescriptors);
    this.waveMakerClock.restore(control.waveMaker ?? null);
    this.brushClock.restore(control.brush ?? null);
    this.gestureLoop.restore(control.gestureLoop ?? null);
    control.valves?.forEach((state, gate) => this.valves[gate]?.clock.restore(state));
    const fields = new Uint8Array(this.fieldState);
    this.hasGravityFields = new Uint32Array(fields.buffer)[0] > 0;
    this.device.queue.writeBuffer(this.gravityFieldBuffer, 0, fields);
    this.band?.restore(control.band);
    this.pendingImpulses = structuredClone(control.impulses);
    this.lastActivityTick = control.lastActivityTick ?? this.ticks;
    const { current = DEFAULT_BOX_FRACTIONS, ...box } = control.box ?? {
      target: DEFAULT_BOX_FRACTIONS,
      water: 0,
      slots: 0,
    };
    this.applyBox(box);
    this.useBoxStep(stepResizableBox(this.layout, current, current, this.quantumSeconds));
    if (control.tuning) this.applyTuning(structuredClone(control.tuning));
    else this.writeParams(0);
  }
  private rewindSources(): GPUBuffer[] {
    return [
      this.particles,
      this.particleMatter,
      this.buffers.pressure,
      this.bodyBuffer,
      this.poseBuffer,
      this.materials.codes,
      this.materials.overflow,
      ...(this.band?.physicalBuffers() ?? []),
      ...(this.spill?.transfer?.checkpointBuffers() ?? []),
      ...(this.glow ? [this.glow.excitation] : []),
      ...(this.sealedAir ? [this.sealedAir.velocity] : []),
    ];
  }
  /** Admit a bounded ring, no readback or compression. The fixed journal budget is additional CPU memory. */
  enableRewind(
    budget?: number,
    journalBudget = REWIND_JOURNAL_BUDGET,
    hooks?: { readonly onBranch?: () => void; readonly onPrune?: () => void },
  ): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    if (this.history) return success(undefined);
    const sources = this.rewindSources(),
      plan = rewindPlan(
        sources.reduce((sum, b) => sum + b.size, 0),
        budget,
        Math.round(REWIND_SECONDS / this.quantumSeconds),
      );
    if (!plan.ok) return plan;
    this.replaySequence = 0;
    this.history = {
      points: [],
      journal: new TickJournal<PhysicsCommand>(journalBudget),
      plan: plan.value,
      head: { tick: this.ticks, nextSequence: 0 },
      bound: null,
      onBranch: hooks?.onBranch,
      onPrune: hooks?.onPrune,
    };
    const encoder = this.device.createCommandEncoder({ label: 'initial rewind checkpoint' });
    this.captureCheckpoint(encoder);
    this.device.queue.submit([encoder.finish()]);
    return success(undefined);
  }
  rewindInfo() {
    const h = this.history;
    return {
      availableSeconds: h ? Math.min(10, (this.ticks - h.points[0].tick) * this.quantumSeconds) : 0,
      gpuBytes: h ? (h.plan.bytes / h.plan.slots) * h.points.length : 0,
      gpuMaxBytes: h?.plan.bytes ?? 0,
      snapshotIntervalSeconds: (h?.plan.intervalTicks ?? 0) * this.quantumSeconds,
      journalBytes: h?.journal.bytes ?? 0,
    };
  }
  /** N4: current position in the command timeline, or null when rewind storage is unavailable. */
  cursor(): TimelineCursor | null {
    const h = this.history;
    if (!h) return null;
    if (h.bound) return { ...h.bound };
    return { tick: this.ticks, nextSequence: this.replaySequence };
  }
  /** N4: furthest recorded cursor in the active history (including redoable future). */
  headCursor(): TimelineCursor | null {
    return this.history ? { ...this.history.head } : null;
  }
  /** N4: true while paused at an undo cut with redoable future still retained. */
  hasUndoBound(): boolean {
    return Boolean(this.history?.bound);
  }
  /** N4: whether a cursor can currently be restored within the GPU ring and 10 s window. */
  canRestoreCursor(cursor: TimelineCursor): boolean {
    const h = this.history;
    if (this.disposed || !h) return false;
    if (
      !Number.isSafeInteger(cursor.tick) ||
      cursor.tick < 0 ||
      !Number.isSafeInteger(cursor.nextSequence) ||
      cursor.nextSequence < 0
    )
      return false;
    if (compareCursors(cursor, h.head) > 0) return false;
    if ((Math.max(this.ticks, h.head.tick) - cursor.tick) * this.quantumSeconds > 10 + 1e-9) return false;
    return checkpointBeforeCursor(h.points, cursor) !== undefined;
  }
  /** N4: commits an active undo cut immediately (e.g. on voluntary playback resume). */
  commitUndoBound(): void {
    const h = this.history;
    if (!h?.bound) return;
    this.truncateTo(h.bound);
    h.onBranch?.();
  }
  /** Diagnostic/test helper: forces one lossless checkpoint at the current `(tick, sequence)`. */
  captureRewindCheckpoint(): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    if (!this.history) return refusal('budget', 'Rewind storage is unavailable');
    const encoder = this.device.createCommandEncoder({ label: 'manual rewind checkpoint' });
    this.captureCheckpoint(encoder);
    this.device.queue.submit([encoder.finish()]);
    return success(undefined);
  }
  private captureCheckpoint(encoder: GPUCommandEncoder): void {
    const h = this.history!,
      sources = this.rewindSources();
    const evicted = h.points.length === h.plan.slots;
    const buffers = evicted
      ? h.points.shift()!.buffers
      : sources.map((b) =>
          this.device.createBuffer({
            label: 'lossless rewind buffer',
            size: b.size,
            usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
          }),
        );
    const profiler = this.profiler,
      index = profiler?.labels.length ?? 0;
    const timing = profiler && 2 * index + 2 <= profiler.capacity;
    if (timing) {
      profiler.labels.push('rewind.copy');
      encoder
        .beginComputePass({
          label: 'rewind copy start',
          timestampWrites: { querySet: profiler.querySet, beginningOfPassWriteIndex: 2 * index },
        })
        .end();
    }
    sources.forEach((b, i) => encoder.copyBufferToBuffer(b, 0, buffers[i], 0, b.size));
    if (timing)
      encoder
        .beginComputePass({
          label: 'rewind copy end',
          timestampWrites: { querySet: profiler.querySet, endOfPassWriteIndex: 2 * index + 1 },
        })
        .end();
    h.points.push({
      tick: this.ticks,
      sequence: h.journal.sequence,
      buffers,
      state: {
        control: this.controls(),
        motion: this.motion.save(),
        deltaOmega: this.pendingDeltaOmega,
        matter: this.matter.save(),
        materials: this.materials.saveControls(),
      },
    });
    h.journal.prune(h.points[0].sequence);
    if (evicted) h.onPrune?.();
  }
  private truncateTo(cursor: TimelineCursor): void {
    this.finishPieces(); // a waiting piece may copy into a checkpoint about to be destroyed
    const h = this.history!;
    // Destroy checkpoints strictly after `cursor` (including same-tick checkpoints containing undone commands).
    h.points
      .filter((p) => !checkpointAdmissible(p, cursor))
      .forEach((p) => p.buffers.forEach((b) => b.destroy()));
    h.points = h.points.filter((p) => checkpointAdmissible(p, cursor));
    h.journal.branchCursor(cursor);
    h.head = { tick: cursor.tick, nextSequence: h.journal.sequence };
    h.bound = null;
    this.replaySequence = h.journal.sequence;
  }
  private record(command: PhysicsCommand): Result<void> {
    this.lastActivityTick = this.ticks; // every physical command is an action on the water, replayed or not (calm.ts)
    const h = this.history;
    if (!h || this.replaying) return success(undefined);
    const cut: TimelineCursor | null =
      h.bound ?? (this.ticks < h.head.tick ? { tick: this.ticks, nextSequence: this.replaySequence } : null);
    // Test journal capacity against the retained prefix BEFORE destroying the future (N4).
    const fits = cut ? h.journal.canAppendBefore(command, cut) : h.journal.canAppend(command, Infinity);
    if (!fits) return refusal('budget', 'Rewind command journal is full');
    if (cut) {
      this.truncateTo(cut);
      h.onBranch?.();
      this.releaseOrphans('slot' in command ? command.slot : -1);
      if (command.kind !== 'brush') this.setBrush(null);
    }
    const appended = h.journal.append(this.ticks, command);
    if (appended.ok) {
      this.replaySequence = h.journal.sequence;
      h.head = { tick: this.ticks, nextSequence: h.journal.sequence };
    }
    return appended;
  }
  /**
   * A new action after a rewind into the middle of a carry cuts the recorded release: nobody holds the object any more,
   * so it is let go here. Bodies the scene itself holds up (E1b) and the one the action is about are left alone.
   */
  private releaseOrphans(ownSlot: number): void {
    for (let slot = 0; slot < this.bodySlots; slot++)
      if (slot !== ownSlot && this.isHeld(slot) && !this.sceneHeldSlots.has(slot)) this.releaseGrab(slot);
  }
  private applyCommand(command: PhysicsCommand): void {
    this.lastActivityTick = this.ticks; // replayed object commands do not pass through `record` (calm.ts)
    let result: Result<unknown> = success(undefined);
    switch (command.kind) {
      case 'body':
        this.applyBody(command);
        break;
      case 'grab':
        result = this.moveGrab(command.slot, command.target);
        break;
      case 'release':
        result = this.releaseGrab(command.slot);
        break;
      case 'impulse':
        result = this.impulse(command.center, command.radius, command.delta);
        break;
      case 'brush':
        result = this.setBrush(command.value);
        break;
      case 'repeat':
        result = this.repeatGesture(command.value);
        break;
      case 'valve':
        result = this.setValve(command.value, command.gate);
        break;
      case 'gravity':
        result = this.setGravity(command.value);
        break;
      case 'fields':
        result = this.setFields(command.value);
        break;
      case 'moveField':
        result = this.moveField(command.id, command.centerMetres);
        break;
      case 'waveMaker':
        result = this.setWaveMaker(command.value);
        break;
      case 'waveMakerPulse':
        result = this.pulseWaveMaker(command.value);
        break;
      case 'overflow':
        result = this.setOverflow(command.value);
        break;
      case 'box':
        this.applyBox(command.value);
        break;
      case 'shake':
        result = this.setShake(command.value);
        break;
      case 'rotation':
        result = this.setRotation(command.value);
        break;
      case 'dye':
        result = this.paintDye(command.value);
        break;
      case 'pour':
        result = this.pour(command.value);
        break;
      case 'stopPour':
        result = this.stopPour(command.id);
        break;
      case 'tuning':
        result = this.setTuning(command.value);
        break;
    }
    if (!result.ok) throw new Error(`Rewind command ${command.kind}: ${result.detail}`);
  }
  private replaySequence = 0;
  private replayToCursor(target: TimelineCursor): void {
    const h = this.history!;
    this.replaying = true;
    try {
      const limit = compareCursors(target, h.head) <= 0 ? target : h.head;
      const commands = h.journal.between(this.replaySequence, limit);
      const advance = (end: number) => {
        while (this.ticks < end) {
          const encoder = this.device.createCommandEncoder({ label: 'rewind replay' });
          this.encodeBatch(encoder, Math.min(10, end - this.ticks));
          this.device.queue.submit([encoder.finish()]);
        }
      };
      for (const entry of commands) {
        advance(entry.tick);
        this.applyCommand(entry.value);
        this.replaySequence = entry.sequence + 1;
      }
      advance(target.tick);
    } finally {
      this.replaying = false;
    }
    if (target.tick > h.head.tick) {
      h.head = { tick: target.tick, nextSequence: h.journal.sequence };
      this.replaySequence = h.journal.sequence;
      if (target.tick - h.points.at(-1)!.tick >= h.plan.intervalTicks) {
        const encoder = this.device.createCommandEncoder({ label: 'rewind resumed checkpoint' });
        this.captureCheckpoint(encoder);
        this.device.queue.submit([encoder.finish()]);
      }
    }
  }
  private restoreFromPoint(point: Checkpoint, target: TimelineCursor): void {
    this.mutationEpoch++;
    this.restoreControls(point.state.control);
    this.ticks = point.tick;
    this.motion.restore(point.state.motion);
    this.pendingDeltaOmega = point.state.deltaOmega;
    this.materials.restoreControls(point.state.materials);
    this.matter.restore(point.state.matter);
    const encoder = this.device.createCommandEncoder({ label: 'restore lossless rewind checkpoint' });
    this.rewindSources().forEach((b, i) => encoder.copyBufferToBuffer(point.buffers[i], 0, b, 0, b.size));
    this.rockPush?.clear(encoder);
    this.matter.gather(encoder);
    this.materials.gather(encoder);
    this.glow?.publish(encoder);
    this.spill?.observer?.restart(encoder, point.tick);
    this.device.queue.submit([encoder.finish()]);
    this.replaySequence = point.sequence;
    // Read by the renderer; a target right on a checkpoint replays no quantum that would set it.
    this.calmNow = this.tuning.calm.enabled
      ? calmFactors(this.ticks - 1 - this.lastActivityTick, this.quantumSeconds, this.dtSubstep, this.tuning.calm)
      : LIVE;
    this.replayToCursor(target);
    this.materials.drainEvents();
    this.tileCompaction?.resetPrevMask();
    this.rebuildSurface();
  }
  /** N4: restores the exact `(tick, nextSequence)` state; keeps an active playback bound when behind head. */
  restoreCursor(cursor: TimelineCursor, options?: { readonly keepBound?: boolean }): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    if (!this.history) return refusal('budget', 'Rewind storage is unavailable');
    if (!this.canRestoreCursor(cursor))
      return refusal('invalid-input', 'Requested cursor is outside available rewind history');
    const h = this.history,
      point = checkpointBeforeCursor(h.points, cursor)!;
    this.restoreFromPoint(point, cursor);
    const keepBound = options?.keepBound ?? true;
    h.bound = keepBound && compareCursors(cursor, h.head) < 0 ? { ...cursor } : null;
    return success(undefined);
  }
  /** Restores the latest predecessor, then replays accepted commands to the nearest completed tick (inclusive). */
  rewind(seconds: number): Result<void> {
    if (this.disposed) return refusal('disposed', 'APIC solver is disposed');
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 10)
      return refusal('invalid-input', 'Rewind must be within 0–10 seconds');
    if (!this.history) return refusal('budget', 'Rewind storage is unavailable');
    if (seconds === 0) return success(undefined);
    const h = this.history;
    if (h.bound) {
      // Manual time-bar rewind after an undo commits the undo cut so undone commands cannot resurrect.
      this.truncateTo(h.bound);
      h.onBranch?.();
    }
    const target = this.ticks - Math.round(seconds / this.quantumSeconds),
      point = checkpointBefore(h.points, target);
    if (!point) return refusal('invalid-input', 'Requested time precedes available rewind history');
    this.restoreFromPoint(point, { tick: target, nextSequence: h.journal.sequence });
    h.bound = null;
    return success(undefined);
  }

  /** N5 diagnostic: reads active and evicted tile counts from the last compacted redistance pass. */
  async readTileCompactionStats(): Promise<TileStats | null> {
    return this.tileCompaction ? this.tileCompaction.readStats() : null;
  }

  /**
   * N3.1 diagnostic: advances one quantum and copies faceVel (after project) and particles (before g2p, after g2p,
   * after applyShift) on its last substep without altering any solver computation or normal-path overhead.
   */
  async captureNextQuantumStages(): Promise<StageCaptureSnapshot> {
    if (this.disposed) throw new Error('ApicSim3d disposed');
    const particleBytes = this.count * PARTICLE_STRIDE_BYTES;
    const makeStaging = (label: string, size: number) =>
      this.device.createBuffer({
        label: `stage diag ${label}`,
        size: Math.max(16, size),
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
    const staging: StageCaptureBuffers = {
      particlesPre: makeStaging('particlesPre', particleBytes),
      faceVel: makeStaging('faceVel', this.buffers.faceVel.size),
      faceVelOld: makeStaging('faceVelOld', this.buffers.faceVelOld.size),
      faceWeight: makeStaging('faceWeight', this.faceWeight.size),
      particlesAfterG2p: makeStaging('particlesAfterG2p', particleBytes),
      particlesAfterShift: makeStaging('particlesAfterShift', particleBytes),
      bodies: makeStaging('bodies', this.bodyBuffer.size),
      poses: makeStaging('poses', this.poseBuffer.size),
      bodyForceLast: makeStaging('bodyForceLast', this.bodyForceLast.size),
    };
    const all = Object.values(staging);
    try {
      const encoder = this.device.createCommandEncoder({ label: 'apic stage diagnostic quantum' });
      this.encodeBatch(encoder, 1, staging);
      this.device.queue.submit([encoder.finish()]);
      const read = async (buf: GPUBuffer): Promise<Float32Array> => {
        await buf.mapAsync(GPUMapMode.READ);
        const out = new Float32Array(buf.getMappedRange().slice(0));
        buf.unmap();
        return out;
      };
      const [
        particlesPre,
        faceVel,
        faceVelOld,
        faceWeight,
        particlesAfterG2p,
        particlesAfterShift,
        bodies,
        poses,
        bodyForceLast,
      ] = await Promise.all([
        read(staging.particlesPre),
        read(staging.faceVel),
        read(staging.faceVelOld),
        read(staging.faceWeight),
        read(staging.particlesAfterG2p),
        read(staging.particlesAfterShift),
        read(staging.bodies),
        read(staging.poses),
        read(staging.bodyForceLast),
      ]);
      return {
        tick: this.ticks,
        simSeconds: this.ticks * this.quantumSeconds,
        quantumSeconds: this.quantumSeconds,
        substepsPerQuantum: this.tier.substepsPerQuantum,
        count: this.count,
        layout: this.layout,
        particlesPre,
        faceVel,
        faceVelOld,
        faceWeight,
        particlesAfterG2p,
        particlesAfterShift,
        bodies,
        poses,
        bodyForceLast,
      };
    } finally {
      for (const buf of all) buf.destroy();
    }
  }

  /** N3.2 diagnostic: reads back the CSF curvature field (cells^-1), or null when surfaceTension is off. */
  async readCurvature(): Promise<Float32Array | null> {
    if (this.disposed || !this.surfaceTension) return null;
    return this.surfaceTension.readCurvature();
  }

  /** Canonical 80-byte CPU records, reconstructed without float arithmetic from the two f32 buffers.
   * Rewind copies both raw GPU buffers directly; it never goes through this conversion.
   */
  async snapshot() {
    const read = async (source: GPUBuffer, size = source.size) => {
      const staging = this.device.createBuffer({
        size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const encoder = this.device.createCommandEncoder();
      encoder.copyBufferToBuffer(source, 0, staging, 0, size);
      this.device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const copy = staging.getMappedRange().slice(0);
      staging.unmap();
      staging.destroy();
      return copy;
    };
    const ticks = this.ticks;
    const [bodies, poses] = [await read(this.bodyBuffer), await read(this.poseBuffer)];
    const joined = new Uint8Array(bodies.byteLength + poses.byteLength);
    joined.set(new Uint8Array(bodies));
    joined.set(new Uint8Array(poses), bodies.byteLength);
    return {
      ticks,
      particles: unpackParticles(
        await read(this.band?.display ?? this.particles, this.count * PARTICLE_STRIDE_BYTES),
        await read(this.particleMatter, this.count * 16),
      ),
      band: this.band?.active
        ? {
            pool: await read(this.particles, this.count * PARTICLE_STRIDE_BYTES),
            buffers: await Promise.all(this.band.physicalBuffers().map((b) => read(b))),
          }
        : undefined,
      pressure: await read(this.buffers.pressure),
      bodies: joined.buffer,
      tankMotion: this.motion.save(),
      deltaOmega: this.pendingDeltaOmega,
      matter: this.matter.save(),
      materials: await this.materials.snapshot(),
      control: this.controls(),
      glow: this.glow ? await read(this.glow.excitation) : undefined,
      sealedAir: this.sealedAir ? await read(this.sealedAir.velocity) : undefined,
    };
  }

  restore(state: {
    readonly ticks: number;
    readonly particles: ArrayBuffer;
    readonly pressure: ArrayBuffer;
    readonly bodies?: ArrayBuffer;
    readonly tankMotion?: TankMotionState;
    readonly deltaOmega?: number;
    readonly matter?: ReturnType<MatterTransport['save']>;
    readonly materials?: Awaited<ReturnType<MaterialSystem['snapshot']>>;
    readonly control?: ControlState;
    readonly band?: { pool: ArrayBuffer; buffers: ArrayBuffer[] };
    readonly glow?: ArrayBuffer;
    readonly sealedAir?: ArrayBuffer;
  }): Result<void> {
    const count = state.materials?.clock.highWater ?? this.count;
    if (
      count > this.materials.capacity ||
      state.particles.byteLength !== count * SNAPSHOT_PARTICLE_STRIDE_BYTES ||
      state.pressure.byteLength !== this.buffers.pressure.size ||
      (state.materials &&
        (state.materials.codes.byteLength !== this.materials.codes.size ||
          state.materials.overflow.byteLength !== 32))
    )
      return refusal('invalid-input', 'Snapshot does not match this layout');
    if (
      state.control?.band?.active &&
      (!this.band ||
        !state.band ||
        state.band.pool.byteLength !== count * PARTICLE_STRIDE_BYTES ||
        state.band.buffers.length !== this.band.physicalBuffers().length ||
        state.band.buffers.some((b, i) => b.byteLength !== this.band!.physicalBuffers()[i].size))
    )
      return refusal('invalid-input', 'Snapshot lacks the NB physical grid');
    const packed = packParticles(state.particles);
    this.device.queue.writeBuffer(
      this.particles,
      0,
      state.control?.band?.active ? state.band!.pool : packed.particles,
    );
    if (state.control?.band?.active)
      this.band!.physicalBuffers().forEach((b, i) =>
        this.device.queue.writeBuffer(b, 0, state.band!.buffers[i]),
      );
    this.device.queue.writeBuffer(this.particleMatter, 0, packed.scalars);
    this.device.queue.writeBuffer(this.buffers.pressure, 0, state.pressure);
    if (state.bodies) {
      this.device.queue.writeBuffer(
        this.bodyBuffer,
        0,
        state.bodies,
        0,
        Math.min(state.bodies.byteLength, this.bodyBuffer.size),
      );
      if (state.bodies.byteLength >= this.bodyBuffer.size + this.poseBuffer.size)
        this.device.queue.writeBuffer(
          this.poseBuffer,
          0,
          state.bodies,
          this.bodyBuffer.size,
          this.poseBuffer.size,
        );
    }
    this.ticks = state.ticks;
    this.mutationEpoch++;
    if (this.history) {
      this.finishPieces();
      this.history.points.forEach((p) => p.buffers.forEach((b) => b.destroy()));
      this.history = null;
    }
    if (state.control) this.restoreControls(state.control);
    if (this.band && !state.control?.band) this.band.restore({ active: false, disabled: true });
    if (state.tankMotion) this.motion.restore(state.tankMotion);
    this.pendingDeltaOmega = state.deltaOmega ?? 0;
    if (!state.control) {
      this.pendingImpulses = [];
      this.brushClock.restore(null);
      this.gestureLoop.restore(null);
    }
    if (state.materials) this.materials.restore(state.materials);
    if (this.materials.population) this.matter.enablePopulation(this.materials.capacity, this.count);
    this.matter.restore(state.matter);
    const encoder = this.device.createCommandEncoder({ label: 'restored matter volume' });
    // A previous future may have used more reserve slots. Their contents are outside this snapshot's prefix.
    if (packed.particles.byteLength < this.particles.size)
      encoder.clearBuffer(
        this.particles,
        packed.particles.byteLength,
        this.particles.size - packed.particles.byteLength,
      );
    if (packed.scalars.byteLength < this.particleMatter.size)
      encoder.clearBuffer(
        this.particleMatter,
        packed.scalars.byteLength,
        this.particleMatter.size - packed.scalars.byteLength,
      );
    this.matter.gather(encoder);
    this.materials.gather(encoder);
    if (this.glow) {
      const { excitation } = this.glow;
      if (state.glow?.byteLength === excitation.size) this.device.queue.writeBuffer(excitation, 0, state.glow);
      else encoder.clearBuffer(excitation); // a state saved without the glow: dark water
      this.glow.publish(encoder);
    }
    if (this.sealedAir) {
      const { velocity } = this.sealedAir;
      if (state.sealedAir?.byteLength === velocity.size) this.device.queue.writeBuffer(velocity, 0, state.sealedAir);
      else encoder.clearBuffer(velocity); // a state saved without it: air at rest
    }
    this.rockPush?.clear(encoder);
    this.updateBandDisplay(encoder);
    this.device.queue.submit([encoder.finish()]);
    this.clearSurface(); // Derived fields are rebuilt by the next quantum; never render pre-restore heights.
    this.tileCompaction?.resetPrevMask();
    return success(undefined);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.steps?.drop();
    this.history?.points.forEach((p) => p.buffers.forEach((b) => b.destroy()));
    this.history = null;
    this.pressureOut?.destroy();
    this.waterCounter?.destroy();
    this.boxUpload?.destroy();
    this.gestureUpload?.destroy();
    this.pressureOut = null;
    this.waterCounter = null;
    for (const buffer of [
      this.particles,
      ...Object.values(this.buffers),
      ...this.params,
      this.impulseBuffer,
      this.brushBuffer,
      this.bodyBuffer,
      this.bodyForceBuffer,
      this.bodyForceLast,
      ...this.pressureExt,
      this.bodySurfaceForce,
      this.divergenceBuffer,
      ...Object.values(this.sortBuffers),
      this.particleMatter,
      this.poseBuffer,
      this.shapeSamples,
      this.shapeTraction,
      this.faceWeight,
      this.faceSolid,
      this.pcgStatus,
      this.gravityFieldBuffer,
      this.motionBuffer,
      this.motionUpload,
      this.waveMakerBuffer,
      this.waveMakerUpload,
    ])
      buffer.destroy();
    this.shapeField.destroy();
    this.fixedUniform?.destroy();
    this.fixedPlaceholder?.destroy();
    this.fixedTexture?.destroy();
    this.rockTexture?.destroy();
    for (const { upload } of this.valves) upload.destroy();
    this.fixedNear?.destroy();
    this.fixedGhost?.forEach((texture) => texture.destroy());
    for (const buffer of Object.values(this.cgBuffers)) buffer.destroy();
    if (this.profiler) {
      this.profiler.querySet.destroy();
      this.profiler.resolve.destroy();
      this.profiler.staging.destroy();
    }
    for (const level of this.mgBuffers) for (const buffer of level.params) buffer.destroy();
    for (const buffer of [...this.mgOwned, ...Object.values(this.mgPacked), this.mgTail.uniform])
      buffer.destroy();
    this.surfaceTexture.destroy();
    this.massLevelTexture.destroy();
    this.matter.dispose();
    this.glow?.dispose();
    this.materials.dispose();
    this.geometryWeights.destroy();
    this.surfaceTension?.dispose();
    this.vorticity?.dispose();
    this.sealedAir?.dispose();
    this.rockPush?.dispose();
    this.band?.dispose();
    this.tileCompaction?.dispose();
    this.spill?.observer?.dispose();
    this.spill?.transfer?.dispose();
    this.objectives?.dispose();
  }
}
