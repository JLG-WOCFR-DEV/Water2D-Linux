import { refusal, sameEpoch, success, type RefusalCode, type Result, type Revision } from '../contracts/common';
import type { FrameRequest, SimFrameInput } from '../contracts/simulation';
import type { ParamRegistry } from '../params/registry';
import type { GpuContext } from '../runtime/GpuContext';
import { GpuSubmissionOwner } from '../runtime/GpuSubmissionOwner';
import type { SimSnapshotV2 } from '../scene-v2/backend';
import type { SceneDoc4 } from '../scene-v2/types';
import { createExteriorGpuPilot3d, type ExteriorGpuPilot3dShaders } from './exteriorGpuPilot3d';
import { createExteriorInitialCheckpoint3d } from './exteriorInitialCheckpoint3d';
import { ExteriorMpmPublication3d, type ExteriorMpmGpuTransaction3d,
  type ExteriorMpmStepReport3d } from './exteriorPublication3d';
import { restoreExteriorMpm3d } from './exteriorSnapshot3d';
import type { RadialGrid3d } from './radialGridForce3d';
import { validateGridImpulses3d, type GridImpulse3d } from './radialGridForce3d';
import type { Transfer3dLimits } from './transfer3d';

type ContextOwner = Pick<GpuContext, 'deviceGeneration' | 'readDevice' | 'onTerminal'>;
export type ExteriorMpmSessionSource3d = {
  readonly kind: 'scene';
  readonly scene: SceneDoc4;
  readonly targetSpacingMetres: number;
  readonly grid: RadialGrid3d;
  readonly limits: Transfer3dLimits;
  readonly revision: Revision;
} | { readonly kind: 'checkpoint'; readonly snapshot: SimSnapshotV2 };

export interface ExteriorMpmSession3d {
  readonly initialSnapshot: SimSnapshotV2;
  readonly publication: ExteriorMpmPublication3d;
  readonly residentBytes: number;
  /** Exact-encoder v2 transaction, currently bounded to one physical substep. */
  encodeFrame(encoder: GPUCommandEncoder, request: FrameRequest,
    input: SimFrameInput): Result<ExteriorMpmGpuTransaction3d>;
  advanceFrame(seconds: number, maxSubsteps: number, input?: SimFrameInput,
    signal?: AbortSignal): Promise<Result<ExteriorMpmSessionFrame3d>>;
  dispose(): void;
}
export interface ExteriorMpmSessionFrame3d {
  readonly requestedSeconds: number;
  readonly encodedSeconds: number;
  readonly returnedSeconds: number;
  readonly completedSeconds: number;
  readonly tick: number;
  readonly revision: Revision;
  readonly steps: readonly ExteriorMpmStepReport3d[];
  readonly consumedCommands: number;
  readonly externalImpulseKgMPerSecond: readonly [number, number, number];
  readonly externalWorkJ: number;
  readonly budgetUsed: boolean;
  readonly stop: { readonly code: RefusalCode; readonly detail: string } | null;
}

/** Reject malformed/stale commands before publishing even sub-quantum time. */
export function admitExteriorFrameInput3d(input: SimFrameInput | undefined,
  revision: Revision): Result<readonly GridImpulse3d[]> {
  if (input === undefined) return success([]);
  if (!input || typeof input !== 'object' || !Array.isArray(input.commands)
    || !input.sourceEpoch || typeof input.sourceEpoch !== 'object') {
    return refusal('invalid-input', 'Exterior frame needs a command array and source epoch');
  }
  if (!sameEpoch(input.sourceEpoch, revision)) {
    return refusal('stale', 'Exterior commands belong to another simulation epoch');
  }
  for (let index = 0; index < input.commands.length; index++) {
    if (!Object.prototype.hasOwnProperty.call(input.commands, index)) {
      return refusal('invalid-input', 'Exterior command array has a missing entry');
    }
    if (input.commands[index]?.kind !== 'impulse') {
      return refusal('unsupported', 'Exterior pilot currently accepts impulse commands only');
    }
  }
  const impulses = input.commands as readonly GridImpulse3d[];
  const checked = validateGridImpulses3d(impulses);
  return checked.ok ? success(impulses) : checked;
}

