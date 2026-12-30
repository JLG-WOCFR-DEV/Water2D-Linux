import { refusal, success, type Result, type Vec2, type Vec3 } from '../contracts/common';
import type { SimCommand } from '../contracts/simulation';
import type { ToolPointerEvent } from '../contracts/tools';
import type { GravityField, SceneDoc4 } from '../scene-v2/types';
import {
  OrbitCamera,
  invert,
  multiply,
  projectToCss,
  transformPoint,
  type Mat4,
  type V3,
} from '../render/core/math';
import { apparentCss } from './apparentPosition';
import { MAX_JETS, WaterRenderer, tankToRoom, type WaterLook } from '../render/core/WaterRenderer';
import {
  HDR_WEB_HEADROOM,
  clampHdrHeadroom,
  configureCanvasOutput,
  parseHdrHeadroom,
  parseHdrPreference,
  type HdrOutputState,
  type HdrPreference,
} from '../render/core/hdrOutput';
import { fetchTapVertices, tapPlacement } from '../render/core/tap/Tap';
import {
  browserStorage,
  compileFraction,
  readPipelineCount,
  trackCompilation,
  writePipelineCount,
  type CompileTracker,
} from '../runtime/compileProgress';
import { frameBounds } from '../render/core/scene/geometry';
import { fitOrbit, type CssRect } from '../render/core/scene/framing';
import { planBatch, type OpeningAction } from '../play/openings';

/** A3: an orbit angle (radians). */
export interface ViewAngles {
  readonly yaw: number;
  readonly pitch: number;
}
/** A3: long channels in portrait, seen along a three-quarter diagonal from a little above. */
const PORTRAIT_CHANNEL: ViewAngles = { yaw: 0.85, pitch: 0.42 };
import { pointerDrops } from '../render/core/ripples';
import { POOL_FLOOR_SCENES } from '../render/core/scene/environment';
import {
  BODY_KINDS,
  DEFAULT_LIGHT,
  LIQUID_API_VERSION,
  LIQUID_LIMITS,
  checkBodyRequest,
  checkDensity,
  checkFields,
  checkLight,
  isPlaybackRate,
  type AddBodyRequest,
  type BodyInfo,
  type BodyPatch,
  type FieldSpec,
  type ShakeSpec,
  type WaveMakerSpec,
  type WaveMakerPulseSpec,
  type LightSpec,
  type PourRequest,
  type DyeRequest,
  type LiquidEvent,
  checkObjective,
  type ObjectiveSpec,
  type ObjectiveReading,
  type GridField,
  type GridView,
  type PassTiming,
  type LiquidRuntimeHandle,
  type LiquidStatus,
  type LiquidTool,
  type LoadProgress,
  type PlaybackRate,
  type TimeControl,
  type BodyKind,
} from './api';
import { ApicSim3d, QUANTUM_SECONDS, type BodyState } from './apic/ApicSim3d';
import { TIERS, fluidBoxes, type ApicTier } from './apic/layout';
import {
  chooseTier,
  isLiquidTier,
  raiseToMinimum,
  readTierEnvironment,
  readTierPreference,
  type LiquidTier,
} from './tier';
import { PaceGovernor } from './pace';
import { LiquidGpuError, requestLiquidAdapter, requestLiquidDevice, type LiquidFaultCode } from './gpu';
import { DEVELOPMENT_THROTTLES, GpuFrameThrottle } from './developmentThrottle';
import { loadBakedBodies, visualForMaterial } from '../render/core/bodies/visuals';
import { bodyLook, packBodyLooks, solidById, srgbToLinear } from './solidLooks';
/** Drawn shape id (render/core/bodies/visuals.ts) to the interface's object kind. */
import { gestureFor, type Gesture } from '../ui/workshopGestures';
import { heightSurfaceSupported } from '../render/core/surfaceMetrics';
import { PRODUCT_TANK } from './productTank';
import { DynamicRenderScale } from './dynamicScale';
import {
  pickSurfaceOrFloor,
  textureCopyLayout,
  unpackHeights,
  unpackRgba,
  type HeightSnapshot,
} from './capture';

// The capability list lives in a module without dependencies, so that the home page does not load the engine (P15).
import { APIC_RUNTIME_CAPABILITIES } from './apicCapabilities';
export { APIC_RUNTIME_CAPABILITIES };
const BODY_POLL_MS = 120;
const IDLE_POLL_MS = 500;
/** Water refractive index of the renderer (water/*.wgsl WATER_IOR), for anchoring on submerged objects. */
const WATER_IOR = 1.333;
/** The P7 tap's exit velocity, straight down after a one-centimetre fall (`jetDescriptor`, materials.ts): sqrt(2 g h). */
const TAP_FALL_M_PER_S = Math.sqrt(2 * 9.81 * 0.01);
const isTapFall = (v: readonly number[]) =>
  v[0] === 0 && v[2] === 0 && Math.abs(v[1] + TAP_FALL_M_PER_S) < 1e-12;
const bodyId = (slot: number) => `body-${slot}`;
const slotOf = (id: string) => (/^body-(\d+)$/.test(id) ? Number(id.slice(5)) : -1);
/** Display may fall behind: at most this many quanta per frame, the rest of the debt is dropped (slow motion, same physics). */
const MAX_QUANTA_PER_FRAME = 4;
const LOW_MAX_QUANTA_PER_FRAME = 2;
/** Frame interval above which catch-up is capped to 2 quanta to avoid a GPU load spiral on smaller hardware. */
const SLOW_FRAME_SECONDS = 1 / 40;

