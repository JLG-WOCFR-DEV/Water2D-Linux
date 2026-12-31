import { refusal, success, type Aabb, type Result, type Vec2, type Vec3 } from '../contracts/common';
import type { SimCommand } from '../contracts/simulation';
import type { ToolPointerEvent } from '../contracts/tools';
import type { GravityField, SceneDoc4 } from '../scene-v2/types';
import {
  OrbitCamera,
  invert,
  multiply,
  projectToCss,
  transformPoint,
  type CameraView,
  type Mat4,
  type V3,
} from '../render/core/math';
import { apparentCss } from './apparentPosition';
import {
  MAX_JETS,
  PLANKTON_GLOW,
  WaterRenderer,
  tankToRoom,
  type GlowSpec,
  type LevelMarksSpec,
  type WaterLook,
} from '../render/core/WaterRenderer';
import { drawnRock } from '../render/core/water';
import { LIGHT_VOLUME, milkInWater, type LightVolumeSpec } from '../render/core/lightVolume';
import { fetchTapParts, tapTop, type TapShape } from '../render/core/tap/Tap';
import {
  browserStorage,
  compileFraction,
  readPipelineCount,
  trackCompilation,
  writePipelineCount,
  type CompileTracker,
} from '../runtime/compileProgress';
import { frameBounds } from '../render/core/scene/geometry';
import { fitOrbit, GLASS_NEAREST_METRES, type CssRect } from '../render/core/scene/framing';
import { planBatch, type OpeningAction } from '../play/openings';

/** A3: an orbit angle (radians). */
export interface ViewAngles {
  readonly yaw: number;
  readonly pitch: number;
}
/** A3: long channels in portrait, seen along a three-quarter diagonal from a little above. */
const PORTRAIT_CHANNEL: ViewAngles = { yaw: 1.1, pitch: 0.42 };
import { pointerDrops } from '../render/core/ripples';
import { floorStyleOf } from '../render/core/scene/environment';
import {
  BODY_KINDS,
  DEFAULT_LIGHT,
  lampLightSpec,
  LIQUID_API_VERSION,
  LIQUID_LIMITS,
  checkBodyRequest,
  checkDensity,
  checkFields,
  checkLight,
  isGestureKind,
  isPlaybackRate,
  type AddBodyRequest,
  type BodyInfo,
  type BodyPatch,
  type FieldSpec,
  type GestureAvailability,
  type GestureKind,
  type ShakeSpec,
  type WaveMakerSpec,
  type WaveMakerPulseSpec,
  type LightSpec,
  type ViewSpec,
  type BoxBoundsSpec,
  type PhysicsVizMode,
  type ForceArrow,
  type GraphicsSpec,
  type RuntimeStats,
  type SimulationState,
  type WaterLookId,
  type PourRequest,
  type DyeRequest,
  type LiquidEvent,
  checkObjective,
  type ObjectiveSpec,
  type ObjectiveReading,
  type GridField,
  type GridView,
  type PassTiming,
  type PictureTime,
  type GpuCosts,
  type WaterCount,
  SLICE_MODES,
  type LiquidProbeReading,
  type LiquidRuntimeHandle,
  type LiquidStatus,
  type LiquidTool,
  type LoadProgress,
  type PlaybackRate,
  type TimeControl,
  type BodyKind,
  BRUSH_RADIUS_METRES,
  DEFAULT_BRUSH,
  HELD_SHAPES,
  type BrushTool,
  type HeldShape,
} from './api';
import { heldBrush } from './apic/brush';
import { GestureRecorder, type GestureTape } from './apic/gestureLoop';
import {
  columnHeights,
  glassRing,
  ImpactWatch,
  MomentLog,
  OutsideWatch,
  OverflowWatch,
  type GlassRing,
  type Moment,
} from './moments';
import { ContemplativeDrift } from './contemplative';
import { rainAreaFor, rainDropsForInterval } from './rain';
import { DEFAULT_WATER_STYLE, styledWater, type WaterStyle } from './waterStyle';
import { ApicSim3d, QUANTUM_SECONDS, type BodyState } from './apic/ApicSim3d';
import { compareCursors, type TimelineCursor } from './apic/rewind';
import { GLOW_DECAY_SECONDS, GLOW_RANGES, SOFT_GLOW } from './apic/GlowField';
import { matterConfig } from './apic/matter';
import { PARTICLES_PER_CELL, TIERS, fluidBoxes, type ApicTier } from './apic/layout';
import { tierForScene } from './apic/openStep';
import {
  applyStructure,
  structureFromTier,
  type SolverStructure,
  type SolverTuning,
  type SolverTuningPatch,
} from './apic/tuning';
import { NO_OVERRIDES, readExpertMode, readSimulationOverrides } from './simulationPrefs';
import { chooseTier, isLiquidTier, raiseToMinimum, readTierPreference, type LiquidTier } from './tier';
import { PaceGovernor } from './pace';
import { LiquidGpuError, requestLiquidAdapter, requestLiquidDevice, type LiquidFaultCode } from './gpu';
import { DEVELOPMENT_THROTTLES, GpuFrameThrottle } from './developmentThrottle';
import { loadBakedBodies, visualForMaterial } from '../render/core/bodies/visuals';
import { bodyLook, packBodyLooks, solidById, srgbToLinear } from './solidLooks';
/** Drawn shape id (render/core/bodies/visuals.ts) to the interface's object kind. */
import { gestureFor, type Gesture } from '../ui/workshopGestures';
import { heightSurfaceSupported } from '../render/core/surfaceMetrics';
import { PRODUCT_TANK } from './productTank';
import { shownBoxes, type ShownBox } from './shownGlass';
import { decodeRockPush, ROCK_PUSH_BYTES } from './apic/RockPush';
import { ROCK_NODES_PER_CELL } from './apic/rockField';
import { openingAt } from './apic/valve';
import { openingUses, opensWithOil, type OpeningAdditions } from './openingPicture';
import { drawnTaps, visitorMouth } from './taps';
import { isVerticalPour } from './apic/materials';
import { footMetres, intoRoundTank, VESSEL_GESTURE } from './roundTank';
import { DynamicRenderScale } from './dynamicScale';
import { ShownTime } from './shownTime';
import { readTrial, tabStorage, trialKey, writeTrial } from './qualityTrial';
import {
  FRAME_BUDGET_MS,
  MOVING_SCALE,
  QUEUE_MS,
  REFRESH_MS,
  SmoothView,
  SubmissionClock,
  playsInRealTime,
  type ViewKind,
  steadyQuanta,
} from './smoothView';
import {
  pickSurfaceOrFloor,
  textureCopyLayout,
  unpackHeights,
  unpackRgba,
  type HeightSnapshot,
  surfaceHeightAt,
} from './capture';

// The capability list lives in a module without dependencies, so that the home page does not load the engine (P15).
import { APIC_RUNTIME_CAPABILITIES } from './apicCapabilities';
export { APIC_RUNTIME_CAPABILITIES };
/**
 * N1: whether rho * g * h with the scene's primary liquid density represents the static vertical column pressure.
 * Disabled when gravity is tilted/zero, gravity fields act on the fluid, the tank spins/shakes, or multiple/saline
 * densities stratify the column.
 */
export function hydrostaticColumnValid(options: {
  readonly gravity: Vec3;
  readonly fields: readonly GravityField[];
  readonly materialsActive: boolean;
  readonly fluidMaterialCount: number;
  readonly salinity: boolean;
  readonly tankMotionActive: boolean;
}): boolean {
  if (!heightSurfaceSupported(options.gravity)) return false;
  if (options.fields.some((f) => f.enabled && f.affectFluid && f.maxAccelerationMPerSecond2 > 0)) return false;
  if (options.materialsActive || options.fluidMaterialCount > 1 || options.salinity) return false;
  if (options.tankMotionActive) return false;
  return true;
}

interface ProbeRead {
  readonly point: Vec3;
  readonly staging: GPUBuffer;
  readonly weights: number[];
  readonly revision: number;
  readonly epoch: number;
  readonly sampleTick: number;
  readonly sampleSeconds: number;
}

const BODY_POLL_MS = 120;
const PUSH_READ_MS = 100;
const PUSH_TRACE_SECONDS = 4;
/** O3: the scene's own scales, else one 3 cm inside each end of the tank, numbered towards the middle. */
export function levelMarksFor(scene: SceneDoc4): LevelMarksSpec {
  if (scene.world.levelMarks) return scene.world.levelMarks;
  const { min, max } = scene.tank.bounds;
  return {
    stepMetres: 0.01,
    majorEvery: 5,
    scales: [
      { xMetres: min[0] + 0.03, labelSide: 'right' },
      { xMetres: max[0] - 0.03, labelSide: 'left' },
    ],
  };
}
/** Water refractive index of the renderer (water/*.wgsl WATER_IOR), for anchoring on submerged objects. */
const WATER_IOR = 1.333;
const bodyId = (slot: number) => `body-${slot}`;
const slotOf = (id: string) => (/^body-(\d+)$/.test(id) ? Number(id.slice(5)) : -1);
/** Display may fall behind: at most this many quanta per frame, the rest of the debt is dropped (slow motion, same physics). */
const MAX_QUANTA_PER_FRAME = 4;
const SURFACE_READ_MS = 100;
/** The view counts as moving this long after its last change (a slow drag moves less than once a refresh). */
const VIEW_MOVING_MS = 200;
/** Heavy water: refreshes closer than this to the last picture are left out (120 and 144 Hz displays). */
const FASTEST_SMOOTH_MS = 12;
/** Heavy water under a still camera is drawn every other refresh: at an even pace, whatever the card has left. */
const STILL_PICTURE_GAP_MS = 1.5 * REFRESH_MS;
/** One being drawn, one ready behind it, and one for the late answer of the browser: the card never waits. */
const MAX_FRAMES_IN_FLIGHT = 3;
/**
 * A4: share of the loading bar per stage. Compiling the pipelines is most of the wait (journal/A4.md): it spans
 * PIPELINE_RANGE and advances with each pipeline compiled; finding the GPU, building the scene and the first frame are short.
 */
const PIPELINE_RANGE = [0.1, 0.9] as const;
const SCENE_FRACTION = 0.92,
  FIRST_FRAME_FRACTION = 0.96;

/**
 * F1: the water is traced at one pixel per CSS pixel and the TAA pass rebuilds the device pixels (a Retina display
 * traces a quarter of its pixels); `?renderScale=` in (0, 1] overrides it for comparisons, 1 being the pre-F1 image.
 */
export function renderScaleFor(devicePixelRatio: number, override: string | null): number {
  const forced = override === null ? NaN : Number(override);
  if (forced > 0 && forced <= 1) return forced;
  return 1 / Math.min(Math.max(devicePixelRatio, 1), 2);
}

/** A body's centre and the top and bottom of its bounding sphere, in canvas CSS pixels. */
export interface BodyScreenAnchor {
  readonly id: string;
  readonly centre: [number, number];
  readonly top: [number, number];
  readonly bottom: [number, number];
}
export interface LiquidRuntimeOptions {
  readonly canvas: HTMLCanvasElement;
  readonly scene: SceneDoc4;
  readonly tier?: ApicTier;
  readonly look?: WaterLook;
  /** P15: the experience is not qualified below this tier; a lighter preference is raised to it (not a URL `?tier=`). */
  readonly minimumTier?: LiquidTier | null;
  /** E1b: ids of the scene's bodies that start held where they stand; « Lâcher » (`releaseBody`) lets them fall. */
  readonly heldBodies?: readonly string[];
  /**
   * K7: when nobody chose a quality (neither preference nor address) and the card cannot play the water in real time at
   * the normal one, the scene opens in the light one.
   */
  readonly easeTier?: boolean;
  /** How fast time runs at first; omitted: as in life. */
  readonly rate?: PlaybackRate;
  /** K7: the light of the first image; the caller sets any other light once the water is ready. */
  readonly light?: LightSpec;
  /** What the caller adds once the water is ready: the picture is compiled for it before the first image. */
  readonly additions?: OpeningAdditions;
  /** K7: the system asks for less motion: glowing water lights up and fades slowly, without sparks. */
  readonly softGlow?: boolean;
}

/** O3: seconds over which calm water drawn flat goes back to the splatted surface after an action. */
const CALM_LEVEL_RELEASE_SECONDS = 0.6;

/** K7: quanta in each batch of the quality trial, as in an ordinary picture. */
const TRIAL_QUANTA = 2;
/** The views drawn from the solver's cells (pressureExport.wgsl). */
const readsSolver = (mode: PhysicsVizMode): boolean => mode === 'pressure' || SLICE_MODES.includes(mode);
/** Pictures remembered for the graph of the expert mode: four seconds at 60 Hz. */
const PICTURES_KEPT = 240;
/** The water is counted this long after the last look at its count. */
const COUNT_KEPT_MS = 2000;
/** Timed once in each picture (WaterRenderer.ts). */
const PICTURE_PASS = 'render.water composite';
/** N5: number of identical paused frames to render so TAA/TAAU (Halton-16) converges before idling GPU submits. */
export const PAUSE_TAA_STABLE_FRAMES = 16;

export interface PauseGateState {
  readonly paused: boolean;
  readonly quanta: number;
  readonly dirty: boolean;
  readonly stableFrames: number;
  readonly taa: boolean;
  readonly probeNeedsRead: boolean;
  readonly surfaceNeedsRead: boolean;
  readonly bodyPolling: boolean;
}

/** N5: true when a paused frame is temporally settled and no pending readback or invalidation requires GPU work. */
export function shouldSkipPausedRender(state: PauseGateState): boolean {
  if (!state.paused || state.quanta > 0) return false;
  if (state.dirty || state.probeNeedsRead || state.surfaceNeedsRead || state.bodyPolling) return false;
  const target = state.taa ? PAUSE_TAA_STABLE_FRAMES : 1;
  return state.stableFrames >= target;
}

/** Product runtime (V2-14): APIC core + surface renderer behind LiquidRuntimeHandle. */
export class LiquidRuntime implements LiquidRuntimeHandle {
  readonly apiVersion = LIQUID_API_VERSION;
  readonly camera = new OrbitCamera();
  private device: GPUDevice | null = null;
  private context: GPUCanvasContext | null = null;
  private sim: ApicSim3d | null = null;
  private renderer: WaterRenderer | null = null;
  private listeners = new Set<(status: LiquidStatus) => void>();
  private eventListeners = new Set<(events: readonly LiquidEvent[]) => void>();
  private progressListeners = new Set<(progress: LoadProgress) => void>();
  private progress: LoadProgress = { stage: 'adapter', fraction: 0 };
  private current: LiquidStatus;
  private timeControl: TimeControl = { paused: false, rate: 1, rewindAvailableSeconds: 0 };
  private disposed = false;
  private started = false;
  private frameHandle = 0;
  private last = 0;
  private debt = 0;
  /** R15: frames drawn only on a bench's request (`benchFrame`). */
  private benchDriven = false;
  private pendingSteps = 0;
  private drag: {
    tool: LiquidTool;
    x: number;
    y: number;
    point: V3 | null;
    /** K3: the held gesture, its water level (kept for the whole gesture: a whirl digs the surface) and size. */
    held?: { shape: HeldShape; level: number; radiusMetres: number };
    /** `offset`: from the grabbed point to the body's centre, kept while carrying (the body does not jump to the
     * pointer); `held`: it was already held (E1b: a body held at start), so a tap without a move keeps it held. */
    grabbed?: { slot: number; depth: number; offset: Vec3; held: boolean; from: Vec2; moved: boolean };
  } | null = null;
  private brush: BrushTool = DEFAULT_BRUSH;
  /** Lot 7: the gesture being made, and the last one that touched the water (kept through a restart by the workshop). */
  private recorder: GestureRecorder | null = null;
  lastGesture: GestureTape | null = null;
  private readonly momentLog = new MomentLog();
  private readonly impacts = new ImpactWatch();
  private readonly overflows = new OverflowWatch();
  private readonly outside = new OutsideWatch();
  private lastSpillSound: { litres: number; seconds: number } | null = null;
  private readonly glass: GlassRing | null;
  get canvas(): HTMLCanvasElement {
    return this.options.canvas;
  }
  /** Lot 7: called in the frame that has just drawn, while the canvas still holds its picture. */
  onPicture: (() => void) | null = null;
  /** E1b: the timeline just before the latest release of a held body (`retakeBody`). */
  private releaseCursor: TimelineCursor | null = null;
  private bodyStates: BodyState[] = [];
  /** Materials of the object slots the renderer's looks were last packed for (M1). */
  private lookKey = '';
  /** O3: share of the surface drawn at the solver's level, following the calm (released over 0.6 s). */
  private calmLevel = 0;
  /** O3 expert mode: the experience's own settings, for the panel's reset. */
  private tuningDefaults: SolverTuning | null = null;
  private structureDefaults: SolverStructure | null = null;
  private polling = false;
  private lastPoll = 0;
  private size = { width: 1, height: 1 };
  /** A1: canvas size in CSS pixels and the part of it no panel covers; the view is fitted to it until the user moves it. */
  private cssSize = { width: 1, height: 1 };
  private freeCss: CssRect | null = null;
  private cameraMoved = false;
  /** A3: the experience's angle on a wide screen and, if it has one, in portrait; the fit picks by the screen's shape. */
  private angles: { landscape: ViewAngles; portrait: ViewAngles | null } | null = null;
  private renderScale = 1;
  /** F1b: null when `?renderScale=` or `?dynamicScale=0` fixes the scale. */
  private dynamicScale: DynamicRenderScale | null = null;
  /** The same for a camera that moves over heavy water: apart, so that the picture is sharp again as soon as it stops. */
  private turningScale: DynamicRenderScale | null = null;
  private selection: string | null = null;
  private renderGravity: Vec3;
  private lightSpec: LightSpec = DEFAULT_LIGHT;
  private lightVolumeSpec: LightVolumeSpec = LIGHT_VOLUME;
  private lightForced = false;
  private activeTier: LiquidTier = 'default';
  private viewSpec: Required<ViewSpec> = {
    diorama: false,
    viz: 'water',
    split: 0,
    slice: 0.5,
    noclip: false,
    levelMarks: false,
    obstacleMaterial: 'sand',
    rain: 'off',
  };
  private lastRainSeconds = 0;
  private style: WaterStyle = DEFAULT_WATER_STYLE;
  private drift: ContemplativeDrift | null = null;
  private graphicsSpec: Required<GraphicsSpec> = {
    caustics: true,
    splashes: true,
    ripples: true,
    taa: true,
    bloom: true,
    waterLook: 'clear',
    renderScale: 'auto',
    fineSurface: false,
  };
  private smoothedFrameMs = 16.67;
  private gpuDoneTimestamps: number[] = [];
  /** Frames submitted that the card has not finished. */
  private framesInFlight = 0;
  /** Gravity fields in force (scene, then `setFields`); the interface aims stirs at the water ball they make. */
  private fields: readonly GravityField[];
  private surfaceReadback: GPUBuffer | null = null;
  private surfaceSnapshot: HeightSnapshot | null = null;
  private surfaceSnapshotTick: number | null = null;
  private probeRevision = 0;
  private probeReadKey = '';
  /** N5: paused idle-submission gate; invalidated on any visual, camera, probe, step, export, or solver change. */
  private pausedDirty = true;
  private pausedStableFrames = 0;
  /** Lot 2 / N1: the pressure probe (tank frame, m) and its one-texel readback, at most ten per second. */
  /**
   * `smoothedPa`: display-only average of the successive readings. Each reading is the pressure of one quantum, and in
   * agitated water it jumps by about ±0.5 rho g H from one quantum to the next (journal/lobovsky.md); the solver is
   * untouched. Reset when the probe moves or leaves the liquid.
   */
  private probe: {
    point: Vec3;
    staging: GPUBuffer;
    busy: boolean;
    lastAt: number;
    smoothedPa: number | null;
  } | null = null;
  private surfacePolling = false;
  private surfaceReadAt = -Infinity;
  /** O2, expert mode or `?gpuProfile=1`: solver and drawing timings, summed by label, and the last read rows. */
  private gpuProfile: {
    reading: boolean;
    rows: PassTiming[];
    totals: Map<string, { ms: number; count: number }>;
  } | null = null;
  /** N4: user gesture undo/redo stacks backed by ApicSim3d cursor history (no extra GPU copies). */
  private undoStack: Array<{
    readonly kind: GestureKind;
    readonly before: TimelineCursor;
    readonly after: TimelineCursor;
  }> = [];
  private redoStack: Array<{
    readonly kind: GestureKind;
    readonly before: TimelineCursor;
    readonly redoTo: TimelineCursor;
  }> = [];
  private activeGesture: {
    readonly kind: GestureKind;
    readonly before: TimelineCursor | null;
    readonly epoch: number;
    readonly owner: 'api' | 'pointer';
    readonly pending: Promise<unknown>[];
  } | null = null;
  private capturing = false;
  private timeEpoch = 0;
  private objectiveFrame = 0;
  private objectiveFlight = false;
  private objectiveResult: { key: string; frame: number; reading: ObjectiveReading } | null = null;
  private objectiveListeners = new Map<
    string,
    { objective: ObjectiveSpec; listeners: Set<(reading: ObjectiveReading) => void> }
  >();
  private objectiveCursor = 0;
  private cleanupAccent: (() => void) | null = null;
  private pace: PaceGovernor | null = null;
  private cleanupVisibility: (() => void) | null = null;

