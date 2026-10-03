import type { InkProfile } from './fluidMaterial';
import type { GpuLease3D } from './gpuExclusive3d';

/** Identity of queue-ordered publications, not a count of camera frames. */
export interface InkSourceIdentity3D {
  readonly sessionGeneration: number;
  readonly ownerGeneration: number;
  readonly materialEpoch: number;
  readonly submittedMaterialRevision: number;
  readonly physicalRevision: number;
  readonly geometryRevision: number;
  readonly renderProducerRevision: number;
  readonly capacity: number;
}
export type InkVec3D = readonly [number, number, number];
export interface InkRenderProxies3D {
  readonly positions: GPUBuffer;
  readonly anisotropy?: GPUBuffer;
  readonly renderIndices: GPUBuffer;
  readonly renderIndirect: GPUBuffer;
  readonly ready: boolean;
  readonly selected: boolean;
}
/** Internal borrow. Buffers may be encoded synchronously only under its lease. */
export interface InkRenderSource3D {
  readonly identity: InkSourceIdentity3D;
  /** Authoritative delivery check; safe after the synchronous borrow has ended. */
  readonly isCurrent: (requireDerivatives?: boolean) => boolean;
  readonly isBorrowed: () => boolean;
  readonly pv: GPUBuffer;
  readonly alive: GPUBuffer;
  readonly material: GPUBuffer;
  readonly counters: GPUBuffer;
  readonly materialStateGPU: GPUBuffer;
  readonly profile: InkProfile;
  readonly materialResidentBytes: number;
  readonly seconds: number;
  readonly boxMin: InkVec3D;
  readonly boxMax: InkVec3D;
  readonly emitter: InkVec3D;
  readonly rocks: GPUBuffer;
  readonly rockCount: number;
  readonly bodies: GPUBuffer;
  readonly bodyCount: number;
  readonly proxies: InkRenderProxies3D;
  readonly lease: GpuLease3D;
}
export function sameInkSourceIdentity3D(a: InkSourceIdentity3D, b: InkSourceIdentity3D): boolean {
  return a.sessionGeneration === b.sessionGeneration && a.ownerGeneration === b.ownerGeneration
    && a.materialEpoch === b.materialEpoch && a.submittedMaterialRevision === b.submittedMaterialRevision
    && a.physicalRevision === b.physicalRevision && a.geometryRevision === b.geometryRevision
    && a.renderProducerRevision === b.renderProducerRevision && a.capacity === b.capacity;
}
