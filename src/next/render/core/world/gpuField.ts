import { PublicationOwner } from '../../../contracts/publication';
import type { Revision } from '../../../contracts/common';
import type { ParticleViews } from '../../../contracts/simulation';
import type { FieldStorage } from '../../../contracts/surface';
import { createSnapshotSurfaceField, type WorldSurfaceMetadata } from './publication';
import type { WorldGrid, WorldParticleSnapshot } from './reconstruction';

/** Upload the owned SI snapshot and its CPU reference reconstruction. This is a static prototype, not a live backend.
 * The two field slots are distinct; candidate and published views can never alias an overwritten texture.
 */
export function uploadSnapshotWorldField(device: GPUDevice, snapshot: WorldParticleSnapshot, grid: WorldGrid, ownerId: string) {
  if (grid.dims.some(value => value > device.limits.maxTextureDimension3D)) throw new Error('World field exceeds this device texture budget');
  const revision: Revision = { ownerId: `${ownerId}-particles`, deviceGeneration: 1, epoch: 0, revision: 1, allocationGeneration: 0 };
  const positions = device.createBuffer({ label: 'world frozen SI positions', size: snapshot.count * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, mappedAtCreation: true });
  new Float32Array(positions.getMappedRange()).set(Array.from(snapshot.positions).slice(0, snapshot.count * 4)); positions.unmap();
  const source: ParticleViews = { revision, publication: 'published', dimension: 3, units: 'si', capacity: snapshot.count, liveCount: snapshot.count,
    channels: { position: { buffer: positions, byteOffset: 0, byteLength: positions.size, strideBytes: 16 } } };
  const sourceOwner = new PublicationOwner(revision, source), [nx, ny, nz] = grid.dims, bytesPerRow = Math.ceil(nx * 4 / 256) * 256;
  const upload = device.createBuffer({ label: 'world frozen signed distance upload', size: bytesPerRow * ny * nz, usage: GPUBufferUsage.COPY_SRC, mappedAtCreation: true });
  const padded = new Float32Array(upload.getMappedRange());
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) padded.set(grid.values.subarray((z * ny + y) * nx, (z * ny + y + 1) * nx), (z * ny + y) * bytesPerRow / 4);
  upload.unmap();
  const textures = [0, 1].map(slot => device.createTexture({ label: `world field slot ${slot}`, dimension: '3d', size: [...grid.dims], format: 'r32float', usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC | GPUTextureUsage.TEXTURE_BINDING }));
  const coordinateScale = Math.max(1, ...grid.bounds.min.map(Math.abs), ...grid.bounds.max.map(Math.abs));
  // Conservative forward-error budget for the manual f32 trilinear sampler: coordinate conversion times L plus 8 weighted values.
  // The 128-u bound covers subtraction/division, cell choice at a shared face and the multiply/add reductions; no root certificate is inferred.
  const evaluationError = 128 * 2 ** -23 * (coordinateScale * grid.lipschitzUpper + grid.bandMetres);
  const metadata: WorldSurfaceMetadata = { sourceRevision: revision, dimension: 3, bounds: grid.bounds, velocity: null, nodeCount: grid.dims,
    voxelSizeMetres: [grid.dxMetres, grid.dxMetres, grid.dxMetres], validity: { kind: 'whole-domain' }, logicalBytes: grid.values.byteLength,
    certificate: { reference: 'declared-reconstruction', quantity: 'signed-distance-metres', sign: 'negative-inside', zero: 'boundary',
      quantizationError: grid.quantizationError, interpolationError: 0, evaluationError, lipschitzUpper: grid.lipschitzUpper, outside: 'unknown' } };
  const slots = textures.map(texture => ({ kind: 'texture' as const, format: 'r32float' as const, texture })) as [FieldStorage, FieldStorage];
  const field = createSnapshotSurfaceField(metadata, source, slots, (encoder, slot) => {
    encoder.copyBufferToTexture({ buffer: upload, bytesPerRow, rowsPerImage: ny }, { texture: textures[slot] }, [...grid.dims]);
  }, () => { void device.queue.onSubmittedWorkDone().catch(() => {}).then(() => { textures.forEach(texture => texture.destroy()); upload.destroy(); positions.destroy(); }); sourceOwner.dispose(); }, `${ownerId}-field`, device.lost);
  return { field, sourceOwner, metadata, residentBytes: positions.size + upload.size + 2 * grid.values.byteLength };
}