export function maxQuantaPerFrame(tier: LiquidTier, elapsedSeconds: number, overloaded = false): number {
  if (tier === 'low' || overloaded || elapsedSeconds > SLOW_FRAME_SECONDS) return LOW_MAX_QUANTA_PER_FRAME;
  return MAX_QUANTA_PER_FRAME;
}

function bodiesEqual(a: readonly BodyInfo[], b: readonly BodyInfo[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i],
      y = b[i];
    if (
      x.id !== y.id ||
      x.shape !== y.shape ||
      x.sizeMetres !== y.sizeMetres ||
      x.massKg !== y.massKg ||
      x.densityKgPerM3 !== y.densityKgPerM3 ||
      x.held !== y.held ||
      x.kind !== y.kind ||
      x.materialId !== y.materialId
    ) {
      return false;
    }
  }
  return true;
}

function overflowEqual(
  a: Readonly<Record<string, number>> | undefined,
  b: Readonly<Record<string, number>> | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) if (a[key] !== b[key]) return false;
  return true;
}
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
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return 1 / Math.min(Math.max(dpr, 1), 2);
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
  private frameHandle = 0;
  private last = 0;
  private debt = 0;
  private pendingSteps = 0;
  private drag: {
    tool: LiquidTool;
    x: number;
    y: number;
    point: V3 | null;
    grabbed?: { slot: number; depth: number };
  } | null = null;
  private bodyStates: BodyState[] = [];
  /** Materials of the object slots the renderer's looks were last packed for (M1). */
  private lookKey = '';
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
  private baseRenderScale = 1;
  /** F1b: null when `?renderScale=` or `?dynamicScale=0` fixes the scale. */
  private dynamicScale: DynamicRenderScale | null = null;
  private tierName: LiquidTier = 'default';
  private selection: string | null = null;
  private renderGravity: Vec3;
  private lightSpec: LightSpec = DEFAULT_LIGHT;
  /** Gravity fields in force (scene, then `setFields`); the interface aims stirs at the water ball they make. */
  private fields: readonly GravityField[];
  private surfaceReadback: GPUBuffer | null = null;
  private surfaceSnapshot: HeightSnapshot | null = null;
  private surfacePolling = false;
  /** O2, development only (`?gpuProfile=1`): solver dispatch timings, summed by label, and the last read rows. */
  private gpuProfile: {
    reading: boolean;
    rows: PassTiming[];
    totals: Map<string, { ms: number; count: number }>;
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
  private cleanupDynamicRange: (() => void) | null = null;
  private hdrPreference: HdrPreference = 'auto';
  private hdrHeadroom = HDR_WEB_HEADROOM;
  private hdrUsage: GPUTextureUsageFlags | undefined;
  private hdrOutput: HdrOutputState | null = null;
  private pace: PaceGovernor | null = null;
  private cleanupVisibility: (() => void) | null = null;

  constructor(private readonly options: LiquidRuntimeOptions) {
    if (options.tier) {
      this.tierName =
        (Object.keys(TIERS) as (keyof typeof TIERS)[]).find(
          (name) => TIERS[name].targetParticles === options.tier!.targetParticles,
        ) ?? 'default';
    }
    this.renderGravity = options.scene.gravityMPerSecond2;
    this.fields = options.scene.gravityFields ?? [];
    // The table top is the tank floor minus the glass; keep the eye 2 cm above it (renderer: TABLE at tank.min.y - glass).
    const tank = options.scene.tank;
    if (tank) this.camera.floorY = tank.bounds.min[1] - tank.wallThicknessMetres + 0.02;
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
      };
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
    let compilation: CompileTracker | null = null;
    try {
      this.setProgress({ stage: 'adapter', fraction: 0 });
      const adapter = await requestLiquidAdapter(navigator.gpu);
      const override = new URLSearchParams(location.search).get('tier');
      const preference = readTierPreference();
      const environment = readTierEnvironment();
      const hardware = chooseTier(adapter.info, adapter.limits, null, null, environment);
      const chosen = chooseTier(adapter.info, adapter.limits, override, preference, environment);
      const selected = raiseToMinimum(chosen, this.options.minimumTier ?? null, override, hardware);
      const tier =
        isLiquidTier(override) || preference !== null || selected !== chosen
          ? TIERS[selected]
          : (this.options.tier ?? TIERS[selected]);
      const tierName =
        (Object.keys(TIERS) as (keyof typeof TIERS)[]).find(
          (name) => TIERS[name].targetParticles === tier.targetParticles,
        ) ?? selected;
      this.tierName = tierName;
      this.pace = new PaceGovernor(tierName);
      let throttleMs = 0;
      if (import.meta.env.DEV) {
        const throttle = Number(new URLSearchParams(location.search).get('throttle'));
        throttleMs = Number.isFinite(throttle) ? Math.min(250, Math.max(0, throttle)) : 0;
      }
      // P9 research switch, deliberately absent from production tier selection and product UI.
      const solverTier =
        import.meta.env.DEV && new URLSearchParams(location.search).get('band') === '1'
          ? { ...tier, narrowBand: true }
          : tier;
      const profiling =
        import.meta.env.DEV &&
        new URLSearchParams(location.search).get('gpuProfile') === '1' &&
        adapter.features.has('timestamp-query');
      const device = await requestLiquidDevice(
        adapter,
        import.meta.env.DEV && (throttleMs > 0 || profiling)
          ? { requiredFeatures: ['timestamp-query'] }
          : undefined,
      );
      if (this.disposed) {
        device.destroy();
        return;
      }
      this.device = device;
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
      const query = new URLSearchParams(location.search);
      this.hdrPreference = parseHdrPreference(query.get('hdr'));
      this.hdrHeadroom = parseHdrHeadroom(query.get('hdrHeadroom'));
      const preferredFormat = navigator.gpu.getPreferredCanvasFormat();
      const context = this.options.canvas.getContext('webgpu');
      if (!context) {
        compilation.stop();
        this.fault('Canvas WebGPU context unavailable', 'context-unavailable');
        return;
      }
      this.hdrUsage =
        import.meta.env.DEV && throttleMs > 0
          ? GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
          : undefined;
      const hdrState = configureCanvasOutput({
        context,
        device,
        preferredFormat,
        preference: this.hdrPreference,
        headroom: this.hdrHeadroom,
        alphaMode: 'opaque',
        usage: this.hdrUsage,
      });
      this.hdrOutput = hdrState;
      this.syncCanvasHdrDataset(hdrState);
      this.context = context;
      // A4: the renderer compiles and fetches its maps while the baked shapes arrive; the solver needs them first.
      const [created, renderer] = await Promise.all([
        loadBakedBodies().then((shapes) => ApicSim3d.create(device, this.options.scene, solverTier, shapes)), // duck, cube and pebble couple with their shapes (S2); null keeps spheres
        WaterRenderer.create(device, hdrState.format),
      ]).finally(() => compilation?.stop());
      if (created.ok)
        writePipelineCount(browserStorage(), this.options.scene.id, tierName, compilation.resolved);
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
      if (profiling && this.sim.enableProfiling().ok)
        this.gpuProfile = { reading: false, rows: [], totals: new Map() };
      this.renderer = renderer;
      // P18: the scene's fixed boxes (the beach) are drawn from its colliders; they never move.
      renderer.obstacles = this.options.scene.colliders.flatMap((collider) =>
        collider.shape.kind === 'box'
          ? [
              {
                centreMetres: [...collider.transform.position] as unknown as V3,
                halfExtentMetres: collider.shape.halfExtentMetres.map(
                  (h, a) => h * collider.transform.scale[a],
                ) as unknown as V3,
                orientation: [...collider.transform.orientation] as unknown as readonly [
                  number,
                  number,
                  number,
                  number,
                ],
              },
            ]
          : [],
      );
      this.cleanupAccent = this.watchSelectionAccent(renderer);
      this.cleanupDynamicRange = this.watchDynamicRange();
      renderer.setOutputFormat(hdrState.format);
      renderer.hdrHeadroom = hdrState.headroom;
      renderer.hdrKnee = hdrState.knee;
      renderer.hdrWhite = hdrState.white;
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
      if (new URLSearchParams(location.search).get('cloud') === '0') renderer.bubbleCloud = false; // R5 comparison switch
      if (import.meta.env.DEV)
        (globalThis as Record<string, unknown>).__water2dDev = { renderer, runtime: this }; // development: scripts/ripple-check.mjs
      // F2 measurement switch, development only: the composite pass repeated so that its cost can be read in the frame time.
      if (import.meta.env.DEV)
        renderer.compositeRepeat = Math.min(
          16,
          Math.max(1, Math.round(Number(new URLSearchParams(location.search).get('compositeRepeat')) || 1)),
        );
      // R3: the direct sun is part of the default look (intensity 0 leaves the panorama's light alone).
      applyLight(renderer, this.lightSpec);
      renderer.floorStyle = POOL_FLOOR_SCENES.has(this.options.scene.id) ? 'pool' : 'atelier';
      renderer.bowl = this.options.scene.world.tankShape === 'sphere';
      // Spray, foam, bubbles and ripples know the box tank only: in the round bowl they would be drawn through the glass.
      if (renderer.bowl) {
        renderer.splashes = false;
        renderer.foamLayer = false;
        renderer.bubbleCloud = false;
        renderer.ripples = false;
        renderer.caustics = false;
      }
      if (this.tapFraction !== null) this.setTap(this.tapFraction);
      renderer.nozzles = this.nozzles;
      // A4: a scene that opens with its tap draws it in the first frame, as before the model was fetched on demand.
      if (this.tapFraction !== null) await renderer.loadTap();
      if (this.disposed || this.status().phase === 'fault') return;
      this.setProgress({ stage: 'first-frame', fraction: FIRST_FRAME_FRACTION });
      this.renderFrame(0);
      await device.queue.onSubmittedWorkDone();
      if (this.disposed || this.status().phase === 'fault') return;
      this.setProgress({ stage: 'ready', fraction: 1 });
      const rewind = created.value.enableRewind();
      this.publish({
        phase: 'ready',
        pace: this.pace.status(),
        particles: created.value.count,
        pour: created.value.pourState(),
        ...(this.hdrOutput ? { hdr: this.hdrOutput } : {}),
        ...(!rewind.ok ? { capabilities: APIC_RUNTIME_CAPABILITIES.filter((c) => c !== 'rewind') } : {}),
      });
      if (this.disposed || this.status().phase !== 'ready') return;
      this.last = performance.now();
      const document = this.options.canvas.ownerDocument;
      const visibilityChanged = () => this.handleVisibilityChange();
      document.addEventListener('visibilitychange', visibilityChanged);
      this.cleanupVisibility = () => document.removeEventListener('visibilitychange', visibilityChanged);
      this.samplePace(this.last);
      this.frameHandle = requestAnimationFrame((now) => this.loop(now));
    } catch (error) {
      compilation?.stop();
      this.fault(
        error instanceof Error ? error.message : String(error),
        error instanceof LiquidGpuError ? error.code : 'initialization-failed',
      );
    }
  }

  private handleVisibilityChange(): void {
    this.last = performance.now();
    this.debt = 0;
    if (this.pace) this.publish({ pace: this.pace.reset() });
  }

  resize(cssWidth: number, cssHeight: number, devicePixelRatio: number): void {
    if (
      !Number.isFinite(cssWidth) ||
      cssWidth <= 0 ||
      !Number.isFinite(cssHeight) ||
      cssHeight <= 0 ||
      !Number.isFinite(devicePixelRatio) ||
      devicePixelRatio <= 0
    ) {
      return;
    }
    const dpr = Math.min(Math.max(devicePixelRatio, 1), 2);
    const query = new URLSearchParams(globalThis.location?.search ?? ''),
      override = query.get('renderScale');
    const nextRenderScale = renderScaleFor(dpr, override);
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));
    const sizeChanged = width !== this.size.width || height !== this.size.height;
    const scaleChanged = nextRenderScale !== this.baseRenderScale;
    const forced = Number(override ?? NaN) > 0 && Number(override) <= 1;
    if (forced || query.get('dynamicScale') === '0') {
      this.dynamicScale = null;
      this.renderScale = nextRenderScale;
    } else if (!this.dynamicScale) {
      this.renderScale = nextRenderScale;
      this.dynamicScale = new DynamicRenderScale(this.renderScale);
    } else if (sizeChanged || scaleChanged) {
      this.renderScale = nextRenderScale;
      this.dynamicScale.reset(this.renderScale);
    }
    this.baseRenderScale = nextRenderScale;
    this.size = { width, height };
    if (this.options.canvas.width !== width) this.options.canvas.width = width;
    if (this.options.canvas.height !== height) this.options.canvas.height = height;
    if (this.options.canvas.dataset) this.options.canvas.dataset.renderScale = String(this.renderScale);
    this.cssSize = { width: Math.max(1, cssWidth), height: Math.max(1, cssHeight) };
    this.fitView();
  }
  /** A1: the part of the canvas (CSS pixels) that no panel covers; the first view frames the tank in it. */
  /** A3: records the current angle as the wide-screen one and the angle to use in portrait (kept when omitted). */
  setViewAngles(portrait?: ViewAngles | null): void {
    this.angles = {
      landscape: { yaw: this.camera.yaw, pitch: this.camera.pitch },
      portrait: portrait ?? this.angles?.portrait ?? null,
    };
    this.fitView();
  }
  setFreeArea(free: CssRect | null): void {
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
    const tapTop =
      this.tapFraction === null
        ? -Infinity
        : tapPlacement(tank.bounds, tank.wallThicknessMetres, this.tapFraction).outletMetres[1] + 0.04;
    const box = { min: glass.min, max: [glass.max[0], Math.max(glass.max[1], tapTop), glass.max[2]] as Vec3 };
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
    );
    this.camera.distance = fit.distance;
    this.camera.target = fit.target;
    this.camera.nearest = Math.min(0.35, fit.distance);
  }
  /** A1: whether the first view still follows the screen (false once the user turned, zoomed or dived). */
  get viewFitted(): boolean {
    return !this.cameraMoved;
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
    const { parts, rest } = planBatch(sim.completedTicks, quanta, this.opening);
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
        sim.impulse(action.centerMetres, action.radiusMetres, action.deltaVelocityMPerSecond);
    }
  }

  private renderFrame(quanta: number): void {
    const { device, context, sim, renderer } = this;
    if (!device || !context || !sim || !renderer) return;
    const encoder = device.createCommandEncoder({ label: 'liquid frame' });
    if (quanta) this.encodeWithOpening(encoder, quanta);
    this.renderGravity = sim.gravity();
    this.fields = sim.gravityFields();
    const { width, height } = this.size;
    const m = this.camera.matrices(width / height, 0.01, 20);
    renderer.stepSeconds = quanta * QUANTUM_SECONDS; // splashes follow simulated time: frozen in pause, slowed by the rate
    renderer.gravityFields = this.fields;
    renderer.fieldWorld = this.options.scene.world.bounds;
    renderer.tankMotion = this.tankMotion(); // P4: the tank moves in the room; the scene is drawn in its frame
    renderer.dye = sim.dyeActive ? sim.dyeView() : null; // P6: pigments and salt tint the water
    renderer.materials = sim.materialsActive ? sim.materialView() : null; // P7: oil and honey
    renderer.jets = this.litJets(); // P8: light guided in the Colladon jet; P10: in every nozzle's jet
    renderer.waveMaker = sim.waveMaker(); // P10: the piston plate follows the solver's prescribed motion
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
    );
    if (import.meta.env.DEV) DEVELOPMENT_THROTTLES.get(this)?.encode(encoder, frameView);
    // One reusable, nonblocking read-back in flight; this never changes the quantum count or simulation inputs.
    const surface = sim.surfaceView();
    const readSurface = !this.surfacePolling && heightSurfaceSupported(this.renderGravity);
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
    }
    device.queue.submit([encoder.finish()]);
    if (import.meta.env.DEV && this.gpuProfile) this.readGpuProfile();
    this.objectiveFrame++;
    this.pollObjectives();
    const events = sim.drainEvents();
    if (events.length) for (const listener of [...this.eventListeners]) listener(events);
    if (readSurface) void this.readSurface(surface);
  }

  private async readSurface(surface: ReturnType<ApicSim3d['surfaceView']>): Promise<void> {
    const buffer = this.surfaceReadback!;
    const epoch = this.timeEpoch;
    try {
      await buffer.mapAsync(GPUMapMode.READ);
      if (!this.disposed && epoch === this.timeEpoch)
        this.surfaceSnapshot = {
          dims: surface.dims,
          originMetres: surface.originMetres,
          dxMetres: surface.dxMetres,
          heights: unpackHeights(new Uint8Array(buffer.getMappedRange()), ...surface.dims),
        };
    } catch {
      /* Device loss is reported by the device listener; a disposed map cannot publish. */
    } finally {
      if (buffer.mapState === 'mapped') buffer.unmap();
      this.surfacePolling = false;
    }
  }

  /** Negotiated display output state (HDR/EDR vs SDR fallback), or null before WebGPU configuration. */
  hdrState(): HdrOutputState | null {
    return this.hdrOutput;
  }

  /** Dynamically switches display presentation between HDR (`rgba16float` extended) and SDR fallback. */
  setHdrPreference(preference: HdrPreference, headroom?: number): HdrOutputState | null {
    this.hdrPreference = preference;
    if (headroom !== undefined) this.hdrHeadroom = clampHdrHeadroom(headroom);
    return this.reconfigureOutput();
  }

  private syncCanvasHdrDataset(state: HdrOutputState): void {
    const dataset = this.options.canvas.dataset;
    if (!dataset) return;
    dataset.hdr = state.range;
    dataset.hdrFormat = state.format;
    dataset.hdrHeadroom = String(state.headroom);
  }

  private reconfigureOutput(): HdrOutputState | null {
    if (this.disposed || !this.device || !this.context) return null;
    const state = configureCanvasOutput({
      context: this.context,
      device: this.device,
      preferredFormat: navigator.gpu.getPreferredCanvasFormat(),
      preference: this.hdrPreference,
      headroom: this.hdrHeadroom,
      alphaMode: 'opaque',
      usage: this.hdrUsage,
    });
    this.hdrOutput = state;
    this.syncCanvasHdrDataset(state);
    if (this.renderer) {
      this.renderer.setOutputFormat(state.format);
      this.renderer.hdrHeadroom = state.headroom;
      this.renderer.hdrKnee = state.knee;
      this.renderer.hdrWhite = state.white;
    }
    this.publish({ hdr: state });
    return state;
  }

  private watchDynamicRange(): () => void {
    if (typeof matchMedia !== 'function') return () => {};
    const media = matchMedia('(dynamic-range: high)');
    const onChange = () => {
      if (this.hdrPreference === 'auto') this.reconfigureOutput();
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }

  /** Resolve light-dark/OKLCH through the existing CSS token and the browser's sRGB canvas conversion. */
  private watchSelectionAccent(renderer: WaterRenderer): () => void {
    const document = this.options.canvas.ownerDocument,
      probe = document.createElement('span'),
      pixel = document.createElement('canvas');
    probe.style.cssText = 'display:none;color:var(--ui-accent, currentColor)';
    this.options.canvas.parentElement?.append(probe);
    pixel.width = pixel.height = 1;
    const context = pixel.getContext('2d')!,
      media = matchMedia('(prefers-color-scheme: dark)');
    const update = () => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = getComputedStyle(probe).color;
      context.fillRect(0, 0, 1, 1);
      const value = context.getImageData(0, 0, 1, 1).data;
      renderer.selectionAccent = [value[0] / 255, value[1] / 255, value[2] / 255];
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
    const doc = this.options.canvas.ownerDocument;
    if (doc?.hidden || doc?.visibilityState === 'hidden') {
      this.last = now;
      this.debt = 0;
      const pace = this.samplePace(now);
      if (pace && pace !== this.current.pace) this.publish({ pace });
      this.frameHandle = requestAnimationFrame((next) => this.loop(next));
      return;
    }
    const elapsed = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    if (this.dynamicScale) this.setRenderScale(this.dynamicScale.sample(elapsed * 1000));
    let quanta = this.pendingSteps;
    this.pendingSteps = 0;
    if (!this.timeControl.paused) {
      const maxQuanta = maxQuantaPerFrame(this.tierName, elapsed, this.pace?.status().suggestedTier != null);
      this.debt = Math.min(this.debt + elapsed * this.timeControl.rate, maxQuanta * QUANTUM_SECONDS);
      const fromDebt = Math.floor(this.debt / QUANTUM_SECONDS + 1e-9);
      this.debt -= fromDebt * QUANTUM_SECONDS;
      quanta += fromDebt;
    }
    this.renderFrame(quanta);
    const pace = this.samplePace(now);
    if (quanta || (pace && pace !== this.current.pace))
      this.publish({
        ...(pace ? { pace } : {}),
        tick: this.sim.completedTicks,
        simSeconds: this.sim.completedTicks * QUANTUM_SECONDS,
        pour: this.sim.pourState(),
      });
    const pollInterval =
      this.sim.hasActiveBodies || this.sim.overflowOpen || this.sim.pourState().activeEmitterId !== null
        ? BODY_POLL_MS
        : IDLE_POLL_MS;
    if (!this.polling && now - this.lastPoll > pollInterval) void this.pollBodies(now);
    void this.pollPops();
    this.frameHandle = requestAnimationFrame((next) => this.loop(next));
  }

  /** Published on the canvas for the pace measurements (`data-render-scale`); presentation only. */
  private setRenderScale(scale: number): void {
    if (scale === this.renderScale) return;
    this.renderScale = scale;
    this.options.canvas.dataset.renderScale = String(scale);
  }

  private samplePace(nowMs: number) {
    const doc = this.options.canvas.ownerDocument;
    return this.pace?.sample({
      nowMs,
      simSeconds: this.sim!.completedTicks * QUANTUM_SECONDS,
      paused: this.timeControl.paused,
      rate: this.timeControl.rate,
      visible: doc ? doc.visibilityState === 'visible' && !doc.hidden : true,
    });
  }

  private async pollBodies(now: number): Promise<void> {
    if (!this.sim) return;
    const epoch = this.timeEpoch;
    this.polling = true;
    this.lastPoll = now;
    try {
      const states = this.sim.hasActiveBodies ? await this.sim.readBodies() : [];
      const overflowedLitres = await this.sim.readOverflow();
      if (this.disposed || epoch !== this.timeEpoch) return;
      this.bodyStates = states;
      const bodies: BodyInfo[] =
        states.length === 0
          ? []
          : this.bodyStates.map((body) => ({
              id: bodyId(body.slot),
              shape: 'sphere',
              sizeMetres: body.radiusMetres,
              massKg: body.massKg,
              densityKgPerM3: body.densityKgPerM3,
              held: body.held,
              kind: BODY_KINDS[body.visual] ?? 'ball',
              ...(body.materialId ? { materialId: body.materialId } : {}),
            }));
      if (this.selection && !bodies.some((body) => body.id === this.selection)) {
        this.selection = null;
        if (this.renderer) this.renderer.selectedSlot = -1;
      }
      const bodiesChanged = !bodiesEqual(bodies, this.current.bodies);
      const particles = this.sim.activeCount;
      const countsChanged =
        particles !== this.current.particles ||
        !overflowEqual(overflowedLitres, this.current.overflowedLitres);
      if (bodiesChanged || countsChanged) {
        this.publish({
          particles,
          overflowedLitres,
          ...(bodiesChanged ? { bodies } : {}),
        });
      }
    } catch {
      /* device lost: reported by the device listener */
    } finally {
      this.polling = false;
    }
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
  private surfacePoint(css: readonly [number, number]): V3 | null {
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
      return p.map((v, i) => Math.min(tank.max[i] - 0.03, Math.max(tank.min[i] + 0.03, v))) as unknown as V3;
    }
    const level = (this.options.scene.initialFluidRegions?.[0]?.bounds.max[1] ?? tank.min[1] + 0.15) - 0.02;
    if (Math.abs(direction[1]) < 1e-4) return null;
    const t = (level - origin[1]) / direction[1];
    if (t <= 0) return null;
    const p = origin.map((o, i) => o + direction[i] * t);
    return [
      Math.min(tank.max[0] - 0.03, Math.max(tank.min[0] + 0.03, p[0])),
      p[1],
      Math.min(tank.max[2] - 0.03, Math.max(tank.min[2] + 0.03, p[2])),
    ];
  }

  pointer(event: ToolPointerEvent, tool: LiquidTool): void {
    if (!this.ready().ok || !this.sim) return;
    const css = event.canvasCssPixels;
    if (event.phase === 'start') {
      this.takeOver();
      this.drag = { tool, x: css[0], y: css[1], point: this.surfacePoint(css) };
      if (tool === 'stir' && this.drag.point)
        this.renderer?.addRippleDrops(pointerDrops(null, [this.drag.point[0], this.drag.point[2]], 0)); // R1: the finger dips in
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
        if (best) {
          this.drag.grabbed = best;
          void this.sim.updateBody(best.slot, {
            grabMetres: origin.map((o, i) => o + direction[i] * best!.depth) as unknown as Vec3,
          });
        }
      }
      return;
    }
    if (event.phase === 'end' || event.phase === 'cancel') {
      if (this.drag?.grabbed) void this.sim.updateBody(this.drag.grabbed.slot, { grabMetres: null });
      this.drag = null;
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
      return;
    }
    if (drag.grabbed) {
      const { origin, direction } = this.ray(css),
        tank = this.options.scene.tank.bounds;
      const target = origin
        .map((o, i) => o + direction[i] * drag.grabbed!.depth)
        .map((v, i) => Math.min(tank.max[i] - 0.03, Math.max(tank.min[i] + 0.03, v))) as unknown as Vec3;
      this.sim.moveGrab(drag.grabbed.slot, target);
      return;
    }
    if (drag.tool !== 'stir') return;
    const point = this.surfacePoint(css);
    if (point && drag.point) {
      // the gesture sets a velocity, never a simulation step: displacement over one display frame (~1/60 s)
      const velocity = point.map((v, i) => Math.max(-1.5, Math.min(1.5, (v - drag.point![i]) * 60)));
      this.sim.impulse([point[0], point[1] - 0.02, point[2]], 0.06, [velocity[0], -0.15, velocity[2]]);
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
    if (result.ok) this.fields = solverFields;
    return result;
  }
  setShake(shake: ShakeSpec | null): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    return this.sim ? this.sim.setShake(shake) : refusal('busy', 'Simulation not ready');
  }
  moveField(id: string, centerMetres: Vec3): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    if (!this.sim) return refusal('busy', 'Simulation not ready');
    const result = this.sim.moveField(id, centerMetres);
    if (result.ok) this.fields = this.sim.gravityFields();
    return result;
  }
  setWaveMaker(spec: WaveMakerSpec | null): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    if (!this.sim) return refusal('busy', 'Simulation not ready');
    const result = this.sim.setWaveMaker(spec);
    if (result.ok) this.publish({});
    return result;
  }
  pulseWaveMaker(spec: WaveMakerPulseSpec): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    if (!this.sim) return refusal('busy', 'Simulation not ready');
    const result = this.sim.pulseWaveMaker(spec);
    if (result.ok) this.publish({});
    return result;
  }
  setOverflow(open: boolean): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    if (!this.sim) return refusal('busy', 'Simulation not ready');
    const result = this.sim.setOverflow(open);
    if (result.ok) this.publish({});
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
    if (this.renderer) applyLight(this.renderer, checked.value);
    return success(undefined);
  }
  light(): LightSpec {
    return this.lightSpec;
  }
  /** P6 underwater: the camera dives into the water (a point below the resting level, in the tank's frame) or surfaces. */
  setUnderwater(on: boolean): void {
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
  get underwater(): boolean {
    return this.camera.underwater;
  }
  /** P8 Colladon, P10 nozzles: the solver's active directed jets (`jets()`, API 9) as the renderer's lit jets (tank frame).
   * The lamp sits behind each nozzle, so the glow does not follow the sun: the room preset keeps it, which is the
   * experiment. A tap is not lit: its descriptor carries the P7 one-centimetre fall straight down (`jetDescriptor`). */
  private litJets(): WaterRenderer['jets'] {
    return (this.sim?.jets() ?? [])
      .filter((jet) => jet.active && !isTapFall(jet.velocityMPerSecond))
      .slice(0, MAX_JETS)
      .map((jet) => ({
        nozzleMetres: [...jet.positionMetres] as V3,
        velocityMPerSecond: [...jet.velocityMPerSecond] as V3,
        radiusMetres: jet.radiusMetres,
        intensity: 1,
      }));
  }
  /** P7: places the tap on the back rim at a fraction of the width, or removes it; presentation only until `pour`. */
  setTap(fraction: number | null): void {
    this.tapFraction = fraction;
    // A4: the model is fetched by the scenes that place a tap, from the first call (often before the renderer exists).
    if (fraction !== null) {
      if (this.renderer) void this.renderer.loadTap();
      else void fetchTapVertices();
    }
    if (this.renderer)
      this.renderer.tap =
        fraction === null
          ? null
          : tapPlacement(
              this.options.scene.tank.bounds,
              this.options.scene.tank.wallThicknessMetres,
              fraction,
            );
    // The spout stands above the rim: the default framing looks a little higher so the tap is in view.
    const tank = this.options.scene.tank.bounds,
      raised = (tank.min[1] + tank.max[1]) / 2 + 0.02;
    if (fraction !== null && this.camera.target[1] < raised)
      this.camera.target = [this.camera.target[0], raised, this.camera.target[2]];
    this.fitView(); // A1: the fitted view takes the tap in
  }
  private tapFraction: number | null = null;
  /** Where the tap pours, in metres (tank frame), or null without a tap. */
  tapOutlet(): Vec3 | null {
    return this.tapFraction === null
      ? null
      : tapPlacement(
          this.options.scene.tank.bounds,
          this.options.scene.tank.wallThicknessMetres,
          this.tapFraction,
        ).outletMetres;
  }
  async captureImage(): Promise<Result<Blob>> {
    const ready = this.ready();
    if (!ready.ok) return ready;
    const { device, sim, renderer } = this;
    if (!device || !sim || !renderer)
      return refusal('unsupported', 'M6 capture requires a running GPU renderer');
    if (this.capturing) return refusal('busy', 'An image capture is already in flight');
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
      const encoder = device.createCommandEncoder({ label: 'liquid PNG, no simulation step' });
      renderer.stepSeconds = 0; // a capture never advances the splashes
      renderer.gravityFields = sim.gravityFields();
      renderer.fieldWorld = this.options.scene.world.bounds;
      renderer.tankMotion = this.tankMotion();
      renderer.dye = sim.dyeActive ? sim.dyeView() : null;
      renderer.materials = sim.materialsActive ? sim.materialView() : null;
      renderer.jets = this.litJets();
      renderer.waveMaker = sim.waveMaker();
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
    if (result.ok) this.publish({ pour: this.sim!.pourState() });
    return result;
  }
  stopPour(id: string): Result<void> {
    this.takeOver();
    const ready = this.ready();
    if (!ready.ok) return ready;
    const result = this.sim!.stopPour(id);
    if (result.ok) this.publish({ pour: this.sim!.pourState() });
    return result;
  }
  paintDye(request: DyeRequest): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    return this.sim ? this.sim.paintDye(request) : refusal('busy', 'Simulation not ready');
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
      .finally(() => {
        profile.reading = false;
      });
  }
  setRotation(radiansPerSecond: number): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    return this.sim ? this.sim.setRotation(radiansPerSecond) : refusal('busy', 'Simulation not ready');
  }
  tankMotion() {
    return this.sim?.tankMotion() ?? { offsetMetres: [0, 0, 0] as Vec3, angleRadians: 0 };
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
      void this.sim.updateBody(slot, { grabMetres: command.targetMetres });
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
    });
    if (!added.ok) return added;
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
    void this.sim!.updateBody(slot.value, { densityKgPerM3: density.value, material }).then(() =>
      this.pollBodies(performance.now()),
    );
    return success(undefined);
  }
  removeBody(id: string): Result<void> {
    this.takeOver();
    const slot = this.known(id);
    if (!slot.ok) return slot;
    void this.sim!.updateBody(slot.value, { remove: true }).then(() => this.pollBodies(performance.now()));
    return success(undefined);
  }
  liftBody(id: string): Result<void> {
    this.takeOver();
    const slot = this.known(id);
    if (!slot.ok) return slot;
    void this.sim!.updateBody(slot.value, { lift: true });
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
    return success(undefined);
  }
  setGravity(gravity: Vec3): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok || !this.sim) return state;
    const result = this.sim.setGravity(gravity);
    if (result.ok) this.renderGravity = [...gravity];
    return result;
  }

  time(): TimeControl {
    return { ...this.timeControl, rewindAvailableSeconds: this.sim?.rewindInfo().availableSeconds ?? 0 };
  }
  setTime(patch: { readonly paused?: boolean; readonly rate?: PlaybackRate }): Result<void> {
    const state = this.ready();
    if (!state.ok) return state;
    if (patch.rate !== undefined && !isPlaybackRate(patch.rate))
      return refusal('invalid-input', 'Unsupported playback rate');
    this.timeControl = {
      ...this.timeControl,
      ...(patch.paused === undefined ? {} : { paused: patch.paused }),
      ...(patch.rate === undefined ? {} : { rate: patch.rate }),
    };
    this.debt = 0;
    this.publish(this.pace ? { pace: this.pace.reset() } : {});
    return success(undefined);
  }
  step(): Result<void> {
    this.takeOver();
    const state = this.ready();
    if (!state.ok) return state;
    if (!this.timeControl.paused) return refusal('busy', 'Pause before stepping');
    this.pendingSteps++;
    return success(undefined);
  }
  rewind(seconds: number): Result<void> {
    this.takeOver();
    const ready = this.ready();
    if (!ready.ok) return ready;
    const result = this.sim!.rewind(seconds);
    if (!result.ok) return result;
    this.timeEpoch++;
    this.objectiveResult = null;
    this.bodyStates = [];
    this.drag = null;
    this.renderer?.resetTemporal(); // TAA history and spray are not physical state: they restart from the restored frame
    this.debt = 0;
    this.pendingSteps = 0;
    this.last = performance.now();
    this.surfaceSnapshot = null;
    this.pace?.reset();
    this.renderGravity = this.sim!.gravity();
    this.fields = this.sim!.gravityFields();
    this.publish({
      ...(this.pace ? { pace: this.pace.status() } : {}),
      tick: this.sim!.completedTicks,
      simSeconds: this.sim!.completedTicks * QUANTUM_SECONDS,
      pour: this.sim!.pourState(),
    });
    void this.pollBodies(performance.now());
    return result;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frameHandle);
    this.listeners.clear();
    this.progressListeners.clear();
    this.eventListeners.clear();
    this.objectiveListeners.clear();
    this.objectiveResult = null;
    this.cleanupAccent?.();
    this.cleanupDynamicRange?.();
    this.surfaceReadback?.destroy();
    this.surfaceSnapshot = null;
    this.cleanupVisibility?.();
    if (import.meta.env.DEV) DEVELOPMENT_THROTTLES.get(this)?.dispose();
    this.sim?.dispose();
    this.renderer?.dispose();
    this.context?.unconfigure();
    this.device?.destroy();
  }
}

