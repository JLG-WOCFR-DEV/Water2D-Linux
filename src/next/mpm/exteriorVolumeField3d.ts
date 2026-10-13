import { finiteVec, refusal, success, type Result, type Vec3 } from '../contracts/common';

export interface ExteriorVolumeGrid3d {
  readonly originMetres: Vec3;
  readonly dimensions: readonly [number, number, number];
  readonly voxelSizeMetres: number;
  readonly supportRadiusMetres: number;
}
export interface ExteriorVolumeField3d {
  readonly texture: GPUTexture;
  readonly grid: ExteriorVolumeGrid3d;
  readonly particleCount: number;
  readonly logicalBytes: number;
  /** Nonzero after the shared GPU fence means the splatted field is invalid. */
  readonly statusBuffer?: GPUBuffer;
  /** Encode after RF-23's candidate step and before its ticket is issued.
   * A caller-owned target permits a frame graph to retain the resulting field. */
  encode(encoder: GPUCommandEncoder, candidate: GPUBuffer, target?: GPUTexture): Result<void>;
  /** Caller waits for the shared GPU ticket before disposal. */
  dispose(): void;
}
/** Pipelines and scratch buffers only; the caller supplies, budgets and owns the output texture. */
export interface ExteriorVolumeFieldEncoder3d extends Omit<ExteriorVolumeField3d, 'texture' | 'encode'> {
  encode(encoder: GPUCommandEncoder, candidate: GPUBuffer, target: GPUTexture): Result<void>;
}

const strideBytes = 144;
const uniformBytes = 48;
const maxDirectSampleParticlePairs = 4_000_000;
const maxSplatLatticeSamples = 150_000_000;
const kernelIntegral = (radius: number): number => 64 * Math.PI * radius ** 3 / 315;
const validF32 = (value: number): boolean => Number.isFinite(value) && Number.isFinite(Math.fround(value));
const latticeRadius = (grid: ExteriorVolumeGrid3d): number =>
  Math.ceil(grid.supportRadiusMetres / grid.voxelSizeMetres) + 1;
const resolvedVoxelCentres = (grid: ExteriorVolumeGrid3d): boolean =>
  grid.dimensions.every((size, axis) => Array.from({ length: size }, (_, cell) => {
    const origin = Math.fround(grid.originMetres[axis]);
    const h = Math.fround(grid.voxelSizeMetres);
    const point = (index: number) => Math.fround(origin + Math.fround(index * h));
    const low = point(cell), high = point(cell + 1), centre = point(cell + 0.5);
    return low < centre && centre < high
      && Math.abs((high - low) / h - 1) <= 1e-3
      && (cell === 0 || Math.abs((centre - point(cell - 0.5)) / h - 1) <= 1e-3);
  }).every(Boolean));

export function admitExteriorVolumeTarget3d(texture: GPUTexture,
  grid: ExteriorVolumeGrid3d): Result<void> {
  if (!texture || texture.dimension !== '3d' || texture.format !== 'r32float'
    || texture.width !== grid.dimensions[0] || texture.height !== grid.dimensions[1]
    || texture.depthOrArrayLayers !== grid.dimensions[2] || texture.sampleCount !== 1
    || texture.mipLevelCount !== 1
    || !(texture.usage & GPUTextureUsage.STORAGE_BINDING)) {
    return refusal('invalid-input', 'Exterior volume target needs matching 3D r32float storage texture');
  }
  return success(undefined);
}

/** Continuously unit-integral reference kernel. The GPU pass also normalizes
 * each particle on the complete discrete lattice before writing the field. */
export function exteriorVolumeKernel3d(distanceSquared: number, radiusMetres: number): number {
  const radiusSquared = radiusMetres * radiusMetres;
  if (distanceSquared >= radiusSquared) return 0;
  const t = 1 - distanceSquared / radiusSquared;
  return t ** 3 / kernelIntegral(radiusMetres);
}

