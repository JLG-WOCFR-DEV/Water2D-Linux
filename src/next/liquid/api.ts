import { finiteVec, refusal, success, type Result, type Vec2, type Vec3 } from '../contracts/common';
import type { SimCommand } from '../contracts/simulation';
import type { ToolPointerEvent } from '../contracts/tools';
import type { GridField, GridView, ObjectiveReading, ObjectiveSpec } from './objectives/model';
import type { LiquidPace } from './pace';
import type { LiquidFaultCode } from './gpu';
import type { Moment } from './moments';
import type { WaterStyle } from './waterStyle';
import type { SolverStructure, SolverTuning, SolverTuningPatch } from './apic/tuning';
export type { LiquidPace } from './pace';
export type { LiquidFaultCode } from './gpu';
export type { LiquidTier } from './tier';
export { saveTierPreference, TIER_STORAGE_KEY } from './tier';
export { checkObjective, GRID_FIELDS, isGridField } from './objectives/model';
export type {
  GridField,
  GridPayload,
  GridView,
  ObjectiveKind,
  ObjectiveReading,
  ObjectiveSpec,
} from './objectives/model';

/**
 * UI-facing liquid runtime API (plan V2, V2-01). Consumers (UI, tools, play) depend on this
 * file and on `fake.ts` only; the GPU runtime implements the same handle in V2-14.
 * Incompatible changes increment LIQUID_API_VERSION and update the fake in the same commit.
 */
export const LIQUID_API_VERSION = 10 as const; // v10: the rim opened or closed during the run (setOverflow); v9: piston, four emitters, movable fields (P10)

export const LOAD_STAGES = ['adapter', 'pipelines', 'scene', 'first-frame', 'ready'] as const;
export type LoadStage = (typeof LOAD_STAGES)[number];
/** `fraction` is in [0, 1] and never decreases within one load; `ready` always reports 1. */
export interface LoadProgress {
  readonly stage: LoadStage;
  readonly fraction: number;
}

/** Closed list used by content `requires`; a runtime advertises what it really supports. */
export const LIQUID_CAPABILITIES = [
  'bodies',
  'waves',
  'wave-maker',
  'rewind',
  'gravity-vector',
  'gravity-fields',
  'shake',
  'rotation',
  'caustics',
  'underwater',
  'dye',
  'salinity',
  'surface-tension',
  'viscosity',
  'oil',
  'diffuse',
  'audio-events',
  'overflow',
  'objectives',
] as const;
export type LiquidCapability = (typeof LIQUID_CAPABILITIES)[number];

export type LiquidPhase = 'loading' | 'ready' | 'fault';
export type LiquidBackendKind = 'mpm' | 'pbf' | 'fake';
export type BodyShape = 'sphere' | 'box' | 'capsule';
export type LiquidTool = 'stir' | 'grab' | 'orbit';
/** K3: what a drag in the water does. `push` is the everyday stir; the others act for as long as the pointer is down. */
export const HELD_SHAPES = ['spout', 'swirl', 'attract'] as const;
export type HeldShape = (typeof HELD_SHAPES)[number];
export type BrushShape = 'push' | HeldShape;
export interface BrushTool {
  readonly shape: BrushShape;
  readonly radiusMetres: number;
}
export const DEFAULT_BRUSH: BrushTool = Object.freeze({ shape: 'push', radiusMetres: 0.06 });
export const BRUSH_RADIUS_METRES = Object.freeze({ min: 0.03, max: 0.1 });
export const PLAYBACK_RATES = [1, 0.5, 0.25, 0.1] as const;
export type PlaybackRate = (typeof PLAYBACK_RATES)[number];

export interface BodyInfo {
  readonly id: string;
  readonly shape: BodyShape;
  /** Sphere/capsule radius or box half-extent, metres. */
  readonly sizeMetres: number;
  readonly massKg: number;
  readonly densityKgPerM3: number;
  readonly held: boolean;
  /** What the object looks like (phase 3); omitted means a ball. */
  readonly kind?: BodyKind;
  /** Catalogue or scene material it is painted with (M1); omitted when it has none. */
  readonly materialId?: string;
  /** Optional localized display name overriding the generic shape name (e.g. "Gros rocher" instead of "Galet"). */
  readonly label?: Readonly<Record<'fr' | 'en', string>>;
}
/** Drawn shapes, in the order of bodies/visuals.ts BODY_VISUAL. */
export const BODY_KINDS = ['ball', 'duck', 'cube', 'pebble', 'cylinder', 'prism', 'buoy', 'wheel'] as const;
export type BodyKind = (typeof BODY_KINDS)[number];

/** N1: pressure probe reading synchronized with the exported solver state (`sampleTick`, `epoch`, `pointRevision`). */
export interface LiquidProbeReading {
  readonly pointMetres: Vec3;
  /** Display-smoothed gauge pressure in Pa (0 when dry). */
  readonly pressurePa: number;
  /** Instantaneous unsmoothed gauge pressure in Pa at `sampleTick`; null when dry (0 Pa is a valid wet reading). */
  readonly rawPa: number | null;
  readonly inLiquid: boolean;
  /** Below the local free surface, from the height field; null when dry, unknown, or hydrostatic column is invalid. */
  readonly depthMetres: number | null;
  /** rho g h for that depth with the scene's single homogeneous liquid under uniform vertical gravity. */
  readonly hydrostaticPa: number | null;
  /** True when the height snapshot used for depth/hydrostaticPa comes from a different tick than `sampleTick`. */
  readonly hydrostaticIndicative?: boolean;
  readonly sampleTick: number;
  readonly sampleSeconds: number;
  readonly epoch: number;
  readonly pointRevision: number;
}

