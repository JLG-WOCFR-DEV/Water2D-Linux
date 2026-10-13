import { refusal, success, type RefusalCode, type Result, type Vec3 } from '../contracts/common';
import { planTime } from '../contracts/time';
import type { TimePlan } from '../contracts/simulation';
import type { ParamRegistry } from '../params/registry';
import type { SceneDoc4 } from '../scene-v2/types';
import type { GridImpulse3d, RadialGrid3d } from './radialGridForce3d';
import { mpm3dStabilityBound, type Mpm3dStability } from './stability3d';
import { packExteriorMpm3d, type PackedExteriorMpm3d } from './exteriorBox3d';
import { packTransfer3d, type PackedTransfer3d, type Transfer3dLimits,
  type TransferParticle3d } from './transfer3d';

export interface Mpm3dTimeAdmissionFor<Packet> {
  readonly stability: Mpm3dStability;
  /** Upper schedule only: each later step still needs admission on its new state. */
  readonly plan: TimePlan;
  /** Null means no GPU step may be encoded; all requested time is returned. */
  readonly firstStepPacket: Packet | null;
}
export type Mpm3dTimeAdmission = Mpm3dTimeAdmissionFor<PackedTransfer3d>;
export type ExteriorMpm3dTimeAdmission = Mpm3dTimeAdmissionFor<PackedExteriorMpm3d>;

export interface Mpm3dTimeStop {
  readonly kind: 'bound-tightened' | 'admission' | 'step' | 'candidate';
  readonly code: RefusalCode;
  readonly detail: string;
}
export interface Mpm3dTimeExecution {
  readonly plan: TimePlan;
  readonly particles: readonly TransferParticle3d[];
  readonly stop: Mpm3dTimeStop | null;
}
export type Mpm3dAcceptedStep = (packet: PackedTransfer3d,
  source: readonly TransferParticle3d[], stepIndex: number) =>
  Promise<Result<readonly TransferParticle3d[]>> | Result<readonly TransferParticle3d[]>;
export type ExteriorMpm3dAcceptedStep = (packet: PackedExteriorMpm3d,
  source: readonly TransferParticle3d[], stepIndex: number) =>
  Promise<Result<readonly TransferParticle3d[]>> | Result<readonly TransferParticle3d[]>;
type PacketPacker<Packet> = (scene: SceneDoc4, registry: ParamRegistry, grid: RadialGrid3d,
  dtSeconds: number, particles: readonly TransferParticle3d[], limits: Transfer3dLimits) => Result<Packet>;
type AcceptedStep<Packet> = (packet: Packet, source: readonly TransferParticle3d[],
  stepIndex: number) => Promise<Result<readonly TransferParticle3d[]>> | Result<readonly TransferParticle3d[]>;

/** CPU reference for a future GPU reduction; caller must refresh the bound after each accepted step. */
function planWithPacker<Packet>(scene: SceneDoc4, registry: ParamRegistry, grid: RadialGrid3d,
  particles: readonly TransferParticle3d[], limits: Transfer3dLimits, requestedSeconds: number,
  maxSubsteps: number, pack: PacketPacker<Packet>,
  maxSolverStepSeconds?: number): Result<Mpm3dTimeAdmissionFor<Packet>> {
  if (maxSolverStepSeconds !== undefined
    && (!Number.isFinite(maxSolverStepSeconds) || maxSolverStepSeconds <= 0)) {
    return refusal('invalid-input', 'Invalid solver timestep ceiling');
  }
  const stability = mpm3dStabilityBound(scene, grid, particles, limits);
  if (!stability.ok) return stability;
  const admittedDt = Math.min(stability.value.stabilityDtSeconds,
    maxSolverStepSeconds ?? Infinity);
  const plan = planTime(requestedSeconds, admittedDt, maxSubsteps);
  if (!plan.ok) return plan;
  // Validate the whole scene/particle packet even when the caller has less than one quantum.
  const admissionDt = plan.value.substeps ? plan.value.substepSeconds
    : Math.min(0.001, admittedDt * 0.5);
  const packet = pack(scene, registry, grid, admissionDt, particles, limits);
  if (!packet.ok) return packet;
  return success(Object.freeze({ stability: stability.value, plan: plan.value,
    firstStepPacket: plan.value.substeps ? packet.value : null }));
}

