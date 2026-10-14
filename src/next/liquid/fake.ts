import { refusal, success, type Result } from '../contracts/common';
import type { SimCommand } from '../contracts/simulation';
import type { ToolPointerEvent } from '../contracts/tools';
import {
  LIQUID_API_VERSION, LIQUID_LIMITS, LOAD_STAGES, SIM_QUANTUM_SECONDS, bodyVolumeM3, checkBodyRequest, checkDensity,
  isPlaybackRate, type AddBodyRequest, type BodyInfo, type LiquidCapability, type LiquidRuntimeHandle, type LiquidStatus,
  type LiquidTool, type LoadProgress, type LoadStage, type PlaybackRate, type TimeControl,
} from './api';

export interface LiquidRuntimeFakeOptions {
  /** Runs deferred loading steps; defaults to `queueMicrotask`. Tests may pass a manual queue. */
  readonly schedule?: (task: () => void) => void;
  readonly capabilities?: readonly LiquidCapability[];
  /** Fault instead of reaching this stage, to exercise error UI. */
  readonly failAt?: LoadStage;
  readonly particles?: number;
  readonly liquidDensityKgPerM3?: number;
}

export type FakeEvent = { readonly kind: 'pointer'; readonly tool: LiquidTool; readonly phase: ToolPointerEvent['phase'] }
  | { readonly kind: 'command'; readonly command: SimCommand['kind'] };

export interface LiquidRuntimeFake extends LiquidRuntimeHandle {
  /** Advances display time; simulated time follows pause/rate in fixed quanta, like the real runtime. */
  advance(displaySeconds: number): void;
  readonly events: readonly FakeEvent[];
}

const DEFAULT_CAPABILITIES: readonly LiquidCapability[] = ['bodies', 'waves', 'rewind'];