/** Sequential pilot driver: each accepted step is re-admitted from the new state. */
async function advanceSessionFrame(context: ContextOwner, device: GPUDevice,
  publication: ExteriorMpmPublication3d, seconds: number, maxSubsteps: number,
  input?: SimFrameInput, signal?: AbortSignal): Promise<Result<ExteriorMpmSessionFrame3d>> {
  if (!Number.isFinite(seconds) || seconds < 0
    || !Number.isSafeInteger(maxSubsteps) || maxSubsteps < 1 || maxSubsteps > 64) {
    return refusal('invalid-input', 'Exterior frame needs finite time and a bounded substep budget');
  }
  if (signal?.aborted) return refusal('aborted', 'Exterior frame aborted before admission');
  const admitted = admitExteriorFrameInput3d(input, publication.revision);
  if (!admitted.ok) return admitted;
  const impulses = admitted.value;
  const beforeLease = publication.acquire();
  if (!beforeLease.ok) return beforeLease;
  const before = beforeLease.value.read();
  beforeLease.value.release();
  if (!before.ok) return before;
  const requestedSeconds = before.value.debtSeconds + seconds;
  if (!Number.isFinite(requestedSeconds)) return refusal('budget', 'Exterior frame time overflows');
  if (seconds > 0) {
    const budget = publication.planAdvance(seconds, impulses);
    if (!budget.ok) return budget;
    if (budget.value.substeps === 0) {
      const live = context.readDevice(context.deviceGeneration);
      if (!live.ok || live.value !== device) {
        return refusal('device-lost', 'GPU context changed during exterior frame');
      }
      let encoder: GPUCommandEncoder;
      try { encoder = device.createCommandEncoder(); }
      catch (error) { return refusal('faulted', String(error)); }
      const encoded = publication.encodeTimeOnly(encoder, seconds, { signal });
      if (!encoded.ok) return encoded;
      const ticket = encoded.value.issueTicket();
      if (!ticket.ok) return ticket;
      const published = await encoded.value.submit(ticket.value);
      if (!published.ok) return published;
      return success(Object.freeze({ requestedSeconds: published.value.requestedSeconds,
        encodedSeconds: 0, returnedSeconds: published.value.returnedSeconds,
        completedSeconds: published.value.completedSeconds, tick: published.value.tick,
        revision: published.value.revision, steps: Object.freeze([]), consumedCommands: 0,
        externalImpulseKgMPerSecond: [0, 0, 0] as const, externalWorkJ: 0,
        budgetUsed: false, stop: null }));
    }
    const accrued = publication.accrueTime(seconds, { signal });
    if (!accrued.ok) return accrued;
  }
  const steps: ExteriorMpmStepReport3d[] = [];
  let stop: ExteriorMpmSessionFrame3d['stop'] = null;
  for (let index = 0; index < maxSubsteps; index++) {
    if (signal?.aborted) { stop = { code: 'aborted', detail: 'Exterior frame aborted with time retained' }; break; }
    const live = context.readDevice(context.deviceGeneration);
    if (!live.ok || live.value !== device) {
      stop = { code: 'device-lost', detail: 'GPU context changed during exterior frame' }; break;
    }
    let encoder: GPUCommandEncoder;
    try { encoder = device.createCommandEncoder(); }
    catch (error) {
      stop = { code: 'faulted', detail: String(error) }; break;
    }
    const encoded = publication.encodeOneStep(encoder, 0, { signal }, index === 0 ? impulses : []);
    if (!encoded.ok) {
      if (encoded.code !== 'budget') stop = { code: encoded.code, detail: encoded.detail };
      break;
    }
    const ticket = encoded.value.issueTicket();
    if (!ticket.ok) { stop = { code: ticket.code, detail: ticket.detail }; break; }
    const published = await encoded.value.submit(ticket.value);
    if (!published.ok) { stop = { code: published.code, detail: published.detail }; break; }
    steps.push(published.value);
  }
  const afterLease = publication.acquire();
  if (!afterLease.ok) return afterLease;
  const after = afterLease.value.read(), revision = afterLease.value.revision;
  afterLease.value.release();
  if (!after.ok) return after;
  const encodedSeconds = steps.reduce((total, step) => total + step.encodedSeconds, 0);
  const externalImpulse = [0, 0, 0] as [number, number, number];
  let externalWorkJ = 0;
  for (const step of steps) {
    for (let axis = 0; axis < 3; axis++) externalImpulse[axis] += step.externalImpulseKgMPerSecond[axis];
    externalWorkJ += step.externalWorkJ;
  }
  const tolerance = 16 * Number.EPSILON * Math.max(1, requestedSeconds);
  if (Math.abs(requestedSeconds - encodedSeconds - after.value.debtSeconds) > tolerance
    || after.value.tick !== before.value.tick + steps.length) {
    return refusal('faulted', 'Exterior frame time or tick balance disagrees with publication');
  }
  return success(Object.freeze({ requestedSeconds, encodedSeconds,
    returnedSeconds: after.value.debtSeconds, completedSeconds: after.value.completedSeconds,
    tick: after.value.tick, revision, steps: Object.freeze(steps),
    consumedCommands: steps.reduce((total, step) => total + step.consumedCommands, 0),
    externalImpulseKgMPerSecond: externalImpulse, externalWorkJ,
    budgetUsed: steps.length === maxSubsteps, stop }));
}