/** What the solver's pressure exerts on the scene's gauged rock (apic/RockPush.ts). */
export interface LiquidPushReading {
  /** Along the canal (+x, away from the piston), and upwards. */
  readonly newtons: number;
  readonly liftNewtons: number;
  /** The hardest push along the canal since the last stroke; null before the first. */
  readonly peakNewtons: number | null;
  /** One value per quantum along the canal, oldest first, over the last seconds. */
  readonly trace: readonly number[];
  readonly quantumSeconds: number;
  readonly tick: number;
}

export const GESTURE_KINDS = ['add', 'remove', 'move', 'edit', 'stir', 'pour'] as const;
export type GestureKind = (typeof GESTURE_KINDS)[number];

export interface GestureTarget {
  readonly kind: GestureKind;
  readonly seconds: number;
}

export interface GestureAvailability {
  readonly undo: GestureTarget | null;
  readonly redo: GestureTarget | null;
}

export interface GestureHistory {
  beginGesture(kind: GestureKind): Result<void>;
  endGesture(): Result<void>;
  undoGesture(): Result<void>;
  redoGesture(): Result<void>;
}

export function isGestureKind(value: unknown): value is GestureKind {
  return typeof value === 'string' && (GESTURE_KINDS as readonly string[]).includes(value);
}

export interface LiquidStatus {
  readonly phase: LiquidPhase;
  readonly backend: LiquidBackendKind;
  readonly particles: number;
  /** Counted exits at an open rim, litres by stable material id; refreshed asynchronously with the particle count. */
  readonly overflowedLitres?: Readonly<Record<string, number>>;
  /** CPU command state, also published in pause; lets the interface stop an authored tap and show exhaustion. */
  /** `recirculating`: the scene's drains feed its taps and nozzles (Fontaine); the reservoir is then never used. */
  readonly pour?: {
    /** The first emitter still pouring, of any kind. */
    readonly activeEmitterId: string | null;
    /** The first one that falls straight down (a tap), whatever the Forces nozzles do; null when none does. */
    readonly tapEmitterId?: string | null;
    readonly remainingParticles: number;
    readonly capacity: number;
    readonly recirculating?: boolean;
  };
  /** First visit: the water is held while the graphics card's program for what was just added is being made. */
  readonly preparing?: boolean;
  readonly jet?: JetDescriptor | null;
  /** Active taps and directed nozzles, in start order; at most four, sharing one particle reservoir. */
  readonly jets?: readonly JetDescriptor[];
  readonly waveMaker?: WaveMakerStatus | null;
  /** Water going over the rim leaves the tank (`overflowedLitres` counts it); the scene's choice until `setOverflow`. */
  readonly overflowOpen?: boolean;
  /** Lot 2 / N1: the pressure probe's last reading (gauge Pa), about ten per second; null when no probe is placed. */
  readonly probe?: LiquidProbeReading | null;
  /** Le canal d'essai: the push of the water on the gauged bar, about ten readings per second; absent without one. */
  readonly push?: LiquidPushReading | null;
  readonly rewind?: {
    readonly gpuBytes: number;
    readonly gpuMaxBytes: number;
    readonly gpuBudgetBytes: number;
    readonly journalBytes: number;
    readonly journalBudgetBytes: number;
    readonly snapshotIntervalSeconds: number;
  };
  /** N4: undo/redo gesture targets (key + destination simulated seconds), or null when unavailable. */
  readonly gestures?: GestureAvailability;
  /** Lot 7: whether there is a gesture to repeat, and whether one is being repeated. */
  readonly repeat?: { readonly available: boolean; readonly on: boolean };
  /** K8: the scene's sluice gates: the stop each was sent to and the gap at each stop; absent without one. */
  readonly valves?: readonly {
    readonly id: string;
    readonly target: number;
    readonly openingsMetres: readonly number[];
  }[];
  readonly bodies: readonly BodyInfo[];
  /** Completed simulated time; independent of display frame rate. */
  readonly simSeconds: number;
  readonly tick: number;
  readonly capabilities: readonly LiquidCapability[];
  /** Density of the liquid at rest, used by the UI to predict float/sink. */
  readonly liquidDensityKgPerM3: number;
  readonly error?: string;
  readonly errorCode?: LiquidFaultCode;
  /** Available after loading; choosing the suggested tier is an explicit UI action that recreates the runtime. */
  readonly pace?: LiquidPace;
}

export interface TimeControl {
  /** Duration of one forward/backward step. Older handles use SIM_QUANTUM_SECONDS. */
  readonly quantumSeconds?: number;
  readonly paused: boolean;
  readonly rate: PlaybackRate;
  /** Simulated seconds that `rewind` can currently restore; 0 without the `rewind` capability. */
  readonly rewindAvailableSeconds: number;
}

export interface PassTiming {
  readonly name: string;
  /** GPU timestamp duration, in milliseconds; finite and non-negative, including zero. */
  readonly ms: number;
}