  constructor(private readonly options: LiquidRuntimeOptions) {
    this.renderGravity = options.scene.gravityMPerSecond2;
    this.glass = glassRing(options.scene);
    this.fields = options.scene.gravityFields ?? [];
    // The table top is the tank floor minus the glass; keep the eye 2 cm above it (renderer: TABLE at tank.min.y - glass).
    const tank = options.scene.tank;
    if (tank) this.camera.floorY = tank.bounds.min[1] - footMetres(options.scene) + 0.02;
    this.timeControl = { ...this.timeControl, rate: options.rate ?? 1 };
    // Any tank other than the product tank is framed on its own bounds (small cuvettes, the long T5 channels).
    if (
      tank &&
      tank.bounds.min.some(
        (v, a) => v !== PRODUCT_TANK.bounds.min[a] || tank.bounds.max[a] !== PRODUCT_TANK.bounds.max[a],
      )
    ) {
      this.camera.target = tank.bounds.min.map((v, a) => (v + tank.bounds.max[a]) / 2) as unknown as V3;
      this.camera.distance = Math.max(
        0.35,
        1.75 * Math.max(...tank.bounds.max.map((v, a) => v - tank.bounds.min[a])),
      );
      // A long narrow channel (Résonance, Vague solitaire) is seen from its side, low and closer, so its waves read.
      const [length, height, width] = tank.bounds.max.map((v, a) => v - tank.bounds.min[a]);
      if (length > 3 * Math.max(width, height)) {
        this.camera.yaw = 0.18;
        this.camera.pitch = 0.22;
        this.camera.distance = Math.max(0.35, 1.3 * length);
        // A3: in portrait the channel is seen along a diagonal, so that it fills the height instead of a thin strip.
        this.angles = { landscape: { yaw: 0.18, pitch: 0.22 }, portrait: PORTRAIT_CHANNEL };
      }
    }
    this.current = {
      phase: 'loading',
      backend: 'mpm',
      particles: 0,
      bodies: [],
      simSeconds: 0,
      tick: 0,
      capabilities: [...APIC_RUNTIME_CAPABILITIES],
      liquidDensityKgPerM3: options.scene.fluidMaterials[0]?.densityKgPerM3 ?? 1000,
      gestures: { undo: null, redo: null },
    };
  }

  private setProgress(progress: LoadProgress): void {
    this.progress = progress;
    for (const listener of [...this.progressListeners]) listener(progress);
  }
  private publish(patch: Partial<LiquidStatus>): void {
    if (this.disposed) return;
    this.current = { ...this.current, ...patch };
    if (this.sim) {
      const info = this.sim.rewindInfo();
      this.current = {
        ...this.current,
        jet: this.sim.jet(),
        jets: this.sim.jets(),
        waveMaker: this.sim.waveMaker(),
        overflowOpen: this.sim.overflowOpen,
        rewind: {
          gpuBytes: info.gpuBytes,
          gpuMaxBytes: info.gpuMaxBytes,
          gpuBudgetBytes: LIQUID_LIMITS.rewindGpuBudgetBytes,
          journalBytes: info.journalBytes,
          journalBudgetBytes: LIQUID_LIMITS.rewindJournalBudgetBytes,
          snapshotIntervalSeconds: info.snapshotIntervalSeconds,
        },
        gestures: this.gestureAvailability(),
        repeat: { available: this.lastGesture !== null, on: this.sim.repeatingGesture },
        ...this.valveStatus(),
      };
    } else {
      this.current = { ...this.current, gestures: { undo: null, redo: null } };
    }
    for (const listener of [...this.listeners]) listener(this.current);
  }
  private fault(detail: string, errorCode: LiquidFaultCode = 'initialization-failed'): void {
    if (this.disposed || this.current.phase === 'fault') return; // device loss often causes secondary map/creation errors
    cancelAnimationFrame(this.frameHandle);
    this.publish({
      phase: 'fault',
      error: detail,
      errorCode,
      ...(this.pace ? { pace: this.pace.reset() } : {}),
    });
  }

  /** Loads in the five announced stages; resolves when the first frame is on screen or the runtime faulted. */
  async start(): Promise<void> {
    if (this.started || this.disposed) return;
    this.started = true;
    let compilation: CompileTracker | null = null;
    try {
      this.setProgress({ stage: 'adapter', fraction: 0 });
      const adapter = await requestLiquidAdapter(navigator.gpu);
      const override = new URLSearchParams(location.search).get('tier');
      const preference = readTierPreference();
      const chosen = chooseTier(adapter.info, adapter.limits, override, preference);
      const selected = raiseToMinimum(
        chosen,
        this.options.minimumTier ?? null,
        override,
        chooseTier(adapter.info, adapter.limits, null, null),
      );
      let tier =
        isLiquidTier(override) || preference !== null || selected !== chosen
          ? TIERS[selected]
          : (this.options.tier ?? TIERS[selected]);
      let tierName =
        (Object.keys(TIERS) as (keyof typeof TIERS)[]).find(
          (name) => TIERS[name].targetParticles === tier.targetParticles,
        ) ?? selected;
      // K7: nobody chose the quality, and this experience would rather be light than slow. A card timed earlier in the
      // visit is not timed again, and the water is made once, in the quality it holds.
      const trial =
        this.options.easeTier && tierName === 'default' && preference === null && !isLiquidTier(override)
          ? trialKey(this.options.scene.id, adapter.info)
          : null;
      const timed = trial === null ? null : readTrial(tabStorage(), trial);
      if (timed === false) {
        tierName = 'low';
        tier = TIERS.low;
      }
      this.activeTier = tierName;
      this.pace = new PaceGovernor(tierName);
      let throttleMs = 0;
      if (import.meta.env.DEV) {
        const throttle = Number(new URLSearchParams(location.search).get('throttle'));
        throttleMs = Number.isFinite(throttle) ? Math.min(250, Math.max(0, throttle)) : 0;
      }
      // O3 expert mode: its creation-time settings replace the tier's (simulationPrefs.ts).
      const overrides = readExpertMode() ? readSimulationOverrides() : NO_OVERRIDES;
      tier = tierForScene(tier, this.options.scene);
      this.structureDefaults = structureFromTier(tier);
      const expertTier = applyStructure(tier, overrides.structure);
      // P9 research switch, deliberately absent from production tier selection and product UI.
      const solverTier =
        import.meta.env.DEV && new URLSearchParams(location.search).get('band') === '1'
          ? { ...expertTier, narrowBand: true }
          : expertTier;
      const timestamps = adapter.features.has('timestamp-query'),
        profiling =
          import.meta.env.DEV && timestamps && new URLSearchParams(location.search).get('gpuProfile') === '1';
      const device = await requestLiquidDevice(
        adapter,
        // Asked for in case the expert mode measures the passes: it costs nothing until then.
        timestamps || (import.meta.env.DEV && throttleMs > 0) ? { requiredFeatures: ['timestamp-query'] } : undefined,
      );
      if (this.disposed) {
        device.destroy();
        return;
      }
      this.device = device;
      this.clock = new SubmissionClock(
        () => device.queue.onSubmittedWorkDone(),
        (kinds, ms, cold) => this.smooth.observe(kinds, ms, cold),
      );
      void device.lost.then((info) => {
        if (!this.disposed) this.fault(`GPU device lost: ${info.message}`, 'device-lost');
      });
      device.addEventListener('uncapturederror', (event) =>
        this.fault((event as GPUUncapturedErrorEvent).error.message, 'gpu-error'),
      );
      if (import.meta.env.DEV && throttleMs > 0) {
        const throttle = await GpuFrameThrottle.create(device, throttleMs);
        if (this.disposed || this.status().phase === 'fault') {
          throttle.dispose();
          return;
        }
        DEVELOPMENT_THROTTLES.set(this, throttle);
      }
      this.setProgress({ stage: 'pipelines', fraction: PIPELINE_RANGE[0] });
      const expected = readPipelineCount(browserStorage(), this.options.scene.id, tierName);
      compilation = trackCompilation(device, (resolved) =>
        this.setProgress({
          stage: 'pipelines',
          fraction:
            PIPELINE_RANGE[0] + (PIPELINE_RANGE[1] - PIPELINE_RANGE[0]) * compileFraction(resolved, expected),
        }),
      );
      const format = navigator.gpu.getPreferredCanvasFormat();
      const context = this.options.canvas.getContext('webgpu');
      if (!context) {
        compilation.stop();
        this.fault('Canvas WebGPU context unavailable', 'context-unavailable');
        return;
      }
      context.configure({
        device,
        format,
        alphaMode: 'opaque',
        ...(import.meta.env.DEV && throttleMs > 0
          ? { usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }
          : {}),
      });
      this.context = context;
      // A4: the renderer compiles and fetches its maps while the baked shapes arrive; the solver needs them first.
      const solver = (tier: ApicTier) =>
        // duck, cube and pebble couple with their shapes (S2); null keeps spheres; E1b: some start held
        loadBakedBodies().then((shapes) =>
          ApicSim3d.create(
            device,
            this.options.scene,
            tier,
            shapes,
            new Set(this.options.heldBodies),
            this.options.additions?.waves,
          ),
        );
      const [made, renderer] = await Promise.all([
        solver(solverTier),
        WaterRenderer.create(
          device,
          format,
          this.options.scene.world.tankShape,
          drawnRock(this.options.scene.world.rock),
          openingUses(this.options.scene, this.options.light ?? this.lightSpec, this.options.additions),
          opensWithOil(this.options.scene),
        ),
      ]).finally(() => compilation?.stop());
      let created = made;
      // The night pool opens with its LEDs lit: their light in the water is compiled ahead, not after the first image.
      if (this.options.scene.id === 'piscine-nuit') renderer.compileLight().catch(() => {});
      if (created.ok)
        writePipelineCount(browserStorage(), this.options.scene.id, tierName, compilation.resolved);
      // K7: the renderer does not depend on the quality: only the water is made again.
      if (
        trial !== null &&
        timed === null &&
        created.ok &&
        !this.disposed &&
        !(await this.holdsRealTime(created.value, trial))
      ) {
        created.value.dispose();
        tierName = this.activeTier = 'low';
        this.pace = new PaceGovernor(tierName);
        const low = tierForScene(TIERS.low, this.options.scene);
        this.structureDefaults = structureFromTier(low);
        created = await solver(applyStructure(low, overrides.structure));
      }
      if (this.disposed || this.current.phase === 'fault') {
        renderer.dispose();
        if (created.ok) created.value.dispose();
        return;
      }
      if (!created.ok) {
        renderer.dispose();
        this.fault(created.detail);
        return;
      }
      this.setProgress({ stage: 'scene', fraction: SCENE_FRACTION });
      this.sim = created.value;
      this.renderer = renderer;
      if (profiling) this.measurePasses(true);
      // P18: the scene's fixed boxes (the beach) are drawn from its colliders; they never move.
      const shown = shownBoxes(this.options.scene);
      renderer.deskFloor = this.options.scene.world.surface === 'desk';
      this.shownObstacles = shown.boxes;
      renderer.obstacles = this.obstaclesNow();
      renderer.beach = this.options.scene.id === 'plage';
      renderer.tops = this.options.scene.id === 'ile';
      if (this.sim.rock) {
        const { dxMetres, originMetres } = this.sim.layout;
        renderer.setRock({
          nodes: this.sim.rock.nodes,
          metres: this.sim.rock.distances.map((cells) => cells * dxMetres),
          originMetres,
          spacingMetres: dxMetres / ROCK_NODES_PER_CELL,
        });
      }
      renderer.obstacleMaterial = this.viewSpec.obstacleMaterial;
      renderer.style = this.style;
      renderer.sceneId = this.options.scene.id;
      renderer.glassMap = shown.map;
      this.cleanupAccent = this.watchSelectionAccent(renderer);
      renderer.look = this.options.look ?? 'pool';
      renderer.splashes = new URLSearchParams(location.search).get('splashes') !== '0'; // measurement and comparison switch
      if (new URLSearchParams(location.search).get('tone') === 'aces') renderer.toneMapping = 'aces'; // G7 comparison switch
      if (new URLSearchParams(location.search).get('taa') === '0') renderer.taa = false; // G7 comparison switch
      if (new URLSearchParams(location.search).get('drawBodies') === '0') renderer.drawBodies = false; // F2 comparison switch
      if (new URLSearchParams(location.search).get('ripples') === '0') renderer.ripples = false; // R1 comparison switch
      if (new URLSearchParams(location.search).get('caustics') === '0') renderer.caustics = false; // R2 comparison switch
      if (new URLSearchParams(location.search).get('occlusion') === '0') renderer.spriteOcclusion = false; // comparison switch
      if (new URLSearchParams(location.search).get('jets') === '0') renderer.screenJets = false; // R4 comparison switch
      if (new URLSearchParams(location.search).get('foam') === '0') renderer.foamLayer = false; // R5 comparison switch
      if (new URLSearchParams(location.search).get('foam') === 'classic') renderer.foamStyle = 'classic'; // the foam before 29 December
      if (new URLSearchParams(location.search).get('cloud') === '0') renderer.bubbleCloud = false; // R5 comparison switch
      if (import.meta.env.DEV)
        (globalThis as Record<string, unknown>).__water2dDev = { renderer, runtime: this }; // development: scripts/ripple-check.mjs
      // F2 measurement switch, development only: the composite pass repeated so that its cost can be read in the frame time.
      if (import.meta.env.DEV)
        renderer.compositeRepeat = Math.min(
          16,
          Math.max(1, Math.round(Number(new URLSearchParams(location.search).get('compositeRepeat')) || 1)),
        );
      // K1, K2, K7: water that lights up where it moves, in a dark room (applyLight). `?glow=1` tries it in any scene.
      const query = new URLSearchParams(location.search);
      const sceneGlow = this.options.scene.world.glow;
      if (sceneGlow || query.get('glow') === '1') {
        // K2: the light rides with the water. `glowTrigger=strain` and `glowTau=0.4` for comparison.
        const trigger = query.get('glowTrigger') === 'strain' ? 'strain' : 'speed',
          soft = this.options.softGlow ? SOFT_GLOW : null,
          glow = soft
            ? { ...PLANKTON_GLOW, radiancePerMetre: PLANKTON_GLOW.radiancePerMetre * soft.radianceShare }
            : PLANKTON_GLOW,
          decay = soft?.decaySeconds ?? GLOW_DECAY_SECONDS;
        const glowing = await this.sim.enableGlow({
          trigger,
          range: GLOW_RANGES[trigger],
          decaySeconds: Math.min(10, Math.max(0.05, Number(query.get('glowTau')) || decay)),
          colorLinear: glow.colorLinear,
          radiancePerMetre: glow.radiancePerMetre,
          ...(soft ? { riseSeconds: soft.riseSeconds, sparks: soft.sparks } : {}),
        });
        if (this.disposed || this.status().phase === 'fault') return;
        if (glowing.ok) this.glow = { spec: glow, always: !sceneGlow };
        else console.warn(`Glow not available: ${glowing.detail}`);
      }
      // The light in the water (render/core/lightVolume.ts) is on with a lamp, milk or the glow; `?light=1` forces it.
      // `lamp=1`, `milk=0.5` light it without the menu; the rest is for measuring.
      const number = (name: string, fallback: number) => {
        const value = query.get(name);
        return value === null || !Number.isFinite(Number(value)) ? fallback : Number(value);
      };
      this.lightVolumeSpec = {
        ...LIGHT_VOLUME,
        cells: number('lightCells', LIGHT_VOLUME.cells),
        photons: number('lightPhotons', LIGHT_VOLUME.photons),
        cones: number('lightCones', LIGHT_VOLUME.cones),
        coneSteps: number('lightSteps', LIGHT_VOLUME.coneSteps),
        coneStride: number('lightStride', LIGHT_VOLUME.coneStride),
        blend: number('lightBlend', LIGHT_VOLUME.blend),
      };
      this.lightForced = query.get('light') === '1';
      if (query.has('milk')) this.lightSpec = { ...this.lightSpec, milk: Math.min(3, Math.max(0, number('milk', 0))) };
      if (query.get('lamp') === '1') this.lightSpec = lampLightSpec(this.lightSpec, this.options.scene.world.bounds);
      if (this.options.light) this.lightSpec = { ...this.options.light, spot: this.lightSpec.spot ?? this.options.light.spot };
      renderer.glow = this.shownGlow();
      await this.lightTheWater();
      if (this.disposed || this.status().phase === 'fault') return;
      // R3: the direct sun is part of the default look (intensity 0 leaves the panorama's light alone).
      applyLight(renderer, this.lightSpec);
      renderer.diorama = this.viewSpec.diorama || renderer.deskFloor; // the desk scene has no tank to draw
      this.showViz(renderer);
      if (this.options.scene.world.levelMarks) this.viewSpec = { ...this.viewSpec, levelMarks: true };
      renderer.levelMarks = this.viewSpec.levelMarks ? levelMarksFor(this.options.scene) : null;
      this.graphicsSpec = {
        caustics: renderer.caustics,
        splashes: renderer.splashes,
        ripples: renderer.ripples,
        taa: renderer.taa,
        bloom: renderer.bloom,
        waterLook: renderer.look as WaterLookId,
        renderScale: this.dynamicScale ? 'auto' : this.renderScale,
        fineSurface: this.graphicsSpec.fineSurface,
      };
      if (!renderer.taa) this.applyRenderScale(); // `?taa=0`
      renderer.floorStyle = floorStyleOf(this.options.scene.id);
      renderer.footMetres = footMetres(this.options.scene);
      // Spray, foam and bubbles know the box and the upright round vessel, not the bowl, where they would be drawn through
      // the glass; its ripples and caustics need a level floor under the water.
      if (this.foamless(renderer)) {
        renderer.splashes = false;
        renderer.foamLayer = false;
        renderer.bubbleCloud = false;
        renderer.ripples = renderer.caustics = renderer.shape === 'cylinder';
      }
      renderer.taps = this.drawnTaps();
      renderer.nozzles = this.nozzles;
      // A4: a scene that opens with its tap draws it in the first frame, as before the model was fetched on demand.
      if (renderer.taps.length) await renderer.loadTap();
      if (this.disposed || this.status().phase === 'fault') return;
      this.setProgress({ stage: 'first-frame', fraction: FIRST_FRAME_FRACTION });
      this.renderFrame(0);
      // The first image is there when it is drawn: what it uses and was not foreseen is waited for here.
      while (this.awaitedPicture) {
        await this.awaitedPicture;
        if (this.disposed || this.status().phase === 'fault') return;
        this.renderFrame(0);
      }
      // A bench reads the pixels it asks for: no picture of its own waits for a program.
      if (import.meta.env.DEV && new URLSearchParams(location.search).get('paused') === '1')
        await renderer.compileRest();
      await device.queue.onSubmittedWorkDone();
      if (this.disposed || this.status().phase === 'fault') return;
      this.setProgress({ stage: 'ready', fraction: 1 });
      // O3: water left alone settles after a while (apic/calm.ts); `?calm=0` keeps it live, for comparison.
      created.value.setCalm(new URLSearchParams(location.search).get('calm') !== '0');
      this.tuningDefaults = created.value.solverTuning.tuning;
      // O3 expert mode: its live settings, before the rewind starts recording (they are the initial state).
      if (Object.keys(overrides.tuning).length) {
        const { vorticity: _vorticity, ...rest } = overrides.tuning;
        const tuned = created.value.setTuning(
          created.value.solverTuning.vorticityAvailable ? overrides.tuning : rest,
        );
        if (!tuned.ok) console.warn(`Expert settings not applied: ${tuned.detail}`);
      }
      const rewind = created.value.enableRewind(undefined, undefined, {
        onBranch: () => this.onSimBranch(),
        onPrune: () => this.onSimPrune(),
      });
      this.publish({
        phase: 'ready',
        pace: this.pace.status(),
        particles: created.value.count,
        pour: created.value.pourState(),
        ...(!rewind.ok ? { capabilities: APIC_RUNTIME_CAPABILITIES.filter((c) => c !== 'rewind') } : {}),
      });
      if (this.disposed || this.status().phase !== 'ready') return;
      // R15, development only: start paused, so that a bench advances quantum by quantum from tick 0 (realism-bench --exact).
      if (import.meta.env.DEV && new URLSearchParams(location.search).get('paused') === '1')
        this.setTime({ paused: true });
      this.last = performance.now();
      const document = this.options.canvas.ownerDocument;
      const visibilityChanged = () => {
        if (document.visibilityState === 'visible') this.invalidatePausedFrame();
        this.publish({ pace: this.pace!.reset() });
      };
      document.addEventListener('visibilitychange', visibilityChanged);
      this.cleanupVisibility = () => document.removeEventListener('visibilitychange', visibilityChanged);
      this.samplePace(this.last);
      this.frameHandle = requestAnimationFrame((now) => this.loop(now));
      // The solver's other kernels, behind the first images (apic/pipelineVariants.ts).
      created.value
        .compileRest()
        .catch((error) => this.fault(error instanceof Error ? error.message : String(error), 'gpu-error'));
      // The final picture with everything else it may be asked to show.
      renderer
        .compileRest()
        .catch((error) => !this.disposed && this.fault(error instanceof Error ? error.message : String(error), 'gpu-error'));
    } catch (error) {
      compilation?.stop();
      this.fault(
        error instanceof Error ? error.message : String(error),
        error instanceof LiquidGpuError ? error.code : 'initialization-failed',
      );
    }
  }

