import { finiteVec, refusal, success, type Result, type Vec3 } from '../contracts/common';
import type { SimCommand } from '../contracts/simulation';
import type { ToolPointerEvent } from '../contracts/tools';
import liquidCatalog from '../content/liquids.json';
import { solidById } from './solidLooks';
import { TankMotionClock } from './apic/tankMotion';
import { WaveMakerClock } from './apic/waveMaker';
import { jetDescriptor } from './apic/materials';
import {
  checkObjective,
  checkObjectiveFixture,
  checkGridFixture,
  gridComponents,
  isGridField,
  measureObjectiveFixture,
  type GridFixture,
  type ObjectiveFixture,
  type ObjectiveSpec,
  type ObjectiveReading,
} from './objectives/model';
import {
  DEFAULT_LIGHT,
  LIQUID_API_VERSION,
  LIQUID_LIMITS,
  LOAD_STAGES,
  SIM_QUANTUM_SECONDS,
  bodyVolumeM3,
  checkBodyRequest,
  checkDensity,
  checkFields,
  checkShake,
  checkLight,
  checkPour,
  checkDye,
  type PourRequest,
  type DyeRequest,
  type LiquidEvent,
  type PassTiming,
  isPlaybackRate,
  type AddBodyRequest,
  type BodyInfo,
  type LiquidCapability,
  type LiquidRuntimeHandle,
  type LiquidStatus,
  type LiquidTool,
  type LoadProgress,
  type LoadStage,
  type PlaybackRate,
  type TimeControl,
  type FieldSpec,
  type ShakeSpec,
  type LightSpec,
} from './api';

export interface LiquidRuntimeFakeOptions {
  /** Runs deferred loading steps; defaults to `queueMicrotask`. Tests may pass a manual queue. */
  readonly schedule?: (task: () => void) => void;
  readonly capabilities?: readonly LiquidCapability[];
  /** Fault instead of reaching this stage, to exercise error UI. */
  readonly failAt?: LoadStage;
  readonly particles?: number;
  readonly liquidDensityKgPerM3?: number;
  /** Authored static geometry and synthetic grid channels; never inferred from the GPU. */
  readonly objectiveFixture?: ObjectiveFixture;
  readonly gridFixture?: GridFixture;
  /** Simulates enabled GPU timestamps; defaults to false. Fixtures are synthetic, never measurements. */
  readonly timestampQuery?: boolean;
  readonly passTimingFixture?: readonly PassTiming[];
}

export type FakeEvent =
  | { readonly kind: 'pointer'; readonly tool: LiquidTool; readonly phase: ToolPointerEvent['phase'] }
  | { readonly kind: 'command'; readonly command: SimCommand['kind'] };

export interface LiquidRuntimeFake extends LiquidRuntimeHandle {
  /** Advances display time; simulated time follows pause/rate in fixed quanta, like the real runtime. */
  advance(displaySeconds: number): void;
  readonly events: readonly FakeEvent[];
  readonly fields: readonly FieldSpec[];
  readonly shake: ShakeSpec | null;
  readonly selection: string | null;
  readonly pours: readonly (PourRequest & { readonly id: string })[];
  readonly dyePaints: readonly DyeRequest[];
  readonly rotationRadiansPerSecond: number;
}

const DEFAULT_CAPABILITIES: readonly LiquidCapability[] = ['bodies', 'waves', 'rewind'];
let nextGridOwner = 1;
/** Constant 2×2 RGBA PNG, colour [24, 96, 144, 255]; no canvas or GPU dependency. */
const FAKE_PNG = Uint8Array.from(
  '89504e470d0a1a0a0000000d494844520000000200000002080600000072b60d240000001149444154789c63904898f01f8419600c004344081d7b856b660000000049454e44ae426082'.match(
    /../g,
  )!,
  (byte) => parseInt(byte, 16),
);