export interface AddBodyRequest {
  readonly shape: BodyShape;
  readonly sizeMetres: number;
  readonly densityKgPerM3: number;
  /** Omitted: the runtime drops the body above the tank centre. */
  readonly positionMetres?: Vec3;
  /** Catalogue or scene material: its look (M1) and, unless `drawnAs` says otherwise, its shape (duck, cube, pebble). */
  readonly materialId?: string;
  /** Overrides the shape the material would pick (a granite ball rather than a pebble). */
  readonly drawnAs?: BodyKind;
  readonly colourLinear?: Vec3;
  /** Optional localized display name for the inspector and object list. */
  readonly label?: Readonly<Record<'fr' | 'en', string>>;
}
/** A body's density, or its catalogue material (solids.json: density, colour and look together). */
export interface BodyPatch {
  readonly densityKgPerM3?: number;
  readonly materialId?: string;
}

export interface FieldSpec {
  readonly id: string;
  readonly kind: 'attractor' | 'repulsor';
  readonly centerMetres: Vec3;
  readonly rangeMetres: number;
  readonly strengthMPerSecond2: number;
}
export interface ShakeSpec {
  /** Fixed world/presentation axis; acceleration is transformed back to tank axes if the tank also rotates. */
  readonly axis: 'x' | 'y';
  readonly amplitudeMetres: number;
  readonly frequencyHz: number;
}
export interface WaveMakerSpec {
  /** Half the piston stroke; the wet face travels from 0 to 2A metres inward from tank.min.x. */
  readonly amplitudeMetres: number;
  readonly frequencyHz: number;
  /** Spaced waves: the inward stroke lasts this long, and the piston draws back over the rest of the period. Without it
   * both take half the period (the sine). */
  readonly pushSeconds?: number;
}
export interface WaveMakerPulseSpec {
  /** Full inward stroke from the left wall, followed by a stationary hold. */
  readonly strokeMetres: number;
  readonly durationSeconds: number;
  /** The piston goes back to the wall by itself after holding this long; without it, it waits to be called back. */
  readonly holdSeconds?: number;
  /** The way back, when three seconds are too brisk for the scene. */
  readonly returnSeconds?: number;
}
interface WaveMakerKinematics {
  readonly positionMetres: number;
  readonly phaseRadians: number;
  readonly velocityMPerSecond: number;
  /** Draw the plate behind its wet face, towards tank.min.x; prescribed solid fills the space behind it. */
  readonly thicknessMetres: number;
}
export type WaveMakerStatus = WaveMakerKinematics &
  (
    | (WaveMakerSpec & {
        readonly mode?: 'oscillation';
        readonly phase?: never;
      })
    | (WaveMakerPulseSpec & {
        readonly mode: 'pulse';
        readonly phase: 'advancing' | 'held' | 'returning' | 'parked';
        readonly amplitudeMetres?: never;
        readonly frequencyHz?: never;
      })
  );
/** Tank frame → presentation world: rotate about tank centre on +Y, then translate. Fluid/body data stay tank-local. */
export interface TankMotion {
  readonly offsetMetres: Vec3;
  readonly angleRadians: number;
}
export type WaterLightKind = 'led' | 'neon';

export interface WaterLightSpec {
  readonly id: string;
  readonly kind: WaterLightKind;
  /** Position in tank-local metres. */
  readonly positionMetres: Vec3;
  /** Horizontal unit axis in tank-local frame (used by neon tubes). */
  readonly axisMetres?: Vec3;
  /** Half-length (m) for neon tubes or emitter radius (m) for LEDs. */
  readonly sizeMetres?: number;
  /** Radius (m) of a neon's tube, 9.5 mm unless given. */
  readonly radiusMetres?: number;
  /** Linear RGB colour in [0, 1]. */
  readonly colorLinear: Vec3;
  /** Emitter intensity in [0, 4]. */
  readonly intensity: number;
}

export type RoomAmbiance = 'day' | 'night';

export const MAX_WATER_LIGHTS = 6 as const;

export type DyePigment = 'cyan' | 'magenta' | 'yellow';
/** Views of the simulation itself, without glass or refraction (water/17-inspect.wgsl), after Intertidal's. */
export const INSPECT_MODES = [
  'clay',
  'particles',
  'mesh',
  'wetness',
  'cells',
  'divergence',
  'packing',
  'flow',
] as const;
export type InspectMode = (typeof INSPECT_MODES)[number];
/** The ones that show the solver on a cut through the tank (`ViewSpec.slice`). */
export const SLICE_MODES: readonly PhysicsVizMode[] = ['cells', 'divergence', 'packing', 'flow'];
export type PhysicsVizMode =
  | 'water'
  | 'pressure'
  | 'velocity'
  | 'forces'
  | 'vorticity'
  | 'phases'
  /** What the temporal antialiasing keeps of the pictures before. */
  | 'history'
  | InspectMode;