export function admitExteriorVolumeField3d(grid: ExteriorVolumeGrid3d,
  particleCount: number, budgetBytes: number,
  limits?: Pick<GPUSupportedLimits, 'maxTextureDimension3D' | 'maxStorageBufferBindingSize'>,
  externalTargetOnly = false): Result<number> {
  if (!grid || !finiteVec(grid.originMetres, 3)
    || !Array.isArray(grid.dimensions) || grid.dimensions.length !== 3
    || !grid.dimensions.every(size => Number.isSafeInteger(size) && size >= 2 && size <= 64)
    || !Number.isSafeInteger(particleCount) || particleCount < 1 || particleCount > 100_000
    || !Number.isSafeInteger(budgetBytes) || budgetBytes < uniformBytes
    || !validF32(grid.voxelSizeMetres) || Math.fround(grid.voxelSizeMetres) <= 0
    || !validF32(grid.supportRadiusMetres) || grid.supportRadiusMetres <= 0
    || grid.supportRadiusMetres < grid.voxelSizeMetres
    || !validF32(grid.supportRadiusMetres ** 2)
    || !validF32(1 / kernelIntegral(grid.supportRadiusMetres))
    || !validF32(grid.voxelSizeMetres ** 3)
    || Math.fround(grid.voxelSizeMetres ** 3) < 2 ** -126
    || !validF32(16 / (grid.voxelSizeMetres ** 3))
    || grid.originMetres.some((value, axis) => !validF32(value)
      || !validF32(value + grid.dimensions[axis] * grid.voxelSizeMetres)
      || Math.fround(value + grid.dimensions[axis] * grid.voxelSizeMetres) <= Math.fround(value))
    || !resolvedVoxelCentres(grid)) {
    return refusal('invalid-input', 'Invalid bounded exterior volume grid or particle count');
  }
  const voxelCount = grid.dimensions[0] * grid.dimensions[1] * grid.dimensions[2];
  const normalizerWidth = 2 * latticeRadius(grid) + 1;
  const maxLatticeSamples = normalizerWidth ** 3;
  const normalizerWork = maxLatticeSamples * particleCount;
  const worstSampledCellVolume = maxLatticeSamples * grid.voxelSizeMetres ** 3;
  if (!validF32(worstSampledCellVolume)
    || Math.fround(1 / worstSampledCellVolume) < 2 ** -126)
    return refusal('invalid-input', 'Exterior volume lattice scale is unresolved in f32');
  const splatted = particleCount > 8;
  if ((!splatted && voxelCount * particleCount > maxDirectSampleParticlePairs)
    || !Number.isSafeInteger(normalizerWork)
    || normalizerWork > (splatted ? maxSplatLatticeSamples : maxDirectSampleParticlePairs)
    || grid.dimensions.some(size => limits && size > limits.maxTextureDimension3D)
    || limits && particleCount * strideBytes > limits.maxStorageBufferBindingSize) {
    return refusal('unsupported', 'Exterior volume field exceeds bounded GPU dimensions or work');
  }
  const logicalBytes = (externalTargetOnly ? 0 : voxelCount * 4) + uniformBytes + particleCount * 4
    + (splatted ? voxelCount * 4 + 4 : 0);
  return logicalBytes > budgetBytes
    ? refusal('budget', 'Exterior volume field exceeds resident budget') : success(logicalBytes);
}

export function createExteriorVolumeField3d(device: GPUDevice,
  grid: ExteriorVolumeGrid3d, particleCount: number, budgetBytes: number,
  shader: string): Promise<Result<ExteriorVolumeField3d>>;
export function createExteriorVolumeField3d(device: GPUDevice,
  grid: ExteriorVolumeGrid3d, particleCount: number, budgetBytes: number,
  shader: string, options: { readonly externalTargetOnly: true }): Promise<Result<ExteriorVolumeFieldEncoder3d>>;