/** Transactional startup for the current fixed-slot 3D MPM pilot.
 * All scene/restore admission happens before GPU allocation. The context owns
 * the device; this session owns its pilot and leases, and may borrow the runtime's
 * submission owner instead of creating one. */
export async function startExteriorMpmSession3d(context: ContextOwner,
  source: ExteriorMpmSessionSource3d, registry: ParamRegistry,
  shaders: ExteriorGpuPilot3dShaders, residentBudgetBytes: number,
  signal?: AbortSignal, sharedSubmissions?: GpuSubmissionOwner): Promise<Result<ExteriorMpmSession3d>> {
  if (!context || !source || !registry || !shaders
    || !Number.isSafeInteger(residentBudgetBytes) || residentBudgetBytes < 1) {
    return refusal('invalid-input', 'Exterior session needs context, source, shaders and resident budget');
  }
  if (signal?.aborted) return refusal('aborted', 'Exterior session startup aborted');
  const prepared = source.kind === 'scene'
    ? createExteriorInitialCheckpoint3d(source.scene, registry, source)
    : source.kind === 'checkpoint' ? success({ snapshot: source.snapshot })
      : refusal('invalid-input', 'Unknown exterior session source');
  if (!prepared.ok) return prepared;
  const initial = prepared.value.snapshot;
  const restored = restoreExteriorMpm3d(initial, registry);
  if (!restored.ok) return restored;
  const generation = context.deviceGeneration;
  if (initial.revision.deviceGeneration !== generation) {
    return refusal('stale', 'Exterior checkpoint belongs to another device generation');
  }
  const device = context.readDevice(generation);
  if (!device.ok) return device;
  if (sharedSubmissions && (sharedSubmissions.device !== device.value
    || sharedSubmissions.deviceGeneration !== generation)) {
    return refusal('stale', 'Shared GPU submission owner belongs to another device');
  }
  if (signal?.aborted) return refusal('aborted', 'Exterior session startup aborted');
  const pilot = await createExteriorGpuPilot3d(device.value, restored.value.seedPacket,
    shaders, residentBudgetBytes, generation);
  if (!pilot.ok) return pilot;
  const current = context.readDevice(generation);
  if (!current.ok || current.value !== device.value || signal?.aborted) {
    pilot.value.dispose();
    return signal?.aborted ? refusal('aborted', 'Exterior session startup aborted')
      : refusal('device-lost', 'GPU context changed during exterior startup');
  }
  const submissions = sharedSubmissions
    ? success(sharedSubmissions) : GpuSubmissionOwner.create(device.value, generation);
  if (!submissions.ok) { pilot.value.dispose(); return submissions; }
  const publication = ExteriorMpmPublication3d.create(pilot.value, initial, registry, submissions.value);
  if (!publication.ok) {
    if (!sharedSubmissions) submissions.value.dispose();
    pilot.value.dispose(); return publication;
  }
  let closed = false;
  const stopTerminal = context.onTerminal(() => {
    if (!closed) {
      closed = true; publication.value.deviceLost();
      if (!sharedSubmissions) submissions.value.dispose();
    }
  });
  const dispose = (): void => {
    if (closed) return;
    closed = true;
    stopTerminal();
    publication.value.dispose();
    if (!sharedSubmissions) submissions.value.dispose();
  };
  const stillCurrent = context.readDevice(generation);
  if (!stillCurrent.ok || stillCurrent.value !== device.value || signal?.aborted) {
    dispose();
    return signal?.aborted ? refusal('aborted', 'Exterior session startup aborted')
      : refusal('device-lost', 'GPU context changed during exterior startup');
  }
  return success(Object.freeze({ initialSnapshot: initial,
    publication: publication.value, residentBytes: pilot.value.residentBytes,
    encodeFrame: (encoder: GPUCommandEncoder, request: FrameRequest, input: SimFrameInput) => {
      if (closed) return refusal('disposed', 'Exterior session is closed');
      const live = context.readDevice(generation);
      if (!live.ok || live.value !== device.value) {
        return refusal('device-lost', 'GPU context changed during exterior frame encoding');
      }
      if (!input) return refusal('invalid-input', 'Exterior frame input is required');
      const commands = admitExteriorFrameInput3d(input, publication.value.revision);
      return commands.ok
        ? publication.value.encodeFrame(encoder, request, {}, commands.value) : commands;
    },
    advanceFrame: (seconds: number, maxSubsteps: number, input?: SimFrameInput,
      frameSignal?: AbortSignal) =>
      advanceSessionFrame(context, device.value, publication.value, seconds, maxSubsteps, input, frameSignal),
    dispose }));
}