export type WaterLookId = 'clear' | 'aquarium' | 'pool' | 'sea';
export const OBSTACLE_MATERIALS = ['sand', 'slate', 'ceramic', 'frosted-glass', 'brass'] as const;
export type ObstacleMaterialId = (typeof OBSTACLE_MATERIALS)[number];
export const RAIN_MODES = ['off', 'light', 'shower', 'storm'] as const;
export type RainMode = (typeof RAIN_MODES)[number];
export interface ViewSpec {
  /** Glass-free diorama view: hides the aquarium glass panes and frame, leaving only the living water volume. */
  readonly diorama?: boolean;
  /** Scientific field overlay inside the water volume. */
  readonly viz?: PhysicsVizMode;
  /** Share of the picture, from the left, that keeps the plain water beside the chosen view; 0: none of it. */
  readonly split?: number;
  /** Where the cut of the solver's views is, from one side of the tank (0) to the other (1). */
  readonly slice?: number;
  /** No clip: the camera crosses the glass and the water; zooming in past its nearest distance flies on. */
  readonly noclip?: boolean;
  /** O3: graduations on the glass, every centimetre from the floor (the scene's own scales, else one at each end). */
  readonly levelMarks?: boolean;
  /** Visual material for fixed opaque obstacles inside the tank. */
  readonly obstacleMaterial?: ObstacleMaterialId;
  /** Deterministic rain on the water surface (drives R1 ripples and live water sound). */
  readonly rain?: RainMode;
}
export interface BoxBoundsSpec {
  /** Right-wall piston width fraction in [0.42, 1.0]; left wall stays fixed. */
  readonly widthFraction?: number;
  /** Front/back symmetric depth fraction in [0.42, 1.0]. */
  readonly depthFraction?: number;
}
export interface GraphicsSpec {
  readonly caustics?: boolean;
  readonly splashes?: boolean;
  readonly ripples?: boolean;
  readonly taa?: boolean;
  readonly bloom?: boolean;
  readonly waterLook?: WaterLookId;
  readonly renderScale?: 'auto' | number;
  /** O3: the surface drawn on a grid twice as fine as the solver's (sharper splashes and sheets, ~+2 ms). */
  readonly fineSurface?: boolean;
}
/** O3 expert mode (apic/tuning.ts). */
export interface SimulationState {
  readonly tuning: SolverTuning;
  /** The experience's own live settings (its tier after its scene's adjustments, calm included). */
  readonly defaults: SolverTuning;
  /** Creation-time settings the solver runs with. */
  readonly structure: SolverStructure;
  /** The tier's own creation-time settings, without the expert overrides. */
  readonly structureDefaults: SolverStructure;
  readonly vorticityAvailable: boolean;
  readonly densityAvailable: boolean;
  /** 0 live, 1 fully calmed. */
  readonly calmAmount: number;
  readonly particles: number;
  readonly cellMillimetres: number;
  readonly grid: readonly [number, number, number];
}
/** One picture, in milliseconds: since the one before, spent by the processor in it, and by the card on it. */
export interface PictureTime {
  readonly intervalMs: number;
  readonly cpuMs: number;
  /** What was submitted with it, waiting for other programs included; null until the card is done. */
  readonly gpuMs: number | null;
}
/** What the card spends on one picture, by label, or why it cannot be known. */
export type GpuCosts =
  | { readonly state: 'off' | 'unsupported' | 'waiting' }
  | { readonly state: 'measured'; readonly pictures: number; readonly passes: readonly PassTiming[] };
/** Water in litres: the particles found in the tank, and the solver's own counts of what left and what ever entered. */
export interface WaterCount {
  readonly insideLitres: number;
  readonly outLitres: number;
  readonly enteredLitres: number;
}
export interface RuntimeStats {
  readonly fps: number;
  readonly frameMs: number;
  readonly particles: number;
  readonly maxParticles: number;
  readonly remainingLitres: number;
  readonly tier: 'low' | 'default' | 'high' | 'ultra';
  readonly renderScale: number;
}
export interface ForceArrow {
  readonly id: string;
  readonly kind: 'weight' | 'buoyancy' | 'velocity' | 'gravity';
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
  readonly label: string;
}

export interface LightSpec {
  readonly sun: {
    readonly azimuthDeg: number;
    readonly elevationDeg: number;
    readonly colorTemperatureK: number;
    readonly intensity: number;
  };
  readonly spot: null | {
    readonly positionMetres: Vec3;
    readonly targetMetres: Vec3;
    readonly coneDeg: number;
    readonly intensity: number;
  };
  /** A green pointer aimed at the water: a thin beam, or a fan of them. Omitted: none. */
  readonly laser?: null | {
    readonly positionMetres: Vec3;
    readonly targetMetres: Vec3;
    /** Opening of the fan, degrees; 0: one beam. */
    readonly fanDeg: number;
    readonly intensity: number;
  };
  /** Room day/night atmosphere; omitted means `'day'` (sunlit studio window). */
  readonly ambiance?: RoomAmbiance;
  /** Whole milk stirred into the tank for the eye only, millilitres per ten litres: it shows the beams. Omitted: none. */
  readonly milk?: number;
  /** Warm architectural room lamp beside the tank at night (default true when ambiance is `'night'`). */
  readonly roomLamp?: boolean;
  /** Submersible coloured LEDs and neon tubes inside the tank (up to MAX_WATER_LIGHTS). */
  readonly waterLights?: readonly WaterLightSpec[];
}

export interface PourRequest {
  readonly materialId: string;
  readonly positionMetres: Vec3;
  readonly rateLitresPerSecond: number;
  /** Directed nozzle; omitted retains the P7 vertical tap. Radius follows Q = pi*r²*|v|. */
  readonly velocityMPerSecond?: Vec3;
}
export interface JetDescriptor {
  readonly id: string;
  readonly positionMetres: Vec3;
  readonly direction: Vec3;
  readonly velocityMPerSecond: Vec3;
  readonly radiusMetres: number;
  readonly active: boolean;
}
export interface DyeRequest {
  readonly positionMetres: Vec3;
  readonly radiusMetres: number;
  readonly pigment: 'cyan' | 'magenta' | 'yellow';
  readonly amount: number;
}
export type LiquidEvent =
  | {
      readonly kind: 'bubble';
      readonly tick: number;
      readonly radiusMetres: number;
      readonly positionMetres: Vec3;
    }
  | {
      readonly kind: 'impact';
      readonly tick: number;
      readonly energyJoules: number;
      readonly positionMetres: Vec3;
    }
  | {
      readonly kind: 'pour';
      readonly tick: number;
      readonly rateLitresPerSecond: number;
      readonly positionMetres: Vec3;
    };