/** CPU-only, deterministic stand-in for the GPU runtime. No physics: it tracks state and contracts. */
export function createLiquidRuntimeFake(options: LiquidRuntimeFakeOptions = {}): LiquidRuntimeFake {
  const schedule = options.schedule ?? queueMicrotask;
  const listeners = new Set<(status: LiquidStatus) => void>();
  const progressListeners = new Set<(progress: LoadProgress) => void>();
  const events: FakeEvent[] = [];
  const bodies = new Map<string, BodyInfo>();
  const liquidDensity = options.liquidDensityKgPerM3 ?? 1000;
  let nextBody = 1, disposed = false, debt = 0, tick = 0, oldestTick = 0;
  let progress: LoadProgress = { stage: 'adapter', fraction: 0 };
  let time: TimeControl = { paused: false, rate: 1, rewindAvailableSeconds: 0 };
  let status: LiquidStatus = {
    phase: 'loading', backend: 'fake', particles: 0, bodies: [], simSeconds: 0, tick: 0,
    capabilities: [...(options.capabilities ?? DEFAULT_CAPABILITIES)], liquidDensityKgPerM3: liquidDensity,
  };
  const has = (capability: LiquidCapability) => status.capabilities.includes(capability);
  const rewindWindow = () => has('rewind') ? Math.min(LIQUID_LIMITS.rewindMaxSeconds, (tick - oldestTick) * SIM_QUANTUM_SECONDS) : 0;
  const publish = (patch: Partial<LiquidStatus>) => {
    if (disposed) return;
    status = { ...status, ...patch, bodies: [...bodies.values()], simSeconds: tick * SIM_QUANTUM_SECONDS, tick };
    time = { ...time, rewindAvailableSeconds: rewindWindow() };
    for (const listener of [...listeners]) listener(status);
  };
  const emitProgress = (next: LoadProgress) => {
    progress = next;
    for (const listener of [...progressListeners]) listener(progress);
  };
  const ready = (): Result<void> => disposed ? refusal('disposed', 'Runtime disposed')
    : status.phase !== 'ready' ? refusal('busy', `Runtime is ${status.phase}`) : success(undefined);
  const advanceTicks = (count: number) => {
    tick += count;
    oldestTick = Math.max(oldestTick, tick - Math.round(LIQUID_LIMITS.rewindMaxSeconds / SIM_QUANTUM_SECONDS));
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
    get events() { return events; },
    status: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    onProgress(listener) {
      progressListeners.add(listener);
      listener(progress);
      return () => { progressListeners.delete(listener); };
    },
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
      if (command.kind === 'dye' && !has('dye')) return refusal('unsupported', 'Dye is not supported by this runtime');
      if (command.kind === 'grab' && !bodies.has(command.bodyId)) return refusal('invalid-input', 'Unknown body');
      events.push({ kind: 'command', command: command.kind });
      return success(undefined);
    },
    addBody(request: AddBodyRequest) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('bodies')) return refusal('unsupported', 'Bodies are not supported by this runtime');
      if (bodies.size >= LIQUID_LIMITS.maxBodies) return refusal('budget', `At most ${LIQUID_LIMITS.maxBodies} bodies`);
      const checked = checkBodyRequest(request);
      if (!checked.ok) return checked;
      const id = `body-${nextBody++}`;
      const massKg = request.densityKgPerM3 * bodyVolumeM3(request.shape, request.sizeMetres);
      bodies.set(id, { id, shape: request.shape, sizeMetres: request.sizeMetres, massKg, densityKgPerM3: request.densityKgPerM3, held: false });
      publish({});
      return success(id);
    },
    setBody(id, patch) {
      const state = ready();
      if (!state.ok) return state;
      const body = bodies.get(id);
      if (!body) return refusal('invalid-input', 'Unknown body');
      if (patch.densityKgPerM3 === undefined) return success(undefined);
      const density = checkDensity(patch.densityKgPerM3);
      if (!density.ok) return density;
      bodies.set(id, { ...body, densityKgPerM3: density.value, massKg: density.value * bodyVolumeM3(body.shape, body.sizeMetres) });
      publish({});
      return success(undefined);
    },
    removeBody(id) {
      const state = ready();
      if (!state.ok) return state;
      if (!bodies.delete(id)) return refusal('invalid-input', 'Unknown body');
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
      if (!Number.isFinite(strength) || strength < 0 || strength > 1) return refusal('invalid-input', 'Wave strength must be within 0–1');
      events.push({ kind: 'command', command: 'impulse' });
      return success(undefined);
    },
    setGravity(gravity) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('gravity-vector')) return refusal('unsupported', 'Gravity changes are not supported by this runtime');
      if (!gravity.every(Number.isFinite) || Math.hypot(...gravity) > 100) return refusal('invalid-input', 'Gravity must be finite and at most 100 m/s²');
      return success(undefined);
    },
    time: () => time,
    setTime(patch) {
      const state = ready();
      if (!state.ok) return state;
      if (patch.rate !== undefined && !isPlaybackRate(patch.rate)) return refusal('invalid-input', 'Unsupported playback rate');
      if (patch.paused !== undefined && typeof patch.paused !== 'boolean') return refusal('invalid-input', 'paused must be boolean');
      time = { ...time, ...(patch.paused === undefined ? {} : { paused: patch.paused }), ...(patch.rate === undefined ? {} : { rate: patch.rate as PlaybackRate }) };
      publish({});
      return success(undefined);
    },
    step() {
      const state = ready();
      if (!state.ok) return state;
      if (!time.paused) return refusal('busy', 'Pause before stepping');
      advanceTicks(1);
      publish({});
      return success(undefined);
    },
    rewind(seconds) {
      const state = ready();
      if (!state.ok) return state;
      if (!has('rewind')) return refusal('unsupported', 'Rewind is not supported by this runtime');
      if (!Number.isFinite(seconds) || seconds <= 0) return refusal('invalid-input', 'Rewind duration must be positive');
      const ticks = Math.round(seconds / SIM_QUANTUM_SECONDS);
      if (tick - ticks < oldestTick) return refusal('budget', 'Not enough history');
      tick -= ticks;
      publish({});
      return success(undefined);
    },
    advance(displaySeconds) {
      if (disposed || status.phase !== 'ready' || time.paused || !(displaySeconds > 0)) return;
      debt += displaySeconds * time.rate;
      const ticks = Math.floor(debt / SIM_QUANTUM_SECONDS + 1e-9);
      if (!ticks) return;
      debt -= ticks * SIM_QUANTUM_SECONDS;
      advanceTicks(ticks);
      publish({});
    },
    dispose() {
      disposed = true;
      listeners.clear();
      progressListeners.clear();
    },
  };
  return handle;
}
