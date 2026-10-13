import { refusal, success, type Result } from '../contracts/common';
import type { ParamRegistry } from '../params/registry';
import type { SceneDoc4 } from '../scene-v2/types';
import type { RadialGrid3d } from './radialGridForce3d';
import { runExteriorMpm3dTimePlan, type ExteriorMpm3dAcceptedStep,
  type Mpm3dTimeStop } from './time3d';
import type { Transfer3dLimits, TransferParticle3d } from './transfer3d';

export interface ExteriorMpm3dFrameState {
  readonly particles: readonly TransferParticle3d[];
  readonly debtSeconds: number;
  readonly completedSeconds: number;
  readonly tick: number;
}
export interface ExteriorMpm3dAcceptedFrameStep {
  readonly tick: number;
  readonly seconds: number;
  readonly before: readonly TransferParticle3d[];
  readonly after: readonly TransferParticle3d[];
}
export interface ExteriorMpm3dFrameExecution {
  readonly state: ExteriorMpm3dFrameState;
  readonly requestedSeconds: number;
  readonly encodedSeconds: number;
  readonly returnedSeconds: number;
  readonly accepted: readonly ExteriorMpm3dAcceptedFrameStep[];
  readonly budgetUsed: boolean;
  readonly stop: Mpm3dTimeStop | null;
}
export type ExteriorMpm3dFrameStep = (packet: Parameters<ExteriorMpm3dAcceptedStep>[0],
  source: readonly TransferParticle3d[], tick: number) => ReturnType<ExteriorMpm3dAcceptedStep>;

/**
 * Advance one display-frame request using independently admitted physics steps.
 * Returned time is debt, never silently simulated or discarded. The callback must
 * keep its published GPU source intact until this function accepts the candidate;
 * tick identifies the candidate buffer in a two-slot pilot.
 */
export async function advanceExteriorMpm3dFrame(scene: SceneDoc4, registry: ParamRegistry,
  grid: RadialGrid3d, state: ExteriorMpm3dFrameState, limits: Transfer3dLimits,
  frameSeconds: number, maxSubsteps: number, step: ExteriorMpm3dFrameStep,
  maxSolverStepSeconds?: number): Promise<Result<ExteriorMpm3dFrameExecution>> {
  if (!state || !Number.isFinite(state.debtSeconds) || state.debtSeconds < 0
    || !Number.isFinite(state.completedSeconds) || state.completedSeconds < 0
    || !Number.isSafeInteger(state.tick) || state.tick < 0
    || !Number.isFinite(frameSeconds) || frameSeconds < 0
    || !Number.isSafeInteger(maxSubsteps) || maxSubsteps < 1
    || state.tick + maxSubsteps > Number.MAX_SAFE_INTEGER
    || typeof step !== 'function') {
    return refusal('invalid-input', 'Invalid exterior MPM frame state or budget');
  }
  const requestedSeconds = state.debtSeconds + frameSeconds;
  if (!Number.isFinite(requestedSeconds)
    || !Number.isFinite(state.completedSeconds + requestedSeconds)) {
    return refusal('budget', 'Exterior MPM time budget overflow');
  }
  let particles = state.particles, debtSeconds = requestedSeconds;
  let encodedSeconds = 0, stop: Mpm3dTimeStop | null = null;
  const accepted: ExteriorMpm3dAcceptedFrameStep[] = [];
  for (let index = 0; index < maxSubsteps; index++) {
    const before = particles;
    const execution = await runExteriorMpm3dTimePlan(scene, registry, grid,
      particles, limits, debtSeconds, 1,
      (packet, source) => step(packet, source, state.tick + accepted.length),
      maxSolverStepSeconds);
    if (!execution.ok) {
      if (!accepted.length) return execution;
      stop = { kind: 'admission', code: execution.code, detail: execution.detail };
      break;
    }
    debtSeconds = execution.value.plan.returnedSeconds;
    if (execution.value.stop) { stop = execution.value.stop; break; }
    if (execution.value.plan.substeps === 0) break;
    particles = execution.value.particles;
    const seconds = execution.value.plan.encodedSeconds;
    encodedSeconds += seconds;
    accepted.push(Object.freeze({ tick: state.tick + accepted.length,
      seconds, before, after: particles }));
  }
  const completedSeconds = state.completedSeconds + encodedSeconds;
  const next = Object.freeze({ particles, debtSeconds, completedSeconds,
    tick: state.tick + accepted.length });
  return success(Object.freeze({ state: next, requestedSeconds, encodedSeconds,
    returnedSeconds: debtSeconds, accepted: Object.freeze(accepted),
    budgetUsed: accepted.length === maxSubsteps, stop }));
}