/** Authored v4 lighting default (roadmap §5.1), not a measured physical material property. */
export const DEFAULT_LIGHT: LightSpec = Object.freeze({
  sun: Object.freeze({ azimuthDeg: 35, elevationDeg: 55, colorTemperatureK: 5600, intensity: 1 }),
  spot: null,
});

/** A lamp just over the tank's rim in the dark, its beam on the floor under it. */
export function lampLightSpec(light: LightSpec, tank: { readonly min: Vec3; readonly max: Vec3 }): LightSpec {
  const x = 0.5 * (tank.min[0] + tank.max[0]),
    z = 0.5 * (tank.min[2] + tank.max[2]);
  return {
    ...light,
    sun: { ...light.sun, intensity: 0 },
    spot: {
      positionMetres: [x, tank.max[1] + LAMP_OVER_RIM_METRES, z],
      targetMetres: [x, tank.min[1], z],
      coneDeg: 34,
      intensity: 1.6,
    },
    ambiance: 'night',
    roomLamp: false,
  };
}
const LAMP_OVER_RIM_METRES = 0.07;
/** A pointer over the rim in the dark, slanted across the tank. */
export function laserLightSpec(light: LightSpec, tank: { readonly min: Vec3; readonly max: Vec3 }): LightSpec {
  const across = (share: number) => tank.min[0] + share * (tank.max[0] - tank.min[0]),
    z = 0.5 * (tank.min[2] + tank.max[2]);
  return {
    ...light,
    sun: { ...light.sun, intensity: 0 },
    laser: {
      positionMetres: [across(0.2), tank.max[1] + LASER_OVER_RIM_METRES, z],
      targetMetres: [across(0.62), tank.min[1], z],
      fanDeg: 0,
      intensity: 1,
    },
    ambiance: 'night',
    roomLamp: false,
  };
}
const LASER_OVER_RIM_METRES = 0.05;

