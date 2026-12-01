import type { Aabb, Dimension, Epoch, Lease, OperationOptions, Result, Revision, Vec3, Vec4 } from './common';
import type { BackendState, BodyState, EmitterState, SceneDoc3 } from './scene';

export interface GpuContext {
  readonly device: GPUDevice;
  readonly deviceGeneration: number;
  readonly features: ReadonlySet<GPUFeatureName>;
  readonly limits: GPUSupportedLimits;
  readonly qualification: 'unqualified' | 'local-metal' | 'cross-device';
}
export interface BufferView {
  readonly buffer: GPUBuffer;
  readonly byteOffset: number;
  readonly byteLength: number;
  readonly strideBytes: number;
}
export interface ParticleViews {
  readonly revision: Revision;
  readonly publication: 'encoded' | 'published';
  readonly dimension: Dimension;
  readonly capacity: number;
  readonly liveCount: number;
  readonly units: 'si';
  readonly channels: Readonly<Record<string, BufferView>>; // all channels use the same slot/ID order
}
export interface GridViews {
  readonly revision: Revision;
  readonly bounds: Aabb;
  readonly cellSizeMetres: number;
  readonly channels: Readonly<Record<string, BufferView>>;
}
export type SimCommand =
  | {
      readonly kind: 'impulse';
      readonly centerMetres: Vec3;
      readonly radiusMetres: number;
      readonly deltaVelocityMPerSecond: Vec3;
    }
  | {
      readonly kind: 'dye';
      readonly centerMetres: Vec3;
      readonly radiusMetres: number;
      readonly concentration: number;
      readonly colorLinear: Vec4;
    }
  | {
      readonly kind: 'grab';
      readonly bodyId: string;
      readonly targetMetres: Vec3;
      readonly stiffnessNewtonsPerMetre: number;
    };
export interface SimFrameInput {
  readonly sourceEpoch: Epoch;
  readonly commands: readonly SimCommand[];
}
export type FrameRequest =
  | { readonly kind: 'advance'; readonly seconds: number }
  | { readonly kind: 'single-step' }; // no FPS or wall-clock field
export interface TimePlan {
  readonly requestedSeconds: number;
  readonly encodedSeconds: number;
  readonly returnedSeconds: number;
  readonly substepSeconds: number;
  readonly substeps: number;
}
export interface SimFrameReport extends TimePlan {
  readonly revision: Revision;
  readonly consumedCommands: number;
  readonly completedSeconds: number;
  readonly tick: number;
}
export interface SubmissionTicket {
  readonly deviceGeneration: number;
  readonly id: string;
  readonly completed: Promise<Result<void>>;
}
export interface SimFrameTransaction {
  readonly plan: TimePlan;
  acquireEncodedParticles(): Result<Lease<ParticleViews>>; // renderer uses candidate in the same frame encoder
  submit(ticket: SubmissionTicket): Promise<Result<SimFrameReport>>; // publish only after successful completion
  cancel(): Result<void>; // only before submission; post-submit errors fault the epoch
}
export interface SimTier {
  readonly capacity: number;
  readonly maxSubstepsPerFrame: number;
  readonly residentBudgetBytes: number;
  readonly transitionBudgetBytes: number;
}
export interface CapacityResult {
  readonly requested: number;
  readonly effective: number;
  readonly revision: Revision;
}
export interface SnapshotChannel {
  readonly format: 'f32' | 'u32';
  readonly components: number;
  readonly strideBytes: number;
  readonly bytes: ArrayBuffer;
}
export interface SimSnapshot {
  readonly schema: 'water2d.sim-snapshot';
  readonly version: 1;
  readonly contractVersion: 1;
  readonly backendKind: 'mpm' | 'pbf';
  readonly dimension: Dimension;
  readonly units: 'si';
  readonly revision: Revision;
  readonly capacity: number;
  readonly liveCount: number;
  readonly completedSeconds: number;
  readonly tick: number;
  readonly scene: SceneDoc3;
  readonly channels: Readonly<Record<string, SnapshotChannel>>; // full CAP; material = scene.fluidMaterials ordinal
  readonly backendState: BackendState; // RNG and all non-derivable solver state, versioned by backend
  readonly bodyStates: readonly BodyState[];
  readonly emitterStates: readonly EmitterState[];
}
export type SimStats =
  | {
      readonly status: 'current';
      readonly revision: Revision;
      readonly liveCount: number;
      readonly completedSeconds: number;
      readonly tick: number;
    }
  | { readonly status: 'pending' | 'stale' | 'unavailable'; readonly revision: Revision | null };
export interface SimBackend {
  readonly kind: 'mpm' | 'pbf';
  readonly dimension: Dimension;
  init(
    ctx: GpuContext,
    scene: SceneDoc3,
    tier: SimTier,
    options?: OperationOptions,
  ): Promise<Result<Revision>>;
  encodeFrame(
    encoder: GPUCommandEncoder,
    request: FrameRequest,
    input: SimFrameInput,
  ): Result<SimFrameTransaction>;
  acquireParticles(options?: OperationOptions): Result<Lease<ParticleViews>>;
  acquireGrid(options?: OperationOptions): Result<Lease<GridViews | null>>;
  setCapacity(requested: number, options?: OperationOptions): Promise<Result<CapacityResult>>;
  reset(scene: SceneDoc3, options?: OperationOptions): Promise<Result<Revision>>;
  snapshot(options?: OperationOptions): Promise<Result<SimSnapshot>>;
  restore(snapshot: SimSnapshot, options?: OperationOptions): Promise<Result<Revision>>;
  stats(): SimStats; // nonblocking; no stale data promoted to current
  dispose(): void;
}
