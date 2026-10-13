import type { Revision } from '../contracts/common';
import type { BufferView, ParticleViews } from '../contracts/simulation';
import type { ExteriorParticleIdentity3d } from './exteriorSnapshot3d';

export const EXTERIOR_PARTICLE_METADATA_STRIDE_BYTES = 32;
export const EXTERIOR_PARTICLE_PHYSICAL_STRIDE_BYTES = 144;

/** Fixed-slot sidecar. u32 alive/id/material, f32 dye, then f32x4 linear color. */
export function packExteriorParticleMetadata3d(
  identities: readonly ExteriorParticleIdentity3d[],
): Uint8Array {
  const bytes = new Uint8Array(identities.length * EXTERIOR_PARTICLE_METADATA_STRIDE_BYTES);
  const view = new DataView(bytes.buffer);
  identities.forEach((identity, index) => {
    const at = index * EXTERIOR_PARTICLE_METADATA_STRIDE_BYTES;
    view.setUint32(at, 1, true);
    view.setUint32(at + 4, identity.id, true);
    view.setUint32(at + 8, identity.material, true);
    view.setFloat32(at + 12, identity.dye, true);
    identity.colorLinear.forEach((component, axis) => view.setFloat32(at + 16 + axis * 4, component, true));
  });
  return bytes;
}

/** Interleaved views keep the exact GPU solver packet without duplicate physical state. */
export function exteriorParticleViews3d(revision: Revision,
  publication: 'encoded' | 'published', physical: GPUBuffer,
  metadata: GPUBuffer, capacity: number): ParticleViews {
  const channel = (buffer: GPUBuffer, strideBytes: number,
    byteOffset: number, itemBytes: number): BufferView => Object.freeze({
    buffer, byteOffset,
    byteLength: (capacity - 1) * strideBytes + itemBytes,
    strideBytes,
  });
  const p = (offset: number, bytes: number) =>
    channel(physical, EXTERIOR_PARTICLE_PHYSICAL_STRIDE_BYTES, offset, bytes);
  const m = (offset: number, bytes: number) =>
    channel(metadata, EXTERIOR_PARTICLE_METADATA_STRIDE_BYTES, offset, bytes);
  return Object.freeze({ revision, publication, dimension: 3, capacity,
    liveCount: capacity, units: 'si', channels: Object.freeze({
      position: p(0, 16), velocity: p(16, 16),
      mass: p(32, 4), restVolume: p(36, 4), j: p(40, 4),
      affine: p(48, 48), deformation: p(96, 48),
      alive: m(0, 4), id: m(4, 4), material: m(8, 4),
      dye: m(12, 4), color: m(16, 16),
    }) });
}
