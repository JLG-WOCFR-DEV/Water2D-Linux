import { refusal, success, type Result, type Vec3 } from '../contracts/common';
import type { SimCommand } from '../contracts/simulation';
import type { ToolPointerEvent } from '../contracts/tools';

/**
 * UI-facing liquid runtime API (plan V2, V2-01). Consumers (UI, tools, play) depend on this
 * file and on `fake.ts` only; the GPU runtime implements the same handle in V2-14.
 * Incompatible changes increment LIQUID_API_VERSION and update the fake in the same commit.
 */
export const LIQUID_API_VERSION = 3 as const; // v2 : liftBody ; v3 (15 octobre) : makeWave, setGravity

export const LOAD_STAGES = ['adapter', 'pipelines', 'scene', 'first-frame', 'ready'] as const;
export type LoadStage = typeof LOAD_STAGES[number];
/** `fraction` is in [0, 1] and never decreases within one load; `ready` always reports 1. */
export interface LoadProgress { readonly stage: LoadStage; readonly fraction: number }

/** Closed list used by content `requires`; a runtime advertises what it really supports. */
export const LIQUID_CAPABILITIES = [
  'bodies', 'waves', 'rewind', 'gravity-vector', 'gravity-fields', 'shake', 'rotation',
  'caustics', 'underwater', 'dye', 'salinity', 'surface-tension', 'viscosity', 'oil',
  'diffuse', 'audio-events', 'overflow', 'objectives',
] as const;
export type LiquidCapability = typeof LIQUID_CAPABILITIES[number];

export type LiquidPhase = 'loading' | 'ready' | 'fault';
export type LiquidBackendKind = 'mpm' | 'pbf' | 'fake';
export type BodyShape = 'sphere' | 'box' | 'capsule';
export type LiquidTool = 'stir' | 'grab' | 'orbit';
export const PLAYBACK_RATES = [1, 0.5, 0.25, 0.1] as const;
export type PlaybackRate = typeof PLAYBACK_RATES[number];

export interface BodyInfo {
  readonly id: string;
  readonly shape: BodyShape;
  /** Sphere/capsule radius or box half-extent, metres. */
  readonly sizeMetres: number;
  readonly massKg: number;
  readonly densityKgPerM3: number;
  readonly held: boolean;
}

export interface LiquidStatus {
  readonly phase: LiquidPhase;
  readonly backend: LiquidBackendKind;
  readonly particles: number;
  readonly bodies: readonly BodyInfo[];
  /** Completed simulated time; independent of display frame rate. */
  readonly simSeconds: number;
  readonly tick: number;
  readonly capabilities: readonly LiquidCapability[];
  /** Density of the liquid at rest, used by the UI to predict float/sink. */
  readonly liquidDensityKgPerM3: number;
  readonly error?: string;
}

export interface TimeControl {
  readonly paused: boolean;
  readonly rate: PlaybackRate;
  /** Simulated seconds that `rewind` can currently restore; 0 without the `rewind` capability. */
  readonly rewindAvailableSeconds: number;
}

export interface AddBodyRequest {
  readonly shape: BodyShape;
  readonly sizeMetres: number;
  readonly densityKgPerM3: number;
  /** Omitted: the runtime drops the body above the tank centre. */
  readonly positionMetres?: Vec3;
}

export interface LiquidRuntimeHandle {
  readonly apiVersion: typeof LIQUID_API_VERSION;
  status(): LiquidStatus;
  /** Called after every status change; returns an idempotent unsubscribe. */
  subscribe(listener: (status: LiquidStatus) => void): () => void;
  /** Immediately replays the latest progress, then each new one; returns an unsubscribe. */
  onProgress(listener: (progress: LoadProgress) => void): () => void;
  /** Gesture input; timestamps are input timing only, never a simulation step. */
  pointer(event: ToolPointerEvent, tool: LiquidTool): void;
  command(command: SimCommand): Result<void>;
  addBody(request: AddBodyRequest): Result<string>;
  setBody(id: string, patch: { readonly densityKgPerM3?: number }): Result<void>;
  removeBody(id: string): Result<void>;
  /** Brings a body back to the free surface above its current horizontal position, at rest. */
  liftBody(id: string): Result<void>;
  /** Launches a wave from the left wall; strength in [0, 1]. Requires the `waves` capability. */
  makeWave(strength: number): Result<void>;
  /** Gravity in m/s², any direction including zero. Requires `gravity-vector`. */
  setGravity(gravityMPerSecond2: Vec3): Result<void>;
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
} as const;

export const SIM_QUANTUM_SECONDS = 1 / 120;

export function checkDensity(value: number): Result<number> {
  const { min, max } = LIQUID_LIMITS.densityKgPerM3;
  return Number.isFinite(value) && value >= min && value <= max ? success(value)
    : refusal('invalid-input', `Density must be within ${min}–${max} kg/m³`);
}

export function checkBodyRequest(request: AddBodyRequest): Result<AddBodyRequest> {
  const { min, max } = LIQUID_LIMITS.bodySizeMetres;
  if (!['sphere', 'box', 'capsule'].includes(request.shape)) return refusal('invalid-input', 'Unknown body shape');
  if (!Number.isFinite(request.sizeMetres) || request.sizeMetres < min || request.sizeMetres > max) return refusal('invalid-input', `Body size must be within ${min}–${max} m`);
  const density = checkDensity(request.densityKgPerM3);
  if (!density.ok) return density;
  if (request.positionMetres && !request.positionMetres.every(Number.isFinite)) return refusal('invalid-input', 'Body position must be finite');
  return success(request);
}

/** Volume used for the reported mass; a capsule is a sphere-capped cylinder of height 2r. */
export function bodyVolumeM3(shape: BodyShape, sizeMetres: number): number {
  const r = sizeMetres;
  if (shape === 'sphere') return 4 / 3 * Math.PI * r ** 3;
  if (shape === 'box') return (2 * r) ** 3;
  return 4 / 3 * Math.PI * r ** 3 + Math.PI * r * r * 2 * r;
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