export function planMpm3dTime(scene: SceneDoc4, registry: ParamRegistry, grid: RadialGrid3d,
  particles: readonly TransferParticle3d[], limits: Transfer3dLimits, requestedSeconds: number,
  maxSubsteps: number, maxSolverStepSeconds?: number): Result<Mpm3dTimeAdmission> {
  return planWithPacker(scene, registry, grid, particles, limits, requestedSeconds,
    maxSubsteps, packTransfer3d, maxSolverStepSeconds);
}

/** Exterior scenes need a packet that includes transfer, radial force and collider uniforms. */
export function planExteriorMpm3dTime(scene: SceneDoc4, registry: ParamRegistry, grid: RadialGrid3d,
  particles: readonly TransferParticle3d[], limits: Transfer3dLimits, requestedSeconds: number,
  maxSubsteps: number, maxSolverStepSeconds?: number,
  impulses: readonly GridImpulse3d[] = []): Result<ExteriorMpm3dTimeAdmission> {
  return planWithPacker(scene, registry, grid, particles, limits, requestedSeconds,
    maxSubsteps, (inputScene, inputRegistry, inputGrid, dt, inputParticles, inputLimits) =>
      packExteriorMpm3d(inputScene, inputRegistry, inputGrid, dt, inputParticles, inputLimits, impulses),
    maxSolverStepSeconds);
}

/**
 * CPU reference for a transactional multipass pilot. The callback must leave source unchanged
 * and return a new, GPU-accepted candidate; this function never publishes GPU buffers.
 * All accepted steps use one f32 quantum so the frozen TimePlan contract remains valid.
 * A tighter bound, refused step or invalid candidate returns the unused time to the caller.
 */