export interface LiquidRuntimeHandle extends GestureHistory {
  readonly apiVersion: typeof LIQUID_API_VERSION;
  status(): LiquidStatus;
  /** Called after every status change; returns an idempotent unsubscribe. */
  subscribe(listener: (status: LiquidStatus) => void): () => void;
  /** Immediately replays the latest progress, then each new one; returns an unsubscribe. */
  onProgress(listener: (progress: LoadProgress) => void): () => void;
  /** Gesture input; timestamps are input timing only, never a simulation step. */
  pointer(event: ToolPointerEvent, tool: LiquidTool): void;
  /** K3: what the next `stir` does, and how wide; a setting of the hand, not of the water (nothing is journaled). */
  setBrush?(brush: BrushTool): Result<void>;
  /** Lot 7: the marks of the time bar, within what can be rewound, oldest first. */
  moments?(): readonly Moment[];
  /** Lot 7: makes the last gesture in the water again and again, or stops. */
  repeatLast?(on: boolean): Result<void>;
  /** K8: sends a sluice gate (the first by default) to a stop, the nearest one (0: shut). */
  setValve?(stop: number, gate?: number): Result<void>;
  command(command: SimCommand): Result<void>;
  addBody(request: AddBodyRequest): Result<string>;
  setBody(id: string, patch: BodyPatch): Result<void>;
  removeBody(id: string): Result<void>;
  /** Brings a body back to the free surface above its current horizontal position, at rest. */
  liftBody(id: string): Result<void>;
  /** Launches a wave from the left wall; strength in [0, 1]. Requires the `waves` capability. */
  makeWave(strength: number): Result<void>;
  /** Gravity in m/s², any direction including zero. Requires `gravity-vector`. */
  setGravity(gravityMPerSecond2: Vec3): Result<void>;
  /** Nearest body under a canvas CSS pixel, or null when no body is hit. */
  bodyAt(canvasCss: Vec2): string | null;
  /** Multiplies camera distance by a positive finite factor. */
  zoom(factor: number): void;
  /** Surface/floor point under a canvas CSS pixel; null for a miss or until supported. */
  pickWorld(canvasCss: Vec2): Vec3 | null;
  /** Selects a known body, or clears selection with null; presentation is separate. */
  setSelection(id: string | null): Result<void>;
  /** Replaces all prescribed fields; requires `gravity-fields`. Tank-only, both fluid and bodies, enabled;
   * softened-quadratic-v1 with softening min(3 cm, range). Full scene fields retain their authored semantics. */
  setFields(fields: readonly FieldSpec[]): Result<void>;
  /** Changes only one field centre (SI, tank frame), journalled at the current tick. Requires `gravity-fields`. */
  moveField(id: string, centerMetres: Vec3): Result<void>;
  /** Starts with a 0.25 s C2 ramp; null brakes continuously within the next quantum. Requires `shake`. */
  setShake(shake: ShakeSpec | null): Result<void>;
  /** Continuous piston starts at the wall; null removes it. After a pulse, null instead requests its 3 s return.
   * A stop during advance waits for the stroke endpoint. Requires `wave-maker`.
   */
  setWaveMaker(waveMaker: WaveMakerSpec | null): Result<void>;
  /** Starts at the wall; busy until the previous pulse has returned. setWaveMaker(null) requests its smooth return. */
  pulseWaveMaker(pulse: WaveMakerPulseSpec): Result<void>;
  /** Opens the rim of an open-topped tank (water over it leaves and is counted) or closes it. Requires `overflow`. */
  setOverflow(open: boolean): Result<void>;
  /** Replaces lighting; requires `caustics`. */
  setLight(light: LightSpec): Result<void>;
  /** Compiles what the laser needs, behind the picture: the wait is shorter when it is switched on. */
  prepareLaser(): void;
  /** Returns current lighting, even while a lighting implementation is unavailable. */
  light(): LightSpec;
  /** Updates presentation view flags (glass-free diorama mode and physics field overlay). */
  setView?(view: ViewSpec): void;
  /** Current diorama & physics field view flags. */
  view?(): Required<ViewSpec>;
  /** Live resizable glass tank box (right-wall piston width & symmetric depth). */
  setBox?(spec: BoxBoundsSpec): void;
  box?(): Required<BoxBoundsSpec>;
  readonly canResizeBox?: boolean;
  readonly hasOpaqueObstacles?: boolean;
  /** Projected 2D force/velocity arrows for the physics Forces overlay. */
  forceVectors?(): readonly ForceArrow[];
  /** Live graphics & render-scale settings. */
  graphics?(): Required<GraphicsSpec>;
  setGraphics?(spec: GraphicsSpec): void;
  /** Look of the water, its foam and its drops; a change of any of them. The solver never reads it. */
  setWaterStyle?(patch: Partial<WaterStyle>): void;
  waterStyle?(): WaterStyle;
  /** Live performance & particle telemetry for the top-left HUD. */
  stats?(): RuntimeStats;
  /** Expert mode: the last pictures, oldest first. */
  pictureTimes?(): readonly PictureTime[];
  /** Expert mode: times each pass of the card, which slows it a little; off by default. */
  measurePasses?(on: boolean): Result<void>;
  gpuCosts?(): GpuCosts;
  /** The last count read back from the card, or null before the first; made only while it is asked for. */
  waterCount?(): WaterCount | null;
  /** O3 expert mode: the solver's live and creation-time settings, with the experience's own for a reset. */
  simulation?(): SimulationState | null;
  /** O3 expert mode: changes live solver settings; journaled for the rewind. */
  setSimulation?(patch: SolverTuningPatch): Result<void>;
  /** PNG of the last rendered image, excluding interface elements. */
  captureImage(): Promise<Result<Blob>>;
  /** Starts the tap using a catalog material; the finite reservoir returns budget when exhausted. */
  pour(request: PourRequest): Result<string>;
  /** Stops a known emitter. */
  stopPour(id: string): Result<void>;
  /** Subtractive pigment, applied by M17. Requires `dye`. */
  paintDye(request: DyeRequest): Result<void>;
  /** Future event batches only, once per frame; no replay. Pour events do not require audio-events. */
  onEvents(listener: (events: readonly LiquidEvent[]) => void): () => void;
  /** Instantaneous reading at its tick (max-* does not accumulate a temporal peak).
   * Starts a lazy nonblocking read, returning busy until ready; cached results never exceed one rendered frame.
   * Retry busy; no request/subscription means no GPU work. Rewind invalidates old results, including in-flight reads.
   * Litres = particle mass/material density; height = highest live centre + dx/4, clipped to region, +Y (droplets included).
   * Open-rim spill uses cumulative retired exits + live outside volume, and requires the scene tank bounds.
   * Unknown APIC materials/other open-rim bounds return unsupported; missing body/empty region returns 0/null.
   * Requires `objectives`. */
  evaluate(objective: ObjectiveSpec): Result<ObjectiveReading>;
  /** Initial current reading then publications; invalid/unsupported requests stay silent. */
  subscribeObjective(objective: ObjectiveSpec, listener: (reading: ObjectiveReading) => void): () => void;
  /** 3D, cell-centred SI data; pressure is positive in compression. Release every acquired lease. */
  acquireGrid(view: GridField): Result<GridView>;
  /** Owned copy of the latest completed frame's GPU timings, in pass order. Empty before results,
   * without enabled `timestamp-query`, while loading/faulted, or after disposal; never CPU/wall time. */
  passTimings(): readonly PassTiming[];
  /** Signed tank angular speed, within ±2π rad/s. Requires `rotation`; changing it preserves inertial velocities. */
  setRotation(radiansPerSecond: number): Result<void>;
  /** Transform at the latest completed simulated tick; frozen while paused. */
  tankMotion(): TankMotion;
  time(): TimeControl;
  setTime(patch: { readonly paused?: boolean; readonly rate?: PlaybackRate }): Result<void>;
  /** Advances exactly one fixed quantum; refused unless paused. */
  step(): Result<void>;
  rewind(seconds: number): Result<void>;
  dispose(): void;
}