  /** Times the solver on this card, once a visit, before anything is recorded, then puts the water back as it was. */
  private async holdsRealTime(sim: ApicSim3d, trial: string): Promise<boolean> {
    const { queue } = this.device!,
      before = await sim.snapshot(),
      run = async (batches: number) => {
        const from = performance.now();
        for (let i = 0; i < batches; i++) {
          const encoder = this.device!.createCommandEncoder({ label: 'liquid quality trial' });
          sim.encodeQuanta(encoder, TRIAL_QUANTA);
          queue.submit([encoder.finish()]);
        }
        await queue.onSubmittedWorkDone();
        return (performance.now() - from) / (batches * TRIAL_QUANTA);
      };
    await run(2); // the first batches wake the card up
    const quantumMs = await run(8);
    if (this.disposed) return true;
    const restored = sim.restore(before);
    if (!restored.ok) console.warn(`Water not put back after the quality trial: ${restored.detail}`);
    const holds = playsInRealTime(quantumMs, sim.quantumSeconds);
    writeTrial(tabStorage(), trial, holds);
    return holds;
  }

  /** N5: marks the paused presentation stale so the next animation frame submits fresh GPU work immediately. */
  private invalidatePausedFrame(): void {
    this.waterTouched = true;
    this.redrawPaused();
  }
  /** The same water from another place, or in more pixels. */
  private redrawPaused(): void {
    this.pausedDirty = true;
    this.pausedStableFrames = 0;
  }
  /** Something was done, to the water or not, since it was last built for a picture (WaterRenderer.sameWater). */
  private waterTouched = true;

  resize(cssWidth: number, cssHeight: number, devicePixelRatio: number): void {
    this.invalidatePausedFrame();
    const dpr = Math.min(Math.max(devicePixelRatio, 1), 2);
    this.devicePixelRatio = dpr;
    this.applyRenderScale(dpr);
    this.size = {
      width: Math.max(1, Math.round(cssWidth * dpr)),
      height: Math.max(1, Math.round(cssHeight * dpr)),
    };
    this.options.canvas.width = this.size.width;
    this.options.canvas.height = this.size.height;
    this.options.canvas.dataset.renderScale = String(this.renderScale);
    this.cssSize = { width: Math.max(1, cssWidth), height: Math.max(1, cssHeight) };
    this.fitView();
  }
  /** A1: the part of the canvas (CSS pixels) that no panel covers; the first view frames the tank in it. */
  /** A3: records the current angle as the wide-screen one and the angle to use in portrait (kept when omitted). */
  setViewAngles(portrait?: ViewAngles | null): void {
    this.invalidatePausedFrame();
    this.angles = {
      landscape: { yaw: this.camera.yaw, pitch: this.camera.pitch },
      portrait: portrait ?? this.angles?.portrait ?? null,
    };
    this.fitView();
  }
  setFreeArea(free: CssRect | null): void {
    this.invalidatePausedFrame();
    this.freeCss = free;
    this.fitView();
  }
  /** A1: frames the tank (and the tap above its rim) in the free area, at the experience's angle, until the user turns,
   * zooms or dives. Presentation only. `?frame=0` keeps the authored distance (comparison with earlier captures). */
  private fitView(): void {
    if (
      this.cameraMoved ||
      this.camera.underwater ||
      new URLSearchParams(globalThis.location?.search ?? '').get('frame') === '0'
    )
      return;
    const tank = this.options.scene.tank;
    if (!tank) return;
    const glass = frameBounds(tank.bounds, tank.wallThicknessMetres);
    const highest = Math.max(glass.max[1], ...this.drawnTaps().map(tapTop));
    const box = { min: glass.min, max: [glass.max[0], highest, glass.max[2]] as Vec3 };
    const { width, height } = this.cssSize;
    if (this.angles) {
      const chosen = (width / height < 0.8 && this.angles.portrait) || this.angles.landscape;
      this.camera.yaw = chosen.yaw;
      this.camera.pitch = chosen.pitch;
    }
    const fit = fitOrbit(
      this.camera,
      box,
      width,
      height,
      this.freeCss ?? { left: 0, top: 0, right: width, bottom: height },
      this.options.scene.world.footMetres ? GLASS_NEAREST_METRES : undefined,
    );
    this.camera.distance = fit.distance;
    this.camera.target = fit.target;
    this.camera.nearest = Math.min(0.35, fit.distance);
  }
  /** A1: whether the first view still follows the screen (false once the user turned, zoomed or dived). */
  get viewFitted(): boolean {
    return !this.cameraMoved;
  }
  /** The visitor's own view, or null while the first one still follows the screen: another quality looks from there. */
  viewpoint(): CameraView | null {
    return this.cameraMoved ? this.camera.save() : null;
  }
  setViewpoint(view: CameraView): void {
    this.invalidatePausedFrame();
    this.cameraMoved = true;
    this.camera.restore(view);
  }

  private readonly smooth = new SmoothView();
  /** Quanta of the last ordinary picture (steadyQuanta). */
  private lastQuanta = 0;
  /** The instant the picture shows, between two states of the water in slow motion. */
  private readonly shownTime = new ShownTime();
  private gliding = false;
  /** `?glide=0` draws the solver's states only, for comparison. */
  private readonly glideAllowed = new URLSearchParams(globalThis.location?.search ?? '').get('glide') !== '0';
  private clock: SubmissionClock | null = null;
  /** Quanta handed to the solver in pieces and not in a picture yet. */
  private heldQuanta = 0;
  private afterPicture: (() => void) | null = null;
  /** `?smooth=0` keeps whole batches, for comparison; so does the GPU profile, whose passes are read back whole. */
  private smoothAllowed = new URLSearchParams(globalThis.location?.search ?? '').get('smooth') !== '0';
  private get smoothing(): boolean {
    return this.smoothAllowed && this.smooth.active && !this.timeControl.paused && !this.opening.length;
  }

  /** A1: the experience's first seconds, as solver commands at fixed ticks; dropped at the visitor's first action. */
  private opening: OpeningAction[] = [];
  setOpening(actions: readonly OpeningAction[]): void {
    this.opening = [...actions].sort((a, b) => a.tick - b.tick);
  }
  /** Whether the opening still has actions to play. */
  get openingPending(): boolean {
    return this.opening.length > 0;
  }
  /** The visitor acts: what remains of the opening is dropped (it never competes with a gesture or a rewind). */
  private takeOver(): void {
    this.opening = [];
  }
  /**
   * Encodes `quanta` quanta, cutting the batch at each opening action so that it reaches the solver at its exact tick,
   * whatever the frame rate (a command applies at the start of the next encoded quantum; the queued uploads of one
   * part are submitted before the next part is encoded).
   */
  private encodeWithOpening(encoder: GPUCommandEncoder, quanta: number): void {
    const sim = this.sim!,
      device = this.device!;
    if (!this.opening.length) {
      sim.encodeQuanta(encoder, quanta);
      return;
    }
    const { parts, rest } = planBatch(
      sim.completedTicks,
      quanta,
      this.opening,
      sim.quantumSeconds,
    );
    this.opening = [...rest];
    for (const [index, part] of parts.entries()) {
      if (index === parts.length - 1) {
        sim.encodeQuanta(encoder, part.quanta);
        break;
      } // the last part has no action after it
      if (part.quanta > 0) {
        const head = device.createCommandEncoder({ label: 'liquid opening part' });
        sim.encodeQuanta(head, part.quanta);
        device.queue.submit([head.finish()]);
      }
      for (const action of part.actions)
        if (action.kind === 'piston') {
          if (sim.pulseWaveMaker(action.pulse).ok) this.pushFrom(sim.completedTicks);
        } else sim.impulse(action.centerMetres, action.radiusMetres, action.deltaVelocityMPerSecond);
    }
  }

  /** One picture after `quanta` more quanta, sent whole. */
  private renderFrame(quanta: number): void {
    if (!this.device || !this.sim) return;
    this.sim.finishPieces(); // a batch left in pieces ends in this picture
    const encoder = this.device.createCommandEncoder({ label: 'liquid frame' });
    if (quanta) this.encodeWithOpening(encoder, quanta);
    this.drawFrame(encoder, quanta + this.heldQuanta);
    this.heldQuanta = 0;
  }

  /** The solver's clock at the instant of the picture. */
  private get shownTicks(): number {
    const sim = this.sim!;
    return sim.completedTicks - (this.renderer?.behindSeconds ?? 0) / sim.quantumSeconds;
  }

  /** The camera's matrices, and since when it has not moved. */
  private viewMatrices() {
    const { width, height } = this.size,
      m = this.camera.matrices(width / height, 0.01, 20),
      now = performance.now(),
      drawn = this.drawnView;
    if (!drawn || drawn.some((v, i) => v !== (i < 16 ? m.view[i] : m.proj[i - 16]))) {
      this.drawnView = [...m.view, ...m.proj];
      this.viewMovedAt = now;
    }
    return m;
  }
  private drawnView: readonly number[] | null = null;
  private viewMovedAt = -Infinity;
  private get viewMoving(): boolean {
    return performance.now() - this.viewMovedAt < VIEW_MOVING_MS;
  }
  /** The camera moves over water heavy enough to be worked in pieces: decided once for each picture. */
  private viewTurning = false;

  /**
   * One picture of heavy water (smoothView.ts). A still camera waits for a whole batch, a short one; a moving one is
   * drawn every refresh, from the last finished water, and the batch gets what is left of the refresh.
   */
  private smoothFrame(): void {
    const sim = this.sim!,
      { smooth } = this,
      cost = (kinds: readonly string[]) => smooth.cost(kinds);
    this.viewMatrices();
    const moving = this.viewTurning;
    if (!moving && smooth.cuts && !this.heldQuanta && this.last - this.waterDrawnAt < STILL_PICTURE_GAP_MS) return;
    if (!this.heldQuanta) this.holdBatch(moving);
    if (!this.heldQuanta && !smooth.cuts) {
      this.renderFrame(0);
      return;
    }
    if (!this.heldQuanta && !moving) return; // the same water from the same place
    const waiting = sim.waitingPieces,
      queued = this.clock?.waitingMs(cost) ?? 0,
      whole = queued + smooth.cost(waiting) + smooth.viewMs(moving ? 'turned' : 'full');
    if (moving && (!this.heldQuanta || (waiting.length && whole > FRAME_BUDGET_MS))) {
      this.drawFrame(this.device!.createCommandEncoder({ label: 'liquid held view' }), 0, true);
      this.fillQueue(queued + smooth.viewMs('held'));
      return;
    }
    this.sendPieces(waiting.length);
    this.drawFrame(this.device!.createCommandEncoder({ label: 'liquid view' }), this.heldQuanta);
    this.heldQuanta = 0;
    this.waterDrawnAt = this.last;
    if (!moving) return;
    // What this refresh has left goes to the next batch.
    this.afterPicture = () => {
      this.holdBatch(true);
      this.fillQueue(whole);
    };
  }
  /** Sends the pieces the card has time for until the next picture reaches it, `queuedMs` of work being before them. */
  private fillQueue(queuedMs: number): void {
    const waiting = this.sim!.waitingPieces,
      left = QUEUE_MS - queuedMs;
    // A piece longer than a refresh still has to go: when the card has nothing else to do.
    if (waiting.length && (this.smooth.cost(waiting.slice(0, 1)) <= left || queuedMs < FRAME_BUDGET_MS / 2))
      this.sendPieces(this.smooth.fit(waiting, left));
  }
  /** When the last picture with new water was drawn, on the animation's clock. */
  private waterDrawnAt = -Infinity;
  private holdBatch(moving: boolean): void {
    const sim = this.sim!,
      quanta = this.smooth.batch(Math.max(0, Math.floor(this.debt / sim.quantumSeconds + 1e-9)), moving);
    if (!quanta) return;
    this.debt -= quanta * sim.quantumSeconds;
    sim.holdQuanta(quanta);
    this.smooth.noteBatch(sim.waitingPieces, quanta);
    this.heldQuanta = quanta;
  }
  private sendPieces(count: number): void {
    const sent = this.sim!.waitingPieces.slice(0, count);
    if (!sent.length) return;
    this.sim!.submitPieces(count);
    this.clock?.measure(sent);
  }

