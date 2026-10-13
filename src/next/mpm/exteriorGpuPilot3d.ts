import { refusal, success, type Result } from '../contracts/common';
import type { SubmissionTicket } from '../contracts/simulation';
import type { PackedExteriorMpm3d } from './exteriorBox3d';

export interface ExteriorGpuPilot3dShaders {
  readonly transfer: string;
  readonly radial: string;
  readonly exterior: string;
  /** Bounded experimental projection; absent keeps the original MPM candidate. */
  readonly volumeProjection?: string;
}
export interface ExteriorGpuPilot3dReadback {
  readonly candidate: Float32Array;
  readonly status: number;
  readonly externalImpulseKgMPerSecond: readonly [number, number, number];
  readonly externalWorkJ: number;
  readonly wallImpulseKgMPerSecond: readonly [number, number, number];
  readonly wallImpulseYKgMPerSecond: number;
  readonly particleContacts: number;
  readonly projectionEnergy?: {
    readonly beforeWallJ: number;
    readonly afterWallJ: number;
    readonly afterProjectionJ: number;
    readonly predictedProjectionRemovalJ: number;
    readonly residualPerSecond: number;
    readonly iterations: number;
    readonly initialResidualPerSecond: number;
    readonly maxWallInwardMPerSecond: number;
    readonly wallViolatingSlots: number;
    readonly activeWallRemovalJ: number;
  };
}
export interface ExteriorGpuEncodedStep3d {
  /** Candidate can be consumed by render passes in the caller's encoder. It is not published. */
  readonly candidateBuffer: GPUBuffer;
  readonly candidateBytes: number;
  /** Append the authoritative readback copies after all candidate consumers in this encoder. */
  sealReadback(): Result<void>;
  /** Pin all pilot buffers before the caller may submit the encoder. */
  reserveSubmission(): Result<void>;
  /** Retire an uncertain submission without a ticket only after the queue drains. */
  abandonSubmission(): Result<void>;
  submit(ticket: SubmissionTicket): Promise<Result<ExteriorGpuPilot3dReadback>>;
  /** Discard the caller's encoder after cancellation; its encoded commands are not reversible. */
  cancel(): Result<void>;
}
export interface ExteriorGpuPilot3d {
  readonly device: GPUDevice;
  readonly deviceGeneration: number;
  readonly residentBytes: number;
  readonly particleCount: number;
  readonly slots: number;
  seed(packet: PackedExteriorMpm3d, index: 0 | 1): Result<void>;
  /** Immutable per-slot identity/material/dye/color, owned for the pilot lifetime. */
  seedMetadata(bytes: Uint8Array): Result<GPUBuffer>;
  /** Read-only ownership handoff; caller must guard the returned buffer with a lease. */
  sourceBuffer(index: 0 | 1): Result<GPUBuffer>;
  encodeStep(packet: PackedExteriorMpm3d, sourceIndex: 0 | 1,
    encoder: GPUCommandEncoder): Result<ExteriorGpuEncodedStep3d>;
  step(packet: PackedExteriorMpm3d, sourceIndex: 0 | 1): Promise<Result<ExteriorGpuPilot3dReadback>>;
  readSource(index: 0 | 1): Promise<Result<Uint8Array>>;
  dispose(): void;
}

/** A failed queue fence cannot certify retirement; only a completed fence or device loss can. */
export function waitForExteriorQueueRetirement(device: Pick<GPUDevice, 'queue' | 'lost'>): Promise<void> {
  const terminal = device.lost.then(() => undefined, () => undefined);
  let drained: Promise<void>;
  try { drained = device.queue.onSubmittedWorkDone(); }
  catch { drained = new Promise<void>(() => {}); }
  return Promise.race([drained.then(() => undefined, () => terminal), terminal]);
}

const particleStrideBytes = 144;
const impulseBytes = 128;
const finitePositiveInteger = (value: number) => Number.isSafeInteger(value) && value > 0;
const volumetricLiquidState = (packed: Float32Array): boolean => {
  if (!(packed instanceof Float32Array) || packed.length % 36 !== 0) return false;
  for (let start = 0; start < packed.length; start += 36) {
    const diagonal = [packed[start + 24], packed[start + 29], packed[start + 34]];
    const scale = Math.max(1, ...diagonal.map(Math.abs));
    if (!diagonal.every(value => Number.isFinite(value) && value > 0
      && Math.abs(value - diagonal[0]) <= 1e-5 * scale)) return false;
    const J = packed[start + 10];
    if (!Number.isFinite(J) || J <= 0 || Math.abs(diagonal[0] ** 3 / J - 1) > 1e-4) {
      return false;
    }
    for (const offset of [25, 26, 28, 30, 32, 33]) {
      if (!Number.isFinite(packed[start + offset])
        || Math.abs(packed[start + offset]) > 1e-5 * scale) return false;
    }
  }
  return true;
};