/** Shared input bounds; the GPU runtime may refuse more (budget) but never accepts outside these. */
export const LIQUID_LIMITS = {
  densityKgPerM3: { min: 50, max: 20000 },
  bodySizeMetres: { min: 0.005, max: 0.25 },
  maxBodies: 8,
  rewindMaxSeconds: 10,
  rewindGpuBudgetBytes: 256 * 1024 ** 2,
  rewindJournalBudgetBytes: 4 * 1024 ** 2,
  fields: { max: 4, rangeMetres: { min: 0.02, max: 0.5 }, strength: { min: 0, max: 30 } },
  shake: { amplitudeMetres: { min: 0, max: 0.02 }, frequencyHz: { min: 0.2, max: 20 } },
  waveMaker: {
    amplitudeMetres: { min: 0, max: 0.03 },
    frequencyHz: { min: 0.2, max: 3 },
    strokeMetres: { min: 0, max: 0.3 },
    durationSeconds: { min: 0.2, max: 3 },
    holdSeconds: { min: 0, max: 10 },
    /** Of the plate, at mid-stroke: faster, it crosses more than a cell in a step. */
    pulseSpeedMPerSecond: { min: 0, max: 1.6 },
    returnSeconds: 3,
    ownReturnSeconds: { min: 1, max: 10 },
  },
  rotation: { radiansPerSecond: { min: -2 * Math.PI, max: 2 * Math.PI } },
  light: {
    elevationDeg: { min: 5, max: 90 },
    colorTemperatureK: { min: 2000, max: 10000 },
    intensity: { min: 0, max: 2 },
    milk: { min: 0, max: 3 },
    laserFanDeg: { min: 0, max: 60 },
  },
  pour: { maxEmitters: 4, rateLitresPerSecond: { min: 0.01, max: 0.5 } },
  dye: { radiusMetres: { min: 0.01, max: 0.1 }, amount: { min: 0, max: 1 } },
} as const;

export const SIM_QUANTUM_SECONDS = 1 / 120;

const within = (value: number, bounds: { readonly min: number; readonly max: number }) =>
  Number.isFinite(value) && value >= bounds.min && value <= bounds.max;

/** Shape/units only; each runtime also checks material availability. */
export function checkPour(request: PourRequest): Result<PourRequest> {
  return request &&
    typeof request.materialId === 'string' &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(request.materialId) &&
    request.materialId.length <= 64 &&
    finiteVec(request.positionMetres, 3) &&
    within(request.rateLitresPerSecond, LIQUID_LIMITS.pour.rateLitresPerSecond) &&
    (request.velocityMPerSecond === undefined ||
      (finiteVec(request.velocityMPerSecond, 3) &&
        Math.hypot(...request.velocityMPerSecond) > 0 &&
        Math.hypot(...request.velocityMPerSecond) <= 4))
    ? success(request)
    : refusal('invalid-input', 'Invalid material, position or pour rate');
}

export function checkDye(request: DyeRequest): Result<DyeRequest> {
  return request &&
    finiteVec(request.positionMetres, 3) &&
    within(request.radiusMetres, LIQUID_LIMITS.dye.radiusMetres) &&
    ['cyan', 'magenta', 'yellow'].includes(request.pigment) &&
    within(request.amount, LIQUID_LIMITS.dye.amount)
    ? success(request)
    : refusal('invalid-input', 'Invalid dye position, radius, pigment or amount');
}

/** Input bounds only; the runtime also checks the scene codec's id and world constraints. */
export function checkFields(fields: readonly FieldSpec[]): Result<readonly FieldSpec[]> {
  const limits = LIQUID_LIMITS.fields;
  if (!Array.isArray(fields) || fields.length > limits.max)
    return refusal('invalid-input', `At most ${limits.max} fields`);
  const ids = new Set<string>();
  for (const field of fields) {
    if (
      !field ||
      typeof field.id !== 'string' ||
      !field.id.trim() ||
      ids.has(field.id) ||
      !['attractor', 'repulsor'].includes(field.kind) ||
      !finiteVec(field.centerMetres, 3) ||
      !within(field.rangeMetres, limits.rangeMetres) ||
      !within(field.strengthMPerSecond2, limits.strength)
    ) {
      return refusal('invalid-input', 'Invalid field id, kind, position, range or strength');
    }
    ids.add(field.id);
  }
  return success(fields);
}

export function checkShake(shake: ShakeSpec | null): Result<ShakeSpec | null> {
  if (shake === null) return success(null);
  return shake &&
    ['x', 'y'].includes(shake.axis) &&
    within(shake.amplitudeMetres, LIQUID_LIMITS.shake.amplitudeMetres) &&
    within(shake.frequencyHz, LIQUID_LIMITS.shake.frequencyHz)
    ? success(shake)
    : refusal('invalid-input', 'Invalid shake axis, amplitude or frequency');
}

export function checkWaveMaker(waveMaker: WaveMakerSpec | null): Result<WaveMakerSpec | null> {
  if (waveMaker === null) return success(null);
  return waveMaker &&
    within(waveMaker.amplitudeMetres, LIQUID_LIMITS.waveMaker.amplitudeMetres) &&
    within(waveMaker.frequencyHz, LIQUID_LIMITS.waveMaker.frequencyHz) &&
    (waveMaker.pushSeconds === undefined ||
      (within(waveMaker.pushSeconds, LIQUID_LIMITS.waveMaker.durationSeconds) &&
        waveMaker.pushSeconds <= 0.5 / waveMaker.frequencyHz))
    ? success(waveMaker)
    : refusal('invalid-input', 'Invalid piston amplitude, frequency or push');
}

export function checkWaveMakerPulse(pulse: WaveMakerPulseSpec): Result<WaveMakerPulseSpec> {
  return pulse &&
    within(pulse.strokeMetres, LIQUID_LIMITS.waveMaker.strokeMetres) &&
    within(pulse.durationSeconds, LIQUID_LIMITS.waveMaker.durationSeconds) &&
    within(
      (Math.PI * pulse.strokeMetres) / (2 * pulse.durationSeconds),
      LIQUID_LIMITS.waveMaker.pulseSpeedMPerSecond,
    ) &&
    (pulse.holdSeconds === undefined || within(pulse.holdSeconds, LIQUID_LIMITS.waveMaker.holdSeconds)) &&
    (pulse.returnSeconds === undefined ||
      within(pulse.returnSeconds, LIQUID_LIMITS.waveMaker.ownReturnSeconds))
    ? success(pulse)
    : refusal('invalid-input', 'Invalid piston stroke, duration, hold or return');
}