/** CPU-only, deterministic stand-in for the GPU runtime. No physics: it tracks state and contracts. */
export function createLiquidRuntimeFake(options: LiquidRuntimeFakeOptions = {}): LiquidRuntimeFake {
  const tankClock = new TankMotionClock();
  const waveMakerClock = new WaveMakerClock();
  const fixture = structuredClone<ObjectiveFixture>(options.objectiveFixture ?? { fluidRegions: [] });
  const grid = structuredClone<GridFixture>(
    options.gridFixture ?? {
      boundsMetres: { min: [0, 0, 0], max: [1, 1, 1] },
      dimensions: [2, 2, 2],
      fields: {},
    },
  );
  const checkedFixture = checkObjectiveFixture(fixture),
    checkedGrid = checkGridFixture(grid);
  if (!checkedFixture.ok) throw new Error(checkedFixture.detail);
  if (!checkedGrid.ok) throw new Error(checkedGrid.detail);
  const timestampQuery = options.timestampQuery === undefined ? false : options.timestampQuery;
  const timingInput = options.passTimingFixture === undefined ? [] : options.passTimingFixture;
  if (typeof timestampQuery !== 'boolean' || !Array.isArray(timingInput))
    throw new Error('Invalid pass timing fixture');
  const timings: PassTiming[] = [];
  for (const timing of timingInput) {
    if (
      !timing ||
      typeof timing.name !== 'string' ||
      !timing.name.trim() ||
      !Number.isFinite(timing.ms) ||
      timing.ms < 0
    ) {
      throw new Error('Invalid pass timing fixture');
    }
    timings.push({ name: timing.name, ms: timing.ms });
  }
  const gridOwner = `liquid-fake-grid-${nextGridOwner++}`;
  let gridRevision = 0,
    rotation = 0;
  const objectiveListeners = new Set<{
    objective: ObjectiveSpec;
    listener: (reading: ObjectiveReading) => void;
  }>();
  const schedule = options.schedule ?? queueMicrotask;
  const listeners = new Set<(status: LiquidStatus) => void>();
  const progressListeners = new Set<(progress: LoadProgress) => void>();
  const eventListeners = new Set<(events: readonly LiquidEvent[]) => void>();
  let pendingEvents: LiquidEvent[] = [];
  const emitters = new Map<
    string,
    { request: PourRequest; startTick: number; bubbles: number; emitted: number }
  >();
  const seededParticles = options.particles ?? 65536,
    capacity = seededParticles + Math.floor(seededParticles / 2);
  let highWater = seededParticles;
  // Synthetic fixture volume only, with the same finite/shared-reservoir semantics as APIC; no fluid simulation.
  const fixtureParticleLitres = (0.6 * 0.4 * 0.18 * 1000) / Math.max(1, seededParticles);
  const dyePaints: DyeRequest[] = [];
  const materialIds = new Set(liquidCatalog.liquids.map((liquid) => liquid.id));
  if (fixture.fluidRegions.some((region) => !materialIds.has(region.materialId)))
    throw new Error('Unknown liquid material in authored objective fixture');
  let nextEmitter = 1;
  const events: FakeEvent[] = [];
  const bodies = new Map<string, BodyInfo>();
  const positions = new Map<string, Vec3>();
  let fields: readonly FieldSpec[] = [],
    shake: ShakeSpec | null = null,
    light: LightSpec = structuredClone(DEFAULT_LIGHT);
  let selection: string | null = null,
    zoom = 1;
  const liquidDensity = options.liquidDensityKgPerM3 ?? 1000;
  let nextBody = 1,
    disposed = false,
    debt = 0,
    tick = 0,
    oldestTick = 0;
  let progress: LoadProgress = { stage: 'adapter', fraction: 0 };
  let time: TimeControl = { paused: false, rate: 1, rewindAvailableSeconds: 0 };
  let status: LiquidStatus = {
    phase: 'loading',
    backend: 'fake',
    particles: 0,
    bodies: [],
    simSeconds: 0,
    tick: 0,
    capabilities: [...(options.capabilities ?? DEFAULT_CAPABILITIES)],
    liquidDensityKgPerM3: liquidDensity,
  };
  const has = (capability: LiquidCapability) => status.capabilities.includes(capability);
  let lastJet: LiquidStatus['jet'] = null;
  let overflowOpen = false;
  const rewindWindow = () =>
    has('rewind') ? Math.min(LIQUID_LIMITS.rewindMaxSeconds, (tick - oldestTick) * SIM_QUANTUM_SECONDS) : 0;
  const publish = (patch: Partial<LiquidStatus>) => {
    if (disposed) return;
    if (lastJet) lastJet = { ...lastJet, active: emitters.has(lastJet.id) };
    status = {
      ...status,
      ...patch,
      bodies: [...bodies.values()],
      simSeconds: tick * SIM_QUANTUM_SECONDS,
      tick,
      jet: lastJet,
      jets: [...emitters].map(([id, e]) => jetDescriptor(id, e.request)),
      waveMaker: waveMakerClock.at(tick),
      overflowOpen,
      pour: {
        activeEmitterId: emitters.keys().next().value ?? null,
        remainingParticles: capacity - highWater,
        capacity,
      },
      ...(status.phase === 'ready' || patch.phase === 'ready' ? { particles: highWater } : {}),
    };
    time = { ...time, rewindAvailableSeconds: rewindWindow() };
    gridRevision++;
    for (const listener of [...listeners]) listener(status);
    if (!disposed && status.phase === 'ready')
      for (const subscription of [...objectiveListeners]) {
        if (disposed) break;
        if (objectiveListeners.has(subscription))
          subscription.listener(readObjective(subscription.objective));
      }
  };
  const emitProgress = (next: LoadProgress) => {
    progress = next;
    for (const listener of [...progressListeners]) listener(progress);
  };
  const ready = (): Result<void> =>
    disposed
      ? refusal('disposed', 'Runtime disposed')
      : status.phase !== 'ready'
        ? refusal('busy', `Runtime is ${status.phase}`)
        : success(undefined);
  const readObjective = (objective: ObjectiveSpec) =>
    measureObjectiveFixture(
      objective,
      fixture,
      [...positions].map(([id, positionMetres]) => ({ id, positionMetres })),
      { tick, simSeconds: tick * SIM_QUANTUM_SECONDS },
    );
  const validObjective = (objective: ObjectiveSpec): Result<ObjectiveSpec> => {
    const checked = checkObjective(objective);
    if (!checked.ok) return checked;
    const p = checked.value.parameters;
    if ('materialId' in p && p.materialId !== null && !materialIds.has(p.materialId))
      return refusal('invalid-input', 'Unknown liquid material');
    return checked;
  };
  const queueEvent = (event: LiquidEvent) => {
    if (has('audio-events') && eventListeners.size) pendingEvents.push(event);
  };
  const flushEvents = () => {
    const batch = pendingEvents.sort((a, b) => a.tick - b.tick);
    pendingEvents = [];
    if (!batch.length) return;
    for (const listener of [...eventListeners]) {
      if (disposed) break;
      if (eventListeners.has(listener)) listener(structuredClone(batch));
    }
  };
  const advanceTicks = (count: number) => {
    tick += count;
    oldestTick = Math.max(
      oldestTick,
      tick - Math.round(LIQUID_LIMITS.rewindMaxSeconds / SIM_QUANTUM_SECONDS),
    );
    for (const emitter of emitters.values()) {
      const desired = Math.floor(
        ((tick - emitter.startTick) * emitter.request.rateLitresPerSecond * SIM_QUANTUM_SECONDS) /
          fixtureParticleLitres +
          1e-9,
      );
      const emitted = Math.min(capacity - highWater, desired - emitter.emitted);
      highWater += emitted;
      emitter.emitted += emitted;
      const litresPerTick = emitter.request.rateLitresPerSecond * SIM_QUANTUM_SECONDS;
      // Count from absolute fixed ticks, never by accumulating display-frame volumes.
      const bubbles = Math.floor(((tick - emitter.startTick) * litresPerTick) / 0.1 + 1e-9);
      if (has('audio-events') && eventListeners.size) {
        for (let number = emitter.bubbles + 1; number <= bubbles; number++) {
          queueEvent({
            kind: 'bubble',
            tick: emitter.startTick + Math.ceil((number * 0.1) / litresPerTick - 1e-9),
            radiusMetres: 0.003,
            positionMetres: [...emitter.request.positionMetres],
          }); // Authored CPU fixture, no bubble physics.
        }
      }
      emitter.bubbles = bubbles;
    }
    if (highWater === capacity) emitters.clear();
  };

  let stageIndex = 0;
  const load = () => {
    if (disposed) return;
    const stage = LOAD_STAGES[stageIndex];
    if (options.failAt === stage) {
      publish({ phase: 'fault', error: `Fake failure at ${stage}` });
      return;
    }
    emitProgress({ stage, fraction: stage === 'ready' ? 1 : stageIndex / (LOAD_STAGES.length - 1) });
    if (stage === 'ready') {
      publish({ phase: 'ready', particles: options.particles ?? 65536 });
      return;
    }
    stageIndex++;
    schedule(load);
  };
  schedule(load);

  const handle: LiquidRuntimeFake = {
    apiVersion: LIQUID_API_VERSION,
    get events() {
      return events;
    },
    get fields() {
      return structuredClone(fields);
    },
    get shake() {
      return structuredClone(shake);
    },
    get selection() {
      return selection;
    },
    get pours() {
      return [...emitters].map(([id, emitter]) => ({ id, ...structuredClone(emitter.request) }));
    },
    get dyePaints() {
      return structuredClone(dyePaints);
    },
    get rotationRadiansPerSecond() {
      return rotation;
    },
    status: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onProgress(listener) {
      progressListeners.add(listener);
      listener(progress);
      return () => {
        progressListeners.delete(listener);
      };
    },
    onEvents(listener) {
      if (disposed || !has('audio-events')) return () => {};
      eventListeners.add(listener);
      return () => {
        eventListeners.delete(listener);
      };
    },
    evaluate(objective) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('objectives')) return refusal('unsupported', 'Objectives require objectives');
      const checked = validObjective(objective);
      return checked.ok ? success(readObjective(checked.value)) : checked;
    },
    subscribeObjective(objective, listener) {
      if (disposed || !has('objectives')) return () => {};
      const checked = validObjective(objective);
      if (!checked.ok) return () => {};
      const subscription = { objective: structuredClone(checked.value), listener };
      objectiveListeners.add(subscription);
      if (status.phase === 'ready') listener(readObjective(subscription.objective));
      return () => {
        objectiveListeners.delete(subscription);
      };
    },
    acquireGrid(field) {
      const state = ready();
      if (!state.ok) return state;
      if (!isGridField(field)) return refusal('invalid-input', 'Unknown grid field');
      const components = gridComponents(field),
        revision = gridRevision;
      const values = Float32Array.from(
        grid.fields[field] ?? Array(grid.dimensions.reduce((a, b) => a * b, 1) * components).fill(0),
      );
      let released = false;
      return success({
        field,
        tick,
        boundsMetres: structuredClone(grid.boundsMetres),
        dimensions: [...grid.dimensions] as [number, number, number],
        components,
        format: components === 4 ? 'rgba32float' : 'r32float',
        unit:
          field === 'velocity'
            ? 'm/s'
            : field === 'vorticity'
              ? '1/s'
              : field === 'pressure'
                ? 'Pa'
                : 'kg/m³',
        revision: { ownerId: gridOwner, deviceGeneration: 0, epoch: 0, revision, allocationGeneration: 0 },
        read() {
          if (disposed) return refusal('disposed', 'Runtime disposed');
          if (released || revision !== gridRevision)
            return refusal('stale', 'Grid lease released or superseded');
          return success({ kind: 'cpu' as const, values: new Float32Array(values) });
        },
        release() {
          released = true;
        },
      });
    },
    passTimings: () =>
      !disposed && status.phase === 'ready' && timestampQuery ? timings.map((timing) => ({ ...timing })) : [],
    setRotation(radiansPerSecond) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('rotation')) return refusal('unsupported', 'Tank rotation requires rotation');
      const checked = tankClock.setRotation(radiansPerSecond, tick);
      if (!checked.ok) return checked;
      rotation = radiansPerSecond;
      publish({});
      return success(undefined);
    },
    tankMotion: () => tankClock.at(tick),
    pointer(event, tool) {
      if (ready().ok === false) return;
      events.push({ kind: 'pointer', tool, phase: event.phase });
      if (tool !== 'grab') return;
      const first = [...bodies.values()][0];
      if (!first) return;
      const held = event.phase === 'start' || event.phase === 'move';
      if (first.held !== held) {
        bodies.set(first.id, { ...first, held });
        publish({});
      }
    },
    command(command) {
      const state = ready();
      if (!state.ok) return state;
      if (command.kind === 'dye' && !has('dye'))
        return refusal('unsupported', 'Dye is not supported by this runtime');
      if (command.kind === 'grab' && !bodies.has(command.bodyId))
        return refusal('invalid-input', 'Unknown body');
      events.push({ kind: 'command', command: command.kind });
      return success(undefined);
    },
    addBody(request: AddBodyRequest) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('bodies')) return refusal('unsupported', 'Bodies are not supported by this runtime');
      if (bodies.size >= LIQUID_LIMITS.maxBodies)
        return refusal('budget', `At most ${LIQUID_LIMITS.maxBodies} bodies`);
      const checked = checkBodyRequest(request);
      if (!checked.ok) return checked;
      const id = `body-${nextBody++}`;
      const massKg = request.densityKgPerM3 * bodyVolumeM3(request.shape, request.sizeMetres);
      bodies.set(id, {
        id,
        shape: request.shape,
        sizeMetres: request.sizeMetres,
        massKg,
        densityKgPerM3: request.densityKgPerM3,
        held: false,
        ...(request.materialId ? { materialId: request.materialId } : {}),
        ...(request.label ? { label: request.label } : {}),
      });
      positions.set(id, [...(request.positionMetres ?? [0, 0.18, 0])]);
      publish({});
      return success(id);
    },
    setBody(id, patch) {
      const state = ready();
      if (!state.ok) return state;
      const body = bodies.get(id);
      if (!body) return refusal('invalid-input', 'Unknown body');
      // As the APIC runtime: a catalogue material brings its density; an explicit density wins.
      const solid = patch.materialId === undefined ? null : solidById(patch.materialId);
      if (patch.materialId !== undefined && !solid) return refusal('invalid-input', 'Unknown material');
      const requested = patch.densityKgPerM3 ?? solid?.densityKgPerM3.value;
      if (requested === undefined) return success(undefined);
      const density = checkDensity(requested);
      if (!density.ok) return density;
      bodies.set(id, {
        ...body,
        densityKgPerM3: density.value,
        massKg: density.value * bodyVolumeM3(body.shape, body.sizeMetres),
        ...(solid ? { materialId: solid.id } : {}),
      });
      publish({});
      return success(undefined);
    },
    removeBody(id) {
      const state = ready();
      if (!state.ok) return state;
      if (!bodies.delete(id)) return refusal('invalid-input', 'Unknown body');
      positions.delete(id);
      if (selection === id) selection = null;
      publish({});
      return success(undefined);
    },
    liftBody(id) {
      const state = ready();
      if (!state.ok) return state;
      if (!bodies.has(id)) return refusal('invalid-input', 'Unknown body');
      events.push({ kind: 'command', command: 'impulse' });
      return success(undefined);
    },
    makeWave(strength) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('waves')) return refusal('unsupported', 'Waves are not supported by this runtime');
      if (!Number.isFinite(strength) || strength < 0 || strength > 1)
        return refusal('invalid-input', 'Wave strength must be within 0–1');
      events.push({ kind: 'command', command: 'impulse' });
      return success(undefined);
    },
    setGravity(gravity) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('gravity-vector'))
        return refusal('unsupported', 'Gravity changes are not supported by this runtime');
      if (!gravity.every(Number.isFinite) || Math.hypot(...gravity) > 100)
        return refusal('invalid-input', 'Gravity must be finite and at most 100 m/s²');
      return success(undefined);
    },
    // Fictitious top-down 600×400 CSS viewport: x/z span 0.6/0.4 m, resting water y = 0.18 m.
    // Zoom scales distance from [300, 200]; this is a UI fixture, not a physical camera.
    pickWorld(css) {
      if (!ready().ok || !finiteVec(css, 2) || css[0] < 0 || css[0] > 600 || css[1] < 0 || css[1] > 400)
        return null;
      const x = ((css[0] - 300) * zoom) / 1000,
        z = ((css[1] - 200) * zoom) / 1000;
      return Math.abs(x) <= 0.3 && Math.abs(z) <= 0.2 ? [x, 0.18, z] : null;
    },
    bodyAt(css) {
      const point = handle.pickWorld(css);
      if (!point) return null;
      // The highest body wins; ties retain insertion order.
      let hit: string | null = null,
        height = -Infinity;
      for (const body of bodies.values()) {
        const p = positions.get(body.id)!;
        if (Math.hypot(point[0] - p[0], point[2] - p[2]) <= body.sizeMetres && p[1] > height) {
          hit = body.id;
          height = p[1];
        }
      }
      return hit;
    },
    zoom(factor) {
      if (
        ready().ok &&
        Number.isFinite(factor) &&
        factor > 0 &&
        Number.isFinite(zoom * factor) &&
        zoom * factor > 0
      )
        zoom *= factor;
    },
    setSelection(id) {
      const state = ready();
      if (!state.ok) return state;
      if (id !== null && !bodies.has(id)) return refusal('invalid-input', 'Unknown body');
      selection = id;
      publish({});
      return success(undefined);
    },
    setFields(value) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('gravity-fields')) return refusal('unsupported', 'Fields require gravity-fields');
      const checked = checkFields(value);
      if (!checked.ok) return checked;
      fields = structuredClone(checked.value);
      publish({});
      return success(undefined);
    },
    moveField(id, centerMetres) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('gravity-fields')) return refusal('unsupported', 'Fields require gravity-fields');
      if (!fields.some((f) => f.id === id) || !finiteVec(centerMetres, 3))
        return refusal('invalid-input', 'Unknown field or invalid centre');
      fields = fields.map((f) => (f.id === id ? { ...f, centerMetres: [...centerMetres] } : f));
      publish({});
      return success(undefined);
    },
    setWaveMaker(value) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('wave-maker')) return refusal('unsupported', 'Piston requires wave-maker');
      const result = waveMakerClock.set(value, tick);
      if (!result.ok) return result;
      publish({});
      return success(undefined);
    },
    pulseWaveMaker(value) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('wave-maker')) return refusal('unsupported', 'Piston requires wave-maker');
      const result = waveMakerClock.pulse(value, tick);
      if (!result.ok) return result;
      publish({});
      return success(undefined);
    },
    setOverflow(open) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('overflow')) return refusal('unsupported', 'An open rim requires overflow');
      overflowOpen = open;
      publish({});
      return success(undefined);
    },
    setShake(value) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('shake')) return refusal('unsupported', 'Shake requires shake');
      const checked = checkShake(value);
      if (!checked.ok) return checked;
      tankClock.setShake(checked.value, tick);
      shake = structuredClone(checked.value);
      publish({});
      return success(undefined);
    },
    setLight(value) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('caustics')) return refusal('unsupported', 'Light requires caustics');
      const checked = checkLight(value);
      if (!checked.ok) return checked;
      light = structuredClone(checked.value);
      publish({});
      return success(undefined);
    },
    light: () => structuredClone(light),
    async captureImage() {
      const state = ready();
      if (!state.ok) return state;
      return success(new Blob([FAKE_PNG], { type: 'image/png' }));
    },
    pour(request) {
      const state = ready();
      if (!state.ok) return state;
      const checked = checkPour(request);
      if (!checked.ok) return checked;
      if (!materialIds.has(request.materialId)) return refusal('invalid-input', 'Unknown liquid material');
      if (emitters.size >= LIQUID_LIMITS.pour.maxEmitters)
        return refusal('busy', 'At most four active emitters');
      if (highWater === capacity) return refusal('budget', 'Particle reservoir exhausted');
      const id = `pour-${nextEmitter++}`;
      const copy = structuredClone(checked.value);
      emitters.set(id, { request: copy, startTick: tick, bubbles: 0, emitted: 0 });
      if (copy.velocityMPerSecond) lastJet = jetDescriptor(id, copy);
      queueEvent({
        kind: 'pour',
        tick,
        rateLitresPerSecond: copy.rateLitresPerSecond,
        positionMetres: [...copy.positionMetres],
      });
      publish({});
      return success(id);
    },
    stopPour(id) {
      const state = ready();
      if (!state.ok) return state;
      const emitter = emitters.get(id);
      if (!emitter) return refusal('invalid-input', 'Unknown pour emitter');
      emitters.delete(id);
      queueEvent({
        kind: 'pour',
        tick,
        rateLitresPerSecond: 0,
        positionMetres: [...emitter.request.positionMetres],
      });
      publish({});
      return success(undefined);
    },
    paintDye(request) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('dye')) return refusal('unsupported', 'Dye requires dye');
      const checked = checkDye(request);
      if (!checked.ok) return checked;
      dyePaints.push(structuredClone(checked.value));
      events.push({ kind: 'command', command: 'dye' });
      return success(undefined);
    },
    time: () => time,
    setTime(patch) {
      const state = ready();
      if (!state.ok) return state;
      if (patch.rate !== undefined && !isPlaybackRate(patch.rate))
        return refusal('invalid-input', 'Unsupported playback rate');
      if (patch.paused !== undefined && typeof patch.paused !== 'boolean')
        return refusal('invalid-input', 'paused must be boolean');
      time = {
        ...time,
        ...(patch.paused === undefined ? {} : { paused: patch.paused }),
        ...(patch.rate === undefined ? {} : { rate: patch.rate as PlaybackRate }),
      };
      publish({});
      return success(undefined);
    },
    step() {
      const state = ready();
      if (!state.ok) return state;
      if (!time.paused) return refusal('busy', 'Pause before stepping');
      advanceTicks(1);
      publish({});
      flushEvents();
      return success(undefined);
    },
    rewind(seconds) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('rewind')) return refusal('unsupported', 'Rewind is not supported by this runtime');
      if (emitters.size) return refusal('unsupported', 'Rewind of active fake pour emitters is unavailable');
      if (!Number.isFinite(seconds) || seconds <= 0)
        return refusal('invalid-input', 'Rewind duration must be positive');
      const ticks = Math.round(seconds / SIM_QUANTUM_SECONDS);
      if (tick - ticks < oldestTick) return refusal('budget', 'Not enough history');
      tick -= ticks;
      publish({});
      return success(undefined);
    },
    advance(displaySeconds) {
      if (disposed || status.phase !== 'ready' || !Number.isFinite(displaySeconds) || displaySeconds < 0)
        return;
      if (time.paused || displaySeconds === 0) {
        flushEvents();
        return;
      }
      const nextDebt = debt + displaySeconds * time.rate;
      const ticks = Math.floor(nextDebt / SIM_QUANTUM_SECONDS + 1e-9);
      if (!Number.isSafeInteger(ticks) || !Number.isSafeInteger(tick + ticks)) return;
      debt = nextDebt;
      if (!ticks) {
        flushEvents();
        return;
      }
      debt -= ticks * SIM_QUANTUM_SECONDS;
      advanceTicks(ticks);
      publish({});
      flushEvents();
    },
    dispose() {
      disposed = true;
      listeners.clear();
      progressListeners.clear();
      eventListeners.clear();
      pendingEvents = [];
      emitters.clear();
      dyePaints.length = 0;
      objectiveListeners.clear();
    },
  };
  return handle;
}