/** Bounded, readback-driven RF-23 pilot. The caller owns the GPUDevice and publication decision. */
export async function createExteriorGpuPilot3d(device: GPUDevice,
  initial: PackedExteriorMpm3d, shaders: ExteriorGpuPilot3dShaders,
  residentBudgetBytes: number, deviceGeneration: number): Promise<Result<ExteriorGpuPilot3d>> {
  const slots = initial?.transfer?.slots;
  const particleBytes = initial?.transfer?.particles?.byteLength;
  const fieldBytes = initial?.radial?.fields?.byteLength;
  const particleCount = particleBytes / particleStrideBytes;
  if (!device || !shaders || ![shaders.transfer, shaders.radial, shaders.exterior]
    .every(source => typeof source === 'string' && source.length > 0)
    || (shaders.volumeProjection !== undefined
      && (typeof shaders.volumeProjection !== 'string' || !shaders.volumeProjection.length
        || particleCount > 64))
    || !finitePositiveInteger(slots) || !finitePositiveInteger(particleCount)
    || !finitePositiveInteger(fieldBytes) || fieldBytes % 16 !== 0
    || initial?.radial?.slots !== slots || initial?.radial?.impulses?.byteLength !== impulseBytes
    || initial?.transfer?.uniform?.byteLength !== 112
    || initial?.radial?.uniform?.byteLength !== 128 || initial?.colliderUniform?.byteLength !== 112
    || typeof initial?.box?.id !== 'string' || !initial.box.id
    || !finitePositiveInteger(residentBudgetBytes) || !finitePositiveInteger(deviceGeneration)) {
    return refusal('invalid-input', 'Invalid exterior GPU pilot packet, shaders or budget');
  }
  if (shaders.volumeProjection !== undefined
    && !volumetricLiquidState(initial.transfer.particles)) {
    return refusal('invalid-input', 'Volumetric liquid projection requires isotropic initial deformation');
  }
  const nodeBytes = slots * 16, particleWallBytes = particleCount * 16;
  const metadataBytes = particleCount * 32;
  const sizes = [particleBytes, particleBytes, metadataBytes, nodeBytes, 112, 128, 112,
    slots * 4, nodeBytes, fieldBytes, impulseBytes, nodeBytes, nodeBytes,
    particleWallBytes, 4, slots * 4, particleBytes, nodeBytes, nodeBytes,
    particleWallBytes, 4, particleBytes,
    ...(shaders.volumeProjection === undefined ? []
      : [particleCount * 4, nodeBytes, 16, nodeBytes, 16,
        particleCount * particleCount * 4, particleCount * 4,
        ...(particleCount >= 8 ? [slots * 4] : [])])];
  const residentBytes = sizes.reduce((total, size) => total + size, 0);
  if (!Number.isSafeInteger(residentBytes) || residentBytes > residentBudgetBytes) {
    return refusal('budget', 'Exterior GPU pilot exceeds resident byte budget');
  }
  const owned: GPUBuffer[] = [];
  const make = (size: number, usage: GPUBufferUsageFlags): GPUBuffer => {
    const buffer = device.createBuffer({ size, usage }); owned.push(buffer); return buffer;
  };
  try {
    const transferModule = device.createShaderModule({ code: shaders.transfer, label: 'next.mpm.p2g3d' });
    const radialModule = device.createShaderModule({ code: shaders.radial, label: 'next.mpm.radialGridForce3d' });
    const exteriorModule = device.createShaderModule({ code: shaders.exterior, label: 'next.mpm.exteriorBox3d' });
    const volumeModule = shaders.volumeProjection === undefined ? null
      : device.createShaderModule({ code: shaders.volumeProjection,
        label: 'next.mpm.apicVolumeProjection3d' });
    for (const module of [transferModule, radialModule, exteriorModule,
      ...(volumeModule === null ? [] : [volumeModule])]) {
      const issues = (await module.getCompilationInfo()).messages.filter(message => message.type !== 'info');
      if (issues.length) return refusal('invalid-input', `Exterior GPU shader compile: ${issues.map(issue => issue.message).join('; ')}`);
    }
    const transferLayout = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      ...[3, 4, 5, 6, 7, 8].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'storage' as const } })),
    ] });
    const exteriorLayout = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      ...[1, 3].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'read-only-storage' as const } })),
      ...[2, 4, 5, 6, 7].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'storage' as const } })),
    ] });
    const volumeLayout = volumeModule === null ? null : device.createBindGroupLayout({ entries: [
      ...[0, 1].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'read-only-storage' as const } })),
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ...[3, 4].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'uniform' as const } })),
      ...[5, 6, 7, 8, 9].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'storage' as const } })),
    ] });
    const volumeAssembleLayout = volumeModule === null ? null : device.createBindGroupLayout({ entries: [
      ...[0, 1].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'read-only-storage' as const } })),
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ...[3, 4].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'uniform' as const } })),
      ...[10, 11, 12].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'storage' as const } })),
    ] });
    const volumeCgLayout = volumeModule === null ? null : device.createBindGroupLayout({ entries: [
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      ...[5, 7, 9, 10, 11].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'storage' as const } })),
    ] });
    const volumeMaskLayout = volumeModule === null ? null : device.createBindGroupLayout({ entries: [
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 12, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
    ] });
    const volumeMarkLayout = volumeModule === null ? null : device.createBindGroupLayout({ entries: [
      ...[0, 1].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'read-only-storage' as const } })),
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ...[3, 4].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'uniform' as const } })),
      ...[5, 12].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'storage' as const } })),
    ] });
    const volumeActiveApplyLayout = volumeModule === null ? null : device.createBindGroupLayout({ entries: [
      ...[0, 1].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'read-only-storage' as const } })),
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ...[3, 4].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'uniform' as const } })),
      ...[5, 6, 7, 8, 12].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'storage' as const } })),
    ] });
    const transferPipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [transferLayout] });
    const exteriorPipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [exteriorLayout] });
    const volumePipelineLayout = volumeLayout === null ? null
      : device.createPipelineLayout({ bindGroupLayouts: [volumeLayout] });
    const volumeAssemblePipelineLayout = volumeAssembleLayout === null ? null
      : device.createPipelineLayout({ bindGroupLayouts: [volumeAssembleLayout] });
    const volumeCgPipelineLayout = volumeCgLayout === null ? null
      : device.createPipelineLayout({ bindGroupLayouts: [volumeCgLayout] });
    const volumeMaskPipelineLayout = volumeMaskLayout === null ? null
      : device.createPipelineLayout({ bindGroupLayouts: [volumeMaskLayout] });
    const volumeMarkPipelineLayout = volumeMarkLayout === null ? null
      : device.createPipelineLayout({ bindGroupLayouts: [volumeMarkLayout] });
    const volumeActiveApplyPipelineLayout = volumeActiveApplyLayout === null ? null
      : device.createPipelineLayout({ bindGroupLayouts: [volumeActiveApplyLayout] });
    const transferPipelines = {} as Record<'clear' | 'countOccupancy' | 'p2g' | 'normalize' | 'g2p', GPUComputePipeline>;
    for (const entryPoint of ['clear', 'countOccupancy', 'p2g', 'normalize', 'g2p'] as const) {
      transferPipelines[entryPoint] = await device.createComputePipelineAsync({ layout: transferPipelineLayout,
        compute: { module: transferModule, entryPoint } });
    }
    const volumetricG2p = volumeModule === null ? null : await device.createComputePipelineAsync({
      layout: transferPipelineLayout,
      compute: { module: transferModule, entryPoint: 'g2pVolumetric' },
    });
    const radialPipeline = await device.createComputePipelineAsync({ layout: 'auto',
      compute: { module: radialModule, entryPoint: 'apply' } });
    const projectNodes = await device.createComputePipelineAsync({ layout: exteriorPipelineLayout,
      compute: { module: exteriorModule, entryPoint: 'projectNodes' } });
    const collideParticles = await device.createComputePipelineAsync({ layout: exteriorPipelineLayout,
      compute: { module: exteriorModule, entryPoint: 'collideParticles' } });
    const collideWorldParticles = await device.createComputePipelineAsync({ layout: exteriorPipelineLayout,
      compute: { module: exteriorModule, entryPoint: 'collideWorldParticles' } });
    const volumeSolve = volumeModule === null ? null : await device.createComputePipelineAsync({
      layout: volumePipelineLayout!, compute: { module: volumeModule, entryPoint: 'solve' },
    });
    const volumeAssemble = volumeModule === null ? null : await device.createComputePipelineAsync({
      layout: volumeAssemblePipelineLayout!, compute: { module: volumeModule, entryPoint: 'assemble' },
    });
    const volumeSolveCg = volumeModule === null ? null : await device.createComputePipelineAsync({
      layout: volumeCgPipelineLayout!, compute: { module: volumeModule, entryPoint: 'solveCg' },
    });
    const volumeApply = volumeModule === null ? null : await device.createComputePipelineAsync({
      layout: volumePipelineLayout!, compute: { module: volumeModule, entryPoint: 'apply' },
    });
    const volumeClearMask = volumeModule === null ? null : await device.createComputePipelineAsync({
      layout: volumeMaskPipelineLayout!, compute: { module: volumeModule, entryPoint: 'clearMask' },
    });
    const volumeMarkInward = volumeModule === null ? null : await device.createComputePipelineAsync({
      layout: volumeMarkPipelineLayout!, compute: { module: volumeModule, entryPoint: 'markInward' },
    });
    const volumeApplyActive = volumeModule === null ? null : await device.createComputePipelineAsync({
      layout: volumeActiveApplyPipelineLayout!, compute: { module: volumeModule, entryPoint: 'applyActive' },
    });

    const measureBeforeWall = volumeModule === null ? null : await device.createComputePipelineAsync({
      layout: volumePipelineLayout!, compute: { module: volumeModule, entryPoint: 'measureBeforeWall' },
    });
    const measureAfterWall = volumeModule === null ? null : await device.createComputePipelineAsync({
      layout: volumePipelineLayout!, compute: { module: volumeModule, entryPoint: 'measureAfterWall' },
    });

    const particleBuffers = [0, 1].map(() => make(particleBytes,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST));
    const metadata = make(metadataBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
    const grid = make(nodeBytes, GPUBufferUsage.STORAGE);
    const transferParams = make(112, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const radialParams = make(128, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const colliderParams = make(112, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const masses = make(slots * 4, GPUBufferUsage.STORAGE);
    const velocities = make(nodeBytes, GPUBufferUsage.STORAGE);
    const fields = make(fieldBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const impulseCommands = make(impulseBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const externalLedger = make(nodeBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    const wallLedger = make(nodeBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    const particleWallLedger = make(particleWallBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    const status = make(4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    const occupancy = make(slots * 4, GPUBufferUsage.STORAGE);
    const candidateRead = make(particleBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
    const wallRead = make(nodeBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
    const externalRead = make(nodeBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
    const particleWallRead = make(particleWallBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
    const statusRead = make(4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
    const sourceRead = make(particleBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
    const volumeMultiplier = volumeModule === null ? null
      : make(particleCount * 4, GPUBufferUsage.STORAGE);
    const energySamples = volumeModule === null ? null
      : make(nodeBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    const projectionProof = volumeModule === null ? null
      : make(16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    const energyRead = volumeModule === null ? null
      : make(nodeBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
    const proofRead = volumeModule === null ? null
      : make(16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
    const volumeGram = volumeModule === null ? null
      : make(particleCount * particleCount * 4, GPUBufferUsage.STORAGE);
    const volumeRhs = volumeModule === null ? null
      : make(particleCount * 4, GPUBufferUsage.STORAGE);
    const volumeActiveMask = volumeModule === null || particleCount < 8 ? null
      : make(slots * 4, GPUBufferUsage.STORAGE);
    const group = (layout: GPUBindGroupLayout, buffers: readonly GPUBuffer[],
      bindings: readonly number[] = buffers.map((_, index) => index)) =>
      device.createBindGroup({ layout, entries: buffers.map((buffer, index) =>
        ({ binding: bindings[index], resource: { buffer } })) });
    const transferGroups = [0, 1].map(index => group(transferLayout,
      [particleBuffers[index], grid, transferParams, velocities,
        particleBuffers[1 - index], status, occupancy, masses, particleWallLedger]));
    const radialGroup = group(radialPipeline.getBindGroupLayout(0),
      [radialParams, masses, velocities, fields, externalLedger, status, wallLedger, impulseCommands]);
    const exteriorGroups = [0, 1].map(index => group(exteriorLayout,
      [colliderParams, masses, velocities, particleBuffers[index],
        particleBuffers[1 - index], wallLedger, particleWallLedger, status]));
    const volumeGroups = volumeLayout === null || volumeMultiplier === null
      || energySamples === null || projectionProof === null ? null
      : [0, 1].map(index => group(volumeLayout,
        [particleBuffers[index], masses, velocities, transferParams, colliderParams,
          volumeMultiplier, wallLedger, status, energySamples, projectionProof]));
    const volumeAssembleGroups = volumeAssembleLayout === null
      || volumeGram === null || volumeRhs === null || volumeActiveMask === null ? null
      : [0, 1].map(index => group(volumeAssembleLayout,
        [particleBuffers[index], masses, velocities, transferParams, colliderParams,
          volumeGram, volumeRhs, volumeActiveMask], [0, 1, 2, 3, 4, 10, 11, 12]));
    const volumeCgGroup = volumeCgLayout === null || volumeMultiplier === null
      || status === null || projectionProof === null || volumeGram === null
      || volumeRhs === null ? null
      : group(volumeCgLayout, [transferParams, volumeMultiplier, status,
        projectionProof, volumeGram, volumeRhs], [3, 5, 7, 9, 10, 11]);
    const volumeMaskGroup = volumeMaskLayout === null || volumeActiveMask === null ? null
      : group(volumeMaskLayout, [transferParams, volumeActiveMask], [3, 12]);
    const volumeMarkGroups = volumeMarkLayout === null || volumeActiveMask === null
      || volumeMultiplier === null ? null
      : [0, 1].map(index => group(volumeMarkLayout,
        [particleBuffers[index], masses, velocities, transferParams, colliderParams,
          volumeMultiplier, volumeActiveMask], [0, 1, 2, 3, 4, 5, 12]));
    const volumeActiveApplyGroups = volumeActiveApplyLayout === null || volumeActiveMask === null
      || volumeMultiplier === null || energySamples === null ? null
      : [0, 1].map(index => group(volumeActiveApplyLayout,
        [particleBuffers[index], masses, velocities, transferParams, colliderParams,
          volumeMultiplier, wallLedger, status, energySamples, volumeActiveMask],
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 12]));
    let closed = false, busy = false, faulted = false, destroyPending = false, destroyed = false;
    let metadataSeeded = false;
    let cancelUnsubmitted: (() => Result<void>) | null = null;
    let internalTicket = 0;
    const destroy = () => {
      if (destroyed) return;
      destroyed = true;
      for (const buffer of owned) buffer.destroy();
    };
    const releaseBusy = () => { busy = false; if (destroyPending) destroy(); };
    const admit = (packet: PackedExteriorMpm3d, index: number): Result<void> => {
      if (closed) return refusal('disposed', 'Exterior GPU pilot is closed');
      if (faulted) return refusal('faulted', 'Exterior GPU pilot faulted after submission');
      if (busy) return refusal('busy', 'Exterior GPU pilot has an in-flight candidate');
      if (index !== 0 && index !== 1) return refusal('invalid-input', 'Invalid particle buffer index');
      if (!packet || packet.transfer?.slots !== slots || packet.radial?.slots !== slots
        || packet.transfer?.particles?.byteLength !== particleBytes
        || packet.transfer?.uniform?.byteLength !== 112 || packet.radial?.uniform?.byteLength !== 128
        || packet.radial?.fields?.byteLength !== fieldBytes
        || packet.radial?.impulses?.byteLength !== impulseBytes
        || packet.colliderUniform?.byteLength !== 112
        || packet.box?.id !== initial.box.id) {
        return refusal('invalid-input', 'Exterior GPU packet shape or collider changed');
      }
      if (shaders.volumeProjection !== undefined
        && !volumetricLiquidState(packet.transfer.particles)) {
        return refusal('invalid-input', 'Volumetric liquid projection requires isotropic deformation');
      }
      return success(undefined);
    };
    const dispatch = (encoder: GPUCommandEncoder, pipeline: GPUComputePipeline,
      bindGroup: GPUBindGroup, count: number) => {
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline); pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(Math.ceil(count / 64)); pass.end();
    };
    const upload = (packet: PackedExteriorMpm3d) => {
      device.queue.writeBuffer(transferParams, 0, packet.transfer.uniform);
      device.queue.writeBuffer(radialParams, 0, packet.radial.uniform);
      device.queue.writeBuffer(colliderParams, 0, packet.colliderUniform);
      device.queue.writeBuffer(fields, 0, packet.radial.fields);
      device.queue.writeBuffer(impulseCommands, 0, packet.radial.impulses);
    };
    const pilot: ExteriorGpuPilot3d = {
      device, deviceGeneration, residentBytes, particleCount, slots,
      sourceBuffer(index) {
        const checked = admit(initial, index); if (!checked.ok) return checked;
        return success(particleBuffers[index]);
      },
      seedMetadata(bytes) {
        const checked = admit(initial, 0); if (!checked.ok) return checked;
        if (metadataSeeded) return refusal('stale', 'Exterior fixed-slot metadata is already seeded');
        if (!(bytes instanceof Uint8Array) || bytes.byteLength !== metadataBytes) {
          return refusal('invalid-input', 'Exterior metadata must cover every fixed particle slot');
        }
        try { device.queue.writeBuffer(metadata, 0, bytes); }
        catch (error) { return refusal('faulted', String(error)); }
        metadataSeeded = true;
        return success(metadata);
      },
      seed(packet, index) {
        const checked = admit(packet, index); if (!checked.ok) return checked;
        try { upload(packet); device.queue.writeBuffer(particleBuffers[index], 0, packet.transfer.particles); }
        catch (error) { return refusal('faulted', String(error)); }
        return success(undefined);
      },
      encodeStep(packet, sourceIndex, encoder) {
        const checked = admit(packet, sourceIndex); if (!checked.ok) return checked;
        if (!encoder) return refusal('invalid-input', 'Exterior GPU command encoder is required');
        busy = true;
        try {
          upload(packet);
          const transferGroup = transferGroups[sourceIndex];
          dispatch(encoder, transferPipelines.clear, transferGroup, slots * 4);
          dispatch(encoder, transferPipelines.countOccupancy, transferGroup, particleCount);
          dispatch(encoder, transferPipelines.p2g, transferGroup, particleCount);
          dispatch(encoder, transferPipelines.normalize, transferGroup, slots);
          dispatch(encoder, radialPipeline, radialGroup, slots);
          if (volumeGroups !== null && measureBeforeWall !== null) {
            dispatch(encoder, measureBeforeWall, volumeGroups[sourceIndex], slots);
          }
          dispatch(encoder, projectNodes, exteriorGroups[sourceIndex], slots);
          if (volumeGroups !== null && measureAfterWall !== null
            && volumeSolve !== null && volumeAssemble !== null
            && volumeSolveCg !== null && volumeApply !== null) {
            dispatch(encoder, measureAfterWall, volumeGroups[sourceIndex], slots);
            if (particleCount < 8) {
              dispatch(encoder, volumeSolve, volumeGroups[sourceIndex], 1);
              dispatch(encoder, volumeApply, volumeGroups[sourceIndex], slots);
            } else {
              if (volumeAssembleGroups === null || volumeCgGroup === null
                || volumeMaskGroup === null || volumeMarkGroups === null
                || volumeActiveApplyGroups === null || volumeClearMask === null
                || volumeMarkInward === null || volumeApplyActive === null) {
                throw Error('Volume projection active-set groups unavailable');
              }
              dispatch(encoder, volumeClearMask, volumeMaskGroup, slots);
              for (let round = 0; round < 3; round++) {
                dispatch(encoder, volumeAssemble, volumeAssembleGroups[sourceIndex], particleCount ** 2);
                dispatch(encoder, volumeSolveCg, volumeCgGroup, 1);
                dispatch(encoder, volumeMarkInward, volumeMarkGroups[sourceIndex], slots);
              }
              dispatch(encoder, volumeAssemble, volumeAssembleGroups[sourceIndex], particleCount ** 2);
              dispatch(encoder, volumeSolveCg, volumeCgGroup, 1);
              dispatch(encoder, volumeApplyActive, volumeActiveApplyGroups[sourceIndex], slots);
            }
          }
          dispatch(encoder, volumetricG2p ?? transferPipelines.g2p, transferGroup, particleCount);
          dispatch(encoder, collideParticles, exteriorGroups[sourceIndex], particleCount);
          dispatch(encoder, collideWorldParticles, exteriorGroups[sourceIndex], particleCount);
          let phase: 'encoded' | 'reserved' | 'submitted' | 'settled' | 'cancelled' = 'encoded';
          let sealed = false;
          const encoded: ExteriorGpuEncodedStep3d = Object.freeze({
            candidateBuffer: particleBuffers[1 - sourceIndex], candidateBytes: particleBytes,
            sealReadback(): Result<void> {
              if (phase !== 'encoded' || sealed) return refusal('stale', 'Exterior readback already sealed or consumed');
              try {
                encoder.copyBufferToBuffer(particleBuffers[1 - sourceIndex], 0, candidateRead, 0, particleBytes);
                encoder.copyBufferToBuffer(wallLedger, 0, wallRead, 0, nodeBytes);
                encoder.copyBufferToBuffer(externalLedger, 0, externalRead, 0, nodeBytes);
                encoder.copyBufferToBuffer(particleWallLedger, 0, particleWallRead, 0, particleWallBytes);
                encoder.copyBufferToBuffer(status, 0, statusRead, 0, 4);
                if (energySamples !== null && energyRead !== null
                  && projectionProof !== null && proofRead !== null) {
                  encoder.copyBufferToBuffer(energySamples, 0, energyRead, 0, nodeBytes);
                  encoder.copyBufferToBuffer(projectionProof, 0, proofRead, 0, 16);
                }
                sealed = true; return success(undefined);
              } catch (error) { return refusal('faulted', `Exterior readback tail failed: ${String(error)}`); }
            },
            reserveSubmission(): Result<void> {
              if (phase !== 'encoded' || !sealed) {
                return refusal('stale', 'Exterior GPU candidate needs a sealed readback');
              }
              phase = 'reserved'; cancelUnsubmitted = null;
              const onLoss = () => {
                if (phase === 'reserved') { phase = 'settled'; releaseBusy(); }
              };
              void device.lost.then(onLoss, onLoss);
              return success(undefined);
            },
            abandonSubmission(): Result<void> {
              if (phase !== 'reserved') return refusal('stale', 'No uncertain exterior submission');
              phase = 'submitted'; faulted = true;
              void waitForExteriorQueueRetirement(device)
                .then(() => { phase = 'settled'; releaseBusy(); });
              return success(undefined);
            },
            async submit(ticket: SubmissionTicket): Promise<Result<ExteriorGpuPilot3dReadback>> {
              if (phase === 'submitted' || phase === 'settled' || phase === 'cancelled') {
                return refusal('stale', 'Exterior GPU candidate already consumed');
              }
              if (!ticket || ticket.deviceGeneration !== deviceGeneration || !ticket.id
                || typeof ticket.completed?.then !== 'function') {
                return refusal('invalid-input', 'Exterior GPU submission ticket does not match the device');
              }
              if (phase !== 'reserved') return refusal('stale', 'Exterior GPU candidate was not reserved');
              phase = 'submitted';
              cancelUnsubmitted = null;
              try {
                if (!sealed) {
                  await ticket.completed;
                  faulted = true;
                  return refusal('faulted', 'Exterior readback tail was not sealed before submission');
                }
                const completion = await ticket.completed;
                if (!completion.ok) { faulted = true; return refusal('faulted', `Exterior GPU submission failed: ${completion.detail}`); }
                const reads = [candidateRead, wallRead, externalRead, particleWallRead, statusRead,
                  ...(energyRead === null || proofRead === null ? [] : [energyRead, proofRead])];
                const mapped = await Promise.allSettled(reads.map(buffer => buffer.mapAsync(GPUMapMode.READ)));
                if (mapped.some(result => result.status === 'rejected')) {
                  mapped.forEach((result, index) => { if (result.status === 'fulfilled') reads[index].unmap(); });
                  faulted = true;
                  return refusal('faulted', 'Exterior GPU readback failed');
                }
                try {
                  const candidate = new Float32Array(candidateRead.getMappedRange().slice(0));
                  const nodeWall = new Float32Array(wallRead.getMappedRange());
                  const external = new Float32Array(externalRead.getMappedRange());
                  const particleWall = new Float32Array(particleWallRead.getMappedRange());
                  const code = new Uint32Array(statusRead.getMappedRange())[0];
                  const wallImpulse = [0, 0, 0];
                  const externalImpulse = [0, 0, 0];
                  let externalWorkJ = 0;
                  let particleContacts = 0;
                  for (let index = 0; index < particleCount; index++) {
                    for (let axis = 0; axis < 3; axis++) {
                      wallImpulse[axis] += particleWall[index * 4 + axis];
                    }
                    particleContacts += particleWall[index * 4 + 3];
                  }
                  for (let slot = 0; slot < slots; slot++) {
                    for (let axis = 0; axis < 3; axis++) {
                      wallImpulse[axis] += nodeWall[slot * 4 + axis];
                      externalImpulse[axis] += external[slot * 4 + axis];
                    }
                    externalWorkJ += external[slot * 4 + 3];
                  }
                  let projectionEnergy: ExteriorGpuPilot3dReadback['projectionEnergy'];
                  if (energyRead !== null && proofRead !== null) {
                    const samples = new Float32Array(energyRead.getMappedRange());
                    let beforeWallJ = 0, afterWallJ = 0, afterProjectionJ = 0;
                    let maxWallInwardMPerSecond = 0, wallViolatingSlots = 0;
                    let activeWallRemovalJ = 0;
                    for (let slot = 0; slot < slots; slot++) {
                      beforeWallJ += samples[slot * 4];
                      afterWallJ += samples[slot * 4 + 1];
                      afterProjectionJ += samples[slot * 4 + 2];
                      activeWallRemovalJ += samples[slot * 4 + 3];
                      const inward = nodeWall[slot * 4 + 3];
                      maxWallInwardMPerSecond = Math.max(maxWallInwardMPerSecond, inward);
                      if (inward > 1e-6) wallViolatingSlots++;
                    }
                    const proof = new Float32Array(proofRead.getMappedRange());
                    projectionEnergy = { beforeWallJ, afterWallJ, afterProjectionJ,
                      predictedProjectionRemovalJ: proof[0], residualPerSecond: proof[1],
                      iterations: proof[2], initialResidualPerSecond: proof[3],
                      maxWallInwardMPerSecond, wallViolatingSlots, activeWallRemovalJ };
                  }
                  return success({ candidate, status: code,
                    externalImpulseKgMPerSecond: externalImpulse as [number, number, number],
                    externalWorkJ,
                    wallImpulseKgMPerSecond: wallImpulse as [number, number, number],
                    wallImpulseYKgMPerSecond: wallImpulse[1], particleContacts, ...(projectionEnergy === undefined ? {} : { projectionEnergy }) });
                } finally { reads.forEach(buffer => buffer.unmap()); }
              } catch (error) {
                faulted = true;
                return refusal('faulted', `Exterior GPU submission/readback failed: ${String(error)}`);
              } finally { phase = 'settled'; releaseBusy(); }
            },
            cancel(): Result<void> {
              if (phase === 'reserved' || phase === 'submitted') {
                return refusal('unsupported', 'Reserved or submitted exterior GPU work cannot be cancelled');
              }
              if (phase !== 'encoded') return refusal('stale', 'Exterior GPU candidate already consumed');
              phase = 'cancelled'; cancelUnsubmitted = null; releaseBusy(); return success(undefined);
            },
          });
          cancelUnsubmitted = encoded.cancel;
          return success(encoded);
        } catch (error) { releaseBusy(); return refusal('faulted', String(error)); }
      },
      async step(packet, sourceIndex) {
        const encoder = device.createCommandEncoder();
        const encoded = pilot.encodeStep(packet, sourceIndex, encoder);
        if (!encoded.ok) return encoded;
        const sealed = encoded.value.sealReadback();
        if (!sealed.ok) { encoded.value.cancel(); return sealed; }
        const reserved = encoded.value.reserveSubmission();
        if (!reserved.ok) { encoded.value.cancel(); return reserved; }
        try { device.queue.submit([encoder.finish()]); }
        catch (error) { encoded.value.abandonSubmission(); return refusal('faulted', String(error)); }
        const ticket: SubmissionTicket = { deviceGeneration, id: `exterior-pilot-${++internalTicket}`,
          completed: device.queue.onSubmittedWorkDone().then(() => success(undefined),
            error => refusal('faulted', String(error))) };
        return encoded.value.submit(ticket);
      },
      async readSource(index) {
        const checked = admit(initial, index); if (!checked.ok) return checked;
        busy = true;
        try {
          const encoder = device.createCommandEncoder();
          encoder.copyBufferToBuffer(particleBuffers[index], 0, sourceRead, 0, particleBytes);
          device.queue.submit([encoder.finish()]);
          await sourceRead.mapAsync(GPUMapMode.READ);
          try { return success(new Uint8Array(sourceRead.getMappedRange().slice(0))); }
          finally { sourceRead.unmap(); }
        } catch (error) { return refusal('faulted', String(error)); }
        finally { releaseBusy(); }
      },
      dispose() {
        if (closed) return;
        closed = true;
        if (cancelUnsubmitted) cancelUnsubmitted();
        if (busy) destroyPending = true; else destroy();
      },
    };
    return success(pilot);
  } catch (error) {
    for (const buffer of owned) buffer.destroy();
    return refusal('faulted', `Exterior GPU pilot creation failed: ${String(error)}`);
  }
}