export function checkLight(light: LightSpec): Result<LightSpec> {
  const sun = light?.sun,
    spot = light?.spot,
    limits = LIQUID_LIMITS.light;
  if (
    !sun ||
    !Number.isFinite(sun.azimuthDeg) ||
    !within(sun.elevationDeg, limits.elevationDeg) ||
    !within(sun.colorTemperatureK, limits.colorTemperatureK) ||
    !within(sun.intensity, limits.intensity)
  ) {
    return refusal('invalid-input', 'Invalid sun direction, temperature or intensity');
  }
  // Azimuth is periodic; a spot cone is an angle strictly between 0 and 180 degrees.
  if (
    spot !== null &&
    (!spot ||
      !finiteVec(spot.positionMetres, 3) ||
      !finiteVec(spot.targetMetres, 3) ||
      spot.positionMetres.every((value, index) => value === spot.targetMetres[index]) ||
      !Number.isFinite(spot.coneDeg) ||
      spot.coneDeg <= 0 ||
      spot.coneDeg >= 180 ||
      !within(spot.intensity, limits.intensity))
  ) {
    return refusal('invalid-input', 'Invalid spot position, target, cone or intensity');
  }
  const { laser } = light;
  if (
    laser &&
    (!finiteVec(laser.positionMetres, 3) ||
      !finiteVec(laser.targetMetres, 3) ||
      laser.positionMetres.every((value, index) => value === laser.targetMetres[index]) ||
      !within(laser.fanDeg, limits.laserFanDeg) ||
      !within(laser.intensity, limits.intensity))
  ) {
    return refusal('invalid-input', 'Invalid laser position, target, fan or intensity');
  }
  if (light.milk !== undefined && !within(light.milk, limits.milk)) {
    return refusal('invalid-input', 'Invalid amount of milk');
  }
  if (light.ambiance !== undefined && light.ambiance !== 'day' && light.ambiance !== 'night') {
    return refusal('invalid-input', 'Invalid room ambiance');
  }
  if (light.waterLights !== undefined) {
    if (!Array.isArray(light.waterLights) || light.waterLights.length > MAX_WATER_LIGHTS) {
      return refusal('invalid-input', `At most ${MAX_WATER_LIGHTS} underwater lights are allowed`);
    }
    for (const emitter of light.waterLights) {
      if (
        !emitter ||
        (emitter.kind !== 'led' && emitter.kind !== 'neon') ||
        !finiteVec(emitter.positionMetres, 3) ||
        !finiteVec(emitter.colorLinear, 3) ||
        !Number.isFinite(emitter.intensity) ||
        emitter.intensity < 0 ||
        emitter.intensity > 4 ||
        (emitter.radiusMetres !== undefined &&
          !(emitter.radiusMetres >= 0.001 && emitter.radiusMetres <= 0.02))
      ) {
        return refusal('invalid-input', 'Invalid underwater light specification');
      }
    }
  }
  return success(light);
}

export function checkDensity(value: number): Result<number> {
  const { min, max } = LIQUID_LIMITS.densityKgPerM3;
  return Number.isFinite(value) && value >= min && value <= max
    ? success(value)
    : refusal('invalid-input', `Density must be within ${min}–${max} kg/m³`);
}

export function checkBodyRequest(request: AddBodyRequest): Result<AddBodyRequest> {
  const { min, max } = LIQUID_LIMITS.bodySizeMetres;
  if (!['sphere', 'box', 'capsule'].includes(request.shape))
    return refusal('invalid-input', 'Unknown body shape');
  if (!Number.isFinite(request.sizeMetres) || request.sizeMetres < min || request.sizeMetres > max)
    return refusal('invalid-input', `Body size must be within ${min}–${max} m`);
  const density = checkDensity(request.densityKgPerM3);
  if (!density.ok) return density;
  if (request.positionMetres && !request.positionMetres.every(Number.isFinite))
    return refusal('invalid-input', 'Body position must be finite');
  if (request.drawnAs !== undefined && !(BODY_KINDS as readonly string[]).includes(request.drawnAs))
    return refusal('invalid-input', 'Unknown drawn shape');
  return success(request);
}

/** Volume used for the reported mass; a capsule is a sphere-capped cylinder of height 2r. */
export function bodyVolumeM3(shape: BodyShape, sizeMetres: number): number {
  const r = sizeMetres;
  if (shape === 'sphere') return (4 / 3) * Math.PI * r ** 3;
  if (shape === 'box') return (2 * r) ** 3;
  return (4 / 3) * Math.PI * r ** 3 + Math.PI * r * r * 2 * r;
}

/** UI hint only; the solver decides. Tolerance is the ±5 % buoyancy criterion of the plan. */
export function floatPrediction(bodyDensity: number, liquidDensity: number): 'floats' | 'neutral' | 'sinks' {
  const ratio = bodyDensity / liquidDensity;
  return ratio < 0.95 ? 'floats' : ratio > 1.05 ? 'sinks' : 'neutral';
}

export function isPlaybackRate(value: unknown): value is PlaybackRate {
  return (PLAYBACK_RATES as readonly unknown[]).includes(value);
}

export function isLiquidCapability(value: unknown): value is LiquidCapability {
  return (LIQUID_CAPABILITIES as readonly unknown[]).includes(value);
}