/** Sun direction from azimuth (degrees clockwise from the far wall, -z) and elevation; blackbody tint of the colour temperature. */
export function sunDirection(azimuthDeg: number, elevationDeg: number): V3 {
  const az = (azimuthDeg * Math.PI) / 180,
    el = (elevationDeg * Math.PI) / 180;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
}
/** Linear RGB of a blackbody, normalised to 1 at 5600 K: a three-point fit good enough for a tint (2000–10000 K). */
export function blackbodyLinear(kelvin: number): V3 {
  const t = Math.min(10000, Math.max(2000, kelvin)) / 1000;
  const r = t <= 6.6 ? 1 : Math.min(1, 1.2929 * (t - 6) ** -0.1332),
    g = Math.min(1, t <= 6.6 ? 0.3901 * Math.log(t) - 0.6318 : 1.1298 * (t - 6) ** -0.0755);
  const b = t >= 6.6 ? 1 : t <= 1.9 ? 0 : Math.min(1, 0.5432 * Math.log(t - 1) - 0.7118);
  const [r0, g0, b0] = [1, 0.3901 * Math.log(5.6) - 0.6318, 0.5432 * Math.log(4.6) - 0.7118];
  return [r / r0, g / g0, b / b0].map((v) => Math.max(0, v) ** 2.2) as unknown as V3;
}
function applyLight(renderer: WaterRenderer, light: LightSpec): void {
  const { sun } = light;
  renderer.sun = sunDirection(sun.azimuthDeg, sun.elevationDeg);
  renderer.sunLight =
    sun.intensity > 0
      ? (blackbodyLinear(sun.colorTemperatureK).map((v) => v * sun.intensity) as unknown as V3)
      : null;
}