export async function createExteriorVolumeField3d(device: GPUDevice,
  grid: ExteriorVolumeGrid3d, particleCount: number, budgetBytes: number,
  shader: string, options?: { readonly externalTargetOnly?: boolean }):
    Promise<Result<ExteriorVolumeField3d | ExteriorVolumeFieldEncoder3d>> {
  if (!device || typeof shader !== 'string' || !shader.includes('@compute')) {
    return refusal('invalid-input', 'GPU device and exterior volume shader are required');
  }
  const externalTargetOnly = options?.externalTargetOnly === true;
  const admitted = admitExteriorVolumeField3d(grid, particleCount, budgetBytes,
    device.limits, externalTargetOnly);
  if (!admitted.ok) return admitted;
  const ownedGrid: ExteriorVolumeGrid3d = Object.freeze({
    originMetres: Object.freeze([...grid.originMetres]) as Vec3,
    dimensions: Object.freeze([...grid.dimensions]) as [number, number, number],
    voxelSizeMetres: grid.voxelSizeMetres, supportRadiusMetres: grid.supportRadiusMetres,
  });
  let texture: GPUTexture | null = null, uniform: GPUBuffer | null = null;
  let scales: GPUBuffer | null = null, sums: GPUBuffer | null = null;
  let fieldStatus: GPUBuffer | null = null;
  const splatted = particleCount > 8;
  const voxelCount = grid.dimensions[0] * grid.dimensions[1] * grid.dimensions[2];
  try {
    const module = device.createShaderModule({ code: shader });
    const compilation = await module.getCompilationInfo();
    const errors = compilation.messages.filter(message => message.type === 'error');
    if (errors.length) return refusal('faulted', `Exterior volume shader: ${errors.map(message => message.message).join('; ')}`);
    const normalizePipeline = await device.createComputePipelineAsync({ layout: 'auto',
      compute: { module, entryPoint: 'normalize' } });
    const pipeline = splatted ? null : await device.createComputePipelineAsync({ layout: 'auto',
      compute: { module, entryPoint: 'main' } });
    const clearPipeline = splatted ? await device.createComputePipelineAsync({ layout: 'auto',
      compute: { module, entryPoint: 'clearSums' } }) : null;
    const splatPipeline = splatted ? await device.createComputePipelineAsync({ layout: 'auto',
      compute: { module, entryPoint: 'splat' } }) : null;
    const resolvePipeline = splatted ? await device.createComputePipelineAsync({ layout: 'auto',
      compute: { module, entryPoint: 'resolveSums' } }) : null;
    const data = new ArrayBuffer(uniformBytes), ints = new Uint32Array(data), floats = new Float32Array(data);
    ints.set([...ownedGrid.dimensions, particleCount], 0);
    floats.set([...ownedGrid.originMetres, ownedGrid.voxelSizeMetres,
      ownedGrid.supportRadiusMetres ** 2, 1 / kernelIntegral(ownedGrid.supportRadiusMetres),
      latticeRadius(ownedGrid), ownedGrid.voxelSizeMetres ** 3], 4);
    uniform = device.createBuffer({ size: uniformBytes,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(uniform, 0, data);
    scales = device.createBuffer({ size: particleCount * 4,
      usage: GPUBufferUsage.STORAGE });
    if (splatted) {
      sums = device.createBuffer({ size: voxelCount * 4, usage: GPUBufferUsage.STORAGE });
      fieldStatus = device.createBuffer({ size: 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    }
    if (!externalTargetOnly) {
      texture = device.createTexture({ size: [...ownedGrid.dimensions], dimension: '3d',
        format: 'r32float', usage: GPUTextureUsage.STORAGE_BINDING
          | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC });
    }
    let closed = false;
    const ownedTexture = texture, ownedUniform = uniform, ownedScales = scales;
    const ownedSums = sums, ownedStatus = fieldStatus;
    return success(Object.freeze({ ...(ownedTexture ? { texture: ownedTexture } : {}),
      grid: ownedGrid, particleCount,
      logicalBytes: admitted.value,
      ...(ownedStatus === null ? {} : { statusBuffer: ownedStatus }),
      encode: (encoder: GPUCommandEncoder, candidate: GPUBuffer,
        target: GPUTexture | null = ownedTexture): Result<void> => {
        if (closed) return refusal('disposed', 'Exterior volume field is closed');
        if (!encoder || !candidate || candidate.size < particleCount * strideBytes
          || !(candidate.usage & GPUBufferUsage.STORAGE)) {
          return refusal('invalid-input', 'Exterior volume field needs the complete MPM candidate buffer');
        }
        if (!target) return refusal('invalid-input', 'Exterior volume encoder needs a caller-owned target');
        const admittedTarget = admitExteriorVolumeTarget3d(target, ownedGrid);
        if (!admittedTarget.ok) return admittedTarget;
        try {
          const normalizeGroup = device.createBindGroup({
            layout: normalizePipeline.getBindGroupLayout(0), entries: [
              { binding: 0, resource: { buffer: candidate, size: particleCount * strideBytes } },
              { binding: 2, resource: { buffer: ownedUniform } },
              { binding: 3, resource: { buffer: ownedScales } },
            ] });
          if (splatted && clearPipeline && splatPipeline && resolvePipeline
            && ownedSums && ownedStatus) {
            const clearGroup = device.createBindGroup({
              layout: clearPipeline.getBindGroupLayout(0), entries: [
                { binding: 2, resource: { buffer: ownedUniform } },
                { binding: 4, resource: { buffer: ownedSums } },
                { binding: 5, resource: { buffer: ownedStatus } },
              ] });
            const splatGroup = device.createBindGroup({
              layout: splatPipeline.getBindGroupLayout(0), entries: [
                { binding: 0, resource: { buffer: candidate, size: particleCount * strideBytes } },
                { binding: 2, resource: { buffer: ownedUniform } },
                { binding: 3, resource: { buffer: ownedScales } },
                { binding: 4, resource: { buffer: ownedSums } },
                { binding: 5, resource: { buffer: ownedStatus } },
              ] });
            const resolveGroup = device.createBindGroup({
              layout: resolvePipeline.getBindGroupLayout(0), entries: [
                { binding: 1, resource: target.createView() },
                { binding: 2, resource: { buffer: ownedUniform } },
                { binding: 4, resource: { buffer: ownedSums } },
                { binding: 5, resource: { buffer: ownedStatus } },
              ] });
            const clearing = encoder.beginComputePass();
            clearing.setPipeline(clearPipeline); clearing.setBindGroup(0, clearGroup);
            clearing.dispatchWorkgroups(Math.ceil(voxelCount / 64)); clearing.end();
            const normalization = encoder.beginComputePass();
            normalization.setPipeline(normalizePipeline);
            normalization.setBindGroup(0, normalizeGroup);
            normalization.dispatchWorkgroups(Math.ceil(particleCount / 64));
            normalization.end();
            const deposition = encoder.beginComputePass();
            deposition.setPipeline(splatPipeline); deposition.setBindGroup(0, splatGroup);
            deposition.dispatchWorkgroups(Math.ceil(particleCount / 64)); deposition.end();
            const resolving = encoder.beginComputePass();
            resolving.setPipeline(resolvePipeline); resolving.setBindGroup(0, resolveGroup);
            resolving.dispatchWorkgroups(Math.ceil(voxelCount / 64)); resolving.end();
          } else if (pipeline) {
            const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
              { binding: 0, resource: { buffer: candidate, size: particleCount * strideBytes } },
              { binding: 1, resource: target.createView() },
              { binding: 2, resource: { buffer: ownedUniform } },
              { binding: 3, resource: { buffer: ownedScales } },
            ] });
            const normalization = encoder.beginComputePass();
            normalization.setPipeline(normalizePipeline);
            normalization.setBindGroup(0, normalizeGroup);
            normalization.dispatchWorkgroups(Math.ceil(particleCount / 64));
            normalization.end();
            const pass = encoder.beginComputePass();
            pass.setPipeline(pipeline); pass.setBindGroup(0, group);
            pass.dispatchWorkgroups(...ownedGrid.dimensions.map(size => Math.ceil(size / 4)) as [number, number, number]);
            pass.end();
          } else {
            return refusal('faulted', 'Exterior volume field pipeline unavailable');
          }
          return success(undefined);
        } catch (error) { return refusal('faulted', String(error)); }
      },
      dispose: () => { if (closed) return; closed = true;
        ownedTexture?.destroy(); ownedUniform.destroy(); ownedScales.destroy();
        ownedSums?.destroy(); ownedStatus?.destroy(); },
    }));
  } catch (error) {
    texture?.destroy(); uniform?.destroy(); scales?.destroy();
    sums?.destroy(); fieldStatus?.destroy();
    return refusal('faulted', `Exterior volume field creation failed: ${String(error)}`);
  }
}