  private drawFrame(encoder: GPUCommandEncoder, quanta: number, held = false): void {
    const { device, context, sim, renderer } = this;
    if (!device || !context || !sim || !renderer) return;
    if (held) {
      this.drawHeldView(encoder);
      return;
    }
    this.renderGravity = sim.gravity();
    this.fields = sim.gravityFields();
    const { width, height } = this.size;
    const m = this.viewMatrices();
    renderer.simTick = sim.completedTicks;
    renderer.holdViews = this.smoothing;
    renderer.simSeconds = this.simSeconds();
    // Splashes follow simulated time: frozen in pause, slowed by the rate.
    const still = this.timeControl.paused && !this.benchDriven,
      shown = this.shownTime.picture(quanta, sim.quantumSeconds, this.gliding ? this.debt : null, still);
    renderer.stepSeconds = shown.step;
    renderer.elapsedSeconds = shown.elapsed;
    renderer.behindSeconds = shown.behind;
    renderer.behindShare = this.gliding || shown.behind > 0 ? shown.behind / sim.quantumSeconds : null;
    renderer.aheadSeconds = shown.ahead;
    // O3: calm water drawn flat (01-density.wgsl `levelled`); an action brings the splatted surface back within 0.6 s.
    const columnsDescribeSurface =
      heightSurfaceSupported(this.renderGravity) &&
      !this.fields.some((f) => f.enabled && f.affectFluid && f.maxAccelerationMPerSecond2 > 0);
    const calmTarget = columnsDescribeSurface ? sim.calmAmount : 0;
    this.calmLevel =
      calmTarget >= this.calmLevel
        ? calmTarget
        : Math.max(calmTarget, this.calmLevel - renderer.stepSeconds / CALM_LEVEL_RELEASE_SECONDS);
    renderer.calmLevel = this.calmLevel;
    renderer.gravityFields = this.fields;
    renderer.fieldWorld = this.options.scene.world.bounds;
    renderer.tankMotion = this.tankMotion(); // P4: the tank moves in the room; the scene is drawn in its frame
    renderer.glowField = sim.glowView(); // K2
    // Lot 1: the solver's pressure, copied only while View → Pressure or the probe looks at it.
    if (readsSolver(renderer.vizMode) || this.probe) sim.encodePressureExport(encoder);
    renderer.pressure = readsSolver(renderer.vizMode) ? sim.pressureView() : null;
    this.showContents(renderer, sim);
    renderer.streams = this.streams(); // R19: where detached particles join into one stream surface
    renderer.deskWater = sim.deskWaterView(); // G1a: the puddle and the drops on their way to it
    const liveBounds = this.canResizeBox ? sim.liveTankBounds() : null;
    renderer.boxBounds = liveBounds;
    if (liveBounds && this.probe) this.clampActiveProbe(liveBounds);
    // Rain on the water surface: deterministic from simulated time, drives R1 ripples and live sound.
    if (quanta > 0 && this.viewSpec.rain !== 'off' && this.renderGravity[1] < -1) {
      const toSeconds = this.simSeconds();
      const area = rainAreaFor(this.options.scene, liveBounds, this.glass);
      const { drops, events } = rainDropsForInterval(
        this.viewSpec.rain,
        this.lastRainSeconds,
        toSeconds,
        area,
        this.waterLevel(),
        sim.completedTicks,
      );
      this.lastRainSeconds = toSeconds;
      if (drops.length) renderer.addRippleDrops(drops);
      if (events.length && this.eventListeners.size) {
        for (const listener of [...this.eventListeners]) listener(events);
      }
    } else if (quanta > 0) {
      this.lastRainSeconds = this.simSeconds();
    }
    if (this.options.scene.world.valves) renderer.obstacles = this.obstaclesNow(); // K8
    renderer.taps = this.drawnTaps(); // on the rim that moves, over the water that falls, rewound or not
    renderer.renderScale = this.renderScale; // F1: presentation only, the quanta above are unchanged
    // M1: each object is drawn with its material's look; the solver keeps the material, so time travel restores it.
    const materials = sim.bodyMaterials(),
      key = materials.join();
    if (key !== this.lookKey) {
      this.lookKey = key;
      renderer.bodyLooks = packBodyLooks(
        materials.map((id) => (id ? bodyLook(id, this.options.scene.pbrMaterials) : null)),
        materials.length,
      );
    }
    if (this.pictureWaits(encoder)) return;
    const frameView = context.getCurrentTexture().createView();
    renderer.render(
      encoder,
      frameView,
      width,
      height,
      sim.particleView(),
      { view: m.view, proj: m.proj, eye: this.camera.eye, near: 0.01, far: 20 },
      this.options.scene.tank.bounds,
      this.options.scene.tank.wallThicknessMetres,
      sim.bodyView(),
      sim.surfaceView(),
      this.renderGravity,
      'canvas',
      quanta || this.waterTouched || this.benchDriven ? 'moving' : 'still',
    );
    this.waterTouched = false;
    if (import.meta.env.DEV) DEVELOPMENT_THROTTLES.get(this)?.encode(encoder, frameView);
    // One reusable, nonblocking read-back in flight; this never changes the quantum count or simulation inputs.
    const surface = sim.surfaceView();
    const surfaceTick = sim.completedTicks;
    const readSurface =
      !this.surfacePolling &&
      heightSurfaceSupported(this.renderGravity) &&
      (quanta > 0 || this.surfaceSnapshotTick !== surfaceTick) &&
      // Only drops, ink and the probe read it: ten times a second while the water runs, at once in pause.
      (quanta === 0 || this.probe !== null || performance.now() - this.surfaceReadAt >= SURFACE_READ_MS);
    if (readSurface) {
      const layout = textureCopyLayout(...surface.dims);
      this.surfaceReadback ??= device.createBuffer({
        label: 'liquid pick height readback',
        size: layout.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      encoder.copyTextureToBuffer(
        { texture: surface.texture },
        { buffer: this.surfaceReadback, bytesPerRow: layout.bytesPerRow },
        [...surface.dims],
      );
      this.surfacePolling = true;
      this.surfaceReadAt = performance.now();
    }
    const probeRead = this.encodeProbe(encoder, sim),
      pushTick = this.encodePush(encoder, sim);
    device.queue.submit([encoder.finish()]);
    if (probeRead) void this.readProbe(probeRead);
    if (pushTick !== null) void this.readPush(sim, pushTick);
    this.pictureSent(!this.smoothing ? 'whole' : this.viewTurning ? 'turned' : 'full');
    if (this.gpuProfile) this.readGpuProfile();
    this.objectiveFrame++;
    this.pollObjectives();
    const events = sim.drainEvents();
    if (events.length) for (const listener of [...this.eventListeners]) listener(events);
    if (readSurface) void this.readSurface(surface, surfaceTick);
  }

  /** What the water holds now, on which depends the program that draws it. */
  private showContents(renderer: WaterRenderer, sim: ApicSim3d): void {
    renderer.dye = sim.dyeActive ? sim.dyeView() : null; // P6: pigments and salt tint the water
    renderer.materials = sim.materialsActive ? sim.materialView() : null; // P7: oil and honey
    renderer.jets = this.litJets(); // P8: light guided in the Colladon jet; P10: in every nozzle's jet
    renderer.waveMaker = sim.waveMaker(this.shownTicks); // P10: the piston plate follows the solver's prescribed motion
    renderer.objects = sim.hasBodies;
  }
  /** The program the next picture waits for (render/core/finalPicture.ts): the water is held until it is there. */
  private awaitedPicture: Promise<void> | null = null;
  /**
   * On a first visit the picture is compiled for what the scene opens with, the rest behind it: a visitor quicker than
   * that waits, rather than see an object missing. What was encoded is sent, for the solver counts it as done.
   */
  private pictureWaits(encoder: GPUCommandEncoder): boolean {
    const missing = this.renderer!.pictureMissing();
    if (!missing) return false;
    this.device!.queue.submit([encoder.finish()]);
    if (this.awaitedPicture) return true;
    if (this.current.phase === 'ready') this.publish({ preparing: true });
    this.awaitedPicture = missing
      .catch((error) => {
        if (!this.disposed) this.fault(error instanceof Error ? error.message : String(error), 'gpu-error');
      })
      .then(() => {
        this.awaitedPicture = null;
        if (this.disposed || this.current.phase !== 'ready') return;
        this.publish({ preparing: false });
        this.invalidatePausedFrame();
      });
    return true;
  }

  /** The last finished water, from the camera's place of now: nothing of the solver is read (WaterRenderer.buildWater). */
  private drawHeldView(encoder: GPUCommandEncoder): void {
    const { device, context, sim, renderer } = this;
    if (!device || !context || !sim || !renderer) return;
    if (this.pictureWaits(encoder)) return;
    const { width, height } = this.size,
      m = this.viewMatrices(),
      frameView = context.getCurrentTexture().createView();
    renderer.stepSeconds = renderer.elapsedSeconds = 0;
    renderer.renderScale = this.renderScale;
    renderer.render(
      encoder,
      frameView,
      width,
      height,
      sim.particleView(),
      { view: m.view, proj: m.proj, eye: this.camera.eye, near: 0.01, far: 20 },
      this.options.scene.tank.bounds,
      this.options.scene.tank.wallThicknessMetres,
      sim.bodyView(),
      sim.surfaceView(),
      this.renderGravity,
      'canvas',
      'held',
    );
    if (import.meta.env.DEV) DEVELOPMENT_THROTTLES.get(this)?.encode(encoder, frameView);
    device.queue.submit([encoder.finish()]);
    this.pictureSent('held');
  }
  /** Counts a submitted picture until it is done, and what it cost. */
  private pictureSent(kind: ViewKind): void {
    this.framesInFlight++;
    this.clock?.measure([kind]);
    const done = () => void this.framesInFlight--,
      sentAt = performance.now(),
      picture: (typeof this.pictures)[number] = { intervalMs: 0, cpuMs: 0, gpuMs: null };
    this.pictures.push(picture);
    if (this.pictures.length > PICTURES_KEPT) this.pictures.shift();
    void this.device!.queue.onSubmittedWorkDone().then(() => {
      done();
      if (this.disposed) return;
      const doneAt = performance.now();
      picture.gpuMs = doneAt - Math.max(sentAt, this.cardFreeAt);
      this.cardFreeAt = doneAt;
      this.gpuDoneTimestamps.push(doneAt);
      const cutoff = doneAt - 1000;
      while (this.gpuDoneTimestamps.length > 0 && this.gpuDoneTimestamps[0] < cutoff) {
        this.gpuDoneTimestamps.shift();
      }
    }, done);
  }

  /** Lot 2 / N1: places the pressure probe (tank frame, m), or removes it with null. */
  setPressureProbe(point: Vec3 | null): void {
    this.probeReadKey = '';
    this.invalidatePausedFrame();
    if (!point) {
      if (this.probe) {
        this.probeRevision++;
        if (!this.probe.busy) this.probe.staging.destroy();
        this.probe = null;
        this.invalidatePausedFrame();
      }
      this.publish({ probe: null });
      return;
    }
    if (this.probe) {
      if (this.probe.point.some((v, a) => v !== point[a])) {
        this.probeRevision++;
        this.probe.point = [...point] as unknown as Vec3;
        this.probe.smoothedPa = null;
        this.probe.lastAt = 0;
        this.invalidatePausedFrame();
      }
      return;
    }
    if (!this.device) return;
    this.probeRevision++;
    this.probe = {
      point: [...point] as unknown as Vec3,
      staging: this.device.createBuffer({
        label: 'pressure probe readback',
        size: 1024,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      }),
      busy: false,
      lastAt: 0,
      smoothedPa: null,
    };
    this.invalidatePausedFrame();
  }
  private clampActiveProbe(bounds: Aabb): void {
    if (!this.probe) return;
    const clamped = this.probe.point.map((v, a) => {
      const lo = bounds.min[a] + 0.01;
      const hi = bounds.max[a] - 0.01;
      return lo >= hi ? (bounds.min[a] + bounds.max[a]) / 2 : Math.min(hi, Math.max(lo, v));
    }) as unknown as Vec3;
    if (clamped.some((v, a) => v !== this.probe!.point[a])) this.setPressureProbe(clamped);
  }
  get pressureProbe(): Vec3 | null {
    return this.probe?.point ?? null;
  }
  /** Copies the 2 x 2 x 2 cells around the probe (cell-centred values), for a trilinear reading of the pressure. */
  private encodeProbe(encoder: GPUCommandEncoder, sim: ApicSim3d): ProbeRead | null {
    const probe = this.probe,
      now = performance.now();
    if (!probe || probe.busy || now - probe.lastAt < 100) return null;
    if (
      this.timeControl.paused &&
      this.probeReadKey === `${sim.completedTicks}:${this.probeRevision}:${this.timeEpoch}`
    )
      return null;
    const view = sim.pressureView(),
      u = probe.point.map((v, a) => (v - view.originMetres[a]) / view.dxMetres - 0.5),
      base = u.map((v, a) => Math.min(view.dims[a] - 2, Math.max(0, Math.floor(v)))),
      t = u.map((v, a) => Math.min(1, Math.max(0, v - base[a])));
    if (view.dims.some((n) => n < 2)) return null;
    encoder.copyTextureToBuffer(
      { texture: view.texture, origin: base as [number, number, number] },
      { buffer: probe.staging, bytesPerRow: 256, rowsPerImage: 2 },
      [2, 2, 2],
    );
    // Texel (i, j, k) sits at byte 256 * (j + 2 k) + 8 i.
    const weights: number[] = [];
    for (let k = 0; k < 2; k++)
      for (let j = 0; j < 2; j++)
        for (let i = 0; i < 2; i++)
          weights.push((i ? t[0] : 1 - t[0]) * (j ? t[1] : 1 - t[1]) * (k ? t[2] : 1 - t[2]));
    const sampleTick = sim.completedTicks;
    probe.busy = true;
    probe.lastAt = now;
    return {
      point: [...probe.point] as unknown as Vec3,
      staging: probe.staging,
      weights,
      revision: this.probeRevision,
      epoch: this.timeEpoch,
      sampleTick,
      sampleSeconds: sampleTick * sim.quantumSeconds,
    };
  }
  private async readProbe(read: ProbeRead): Promise<void> {
    let mapped = false;
    try {
      await read.staging.mapAsync(GPUMapMode.READ);
      mapped = true;
      const texels = new Uint16Array(read.staging.getMappedRange(0, 1024).slice(0));
      read.staging.unmap();
      mapped = false;
      // N1: reject stale read BEFORE mutating smoothing state or publishing.
      if (
        this.disposed ||
        this.probe?.staging !== read.staging ||
        read.epoch !== this.timeEpoch ||
        read.revision !== this.probeRevision
      )
        return;
      let pressure = 0,
        liquid = 0;
      read.weights.forEach((w, n) => {
        const i = n & 1,
          j = (n >> 1) & 1,
          k = n >> 2,
          at = (256 * (j + 2 * k) + 8 * i) / 2,
          share = halfToFloat(texels[at + 1]);
        pressure += w * share * halfToFloat(texels[at]);
        liquid += w * share;
      });
      const inLiquid = liquid > 0.5,
        rawPa = inLiquid ? pressure / liquid : null,
        probe = this.probe!;
      // Readings come at most ten per second: a third of each new one, about a quarter-second memory.
      probe.smoothedPa =
        rawPa === null
          ? null
          : probe.smoothedPa === null
            ? rawPa
            : probe.smoothedPa + PROBE_SMOOTHING * (rawPa - probe.smoothedPa);
      const pressurePa = probe.smoothedPa ?? 0;
      const columnValid = hydrostaticColumnValid({
        gravity: this.renderGravity,
        fields: this.fields,
        materialsActive: this.sim?.materialsActive ?? false,
        fluidMaterialCount: this.options.scene.fluidMaterials.length,
        salinity: matterConfig(this.options.scene).salinity,
        tankMotionActive: this.sim?.tankMotionActive ?? false,
      });
      const g = Math.abs(this.renderGravity[1]),
        rho = this.options.scene.fluidMaterials[0]?.densityKgPerM3 ?? 998.2,
        top =
          inLiquid && columnValid && this.surfaceSnapshot
            ? surfaceHeightAt(this.surfaceSnapshot, read.point[0], read.point[2])
            : null,
        depthMetres = top === null ? null : Math.max(0, top - read.point[1]),
        hydrostaticPa = depthMetres !== null ? rho * g * depthMetres : null,
        hydrostaticIndicative =
          hydrostaticPa !== null && this.surfaceSnapshotTick !== read.sampleTick;
      const reading: LiquidProbeReading = {
        pointMetres: read.point,
        pressurePa,
        rawPa,
        inLiquid,
        depthMetres,
        hydrostaticPa,
        ...(hydrostaticIndicative ? { hydrostaticIndicative: true } : {}),
        sampleTick: read.sampleTick,
        sampleSeconds: read.sampleSeconds,
        epoch: read.epoch,
        pointRevision: read.revision,
      };
      this.probeReadKey = `${read.sampleTick}:${read.revision}:${read.epoch}`;
      this.publish({ probe: reading });
    } catch {
      /* Device loss is reported by the device listener. */
    } finally {
      if (mapped || read.staging.mapState === 'mapped') read.staging.unmap();
      if (this.probe?.staging === read.staging) this.probe.busy = false;
      else read.staging.destroy();
    }
  }

  // ---------- the push on the bar (Le canal d'essai) ----------
  private readonly push = {
    staging: null as GPUBuffer | null,
    busy: false,
    readAt: 0,
    readTick: -1,
    /** The stroke whose peak is kept (its tick), the last tick looked at, and the peak itself. */
    since: null as number | null,
    seen: 0,
    peak: 0,
  };
  /** A stroke leaves at this tick, or time has been turned back (null). */
  private pushFrom(tick: number | null): void {
    Object.assign(this.push, { since: tick, seen: tick ?? 0, peak: 0, readAt: 0, readTick: -1 });
  }
  private encodePush(encoder: GPUCommandEncoder, sim: ApicSim3d): number | null {
    const { push } = this,
      now = performance.now(),
      tick = sim.completedTicks;
    if (!sim.rockPush || push.busy || now - push.readAt < PUSH_READ_MS || tick === push.readTick) return null;
    push.staging ??= this.device!.createBuffer({
      label: 'rock push readback',
      size: ROCK_PUSH_BYTES,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    sim.rockPush.copyTo(encoder, push.staging);
    Object.assign(push, { busy: true, readAt: now, readTick: tick });
    return tick;
  }
  private async readPush(sim: ApicSim3d, tick: number): Promise<void> {
    const { push } = this,
      staging = push.staging!,
      epoch = this.timeEpoch;
    try {
      await staging.mapAsync(GPUMapMode.READ);
      const bytes = staging.getMappedRange().slice(0);
      staging.unmap();
      if (this.disposed || epoch !== this.timeEpoch) return;
      const { forces } = decodeRockPush(bytes, sim.pushNewtonsPerUnit);
      if (!forces.length) return;
      forces.forEach(([along], i) => {
        const at = tick - (forces.length - 1 - i);
        if (at > push.seen) push.peak = Math.max(push.peak, along);
      });
      push.seen = tick;
      const [newtons, liftNewtons] = forces.at(-1)!;
      this.publish({
        push: {
          newtons,
          liftNewtons,
          peakNewtons: push.since === null ? null : push.peak,
          trace: forces
            .slice(-Math.round(PUSH_TRACE_SECONDS / sim.quantumSeconds))
            .map(([along]) => along),
          quantumSeconds: sim.quantumSeconds,
          tick,
        },
      });
    } catch {
      /* Device loss is reported by the device listener. */
    } finally {
      push.busy = false;
    }
  }

  private async readSurface(surface: ReturnType<ApicSim3d['surfaceView']>, sampleTick: number): Promise<void> {
    const buffer = this.surfaceReadback!;
    const epoch = this.timeEpoch;
    try {
      await buffer.mapAsync(GPUMapMode.READ);
      if (!this.disposed && epoch === this.timeEpoch) {
        this.surfaceSnapshot = {
          dims: surface.dims,
          originMetres: surface.originMetres,
          dxMetres: surface.dxMetres,
          heights: unpackHeights(new Uint8Array(buffer.getMappedRange()), ...surface.dims),
        };
        this.surfaceSnapshotTick = sampleTick;
      }
    } catch {
      /* Device loss is reported by the device listener; a disposed map cannot publish. */
    } finally {
      if (buffer.mapState === 'mapped') buffer.unmap();
      this.surfacePolling = false;
    }
  }

  /** Resolve light-dark/OKLCH through the existing CSS token and the browser's sRGB canvas conversion. */
  private watchSelectionAccent(renderer: WaterRenderer): () => void {
    const document = this.options.canvas.ownerDocument,
      probe = document.createElement('span'),
      pixel = document.createElement('canvas');
    probe.style.cssText = 'display:none;color:var(--ui-accent, currentColor)';
    this.options.canvas.parentElement?.append(probe);
    pixel.width = pixel.height = 1;
    const context = pixel.getContext('2d', { willReadFrequently: true })!,
      media = matchMedia('(prefers-color-scheme: dark)');
    const update = () => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = getComputedStyle(probe).color;
      context.fillRect(0, 0, 1, 1);
      const value = context.getImageData(0, 0, 1, 1).data;
      renderer.selectionAccent = [value[0] / 255, value[1] / 255, value[2] / 255];
      this.invalidatePausedFrame();
    };
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class', 'style'],
    });
    media.addEventListener('change', update);
    update();
    return () => {
      observer.disconnect();
      media.removeEventListener('change', update);
      probe.remove();
    };
  }

  private loop(now: number): void {
    if (this.disposed || this.current.phase !== 'ready' || !this.sim) return;
    if (this.benchDriven) {
      this.frameHandle = requestAnimationFrame((next) => this.loop(next));
      return;
    }
    if (this.awaitedPicture) {
      this.last = now;
      this.frameHandle = requestAnimationFrame((next) => this.loop(next));
      return;
    }
    // The card is late: no frame is added to its queue, or gestures, objects and picture would fall seconds behind. The
    // time goes on counting, so that the adaptive scale and the pace see the real interval between two frames.
    if (this.framesInFlight >= MAX_FRAMES_IN_FLIGHT) {
      this.frameHandle = requestAnimationFrame((next) => this.loop(next));
      return;
    }
    const begun = performance.now(),
      elapsed = Math.max(0, (now - this.last) / 1000);
    // Heavy water on a fast display: 60 pictures a second are asked of the card, no more.
    if (this.smoothing && elapsed * 1000 < FASTEST_SMOOTH_MS) {
      this.frameHandle = requestAnimationFrame((next) => this.loop(next));
      return;
    }
    this.last = now;
    if (elapsed > 0.001 && elapsed < 0.25) {
      this.smoothedFrameMs = this.smoothedFrameMs * 0.88 + elapsed * 1000 * 0.12;
    }
    if (
      this.drift &&
      !this.drag &&
      !this.camera.underwater &&
      this.options.canvas.ownerDocument.visibilityState === 'visible'
    ) {
      const next = this.drift.step(elapsed);
      this.camera.yaw = next.yaw;
      this.camera.pitch = next.pitch;
      this.cameraMoved = true;
      if (this.timeControl.paused) this.pausedDirty = true;
    }
    this.viewMatrices();
    this.updateImmersion(elapsed);
    this.viewTurning = this.smoothing && this.smooth.cuts && this.viewMoving;
    if (this.dynamicScale && this.turningScale) {
      const scale = (this.viewTurning ? this.turningScale : this.dynamicScale).sample(
        // Clearly too heavy, whatever the pixels: they are judged by their own cost. Else they may be what is missing.
        this.smoothing && this.smooth.cuts
          ? this.smooth.pixelIntervalMs(this.viewTurning)
          : elapsed * 1000,
      );
      this.setRenderScale(Math.min(scale, this.dynamicScale.scale)); // never finer for a moving camera
    }
    let quanta = this.pendingSteps;
    this.pendingSteps = 0;
    const quantum = this.sim.quantumSeconds;
    if (!this.timeControl.paused) {
      this.debt = Math.min(
        this.debt + elapsed * this.timeControl.rate * (this.smoothing ? this.smooth.speed : 1),
        MAX_QUANTA_PER_FRAME * QUANTUM_SECONDS,
      );
      if (this.smoothAllowed) this.smooth.sample(elapsed * 1000, this.timeControl.rate / (60 * quantum));
    }
    const smoothing = this.smoothing && !quanta;
    if (!this.timeControl.paused)
      this.gliding =
        this.glideAllowed &&
        !(this.smoothing && this.smooth.cuts) &&
        this.shownTime.glides((this.smoothedFrameMs / 1000) * (this.timeControl.rate / quantum));
    if (!this.timeControl.paused && !smoothing) {
      const fromDebt = steadyQuanta(this.debt / quantum, this.lastQuanta);
      this.lastQuanta = fromDebt;
      this.debt -= fromDebt * quantum;
      quanta += fromDebt;
    }
    const tick = this.sim.completedTicks;
    const probeKey = `${tick}:${this.probeRevision}:${this.timeEpoch}`;
    const probeNeedsRead =
      this.probe !== null && (this.probe.busy || this.probeReadKey !== probeKey);
    const surfaceNeedsRead =
      heightSurfaceSupported(this.renderGravity) &&
      (this.surfacePolling || this.surfaceSnapshotTick !== tick);
    const skipPaused = !this.heldQuanta && shouldSkipPausedRender({
      paused: this.timeControl.paused,
      quanta,
      dirty: this.pausedDirty,
      stableFrames: this.pausedStableFrames,
      taa: this.graphicsSpec.taa,
      probeNeedsRead,
      surfaceNeedsRead,
      bodyPolling: this.polling,
    });
    if (!skipPaused) {
      if (this.timeControl.paused && quanta === 0) {
        this.pausedDirty = false;
        this.renderFrame(0);
        this.pausedStableFrames++;
      } else {
        this.pausedDirty = false;
        this.pausedStableFrames = 0;
        if (smoothing) this.smoothFrame();
        else this.renderFrame(quanta);
      }
      const pace = this.samplePace(now);
      if (quanta || smoothing || (pace && pace !== this.current.pace))
        this.publish({
          ...(pace ? { pace } : {}),
          tick: this.sim.completedTicks,
          simSeconds: this.sim.completedTicks * quantum,
          pour: this.sim.pourState(),
        });
      // A read-back sends what waits: between two batches only.
      if (!this.heldQuanta && !this.polling && now - this.lastPoll > BODY_POLL_MS) void this.pollBodies(now);
      void this.pollPops();
      const picture = this.pictures.at(-1);
      if (picture && !picture.intervalMs) {
        picture.intervalMs = now - this.pictureAt;
        picture.cpuMs = performance.now() - begun;
        // The first one after a pause of the drawing has no interval.
        if (picture.intervalMs > 1000) this.pictures = [];
      }
      this.pictureAt = now;
      this.onPicture?.();
      this.afterPicture?.();
      this.afterPicture = null;
    }
    this.frameHandle = requestAnimationFrame((next) => this.loop(next));
  }

  /** When the last picture was drawn, on the animation's clock. */
  private pictureAt = -Infinity;
  /** Published on the canvas for the pace measurements (`data-render-scale`); presentation only. */
  private setRenderScale(scale: number): void {
    if (scale === this.renderScale) return;
    this.renderScale = scale;
    this.options.canvas.dataset.renderScale = String(scale);
    this.redrawPaused();
  }

  private samplePace(nowMs: number) {
    return this.pace?.sample({
      nowMs,
      simSeconds: this.sim!.completedTicks * this.sim!.quantumSeconds,
      paused: this.timeControl.paused,
      rate: this.timeControl.rate,
      visible: this.options.canvas.ownerDocument.visibilityState === 'visible',
    });
  }

  private async pollBodies(now: number): Promise<void> {
    if (!this.sim) return;
    const epoch = this.timeEpoch,
      seconds = this.simSeconds();
    this.polling = true;
    this.lastPoll = now;
    try {
      const entered = this.sim.count;
      // Both asked now, between two batches: a read asked later would send the pieces that wait then, all at once.
      const [states, overflowedLitres, spilled, found] = await Promise.all([
        this.sim.readBodies(),
        this.sim.readOverflow(),
        this.sim.readSpilledLitres(),
        now - this.countWanted < COUNT_KEPT_MS ? this.sim.readWaterFound() : null,
      ]);
      if (this.disposed || epoch !== this.timeEpoch) return;
      this.bodyStates = states;
      const overRim = Object.values(overflowedLitres).reduce((sum, litres) => sum + litres, 0);
      this.watchMoments(
        states,
        overRim + spilled.landed,
        seconds,
      );
      const litres = (this.sim.layout.dxMetres ** 3 / PARTICLES_PER_CELL) * 1000;
      this.counted =
        found === null
          ? null
          : {
              insideLitres: found * litres,
              outLitres: overRim + spilled.left,
              enteredLitres: entered * litres,
            };
      this.publish({ particles: this.sim.activeCount, overflowedLitres });
      if (this.disposed) return;
      const bodies: BodyInfo[] = this.bodyStates.map((body) => ({
        id: bodyId(body.slot),
        shape: 'sphere',
        sizeMetres: body.radiusMetres,
        massKg: body.massKg,
        densityKgPerM3: body.densityKgPerM3,
        held: this.sim?.isHeld(body.slot) ?? body.held, // the command state: a read-back may predate a release
        kind: BODY_KINDS[body.visual] ?? 'ball',
        ...(body.materialId ? { materialId: body.materialId } : {}),
        ...(body.label ? { label: body.label } : {}),
      }));
      if (this.selection && !bodies.some((body) => body.id === this.selection)) {
        this.selection = null;
        if (this.renderer) this.renderer.selectedSlot = -1;
      }
      if (JSON.stringify(bodies) !== JSON.stringify(this.current.bodies)) {
        this.invalidatePausedFrame();
        this.publish({ bodies });
      }
    } catch {
      /* device lost: reported by the device listener */
    } finally {
      this.polling = false;
    }
  }

  private simSeconds(): number {
    return this.sim ? this.sim.completedTicks * this.sim.quantumSeconds : 0;
  }
  private watchMoments(bodies: readonly BodyState[], goneLitres: number, seconds: number): void {
    const [gx, gy, gz] = this.renderGravity;
    const audioEvents: LiquidEvent[] = [];
    const tick = this.sim?.completedTicks ?? 0;
    const level = this.waterLevel();
    if (gy < 0 && Math.hypot(gx, gz) < 0.5 * -gy) {
      for (const strike of this.impacts.seeStrikes(bodies, level, gy, seconds)) {
        this.momentLog.add('impact', strike.seconds);
        if (this.eventListeners.size) {
          audioEvents.push({
            kind: 'impact',
            tick,
            energyJoules: strike.energyJoules,
            positionMetres: [...strike.positionMetres],
          });
        }
      }
    } else {
      this.impacts.reset();
    }
    if (this.lastSpillSound && seconds > this.lastSpillSound.seconds) {
      const dLitres = goneLitres - this.lastSpillSound.litres;
      const dt = seconds - this.lastSpillSound.seconds;
      if (this.eventListeners.size && dLitres > 1e-4 && dt > 0) {
        const rate = dLitres / dt;
        if (rate > 0.005) {
          audioEvents.push({ kind: 'pour', tick, rateLitresPerSecond: rate, positionMetres: [0, level, 0] });
        }
      }
    }
    this.lastSpillSound = { litres: goneLitres, seconds };
    if (audioEvents.length && this.eventListeners.size) {
      for (const listener of [...this.eventListeners]) listener(audioEvents);
    }
    if (this.glass && !this.surfaceSnapshot) return; // not read again yet since a rewind
    const around = this.glass ? this.outside.see(this.surfaceSnapshot!, this.glass) : 0;
    const over = this.overflows.see(goneLitres + around, seconds);
    if (over !== null) this.momentLog.add('overflow', over);
  }
  moments(): readonly Moment[] {
    const now = this.simSeconds();
    return this.momentLog.between(now - (this.sim?.rewindInfo().availableSeconds ?? 0), now);
  }
  /** Lot 7: a tape given back by the workshop after a restart is played like the hand's own. */
  repeatGesture(tape: GestureTape | null): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok || !this.sim) return state;
    const result = this.sim.repeatGesture(tape);
    if (!result.ok) return result;
    this.invalidatePausedFrame();
    this.publish({});
    return result;
  }
  repeatLast(on: boolean): Result<void> {
    if (on && !this.lastGesture) return refusal('invalid-input', 'No gesture to repeat yet');
    return this.repeatGesture(on ? this.lastGesture : null);
  }
  /** K8: sends a sluice gate to the nearest stop; it moves in the water's time, and a rewind takes it back. */
  setValve(stop: number, gate = 0): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok || !this.sim) return state;
    const result = this.sim.setValve(stop, gate);
    if (!result.ok) return result;
    this.invalidatePausedFrame();
    this.publish({});
    return result;
  }
  private valveStatus(): Pick<LiquidStatus, 'valves'> {
    const { valves } = this.options.scene.world;
    if (!valves || !this.sim) return {};
    return {
      valves: valves.map(({ colliderId, openingsMetres, startStop }, gate) => ({
        id: colliderId,
        target: this.sim!.valveNow(gate)?.target ?? startStop,
        openingsMetres,
      })),
    };
  }
  /** The middle of a gate's top edge, as drawn; null without this gate. */
  valveTop(gate = 0): Vec3 | null {
    const valve = this.options.scene.world.valves?.[gate],
      box = valve && this.shownObstacles.find(({ id }) => id === valve.colliderId),
      now = this.sim?.valveNow(gate);
    if (!valve || !box || !now) return null;
    const [x, y, z] = box.centreMetres;
    return [x, y + box.halfExtentMetres[1] + openingAt(valve.openingsMetres, now.shown), z];
  }
  private shownObstacles: readonly ShownBox[] = [];
  /** The gates drawn where they are on their way; the other boxes never move. */
  private obstaclesNow(): WaterRenderer['obstacles'] {
    const { valves } = this.options.scene.world;
    if (!valves) return this.shownObstacles;
    return this.shownObstacles.map((box) => {
      const gate = valves.findIndex(({ colliderId }) => colliderId === box.id),
        valve = valves[gate],
        now = valve && this.sim?.valveNow(gate, this.shownTicks);
      if (!now) return box;
      const [x, y, z] = box.centreMetres;
      return { ...box, gate: true, centreMetres: [x, y + openingAt(valve.openingsMetres, now.shown), z] as const };
    });
  }
  /** The gesture being repeated, or null. */
  repeatedGesture(): GestureTape | null {
    return this.sim?.repeatedTape ?? null;
  }

  private ready(): Result<void> {
    if (this.disposed) return refusal('disposed', 'Runtime disposed');
    return this.current.phase === 'ready'
      ? success(undefined)
      : refusal('busy', `Runtime is ${this.current.phase}`);
  }

  // ---- LiquidRuntimeHandle ----
  status(): LiquidStatus {
    return this.current;
  }
  subscribe(listener: (status: LiquidStatus) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  onProgress(listener: (progress: LoadProgress) => void): () => void {
    this.progressListeners.add(listener);
    listener(this.progress);
    return () => {
      this.progressListeners.delete(listener);
    };
  }

  private ray(css: readonly [number, number]): { origin: V3; direction: V3 } {
    const rect = this.options.canvas.getBoundingClientRect();
    const ndc: V3 = [
      (css[0] / Math.max(rect.width, 1)) * 2 - 1,
      1 - (css[1] / Math.max(rect.height, 1)) * 2,
      1,
    ];
    // In the tank's frame, where the solver's bodies and water live (P4: the tank may be shaken or turning).
    const { viewProj, eye } = this.tankCamera();
    const far = transformPoint(invert(viewProj), ndc);
    const d = far.map((v, i) => v - eye[i]),
      length = Math.hypot(...d);
    return { origin: eye, direction: d.map((v) => v / length) as unknown as V3 };
  }
  /**
   * Centre and radius of the water ball around the first enabled attractor that pulls the liquid (S6), or null. The
   * radius is that of a sphere holding the initial fluid volume.
   */
  private waterBall(): { centre: V3; radius: number } | null {
    const field = this.fields.find(
      (candidate) => candidate.enabled && candidate.kind === 'attractor' && candidate.affectFluid,
    );
    if (!field) return null;
    const volume = fluidBoxes(this.options.scene).reduce(
      (sum, box) => sum + (box.max[0] - box.min[0]) * (box.max[1] - box.min[1]) * (box.max[2] - box.min[2]),
      0,
    );
    return { centre: field.centerMetres, radius: Math.cbrt((3 * volume) / (4 * Math.PI)) };
  }
  /** The camera seen from the tank's frame: view·M and the eye mapped by M⁻¹, M = tank → room (as the renderer draws). */
  private tankCamera(): { viewProj: Mat4; eye: V3 } {
    const m = this.camera.matrices(this.size.width / this.size.height),
      toRoom = tankToRoom(this.options.scene.tank.bounds, this.tankMotion());
    return { viewProj: multiply(m.viewProj, toRoom), eye: transformPoint(invert(toRoom), this.camera.eye) };
  }
  /** Where a stir under the pointer acts: the water ball's near side around an attractor, else the resting water plane. */
  private surfacePoint(css: readonly [number, number], level = this.restLevel() - 0.02): V3 | null {
    const { origin, direction } = this.ray(css),
      tank = this.options.scene.tank.bounds,
      ball = this.waterBall();
    if (ball) {
      const oc = origin.map((v, i) => v - ball.centre[i]),
        b = oc.reduce((sum, v, i) => sum + v * direction[i], 0);
      const disc = b * b - (oc.reduce((sum, v) => sum + v * v, 0) - (0.85 * ball.radius) ** 2);
      const t = disc >= 0 ? -b - Math.sqrt(disc) : -b; // just inside the near surface, or the ray's closest approach
      if (t <= 0) return null;
      const p = origin.map((v, i) => v + direction[i] * t);
      return this.insideTank(
        p.map((v, i) => Math.min(tank.max[i] - 0.03, Math.max(tank.min[i] + 0.03, v))) as unknown as V3,
        0.03,
      );
    }
    if (Math.abs(direction[1]) < 1e-4) return null;
    const t = (level - origin[1]) / direction[1];
    if (t <= 0) return null;
    const p = origin.map((o, i) => o + direction[i] * t);
    return this.insideTank(
      [
        Math.min(tank.max[0] - 0.03, Math.max(tank.min[0] + 0.03, p[0])),
        p[1],
        Math.min(tank.max[2] - 0.03, Math.max(tank.min[2] + 0.03, p[2])),
      ],
      0.03,
    );
  }
  /** K4: in a round vessel, a point of its bounds brought back inside the glass; elsewhere the point itself. */
  private insideTank(point: V3, margin = 0): V3 {
    const { world, tank } = this.options.scene;
    return world.tankShape === 'cylinder' ? intoRoundTank(point, tank.bounds, margin) : point;
  }

  /** Top of the scene's first water (m). */
  private restLevel(): number {
    const { initialFluidRegions, tank } = this.options.scene;
    return initialFluidRegions?.[0]?.bounds.max[1] ?? tank.bounds.min[1] + 0.15;
  }
  /** K3: the middle height of the water seen by the last height read-back, or the scene's first level. */
  private waterLevel(): number {
    // Where glass stands on a table, the water already spread around it is not its level.
    const heights =
      this.surfaceSnapshot && heightSurfaceSupported(this.renderGravity)
        ? columnHeights(this.surfaceSnapshot, this.glass, true).sort((a, b) => a - b)
        : undefined;
    return heights?.length ? heights[heights.length >> 1] : this.restLevel();
  }

  setBrush(brush: BrushTool): Result<void> {
    const { shape, radiusMetres } = brush;
    if (shape !== 'push' && !HELD_SHAPES.includes(shape)) return refusal('invalid-input', 'Unknown gesture');
    if (!(radiusMetres >= BRUSH_RADIUS_METRES.min && radiusMetres <= BRUSH_RADIUS_METRES.max))
      return refusal('invalid-input', 'Brush size out of range');
    this.brush = { shape, radiusMetres };
    return success(undefined);
  }
  /** The chosen size, no wider than a round vessel takes. */
  private gestureRadius(): number {
    const { world, tank } = this.options.scene,
      half = (tank.bounds.max[0] - tank.bounds.min[0]) / 2;
    return world.tankShape === 'cylinder'
      ? Math.min(this.brush.radiusMetres, VESSEL_GESTURE.radiusShare * half)
      : this.brush.radiusMetres;
  }
  /** K3: the ring of the chosen gesture on the water under the pointer (canvas CSS pixels), or null off the water. */
  brushRing(css: Vec2): Vec2[] | null {
    if (!this.ready().ok || (!this.drag?.held && this.gestureAt(css, 0, false) !== 'stir')) return null;
    const held = this.drag?.held,
      radius = held?.radiusMetres ?? this.gestureRadius(),
      centre = this.surfacePoint(css, held?.level ?? this.waterLevel()),
      tank = this.options.scene.tank.bounds;
    if (!centre) return null;
    const points: Vec2[] = [];
    for (let i = 0; i < 40; i++) {
      const angle = (2 * Math.PI * i) / 40;
      const point = this.screenPoint(
        this.insideTank([
          Math.min(tank.max[0], Math.max(tank.min[0], centre[0] + radius * Math.cos(angle))),
          centre[1],
          Math.min(tank.max[2], Math.max(tank.min[2], centre[2] + radius * Math.sin(angle))),
        ]),
      );
      if (!point) return null;
      points.push(point);
    }
    return points;
  }
  /** K3: puts the held gesture under the pointer; off the water it stays where it was. */
  private holdBrush(css: readonly [number, number]): void {
    const held = this.drag?.held;
    if (!held || !this.sim) return;
    const point = this.surfacePoint(css, held.level);
    if (!point) return;
    const ball = this.waterBall(),
      floor = this.options.scene.tank.bounds.min[1];
    const value = heldBrush(held.shape, held.radiusMetres, {
      surface: point,
      centre: ball?.centre ?? null,
      depth: ball ? 1.7 * ball.radius : held.level - floor,
      ...(this.options.scene.world.tankShape === 'cylinder' ? { strength: VESSEL_GESTURE.strength } : {}),
    });
    if (this.sim.setBrush(value).ok) this.recorder?.add(this.simSeconds(), { kind: 'brush', value });
  }

  pointer(event: ToolPointerEvent, tool: LiquidTool): void {
    if (!this.ready().ok || !this.sim) return;
    if ((this.drag?.tool ?? tool) === 'orbit') this.redrawPaused();
    else this.invalidatePausedFrame();
    const css = event.canvasCssPixels;
    if (event.phase === 'start') {
      this.takeOver();
      this.drag = { tool, x: css[0], y: css[1], point: this.surfacePoint(css) };
      if (tool === 'stir') {
        if (!this.activeGesture) this.openGesture('stir', 'pointer');
        this.recorder = new GestureRecorder(this.simSeconds());
        const { shape } = this.brush,
          radiusMetres = this.gestureRadius();
        if (shape !== 'push') {
          this.drag.held = { shape, level: this.waterLevel(), radiusMetres };
          this.holdBrush(css);
          return;
        }
        if (this.drag.point)
          this.renderer?.addRippleDrops(pointerDrops(null, [this.drag.point[0], this.drag.point[2]], 0)); // R1: the finger dips in
      }
      if (tool === 'grab') {
        const { origin, direction } = this.ray(css);
        let best: { slot: number; depth: number } | undefined;
        for (const body of this.bodyStates) {
          const oc = body.centerMetres.map((c, i) => origin[i] - c),
            b = oc.reduce((sum, v, i) => sum + v * direction[i], 0);
          const disc = b * b - (oc.reduce((sum, v) => sum + v * v, 0) - body.radiusMetres ** 2);
          if (disc < 0) continue;
          const t = -b - Math.sqrt(disc);
          if (t > 0 && (!best || t < best.depth)) best = { slot: body.slot, depth: t };
        }
        const body = best && this.bodyStates.find((state) => state.slot === best!.slot);
        if (best && body) {
          if (!this.activeGesture) this.openGesture('move', 'pointer');
          // The command state: the read-back may still say « held » for an object just thrown, whose catch it would lose.
          const held = this.sim.isHeld(best.slot);
          const hit = origin.map((o, i) => o + direction[i] * best!.depth);
          this.drag.grabbed = {
            ...best,
            offset: body.centerMetres.map((c, i) => c - hit[i]) as unknown as Vec3,
            held,
            from: [css[0], css[1]],
            moved: false,
          };
          // A body already held (E1b) stays where it is until it moves: a late read-back would pull it back.
          if (!held)
            void this.trackGesturePromise(this.sim.updateBody(best.slot, { grabMetres: body.centerMetres }));
        }
      }
      return;
    }
    if (event.phase === 'end' || event.phase === 'cancel') {
      const grabbed = this.drag?.grabbed;
      // A tap on a body held from the start (E1b) keeps it held: only a carry lets it go.
      if (grabbed && (grabbed.moved || !grabbed.held)) {
        this.releaseCursor = this.sim.cursor?.() ?? null;
        this.markRelease();
        // At once when the body is held; else its grab is still being read back, and the release follows it.
        if (this.sim.releaseGrab(grabbed.slot).ok) this.publishHeld();
        else void this.trackGesturePromise(this.sim.updateBody(grabbed.slot, { grabMetres: null }));
      }
      if (this.drag?.held) this.sim.setBrush(null);
      const tape = this.recorder?.finish(this.simSeconds());
      this.recorder = null;
      if (tape) {
        this.lastGesture = tape;
        this.publish({});
      }
      this.drag = null;
      if (this.activeGesture?.owner === 'pointer') this.closeGesture('pointer');
      return;
    }
    const drag = this.drag;
    if (!drag) return;
    const dx = css[0] - drag.x,
      dy = css[1] - drag.y;
    drag.x = css[0];
    drag.y = css[1];
    if (drag.tool === 'orbit') {
      this.cameraMoved = true;
      this.camera.orbit(-dx * 0.006, dy * 0.006);
      this.drift?.reanchor(this.camera.yaw, this.camera.pitch);
      return;
    }
    if (drag.grabbed) {
      const { origin, direction } = this.ray(css),
        tank = this.options.scene.tank.bounds,
        grabbed = drag.grabbed;
      grabbed.moved ||= Math.hypot(css[0] - grabbed.from[0], css[1] - grabbed.from[1]) >= 6;
      const target = origin
        .map((o, i) => o + direction[i] * grabbed.depth + grabbed.offset[i])
        .map((v, i) => Math.min(tank.max[i] - 0.03, Math.max(tank.min[i] + 0.03, v))) as unknown as Vec3;
      this.sim.moveGrab(drag.grabbed.slot, target);
      return;
    }
    if (drag.tool !== 'stir') return;
    if (drag.held) {
      this.holdBrush(css);
      return;
    }
    const point = this.surfacePoint(css);
    if (point && drag.point) {
      // the gesture sets a velocity, never a simulation step: displacement over one display frame (~1/60 s)
      const velocity = point.map((v, i) => Math.max(-1.5, Math.min(1.5, (v - drag.point![i]) * 60)));
      const value = {
        center: [point[0], point[1] - 0.02, point[2]] as Vec3,
        radius: this.gestureRadius(),
        delta: [velocity[0], -0.15, velocity[2]] as Vec3,
      };
      if (this.sim.impulse(value.center, value.radius, value.delta).ok)
        this.recorder?.add(this.simSeconds(), { kind: 'impulse', value });
      this.renderer?.addRippleDrops(
        pointerDrops(
          [drag.point[0], drag.point[2]],
          [point[0], point[2]],
          Math.hypot(velocity[0], velocity[2]),
        ),
      ); // R1: its wake
    }
    drag.point = point;
  }

  zoom(factor: number): void {
    this.cameraMoved = true;
    this.camera.zoom(factor);
    this.redrawPaused();
  }
  /** U5: turns the view by these angles (radians): the eye goes right, and up. */
  turn(yaw: number, pitch: number): void {
    this.cameraMoved = true;
    this.camera.orbit(yaw, pitch);
    this.drift?.reanchor(this.camera.yaw, this.camera.pitch);
    this.redrawPaused();
  }
  /** Contemplative mode: slow, serene panoramic drift around the tank (presentation only; never affects physics). */
  setContemplative(on: boolean): void {
    if (on) {
      this.drift ??= new ContemplativeDrift(this.camera.yaw, this.camera.pitch);
      this.redrawPaused();
    } else {
      this.drift = null;
    }
  }
  get contemplative(): boolean {
    return this.drift !== null;
  }
  /** U5: canvas CSS pixel of the water at rest, `offset` metres along x and z from the tank's middle: where a gesture
   * made without a pointer touches it. Null behind the camera. */
  waterPoint(offset: Vec2): Vec2 | null {
    const { min, max } = this.options.scene.tank.bounds;
    return this.screenPoint([
      (min[0] + max[0]) / 2 + offset[0],
      this.restLevel() - 0.02,
      (min[2] + max[2]) / 2 + offset[1],
    ]);
  }
  /** P10: the camera ray under a canvas CSS pixel, in the tank's frame (presentation: nozzle placement and aiming). */
  rayAt(css: Vec2): { origin: Vec3; direction: Vec3 } {
    const ray = this.ray(css);
    return { origin: [...ray.origin] as unknown as Vec3, direction: [...ray.direction] as unknown as Vec3 };
  }
  /** P10: canvas CSS pixel of a tank-frame point, or null behind the camera. */
  screenPoint(point: Vec3): Vec2 | null {
    const rect = this.options.canvas.getBoundingClientRect();
    return projectToCss(this.tankCamera().viewProj, point, rect.width, rect.height);
  }
  /** P10: the screen's right in the tank's frame (the gravity dial's horizontal axis). */
  screenRight(): Vec3 {
    const rect = this.options.canvas.getBoundingClientRect(),
      left = this.ray([0, rect.height / 2]).direction,
      right = this.ray([rect.width, rect.height / 2]).direction;
    const d = right.map((v, i) => v - left[i]),
      length = Math.hypot(...d);
    return (length > 1e-9 ? d.map((v) => v / length) : [1, 0, 0]) as unknown as Vec3;
  }
  /** P10: draws chrome nozzles on the walls (tank frame), four at most; presentation only, the jets themselves are `pour`. */
  setNozzles(nozzles: WaterRenderer['nozzles']): void {
    this.nozzles = nozzles.slice(0, MAX_JETS);
    if (this.renderer) this.renderer.nozzles = this.nozzles;
    this.invalidatePausedFrame();
  }
  private nozzles: WaterRenderer['nozzles'] = [];
  /** P14: where each object is (tank frame), with its drawn kind, size and density, from the latest read-back (the share link). */
  bodyPlacements(): readonly {
    readonly id: string;
    readonly centerMetres: Vec3;
    readonly kind: BodyKind;
    readonly sizeMetres: number;
    readonly densityKgPerM3: number;
    readonly materialId?: string;
  }[] {
    return this.bodyStates.map((body) => ({
      id: bodyId(body.slot),
      centerMetres: [...body.centerMetres] as unknown as Vec3,
      kind: BODY_KINDS[body.visual] ?? 'ball',
      sizeMetres: body.radiusMetres,
      densityKgPerM3: body.densityKgPerM3,
      ...(body.materialId ? { materialId: body.materialId } : {}),
    }));
  }
  /** P10: centre of a gravity field in force (tank frame), or null; the interface marks the attractor it moves. */
  fieldCentre(id: string): Vec3 | null {
    const field = this.fields.find((item) => item.id === id && item.enabled);
    return field ? ([...field.centerMetres] as unknown as Vec3) : null;
  }

  /** Latest completed height read-back; at most one read in flight. A sky/outside click remains a miss. */
  pickWorld(css: Vec2): Vec3 | null {
    if (!this.ready().ok || !css.every(Number.isFinite)) return null;
    const rect = this.options.canvas.getBoundingClientRect();
    if (css[0] < 0 || css[1] < 0 || css[0] > rect.width || css[1] > rect.height) return null;
    const { origin, direction } = this.ray(css);
    return pickSurfaceOrFloor(
      origin,
      direction,
      this.options.scene.tank.bounds,
      heightSurfaceSupported(this.renderGravity) ? this.surfaceSnapshot : null,
    );
  }
  setSelection(id: string | null): Result<void> {
    const state = this.ready();
    if (!state.ok) return state;
    if (id !== null && !this.current.bodies.some((body) => body.id === id))
      return refusal('invalid-input', 'Unknown body');
    if (this.selection === id) return success(undefined);
    this.selection = id;
    if (this.renderer) this.renderer.selectedSlot = id === null ? -1 : slotOf(id);
    this.invalidatePausedFrame();
    this.publish({});
    return success(undefined);
  }
  setFields(fields: readonly FieldSpec[]): Result<void> {
    this.takeOver();
    const ready = this.ready();
    if (!ready.ok) return ready;
    if (!this.sim) return refusal('unsupported', 'Fields require a running APIC solver');
    const checked = checkFields(fields);
    if (!checked.ok) return checked;
    const solverFields: GravityField[] = checked.value.map((field) => ({
      id: field.id,
      kind: field.kind,
      centerMetres: field.centerMetres,
      rangeMetres: field.rangeMetres,
      softeningMetres: Math.min(0.03, field.rangeMetres),
      maxAccelerationMPerSecond2: field.strengthMPerSecond2,
      profile: 'softened-quadratic-v1',
      contribution: 'external',
      affectOutsideTank: false,
      affectFluid: true,
      affectBodies: true,
      enabled: true,
    }));
    const result = this.sim.setFields(solverFields);
    if (result.ok) {
      this.fields = solverFields;
      this.invalidatePausedFrame();
    }
    return result;
  }
  setShake(shake: ShakeSpec | null): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    const result = this.sim ? this.sim.setShake(shake) : refusal('busy', 'Simulation not ready');
    if (result.ok) this.invalidatePausedFrame();
    return result;
  }
  moveField(id: string, centerMetres: Vec3): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    if (!this.sim) return refusal('busy', 'Simulation not ready');
    const result = this.sim.moveField(id, centerMetres);
    if (result.ok) {
      this.fields = this.sim.gravityFields();
      this.invalidatePausedFrame();
    }
    return result;
  }
  setWaveMaker(spec: WaveMakerSpec | null): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    if (!this.sim) return refusal('busy', 'Simulation not ready');
    const result = this.sim.setWaveMaker(spec);
    if (result.ok) {
      this.invalidatePausedFrame();
      this.publish({});
    }
    return result;
  }
  pulseWaveMaker(spec: WaveMakerPulseSpec): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    if (!this.sim) return refusal('busy', 'Simulation not ready');
    const result = this.sim.pulseWaveMaker(spec);
    if (result.ok) {
      this.pushFrom(this.sim.completedTicks);
      this.invalidatePausedFrame();
      this.publish({});
    }
    return result;
  }
  setOverflow(open: boolean): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    if (!this.sim) return refusal('busy', 'Simulation not ready');
    const result = this.sim.setOverflow(open);
    if (result.ok) {
      this.invalidatePausedFrame();
      this.publish({});
    }
    return result;
  }
  /** P6: a movable sun over the atelier panorama, on by default since R3; intensity 0 leaves the panorama's own light. */
  setLight(light: LightSpec): Result<void> {
    const state = this.ready();
    if (!state.ok) return state;
    if (!this.sim) return refusal('busy', 'Simulation not ready');
    const checked = checkLight(light);
    if (!checked.ok) return checked;
    this.lightSpec = checked.value;
    if (this.renderer) {
      this.renderer.glow = this.shownGlow();
      applyLight(this.renderer, this.lightSpec);
    }
    void this.lightTheWater();
    this.invalidatePausedFrame();
    return success(undefined);
  }
  light(): LightSpec {
    return this.lightSpec;
  }
  prepareLaser(): void {
    // A failure is told when the laser is lit and its picture asked for.
    if (this.ready().ok) this.renderer?.compileLaser().catch(() => {});
  }
  /** The bowl has no foam; a round vessel none before the raft of bubbles, nor over glowing water, whose sparks it hides. */
  private foamless(renderer: WaterRenderer): boolean {
    const { tankShape, glow } = this.options.scene.world;
    return tankShape === 'sphere' || (tankShape === 'cylinder' && (renderer.foamStyle === 'classic' || !!glow));
  }

  /** K7: the light of the water, and whether it shows whatever the room's light (`?glow=1`). */
  private glow: { readonly spec: GlowSpec; readonly always: boolean } | null = null;
  /** By day the eye does not see it: the water goes back to its ordinary look, its light kept by the solver. */
  private shownGlow(): GlowSpec | null {
    return this.glow && (this.glow.always || this.lightSpec.ambiance === 'night') ? this.glow.spec : null;
  }
  /** The light volume is made for what shows it: a lamp, matter in the water, water that glows. By day it changes nothing. */
  private async lightTheWater(): Promise<void> {
    const { renderer } = this;
    if (!renderer) return;
    const milk = this.lightSpec.milk ?? 0;
    // A glass aquarium carries its neons' light in its own panes (04-bodies glassLit): it keeps its own way.
    const emitters = this.lightSpec.waterLights?.length && !this.options.scene.world.glassColliderIds?.length;
    const wanted =
      this.lightForced || this.lightSpec.spot !== null || !!this.lightSpec.laser || milk > 0 || Boolean(emitters) || renderer.glow !== null;
    renderer.light = wanted
      ? { ...this.lightVolumeSpec, scatteringPerMetre: milkInWater(milk).scatter }
      : null;
    if (!wanted) return;
    try {
      await renderer.compileLight();
    } catch (error) {
      console.warn(`Light in the water not available: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    if (!this.disposed && this.renderer === renderer) this.invalidatePausedFrame();
  }
  setView(view: ViewSpec): void {
    const diorama = view.diorama ?? this.viewSpec.diorama;
    const viz: PhysicsVizMode = view.viz ?? this.viewSpec.viz;
    const split = Math.min(1, Math.max(0, view.split ?? this.viewSpec.split));
    const slice = Math.min(1, Math.max(0, view.slice ?? this.viewSpec.slice));
    const noclip = view.noclip ?? this.viewSpec.noclip;
    const levelMarks = (view.levelMarks ?? this.viewSpec.levelMarks) && this.canShowLevelMarks;
    const obstacleMaterial = view.obstacleMaterial ?? this.viewSpec.obstacleMaterial;
    const rain = view.rain ?? this.viewSpec.rain;
    if (rain !== this.viewSpec.rain) this.lastRainSeconds = this.simSeconds();
    this.viewSpec = { diorama, viz, split, slice, noclip, levelMarks, obstacleMaterial, rain };
    if (noclip) this.cameraMoved = true; // the framing no longer brings the eye back out
    this.camera.setNoclip(noclip);
    if (this.renderer) {
      this.renderer.diorama = diorama || this.renderer.deskFloor;
      this.showViz(this.renderer);
      this.renderer.obstacleMaterial = obstacleMaterial;
      this.renderer.levelMarks = levelMarks ? levelMarksFor(this.options.scene) : null;
    }
    this.invalidatePausedFrame();
  }
  waterStyle(): WaterStyle {
    return this.style;
  }
  setWaterStyle(patch: Partial<WaterStyle>): void {
    this.style = styledWater(this.style, patch);
    if (this.renderer) this.renderer.style = this.style;
    this.invalidatePausedFrame();
  }
  private showViz(renderer: WaterRenderer): void {
    renderer.vizMode = this.viewSpec.viz;
    renderer.vizSplit = this.viewSpec.split;
    renderer.vizSlice = this.viewSpec.slice;
    renderer.compileInspect()?.then(
      () => !this.disposed && this.renderer === renderer && this.invalidatePausedFrame(),
      (error: unknown) => console.warn(`View not available: ${error instanceof Error ? error.message : String(error)}`),
    );
  }
  get hasOpaqueObstacles(): boolean {
    const glassIds = new Set(this.options.scene.world.glassColliderIds ?? []);
    return this.options.scene.colliders.some((c) => c.shape.kind === 'box' && !glassIds.has(c.id));
  }
  view(): Required<ViewSpec> {
    return this.viewSpec;
  }
  /** O3: graduations need flat front and back panes: not the bowl or the round vessel, nor the desk, whose aquarium is made of colliders. */
  get canShowLevelMarks(): boolean {
    const world = this.options.scene.world;
    return !world.tankShape && world.surface !== 'desk';
  }
  get canResizeBox(): boolean {
    const s = this.options.scene;
    return !s.world.tankShape && !s.world.rock && s.colliders.length === 0 && !s.drains.some((drain) => drain.enabled);
  }
  liveTankBounds(): Aabb {
    return this.canResizeBox && this.sim ? this.sim.liveTankBounds() : this.options.scene.tank.bounds;
  }
  setBox(spec: BoxBoundsSpec): void {
    if (!this.canResizeBox || !this.sim) return;
    this.sim.setBox(spec);
    if (this.probe) this.clampActiveProbe(this.liveTankBounds());
    this.invalidatePausedFrame();
  }
  box(): Required<BoxBoundsSpec> {
    return this.sim ? this.sim.box() : { widthFraction: 1, depthFraction: 1 };
  }
  graphics(): Required<GraphicsSpec> {
    return this.graphicsSpec;
  }
  setGraphics(spec: GraphicsSpec): void {
    const next: Required<GraphicsSpec> = {
      caustics: spec.caustics ?? this.graphicsSpec.caustics,
      splashes: spec.splashes ?? this.graphicsSpec.splashes,
      ripples: spec.ripples ?? this.graphicsSpec.ripples,
      taa: spec.taa ?? this.graphicsSpec.taa,
      bloom: spec.bloom ?? this.graphicsSpec.bloom,
      waterLook: spec.waterLook ?? this.graphicsSpec.waterLook,
      renderScale: spec.renderScale ?? this.graphicsSpec.renderScale,
      fineSurface: spec.fineSurface ?? this.graphicsSpec.fineSurface,
    };
    const before = this.graphicsSpec;
    this.graphicsSpec = next;
    this.invalidatePausedFrame();
    if (this.renderer) {
      const { tankShape } = this.options.scene.world,
        bowl = tankShape === 'sphere';
      this.renderer.caustics = !bowl && next.caustics;
      this.renderer.splashes = !this.foamless(this.renderer) && next.splashes;
      this.renderer.ripples = !bowl && next.ripples;
      this.renderer.taa = next.taa;
      this.renderer.bloom = next.bloom;
      this.renderer.look = next.waterLook;
      // The round bowl keeps the solver-resolution surface: finer, its moving water read crumpled against the sphere.
      this.renderer.surfaceDetail = !bowl && next.fineSurface ? 2 : 1;
    }
    if (next.renderScale !== before.renderScale || next.taa !== before.taa || !this.scaleApplied)
      this.applyRenderScale();
  }
  private devicePixelRatio = 1;
  private scaleApplied = false;
  /**
   * The one place that sets the traced scale: `?renderScale=` and `?dynamicScale=0` (benches) first, then the scale the
   * user fixed, which a resize keeps, else the automatic one, from one pixel per CSS pixel downwards. Without the
   * temporal antialiasing, which makes the picture's pixels out of fewer, the scene is traced at full size.
   */
  private applyRenderScale(dpr = this.devicePixelRatio): void {
    this.scaleApplied = true;
    const query = new URLSearchParams(globalThis.location?.search ?? ''),
      override = query.get('renderScale'),
      forced = Number(override ?? NaN) > 0 && Number(override) <= 1,
      chosen = this.graphicsSpec.renderScale;
    if (!this.graphicsSpec.taa) {
      this.dynamicScale = this.turningScale = null;
      this.setRenderScale(1);
      return;
    }
    if (!forced && typeof chosen === 'number' && Number.isFinite(chosen)) {
      this.dynamicScale = this.turningScale = null;
      this.setRenderScale(Math.max(0.4, Math.min(1, chosen)));
      return;
    }
    const ceiling = renderScaleFor(dpr, override);
    if (forced || query.get('dynamicScale') === '0') this.dynamicScale = this.turningScale = null;
    else {
      this.dynamicScale = new DynamicRenderScale(ceiling);
      this.turningScale = new DynamicRenderScale(MOVING_SCALE * ceiling);
    }
    this.setRenderScale(ceiling);
  }
  /** O3 expert mode. */
  simulation(): SimulationState | null {
    const sim = this.sim;
    if (!sim || !this.tuningDefaults || !this.structureDefaults) return null;
    const live = sim.solverTuning;
    return {
      tuning: live.tuning,
      defaults: this.tuningDefaults,
      structure: structureFromTier(sim.tier),
      structureDefaults: this.structureDefaults,
      vorticityAvailable: live.vorticityAvailable,
      densityAvailable: live.densityAvailable,
      calmAmount: sim.calmAmount,
      particles: sim.count,
      cellMillimetres: sim.layout.dxMetres * 1000,
      grid: sim.layout.dims,
    };
  }
  setSimulation(patch: SolverTuningPatch): Result<void> {
    if (!this.sim) return refusal('stale', 'The solver is not ready');
    const result = this.sim.setTuning(patch);
    if (result.ok) this.invalidatePausedFrame();
    return result;
  }
  stats(): RuntimeStats {
    const sim = this.sim;
    const dx = sim?.layout.dxMetres ?? 0.015;
    const pLitres = (dx ** 3 / 8) * 1000;
    const pour = sim?.pourState();
    const remaining = pour ? pour.remainingParticles : 0;
    const active = sim ? sim.count : 0;
    const capacity = active + remaining;
    const now = performance.now();
    const cutoff = now - 1000;
    while (this.gpuDoneTimestamps.length > 0 && this.gpuDoneTimestamps[0] < cutoff) {
      this.gpuDoneTimestamps.shift();
    }
    const done = this.gpuDoneTimestamps;
    let gpuFrameMs = 0;
    if (done.length >= 2) {
      const spanMs = done[done.length - 1] - done[0];
      if (spanMs > 50) gpuFrameMs = spanMs / (done.length - 1);
    }
    const frameMs = Math.max(1, this.smoothedFrameMs, gpuFrameMs);
    return {
      fps: Math.round((1000 / frameMs) * 10) / 10,
      frameMs: Math.round(frameMs * 10) / 10,
      particles: active,
      maxParticles: capacity,
      remainingLitres: Math.max(0, remaining * pLitres),
      tier: this.activeTier,
      renderScale: this.renderScale,
    };
  }
  /** P6 underwater: the camera dives into the water (a point below the resting level, in the tank's frame) or surfaces. */
  setUnderwater(on: boolean): void {
    this.invalidatePausedFrame();
    if (on) this.cameraMoved = true;
    const tank = this.options.scene.tank.bounds,
      level = this.options.scene.initialFluidRegions?.[0]?.bounds.max[1] ?? tank.min[1] + 0.15;
    this.camera.dive(
      on
        ? [
            (tank.min[0] + tank.max[0]) / 2,
            tank.min[1] + 0.45 * (level - tank.min[1]),
            (tank.min[2] + tank.max[2]) / 2,
          ]
        : null,
      tank.min[1] + 0.012,
    );
  }
  private immersed = false;
  private readonly immersionListeners = new Set<(wet: boolean, silent: boolean) => void>();
  onImmersion(listener: (wet: boolean, silent: boolean) => void): () => void {
    this.immersionListeners.add(listener);
    listener(this.immersed, true);
    return () => this.immersionListeners.delete(listener);
  }
  /** Follow the eye, including free zoom. Reuse the pick surface, with a dead band against small ripples. */
  private updateImmersion(elapsed: number): void {
    const renderer = this.renderer;
    if (!renderer) return;
    let wet = false;
    if (this.camera.underwater || this.camera.noclip) {
      const eye = this.tankCamera().eye,
        { min, max } = this.liveTankBounds();
      const insideShape =
        renderer.shape === 'box' ||
        Math.hypot(
          eye[0] - (max[0] + min[0]) / 2,
          renderer.shape === 'sphere' ? eye[1] - (max[1] + min[1]) / 2 : 0,
          eye[2] - (max[2] + min[2]) / 2,
        ) < (max[0] - min[0]) / 2;
      if (insideShape && eye.every((v, i) => v > min[i] && v < max[i])) {
        const surface = this.surfaceSnapshot;
        if (this.surfaceSnapshotTick === 0 || (!surface && this.simSeconds() === 0)) {
          // At tick zero the pick texture still contains only its empty sentinel.
          wet = !!this.options.scene.initialFluidRegions?.some(({ bounds }) =>
            eye.every((v, i) => v >= bounds.min[i] && v < bounds.max[i]),
          );
        } else if (surface && heightSurfaceSupported(this.renderGravity)) {
          const y = surfaceHeightAt(surface, eye[0], eye[2]);
          wet = y !== null && eye[1] < y + (this.immersed ? 0.005 : -0.005);
        } else wet = this.camera.underwater;
      }
    }
    if (this.immersed !== wet) {
      this.immersed = wet;
      for (const listener of this.immersionListeners) listener(wet, false);
      renderer.lensAge = wet || this.options.softGlow ? -1 : 0;
      this.pausedDirty = true;
    } else if (renderer.lensAge >= 0) {
      // The lens belongs to the camera, so it drains even if the water is paused.
      renderer.lensAge += elapsed;
      if (renderer.lensAge >= 2.4) renderer.lensAge = -1;
      this.pausedDirty = true;
    }
  }
  get underwater(): boolean {
    return this.camera.underwater;
  }
  /** P8 Colladon, P10 nozzles: the solver's active directed jets (`jets()`, API 9) as the renderer's lit jets (tank frame).
   * The lamp sits behind each nozzle, so the glow does not follow the sun: the room preset keeps it, which is the
   * experiment. A tap is not lit: its descriptor carries the P7 one-centimetre fall straight down (`jetDescriptor`). */
  private litJets(): WaterRenderer['jets'] {
    return (this.sim?.jets() ?? [])
      .filter((jet) => jet.active && !isVerticalPour(jet.velocityMPerSecond))
      .slice(0, MAX_JETS)
      .map((jet) => ({
        nozzleMetres: [...jet.positionMetres] as V3,
        velocityMPerSecond: [...jet.velocityMPerSecond] as V3,
        radiusMetres: jet.radiusMetres,
        intensity: 1,
      }));
  }
  /** R19: every active emitter's flight, vertical pours included (shape only, no light). */
  private streams(): WaterRenderer['streams'] {
    return (this.sim?.jets() ?? [])
      .filter((jet) => jet.active)
      .slice(0, MAX_JETS)
      .map((jet) => ({
        nozzleMetres: [...jet.positionMetres] as V3,
        velocityMPerSecond: [...jet.velocityMPerSecond] as V3,
        radiusMetres: jet.radiusMetres,
        intensity: 0,
      }));
  }
  /** P7: places the visitor's tap on the back rim at a fraction of the width, or removes it; presentation only until `pour`. */
  setTap(fraction: number | null): void {
    this.invalidatePausedFrame();
    this.tapFraction = fraction;
    const taps = this.drawnTaps();
    // A4: the model is fetched by the scenes that place a tap, from the first call (often before the renderer exists).
    if (taps.length) {
      if (this.renderer) void this.renderer.loadTap().then(() => this.invalidatePausedFrame());
      else void fetchTapParts();
    }
    if (this.renderer) this.renderer.taps = taps;
    // The spout stands above the rim: the default framing looks a little higher so the tap is in view.
    const tank = this.options.scene.tank.bounds,
      raised = (tank.min[1] + tank.max[1]) / 2 + 0.02;
    if (fraction !== null && this.camera.target[1] < raised)
      this.camera.target = [this.camera.target[0], raised, this.camera.target[2]];
    this.fitView(); // A1: the fitted view takes the tap in
  }
  private tapFraction: number | null = null;
  private drawnTaps(): TapShape[] {
    if (this.options.scene.world.tankShape === 'sphere') return []; // nothing to stand on
    return drawnTaps(this.options.scene, this.liveTankBounds(), this.sim?.jets() ?? [], this.tapOutlet());
  }
  /** Where the visitor's tap pours (tank frame): its mouth. null without a tap. */
  tapOutlet(): Vec3 | null {
    return this.tapFraction === null
      ? null
      : visitorMouth(this.options.scene, this.liveTankBounds(), this.tapFraction, this.restLevel());
  }
  /** Highest point of the drawn taps, for the benches that measure the framing; -Infinity without one. */
  tapTop(): number {
    return Math.max(-Infinity, ...this.drawnTaps().map(tapTop));
  }
  async captureImage(): Promise<Result<Blob>> {
    const ready = this.ready();
    if (!ready.ok) return ready;
    const { device, sim, renderer } = this;
    if (!device || !sim || !renderer)
      return refusal('unsupported', 'M6 capture requires a running GPU renderer');
    if (this.capturing) return refusal('busy', 'An image capture is already in flight');
    this.invalidatePausedFrame();
    this.capturing = true;
    let texture: GPUTexture | null = null,
      buffer: GPUBuffer | null = null;
    try {
      const { width, height } = this.size,
        layout = textureCopyLayout(width, height),
        m = this.camera.matrices(width / height, 0.01, 20);
      texture = device.createTexture({
        label: 'liquid PNG RGBA',
        size: [width, height],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      });
      buffer = device.createBuffer({
        label: 'liquid PNG readback',
        size: layout.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      this.showContents(renderer, sim);
      for (let missing; (missing = renderer.pictureMissing()); this.showContents(renderer, sim)) {
        await missing;
        if (this.disposed) return refusal('disposed', 'Runtime disposed during capture');
      }
      sim.finishPieces();
      const encoder = device.createCommandEncoder({ label: 'liquid PNG, no simulation step' });
      renderer.stepSeconds = renderer.elapsedSeconds = 0; // a capture never advances the splashes
      renderer.gravityFields = sim.gravityFields();
      renderer.fieldWorld = this.options.scene.world.bounds;
      renderer.tankMotion = this.tankMotion();
      renderer.glowField = sim.glowView();
      if (readsSolver(renderer.vizMode)) sim.encodePressureExport(encoder);
      renderer.pressure = readsSolver(renderer.vizMode) ? sim.pressureView() : null;
      renderer.streams = this.streams();
      renderer.deskWater = sim.deskWaterView(); // G1a: the puddle and the drops on their way to it
      renderer.render(
        encoder,
        texture.createView(),
        width,
        height,
        sim.particleView(),
        { view: m.view, proj: m.proj, eye: this.camera.eye, near: 0.01, far: 20 },
        this.options.scene.tank.bounds,
        this.options.scene.tank.wallThicknessMetres,
        sim.bodyView(),
        sim.surfaceView(),
        this.renderGravity,
        'rgba8unorm',
      );
      encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: layout.bytesPerRow }, [width, height]);
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      if (this.disposed) return refusal('disposed', 'Runtime disposed during capture');
      const pixels = unpackRgba(new Uint8Array(buffer.getMappedRange()), width, height, 'rgba8unorm');
      buffer.unmap();
      const canvas = new OffscreenCanvas(width, height),
        context = canvas.getContext('2d');
      if (!context) return refusal('unsupported', 'PNG encoder unavailable');
      context.putImageData(new ImageData(pixels, width, height), 0, 0);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      return this.disposed ? refusal('disposed', 'Runtime disposed during PNG encoding') : success(blob);
    } catch (error) {
      return refusal(
        this.disposed ? 'disposed' : 'device-lost',
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      if (buffer?.mapState === 'mapped') buffer.unmap();
      buffer?.destroy();
      texture?.destroy();
      this.capturing = false;
    }
  }
  pour(request: PourRequest): Result<string> {
    this.takeOver();
    const ready = this.ready();
    if (!ready.ok) return ready;
    const result = this.sim!.pour(request);
    if (result.ok) {
      this.invalidatePausedFrame();
      this.publish({ pour: this.sim!.pourState() });
    }
    return result;
  }
  stopPour(id: string): Result<void> {
    this.takeOver();
    const ready = this.ready();
    if (!ready.ok) return ready;
    const result = this.sim!.stopPour(id);
    if (result.ok) {
      this.invalidatePausedFrame();
      this.publish({ pour: this.sim!.pourState() });
    }
    return result;
  }
  paintDye(request: DyeRequest): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    const result = this.sim ? this.sim.paintDye(request) : refusal('busy', 'Simulation not ready');
    if (result.ok) this.invalidatePausedFrame();
    return result;
  }
  /** Solver-owned CMY + salt volume for the renderer; origin and dx use SI metres. */
  dyeView() {
    return this.sim?.dyeView() ?? null;
  }
  materialView() {
    return this.sim?.materialView() ?? null;
  }
  overflowedLitres() {
    return this.sim?.overflowedLitres() ?? {};
  }
  /** P7: bubbles popping at the surface (from the diffuse particles, so simulated-time paced); one batch per frame at most. */
  onEvents(listener: (events: readonly LiquidEvent[]) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }
  private pollingPops = false;
  private async pollPops(): Promise<void> {
    const renderer = this.renderer,
      sim = this.sim;
    if (!renderer || !sim || this.pollingPops || !this.eventListeners.size) return;
    this.pollingPops = true;
    const epoch = this.timeEpoch;
    try {
      const pops = await renderer.readPops();
      if (this.disposed || epoch !== this.timeEpoch || !pops.length) return;
      const tick = sim.completedTicks,
        events: LiquidEvent[] = pops.map((pop) => ({
          kind: 'bubble',
          tick,
          radiusMetres: pop.radiusMetres,
          positionMetres: pop.positionMetres,
        }));
      for (const listener of this.eventListeners) listener(events);
    } catch {
      /* device lost: reported by the device listener */
    } finally {
      this.pollingPops = false;
    }
  }
  evaluate(objective: ObjectiveSpec): Result<ObjectiveReading> {
    const ready = this.ready();
    if (!ready.ok) return ready;
    const checked = this.sim!.checkObjective(objective);
    if (!checked.ok) return checked;
    const key = JSON.stringify(checked.value),
      cached = this.objectiveResult;
    if (this.objectiveFlight) return refusal('busy', 'Objective GPU read-back in flight');
    if (cached?.key === key && this.objectiveFrame - cached.frame <= 1) return success(cached.reading);
    const epoch = this.timeEpoch,
      frame = this.objectiveFrame;
    this.objectiveFlight = true;
    void this.sim!.readObjective(checked.value)
      .then((result) => {
        // A reading carries its own tick: late (a heavy scene's read-back spans several frames) it is still true of that
        // instant, so listeners get it; only a rewind (new epoch) voids it. The cache stays fresh by its request frame.
        if (this.disposed || epoch !== this.timeEpoch || !result.ok) return;
        this.objectiveResult = { key, frame, reading: result.value };
        for (const listener of this.objectiveListeners.get(key)?.listeners ?? []) listener(result.value);
      })
      .finally(() => {
        this.objectiveFlight = false;
      });
    return refusal('busy', 'Objective GPU read-back requested');
  }
  subscribeObjective(objective: ObjectiveSpec, listener: (reading: ObjectiveReading) => void): () => void {
    if (
      this.disposed ||
      !checkObjective(objective).ok ||
      (this.sim && !this.sim.checkObjective(objective).ok)
    )
      return () => {};
    const key = JSON.stringify(objective);
    let group = this.objectiveListeners.get(key);
    if (!group) {
      group = { objective: structuredClone(objective), listeners: new Set() };
      this.objectiveListeners.set(key, group);
    }
    group.listeners.add(listener);
    const result = this.evaluate(group.objective);
    if (result.ok) listener(result.value);
    return () => {
      group.listeners.delete(listener);
      if (!group.listeners.size) this.objectiveListeners.delete(key);
    };
  }
  private pollObjectives(): void {
    if (!this.objectiveListeners.size || this.objectiveFlight) return;
    const groups = [...this.objectiveListeners.values()],
      group = groups[this.objectiveCursor++ % groups.length];
    // Cached values were already published by the transfer callback; only new transfers notify.
    this.evaluate(group.objective);
  }
  acquireGrid(_view: GridField): Result<GridView> {
    return refusal('unsupported', 'GPU grid views arrive with the implementation of M23');
  }
  /** Development `?gpuProfile=1` only: the solver dispatches of the last profiled frame(s); empty otherwise (M23). */
  passTimings(): readonly PassTiming[] {
    return this.gpuProfile ? [...this.gpuProfile.rows] : [];
  }
  /** Development `?gpuProfile=1` only: solver GPU time summed by dispatch label since the last call. Timed substeps are
   * the count of `g2p` (once per substep); dispatches encoded while the profiler's query set is full are not timed. */
  takeGpuProfile(): {
    substepsPerQuantum: number;
    kernels: { label: string; ms: number; count: number }[];
  } | null {
    const profile = this.gpuProfile;
    if (!profile || !this.sim) return null;
    const result = {
      substepsPerQuantum: this.sim.tier.substepsPerQuantum,
      kernels: [...profile.totals].map(([label, value]) => ({ label, ...value })),
    };
    profile.totals = new Map();
    return result;
  }
  /** Expert mode: the time of each pass, which are then sent one by one; the smooth view of heavy water waits meanwhile. */
  measurePasses(on: boolean): Result<void> {
    const { sim, renderer } = this;
    if (!sim || !renderer) return refusal('stale', 'The solver is not ready');
    if (on === (this.gpuProfile !== null)) return success(undefined);
    if (on) {
      const started = sim.enableProfiling();
      if (!started.ok) return started;
      this.gpuProfile = { reading: false, rows: [], totals: new Map() };
      renderer.timings = sim.timing;
      this.wasSmooth = this.smoothAllowed;
      this.smoothAllowed = false;
      return started;
    }
    sim.disableProfiling();
    renderer.timings = undefined;
    this.gpuProfile = null;
    this.smoothAllowed = this.wasSmooth;
    return success(undefined);
  }
  private wasSmooth = false;
  gpuCosts(): GpuCosts {
    if (!this.device?.features.has('timestamp-query')) return { state: 'unsupported' };
    if (!this.gpuProfile) return { state: 'off' };
    const { totals } = this.gpuProfile,
      pictures = totals.get(PICTURE_PASS)?.count ?? 0;
    if (!pictures) return { state: 'waiting' };
    return {
      state: 'measured',
      pictures,
      passes: [...totals].map(([name, { ms }]) => ({ name, ms: ms / pictures })),
    };
  }
  pictureTimes(): readonly PictureTime[] {
    return this.pictures;
  }
  waterCount(): WaterCount | null {
    this.countWanted = performance.now();
    return this.counted;
  }
  /** When the count was last asked for: it is made only while someone looks at it. */
  private countWanted = -Infinity;
  private counted: WaterCount | null = null;
  private pictures: { intervalMs: number; cpuMs: number; gpuMs: number | null }[] = [];
  private cardFreeAt = 0;
  private readGpuProfile(): void {
    const profile = this.gpuProfile!,
      sim = this.sim;
    if (profile.reading || !sim) return;
    profile.reading = true;
    void sim
      .readProfile()
      .then((rows) => {
        if (!rows.length) return;
        profile.rows = rows.map((row) => ({ name: row.label, ms: row.ms }));
        for (const row of rows) {
          const label = row.label.startsWith('mg.')
            ? row.label.replace(/\.\d+(\.\d)?(\.unit)?$/, '')
            : row.label;
          const entry = profile.totals.get(label) ?? { ms: 0, count: 0 };
          entry.ms += row.ms;
          entry.count++;
          profile.totals.set(label, entry);
        }
      })
      .catch(() => {}) // the measure was stopped, or the device lost: reported by its listener
      .finally(() => {
        profile.reading = false;
      });
  }
  setRotation(radiansPerSecond: number): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    const result = this.sim
      ? this.sim.setRotation(radiansPerSecond)
      : refusal('busy', 'Simulation not ready');
    if (result.ok) this.invalidatePausedFrame();
    return result;
  }
  tankMotion() {
    return this.sim?.tankMotion(this.shownTicks) ?? { offsetMetres: [0, 0, 0] as Vec3, angleRadians: 0 };
  }

  /** Gesture for a pointer starting at this CSS pixel: an object is grabbed, the tank is stirred, elsewhere turns the view. */
  gestureAt(css: readonly [number, number], button = 0, shiftKey = false): Gesture {
    const { origin, direction } = this.ray(css),
      tank = this.options.scene.tank.bounds;
    let near = -Infinity,
      far = Infinity;
    for (let axis = 0; axis < 3; axis++) {
      if (Math.abs(direction[axis]) < 1e-12) {
        if (origin[axis] < tank.min[axis] || origin[axis] > tank.max[axis]) far = -1;
        continue;
      }
      const a = (tank.min[axis] - origin[axis]) / direction[axis],
        b = (tank.max[axis] - origin[axis]) / direction[axis];
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
    }
    // Under the water (P6) every point is "over the tank": a drag turns the view, as there is no outside to grab.
    return gestureFor({
      button,
      shiftKey,
      overBody: this.bodyAt(css) !== null,
      overTank: !this.camera.underwater && far >= Math.max(near, 0),
    });
  }

  /**
   * Canvas CSS positions of each body's centre and of the top and bottom of its bounding sphere, from the latest body
   * read-back (every BODY_POLL_MS). Presentation only: the interface anchors its callout and keyboard targets on them.
   */
  bodyScreenAnchors(): readonly BodyScreenAnchor[] {
    const rect = this.options.canvas.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return [];
    const { viewProj, eye } = this.tankCamera(),
      invViewProj = invert(viewProj);
    // Submerged objects are drawn bent by the water: anchor where they appear (resting water box, gravity downward only).
    const tank = this.options.scene.tank.bounds,
      level = this.options.scene.initialFluidRegions?.[0]?.bounds.max[1];
    const box =
      level !== undefined && this.renderGravity[1] < 0
        ? { min: tank.min, max: [tank.max[0], level, tank.max[2]] as V3, ior: WATER_IOR }
        : null;
    const at = (p: V3) => apparentCss(p, eye, viewProj, invViewProj, rect.width, rect.height, box),
      out: BodyScreenAnchor[] = [];
    for (const body of this.bodyStates) {
      const c = body.centerMetres,
        r = body.radiusMetres;
      const centre = at(c),
        top = at([c[0], c[1] + r, c[2]]),
        bottom = at([c[0], c[1] - r, c[2]]);
      if (centre && top && bottom) out.push({ id: bodyId(body.slot), centre, top, bottom });
    }
    return out;
  }

  forceVectors(): readonly ForceArrow[] {
    const rect = this.options.canvas.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return [];
    const { viewProj, eye } = this.tankCamera(),
      invViewProj = invert(viewProj);
    const tank = this.options.scene.tank.bounds,
      level = this.options.scene.initialFluidRegions?.[0]?.bounds.max[1] ?? (tank.min[1] + tank.max[1]) * 0.5;
    const box =
      this.renderGravity[1] < 0
        ? { min: tank.min, max: [tank.max[0], level, tank.max[2]] as V3, ior: WATER_IOR }
        : null;
    const at = (p: V3) => apparentCss(p, eye, viewProj, invViewProj, rect.width, rect.height, box);
    const g = this.renderGravity;
    const gMag = Math.hypot(g[0], g[1], g[2]);
    const out: ForceArrow[] = [];
    if (gMag > 0.05) {
      const gAnchor: V3 = [
        tank.min[0] + (tank.max[0] - tank.min[0]) * 0.86,
        tank.min[1] + (tank.max[1] - tank.min[1]) * 0.82,
        (tank.min[2] + tank.max[2]) * 0.5,
      ];
      const len = Math.min(0.065, Math.max(0.025, (gMag / 9.81) * 0.045));
      const gEnd: V3 = [
        gAnchor[0] + (g[0] / gMag) * len,
        gAnchor[1] + (g[1] / gMag) * len,
        gAnchor[2] + (g[2] / gMag) * len,
      ];
      const from = at(gAnchor),
        to = at(gEnd);
      if (from && to)
        out.push({ id: 'gravity', kind: 'gravity', from, to, label: `g ${gMag.toFixed(1)} m/s²` });
    }
    for (const body of this.bodyStates) {
      const c = body.centerMetres,
        r = body.radiusMetres;
      const from = at(c);
      if (!from) continue;
      if (gMag > 0.05) {
        const gUnit: V3 = [g[0] / gMag, g[1] / gMag, g[2] / gMag];
        const sub = Math.max(0, Math.min(1, (level - (c[1] - r)) / Math.max(2 * r, 1e-4)));
        const { weightLen, buoyancyLen } = computeBodyForceLengths(r, body.densityKgPerM3, sub, gMag);
        const wTo = at([
          c[0] + gUnit[0] * weightLen,
          c[1] + gUnit[1] * weightLen,
          c[2] + gUnit[2] * weightLen,
        ]);
        if (wTo) out.push({ id: `w-${body.slot}`, kind: 'weight', from, to: wTo, label: 'P' });
        if (buoyancyLen > 0) {
          const bTo = at([
            c[0] - gUnit[0] * buoyancyLen,
            c[1] - gUnit[1] * buoyancyLen,
            c[2] - gUnit[2] * buoyancyLen,
          ]);
          if (bTo) out.push({ id: `b-${body.slot}`, kind: 'buoyancy', from, to: bTo, label: 'Π' });
        }
      }
      const v = body.velocityMPerSecond;
      const speed = Math.hypot(v[0], v[1], v[2]);
      if (speed > 0.05) {
        const vLen = Math.min(0.11, speed * 0.09);
        const vTo = at([
          c[0] + (v[0] / speed) * vLen,
          c[1] + (v[1] / speed) * vLen,
          c[2] + (v[2] / speed) * vLen,
        ]);
        if (vTo)
          out.push({
            id: `v-${body.slot}`,
            kind: 'velocity',
            from,
            to: vTo,
            label: `${speed.toFixed(2)} m/s`,
          });
      }
    }
    return out;
  }

  /** Body under a canvas CSS pixel (nearest along the camera ray), from the latest body read-back. */
  bodyAt(css: readonly [number, number]): string | null {
    const { origin, direction } = this.ray(css);
    let best: { slot: number; t: number } | null = null;
    for (const body of this.bodyStates) {
      const oc = body.centerMetres.map((c, i) => origin[i] - c),
        b = oc.reduce((sum, v, i) => sum + v * direction[i], 0);
      const disc = b * b - (oc.reduce((sum, v) => sum + v * v, 0) - body.radiusMetres ** 2);
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t > 0 && (!best || t < best.t)) best = { slot: body.slot, t };
    }
    return best ? bodyId(best.slot) : null;
  }

  command(command: SimCommand): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok || !this.sim) return state;
    if (command.kind === 'impulse')
      return this.sim.impulse(command.centerMetres, command.radiusMetres, command.deltaVelocityMPerSecond);
    if (command.kind === 'grab') {
      const slot = slotOf(command.bodyId);
      if (!this.bodyStates.some((body) => body.slot === slot))
        return refusal('invalid-input', 'Unknown body');
      void this.trackGesturePromise(this.sim.updateBody(slot, { grabMetres: command.targetMetres }));
      return success(undefined);
    }
    return refusal('unsupported', `${command.kind} is not supported by the APIC runtime yet`);
  }
  addBody(request: AddBodyRequest): Result<string> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    if (!this.sim) return refusal('busy', 'Simulation not ready');
    const checked = checkBodyRequest(request);
    if (!checked.ok) return checked;
    if (request.shape !== 'sphere')
      return refusal('unsupported', 'Only spheres are coupled to the water for now');
    if (this.bodyStates.length >= LIQUID_LIMITS.maxBodies)
      return refusal('budget', `At most ${LIQUID_LIMITS.maxBodies} bodies`);
    const tank = this.options.scene.tank.bounds;
    const center = request.positionMetres ?? [
      (tank.min[0] + tank.max[0]) / 2,
      tank.max[1] - request.sizeMetres * 1.5,
      (tank.min[2] + tank.max[2]) / 2,
    ];
    const added = this.sim.addBody({
      centerMetres: center,
      radiusMetres: request.sizeMetres,
      densityKgPerM3: request.densityKgPerM3,
      colourLinear: request.colourLinear ?? [0.62, 0.42, 0.2],
      visual: request.drawnAs
        ? Math.max(0, BODY_KINDS.indexOf(request.drawnAs))
        : visualForMaterial(request.materialId),
      ...(request.materialId ? { materialId: request.materialId } : {}),
      ...(request.label ? { label: request.label } : {}),
    });
    if (!added.ok) return added;
    this.markRelease();
    this.invalidatePausedFrame();
    void this.pollBodies(performance.now());
    return success(bodyId(added.value));
  }
  private known(id: string): Result<number> {
    const state = this.ready();
    if (!state.ok) return state;
    if (!this.sim) return refusal('busy', 'Simulation not ready');
    const slot = slotOf(id);
    return this.bodyStates.some((body) => body.slot === slot)
      ? success(slot)
      : refusal('invalid-input', 'Unknown body');
  }
  setBody(id: string, patch: BodyPatch): Result<void> {
    this.takeOver();
    const slot = this.known(id);
    if (!slot.ok) return slot;
    // A catalogue material brings its density, colour and look; an explicit density wins over the material's.
    const solid = patch.materialId === undefined ? null : solidById(patch.materialId);
    if (patch.materialId !== undefined && !solid) return refusal('invalid-input', 'Unknown material');
    const requested = patch.densityKgPerM3 ?? solid?.densityKgPerM3.value;
    if (requested === undefined) return success(undefined);
    const density = checkDensity(requested);
    if (!density.ok) return density;
    const material = solid ? { id: solid.id, colourLinear: srgbToLinear(solid.colorSrgb) } : undefined;
    this.invalidatePausedFrame();
    void this.trackGesturePromise(
      this.sim!.updateBody(slot.value, { densityKgPerM3: density.value, material }),
    ).then(() => this.pollBodies(performance.now()));
    return success(undefined);
  }
  removeBody(id: string): Result<void> {
    this.takeOver();
    const slot = this.known(id);
    if (!slot.ok) return slot;
    this.invalidatePausedFrame();
    void this.trackGesturePromise(this.sim!.updateBody(slot.value, { remove: true })).then(() =>
      this.pollBodies(performance.now()),
    );
    return success(undefined);
  }
  liftBody(id: string): Result<void> {
    this.takeOver();
    const slot = this.known(id);
    if (!slot.ok) return slot;
    this.invalidatePausedFrame();
    void this.trackGesturePromise(this.sim!.updateBody(slot.value, { lift: true }));
    return success(undefined);
  }

  /** E1b « Lâcher le galet »: a held body falls from where it is, as at the end of a carry; recorded, so a rewind
   * replays it. */
  releaseBody(id: string): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok || !this.sim) return state;
    if (this.activeGesture) return refusal('busy', 'Finish the active gesture first');
    const before = this.sim.cursor?.() ?? null;
    this.openGesture('move', 'api');
    const released = this.sim.releaseGrab(slotOf(id));
    this.closeGesture('api');
    if (!released.ok) return released;
    this.releaseCursor = before;
    this.markRelease();
    this.invalidatePausedFrame();
    this.publishHeld();
    return released;
  }
  private markRelease(): void {
    this.momentLog.add('release', this.simSeconds());
  }
  /** The held flags of the published bodies, from the command state: a button follows a release or a retake at once,
   * without waiting for the next read-back. */
  private publishHeld(): void {
    const sim = this.sim;
    if (!sim) return;
    const bodies = this.current.bodies.map((body) => ({ ...body, held: sim.isHeld(slotOf(body.id)) }));
    if (bodies.some((body, i) => body.held !== this.current.bodies[i].held)) this.publish({ bodies });
  }
  /**
   * E1b: back to just before the latest release of a held body, the body in hand again and the water as it was; what
   * followed is dropped (a new branch). Refused once that instant has left the rewind window (10 s).
   */
  retakeBody(): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok || !this.sim) return state;
    const sim = this.sim,
      cursor = this.releaseCursor;
    if (!cursor || typeof sim.restoreCursor !== 'function' || !sim.canRestoreCursor(cursor))
      return refusal('invalid-input', 'No release within the rewind window');
    if (this.activeGesture) return refusal('busy', 'Finish the active gesture first');
    const restored = sim.restoreCursor(cursor, { keepBound: true });
    if (!restored.ok) return restored;
    sim.commitUndoBound(); // the release and what followed are cut now, not replayed when time runs again
    this.releaseCursor = null;
    this.afterTimeTravel();
    this.publishHeld();
    return success(undefined);
  }

  makeWave(strength: number): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok || !this.sim) return state;
    if (!Number.isFinite(strength) || strength < 0 || strength > 1)
      return refusal('invalid-input', 'Wave strength must be within 0–1');
    const tank = this.options.scene.tank.bounds,
      level = this.options.scene.initialFluidRegions?.[0]?.bounds.max[1] ?? 0.15;
    const depth = Math.max(0.04, level - tank.min[1]);
    for (const z of [-0.6, 0, 0.6].map(
      (f) => (tank.min[2] + tank.max[2]) / 2 + (f * (tank.max[2] - tank.min[2])) / 2,
    )) {
      const result = this.sim.impulse(
        [tank.min[0] + 0.04, tank.min[1] + depth * 0.6, z],
        Math.max(0.08, depth * 0.6),
        [1.2 * strength, 0, 0],
      );
      if (!result.ok) return result;
    }
    this.invalidatePausedFrame();
    return success(undefined);
  }
  setGravity(gravity: Vec3): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok || !this.sim) return state;
    const result = this.sim.setGravity(gravity);
    if (result.ok) {
      this.renderGravity = [...gravity];
      this.invalidatePausedFrame();
    }
    return result;
  }

  time(): TimeControl {
    return {
      ...this.timeControl,
      quantumSeconds: this.sim?.quantumSeconds ?? QUANTUM_SECONDS,
      rewindAvailableSeconds: this.sim?.rewindInfo().availableSeconds ?? 0,
    };
  }
  setTime(patch: { readonly paused?: boolean; readonly rate?: PlaybackRate }): Result<void> {
    const state = this.ready();
    if (!state.ok) return state;
    if (patch.rate !== undefined && !isPlaybackRate(patch.rate))
      return refusal('invalid-input', 'Unsupported playback rate');
    if (patch.paused === false && this.sim?.hasUndoBound?.()) this.sim.commitUndoBound();
    this.timeControl = {
      ...this.timeControl,
      ...(patch.paused === undefined ? {} : { paused: patch.paused }),
      ...(patch.rate === undefined ? {} : { rate: patch.rate }),
    };
    this.debt = 0;
    this.invalidatePausedFrame();
    this.publish(this.pace ? { pace: this.pace.reset() } : {});
    return success(undefined);
  }
  step(): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    if (!this.timeControl.paused) return refusal('busy', 'Pause before stepping');
    if (this.sim?.hasUndoBound?.()) this.sim.commitUndoBound();
    this.pendingSteps++;
    this.invalidatePausedFrame();
    return success(undefined);
  }
  /**
   * R15, benches only (realism-bench --exact): renders one frame now, advancing `quanta` quanta, and hands the frames
   * over to the bench for good (the animation loop stops drawing). Every frame is then one the bench asked for, so the
   * TAA jitter, the post grain and the splash draws repeat from one run to the next, whatever the machine's pace.
   * Keeps the scene's opening, which a user's step cancels: its actions land at the same ticks as in a live run.
   */
  benchFrame(quanta: number): boolean {
    if (!this.sim || !this.renderer || !this.timeControl.paused || this.current.phase !== 'ready')
      return false;
    if (!this.benchDriven) {
      // Whatever the page drew while it settled (a number of frames that depends on its pace) leaves no trace, and the
      // framing no longer follows the layout: the camera is the bench's.
      this.renderer.resetTemporal();
      this.renderer.restartFrameCount();
      this.shownTime.restart();
      this.gliding = false;
      this.cameraMoved = true;
    }
    this.benchDriven = true;
    this.renderFrame(Math.max(0, Math.floor(quanta)));
    if (quanta > 0)
      this.publish({
        tick: this.sim.completedTicks,
        simSeconds: this.sim.completedTicks * this.sim.quantumSeconds,
      });
    return true;
  }
  private trackGesturePromise<T>(promise: Promise<T>): Promise<T> {
    if (this.activeGesture) this.activeGesture.pending.push(promise);
    return promise;
  }
  private pruneGestures(): void {
    const sim = this.sim;
    if (
      !sim ||
      !this.current.capabilities.includes('rewind') ||
      typeof sim.canRestoreCursor !== 'function' ||
      !sim.cursor?.()
    ) {
      this.undoStack.length = 0;
      this.redoStack.length = 0;
      return;
    }
    this.undoStack = this.undoStack.filter((entry) => sim.canRestoreCursor(entry.before));
    this.redoStack = this.redoStack.filter((entry) => sim.canRestoreCursor(entry.redoTo));
  }
  private gestureAvailability(): GestureAvailability {
    this.pruneGestures();
    const sim = this.sim;
    if (
      !sim ||
      !this.current.capabilities.includes('rewind') ||
      typeof sim.cursor !== 'function' ||
      !sim.cursor()
    )
      return { undo: null, redo: null };
    const dt = sim.quantumSeconds;
    const u = this.undoStack.at(-1);
    const r = this.redoStack.at(-1);
    return {
      undo: u ? { kind: u.kind, seconds: u.before.tick * dt } : null,
      redo: r ? { kind: r.kind, seconds: r.redoTo.tick * dt } : null,
    };
  }
  private onSimBranch(): void {
    this.momentLog.branch(this.simSeconds());
    const hadRedo = this.redoStack.length > 0;
    this.redoStack.length = 0;
    const head = this.sim?.headCursor?.();
    if (head) this.undoStack = this.undoStack.filter((entry) => compareCursors(entry.after, head) <= 0);
    if (hadRedo && !this.disposed) this.publish({});
  }
  private onSimPrune(): void {
    const beforeU = this.undoStack.length,
      beforeR = this.redoStack.length;
    this.pruneGestures();
    if ((this.undoStack.length !== beforeU || this.redoStack.length !== beforeR) && !this.disposed)
      this.publish({});
  }
  private openGesture(kind: GestureKind, owner: 'api' | 'pointer'): Result<void> {
    const state = this.ready();
    if (!state.ok) return state;
    if (!isGestureKind(kind)) return refusal('invalid-input', 'Unknown gesture kind');
    if (this.activeGesture) {
      if (owner === 'pointer') return success(undefined);
      return refusal('busy', 'A gesture is already open');
    }
    const before =
      this.current.capabilities.includes('rewind') && typeof this.sim?.cursor === 'function'
        ? this.sim.cursor()
        : null;
    this.activeGesture = { kind, before, epoch: this.timeEpoch, owner, pending: [] };
    return success(undefined);
  }
  private closeGesture(owner: 'api' | 'pointer'): Result<void> {
    const state = this.ready();
    if (!state.ok) return state;
    if (!this.activeGesture || this.activeGesture.owner !== owner)
      return refusal('invalid-input', 'No active gesture');
    const closed = this.activeGesture;
    this.activeGesture = null;
    const finalize = () => {
      if (
        this.disposed ||
        closed.epoch !== this.timeEpoch ||
        !closed.before ||
        !this.sim ||
        typeof this.sim.cursor !== 'function'
      )
        return;
      const after = this.sim.cursor();
      if (!after || after.nextSequence <= closed.before.nextSequence) return;
      if (!this.sim.canRestoreCursor(closed.before)) return;
      this.undoStack.push({ kind: closed.kind, before: closed.before, after });
      this.publish({});
    };
    if (!closed.pending.length) finalize();
    else void Promise.allSettled(closed.pending).then(finalize);
    return success(undefined);
  }
  beginGesture(kind: GestureKind): Result<void> {
    return this.openGesture(kind, 'api');
  }
  endGesture(): Result<void> {
    return this.closeGesture('api');
  }
  undoGesture(): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    if (
      !this.current.capabilities.includes('rewind') ||
      !this.sim ||
      typeof this.sim.restoreCursor !== 'function'
    )
      return refusal('unsupported', 'Rewind is not supported by this runtime');
    if (this.activeGesture) return refusal('busy', 'Finish the active gesture before undoing');
    this.pruneGestures();
    const entry = this.undoStack.at(-1);
    if (!entry) return refusal('invalid-input', 'Nothing to undo');
    const from = this.sim.cursor();
    if (!from) return refusal('unsupported', 'Rewind storage is unavailable');
    const restored = this.sim.restoreCursor(entry.before, { keepBound: true });
    if (!restored.ok) return restored;
    this.undoStack.pop();
    this.redoStack.push({ kind: entry.kind, before: entry.before, redoTo: from });
    this.timeControl = { ...this.timeControl, paused: true };
    this.afterTimeTravel();
    return success(undefined);
  }
  redoGesture(): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    if (
      !this.current.capabilities.includes('rewind') ||
      !this.sim ||
      typeof this.sim.restoreCursor !== 'function'
    )
      return refusal('unsupported', 'Rewind is not supported by this runtime');
    if (this.activeGesture) return refusal('busy', 'Finish the active gesture before redoing');
    this.pruneGestures();
    const entry = this.redoStack.at(-1);
    if (!entry) return refusal('invalid-input', 'Nothing to redo');
    const restored = this.sim.restoreCursor(entry.redoTo, { keepBound: true });
    if (!restored.ok) return restored;
    this.redoStack.pop();
    this.undoStack.push({ kind: entry.kind, before: entry.before, after: entry.redoTo });
    this.timeControl = { ...this.timeControl, paused: true };
    this.afterTimeTravel();
    return success(undefined);
  }
  private afterTimeTravel(): void {
    this.timeEpoch++;
    this.probeReadKey = '';
    this.pushFrom(null);
    this.invalidatePausedFrame();
    this.objectiveResult = null;
    this.bodyStates = [];
    this.drag = null;
    this.recorder = null;
    this.impacts.reset();
    this.overflows.reset();
    this.outside.reset();
    this.lastSpillSound = null;
    this.lastRainSeconds = this.simSeconds();
    this.calmLevel = this.sim!.calmAmount; // else a splash redone over calm water is drawn flat until it plays again
    if (this.renderer) this.renderer.lensAge = -1;
    this.renderer?.resetTemporal(); // TAA history and spray are not physical state: they restart from the restored frame
    this.debt = 0;
    this.heldQuanta = 0; // the batch in pieces belongs to the time left behind
    this.shownTime.restart();
    this.pendingSteps = 0;
    this.last = performance.now();
    this.surfaceSnapshot = null;
    this.surfaceSnapshotTick = null;
    if (this.probe) {
      this.probe.smoothedPa = null;
      this.probe.lastAt = 0;
    }
    this.pace?.reset();
    this.renderGravity = this.sim!.gravity();
    this.fields = this.sim!.gravityFields();
    // An object added after the instant gone back to leaves the list at once; the read-back brings the others up to date.
    const kept = this.current.bodies.filter((body) => this.sim!.hasBody(slotOf(body.id)));
    this.publish({
      ...(this.pace ? { pace: this.pace.status() } : {}),
      ...(kept.length < this.current.bodies.length ? { bodies: kept } : {}),
      tick: this.sim!.completedTicks,
      simSeconds: this.sim!.completedTicks * this.sim!.quantumSeconds,
      pour: this.sim!.pourState(),
      probe: null,
    });
    void this.pollBodies(performance.now());
  }
  rewind(seconds: number): Result<void> {
    this.takeOver();
    const ready = this.ready();
    if (!ready.ok) return ready;
    this.activeGesture = null;
    const result = this.sim!.rewind(seconds);
    if (!result.ok) return result;
    this.redoStack.length = 0;
    const current = this.sim!.cursor?.();
    if (current) this.undoStack = this.undoStack.filter((entry) => compareCursors(entry.after, current) <= 0);
    this.afterTimeTravel();
    return result;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.activeGesture = null;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    cancelAnimationFrame(this.frameHandle);
    this.listeners.clear();
    this.progressListeners.clear();
    this.eventListeners.clear();
    this.immersionListeners.clear();
    this.objectiveListeners.clear();
    this.objectiveResult = null;
    this.cleanupAccent?.();
    this.surfaceReadback?.destroy();
    this.push.staging?.destroy();
    this.surfaceSnapshot = null;
    this.surfaceSnapshotTick = null;
    if (this.probe) {
      this.probeRevision++;
      if (!this.probe.busy) this.probe.staging.destroy();
      this.probe = null;
    }
    this.cleanupVisibility?.();
    if (import.meta.env.DEV) DEVELOPMENT_THROTTLES.get(this)?.dispose();
    this.sim?.dispose();
    this.renderer?.dispose();
    this.context?.unconfigure();
    this.device?.destroy();
  }
}

/**
 * Visual lengths (in world metres) of a sphere's weight P and Archimedes buoyancy Π arrows.
 * Both use the exact same density/volume scale so cork vs stone differ clearly and floating bodies show |Π| ≈ |P|.
 */
export function computeBodyForceLengths(
  radiusMetres: number,
  densityKgPerM3: number,
  submergedFraction: number,
  gMag: number,
): { readonly weightLen: number; readonly buoyancyLen: number } {
  if (!(gMag > 0.05) || !(radiusMetres > 0)) return { weightLen: 0, buoyancyLen: 0 };
  const baseLen = Math.min(0.06, Math.max(0.025, radiusMetres * 1.35)) * (gMag / 9.81);
  const weightFactor = Math.min(2.2, Math.max(0.22, densityKgPerM3 / 1000));
  const weightLen = Math.min(0.11, Math.max(0.014, baseLen * weightFactor));
  const sub = Math.max(0, Math.min(1, submergedFraction));
  if (sub <= 0.06) return { weightLen, buoyancyLen: 0 };
  const buoyancyFactor = Math.min(2.2, (sub * 998.2) / 1000);
  const buoyancyLen = Math.min(0.11, Math.max(0.012, baseLen * buoyancyFactor));
  return { weightLen, buoyancyLen };
}

/** Sun direction from azimuth (degrees clockwise from the far wall, -z) and elevation; blackbody tint of the colour temperature. */
export function sunDirection(azimuthDeg: number, elevationDeg: number): V3 {
  const az = (azimuthDeg * Math.PI) / 180,
    el = (elevationDeg * Math.PI) / 180;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
}
/** Linear RGB of a blackbody, 1 at 5600 K: Tanner Helland's fit in hundreds of kelvins, good enough for a tint (2000–10000 K). */
export function blackbodyLinear(kelvin: number): V3 {
  const srgb = (k: number): V3 => {
    const t = Math.min(100, Math.max(20, k / 100));
    return [
      t <= 66 ? 1 : 1.2929 * (t - 60) ** -0.1332,
      t <= 66 ? 0.39008 * Math.log(t) - 0.63184 : 1.1299 * (t - 60) ** -0.0755,
      t >= 66 ? 1 : 0.54321 * Math.log(t - 10) - 1.19625,
    ];
  };
  const white = srgb(5600);
  return srgb(kelvin).map((v, i) => (Math.max(0, v) / white[i]) ** 2.2) as unknown as V3;
}
const LAMP_KELVIN = 4500;
/** 532 nm, brought back into the colours a screen has. */
const LASER_GREEN: V3 = [0.02, 1, 0.1];
/** By eye: a beam that lights the water round it, and as much more for a fan as shows it spread over its width. */
const LASER_POWER = 0.16,
  LASER_FAN_POWER = 0.25;
function applyLight(renderer: WaterRenderer, light: LightSpec): void {
  const { sun } = light;
  const dark = renderer.glow !== null; // K1: the glow is only seen in a dark room
  const night = dark || light.ambiance === 'night';
  renderer.sun = sunDirection(sun.azimuthDeg, sun.elevationDeg);
  renderer.sunLight =
    sun.intensity > 0 && !dark
      ? (blackbodyLinear(sun.colorTemperatureK).map((v) => v * sun.intensity) as unknown as V3)
      : null;
  renderer.roomMood = {
    nightAmount: night ? 1 : 0,
    roomLamp: night && light.roomLamp !== false ? 1 : 0,
    windowGlow: 1,
  };
  const { spot } = light;
  // Intensity 1: the sun's at the lamp's target.
  renderer.lamp = spot && {
    positionMetres: spot.positionMetres,
    targetMetres: spot.targetMetres,
    coneDeg: spot.coneDeg,
    irradiance: blackbodyLinear(LAMP_KELVIN).map((v) => v * spot.intensity * 0.9 * Math.PI) as unknown as V3,
  };
  const { laser } = light;
  renderer.laser = laser
    ? {
        positionMetres: laser.positionMetres,
        targetMetres: laser.targetMetres,
        fanDeg: laser.fanDeg,
        power: LASER_GREEN.map(
          (v) => v * laser.intensity * LASER_POWER * (1 + laser.fanDeg * LASER_FAN_POWER),
        ) as unknown as V3,
      }
    : null;
  renderer.waterLights = (light.waterLights ?? []).map((item) => ({
    kind: item.kind,
    positionMetres: item.positionMetres,
    axisMetres: item.axisMetres ?? [1, 0, 0],
    sizeMetres: item.sizeMetres ?? (item.kind === 'neon' ? 0.11 : 0.015),
    radiusMetres: item.radiusMetres ?? 0.0095,
    colorLinear: item.colorLinear,
    intensity: item.intensity,
  }));
}

/** IEEE half to number (the probe reads one rgba16float texel). */
/** Share of each new pressure probe reading in the displayed value (display only). */
const PROBE_SMOOTHING = 1 / 3;
function halfToFloat(bits: number): number {
  const sign = bits & 0x8000 ? -1 : 1,
    exponent = (bits >> 10) & 0x1f,
    fraction = bits & 0x3ff;
  if (exponent === 0) return sign * 2 ** -14 * (fraction / 1024);
  if (exponent === 31) return fraction ? NaN : sign * Infinity;
  return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
}