async function runWithPacker<Packet>(scene: SceneDoc4, registry: ParamRegistry, grid: RadialGrid3d,
  particles: readonly TransferParticle3d[], limits: Transfer3dLimits, requestedSeconds: number,
  maxSubsteps: number, acceptedStep: AcceptedStep<Packet>,
  pack: PacketPacker<Packet>, maxSolverStepSeconds?: number): Promise<Result<Mpm3dTimeExecution>> {
  if (typeof acceptedStep !== 'function') return refusal('invalid-input', 'Missing MPM 3D step callback');
  const admission = planWithPacker(scene, registry, grid, particles, limits,
    requestedSeconds, maxSubsteps, pack, maxSolverStepSeconds);
  if (!admission.ok) return admission;
  const quantum = admission.value.plan.substepSeconds;
  let current = particles, accepted = 0, stop: Mpm3dTimeStop | null = null;
  for (let index = 0; index < admission.value.plan.substeps; index++) {
    const bound = mpm3dStabilityBound(scene, grid, current, limits);
    if (!bound.ok) { stop = { kind: 'admission', code: bound.code, detail: bound.detail }; break; }
    if (quantum > Math.min(bound.value.stabilityDtSeconds, maxSolverStepSeconds ?? Infinity)) {
      stop = { kind: 'bound-tightened', code: 'budget', detail: 'Current state needs a smaller MPM 3D step' };
      break;
    }
    const packet = index === 0 ? success(admission.value.firstStepPacket)
      : pack(scene, registry, grid, quantum, current, limits);
    if (!packet.ok) {
      stop = { kind: 'admission', code: packet.code, detail: packet.detail };
      break;
    }
    if (!packet.value) return refusal('faulted', 'Missing first MPM 3D step packet');
    // Give the GPU adapter a detached input so a failing callback cannot mutate
    // the last admitted state through a writable particle or nested vector.
    const callbackSource = current.map(particle => ({ ...particle,
      positionMetres: [...particle.positionMetres] as Vec3,
      velocityMPerSecond: [...particle.velocityMPerSecond] as Vec3,
      affine: [...particle.affine], deformation: [...particle.deformation] }));
    let outcome: Result<readonly TransferParticle3d[]>;
    try { outcome = await acceptedStep(packet.value, callbackSource, index); }
    catch (error) {
      stop = { kind: 'step', code: 'faulted',
        detail: `MPM 3D step callback threw before publication: ${error instanceof Error ? error.message : String(error)}` };
      break;
    }
    if (!outcome.ok) { stop = { kind: 'step', code: outcome.code, detail: outcome.detail }; break; }
    // This pilot has no emitters. A candidate may move water across the rim, but
    // cannot create or discard a particle (or change its fixed mass/volume).
    if (!Array.isArray(outcome.value) || outcome.value.length !== current.length
      || outcome.value.some((particle, slot) => !particle
        || Math.fround(particle.massKg) !== Math.fround(current[slot].massKg)
        || Math.fround(particle.restVolumeM3) !== Math.fround(current[slot].restVolumeM3))) {
      stop = { kind: 'candidate', code: 'invalid-input',
        detail: 'MPM 3D candidate changed particle count, mass or rest volume' };
      break;
    }
    const candidateBound = mpm3dStabilityBound(scene, grid, outcome.value, limits);
    if (!candidateBound.ok) {
      stop = { kind: 'candidate', code: candidateBound.code, detail: candidateBound.detail };
      break;
    }
    const candidateDt = Math.min(candidateBound.value.stabilityDtSeconds,
      maxSolverStepSeconds ?? Infinity);
    const probe = planTime(candidateDt, candidateDt, 1);
    if (!probe.ok || !probe.value.substeps) {
      stop = { kind: 'candidate', code: 'budget', detail: 'Candidate timestep cannot be encoded' };
      break;
    }
    const validated = pack(scene, registry, grid, probe.value.substepSeconds,
      outcome.value, limits);
    if (!validated.ok) {
      stop = { kind: 'candidate', code: validated.code, detail: validated.detail };
      break;
    }
    current = outcome.value;
    accepted++;
  }
  const encodedSeconds = quantum * accepted;
  const plan: TimePlan = Object.freeze({ requestedSeconds, encodedSeconds,
    returnedSeconds: requestedSeconds - encodedSeconds,
    substepSeconds: accepted ? quantum : 0, substeps: accepted });
  return success(Object.freeze({ plan, particles: current, stop }));
}

export function runMpm3dTimePlan(scene: SceneDoc4, registry: ParamRegistry, grid: RadialGrid3d,
  particles: readonly TransferParticle3d[], limits: Transfer3dLimits, requestedSeconds: number,
  maxSubsteps: number, acceptedStep: Mpm3dAcceptedStep,
  maxSolverStepSeconds?: number): Promise<Result<Mpm3dTimeExecution>> {
  return runWithPacker(scene, registry, grid, particles, limits, requestedSeconds,
    maxSubsteps, acceptedStep, packTransfer3d, maxSolverStepSeconds);
}

/** Refused exterior candidates return the unused time and leave the last accepted state intact. */
export function runExteriorMpm3dTimePlan(scene: SceneDoc4, registry: ParamRegistry, grid: RadialGrid3d,
  particles: readonly TransferParticle3d[], limits: Transfer3dLimits, requestedSeconds: number,
  maxSubsteps: number, acceptedStep: ExteriorMpm3dAcceptedStep,
  maxSolverStepSeconds?: number): Promise<Result<Mpm3dTimeExecution>> {
  return runWithPacker(scene, registry, grid, particles, limits, requestedSeconds,
    maxSubsteps, acceptedStep, packExteriorMpm3d, maxSolverStepSeconds);
}
