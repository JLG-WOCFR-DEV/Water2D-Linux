import { checkedMaterialAllocation3D } from './fluidMaterialGpu3d';
import type { GpuExclusive3D, GpuLease3D } from './gpuExclusive3d';
import type { InkFieldBudget3D } from './inkField3d';
import type { InkProxyFrameInputs3D, InkProxyPublication3D } from './inkProxyProducer3d';
import { INK_GEOMETRY_PROFILE_3D, InkGeometryError3D, checkInkGeometryBudget3D, packInkGeometryQueries3D, inkGeometryResourcePlan3D,
  type InkGeometryPlan3D, type InkGeometryPublication3D, type InkGeometryDiagnostics3D, type InkGeometryQuery3D } from './inkGeometry3d';
import { INK_GEOMETRY_BUILD_3D_WGSL, INK_GEOMETRY_BATCH_3D_WGSL } from './inkGeometryWgsl3d';
export { INK_GEOMETRY_BUILD_3D_WGSL, INK_GEOMETRY_BATCH_3D_WGSL, INK_GEOMETRY_QUERY_3D_WGSL } from './inkGeometryWgsl3d';

let nextGeometryOwner = 1;
type Entry = 'geometryBegin' | 'geometryLeaves' | 'geometryFinalize' | 'geometryQuery';
/** Optional product owner; every buffer belongs to the common M4+M5 ledger. */
export class InkGeometryGpu3D {
  private data!: GPUBuffer; private params!: GPUBuffer; private diagnosticStage!: GPUBuffer;
  private queryInput?: GPUBuffer; private queryOutput?: GPUBuffer;
  private pipelines = {} as Partial<Record<Entry, GPUComputePipeline>>;
  private reductions: GPUComputePipeline[] = []; private groups = {} as Partial<Record<Entry, GPUBindGroup>>; private reductionGroups: GPUBindGroup[] = [];
  private prepared = false; private closed = false; private disposed = false; private busy = false; private borrowing = false;
  private generation = 0; private revision = 0; private faults = 0; private validatedRevision = 0; private stageBytes = 0;
  private queryRevision = 0; private queryCount = 0; private queryIds: number[] = []; private queryGeometryRevision = 0;
  private publication?: Readonly<InkGeometryPublication3D>;
  private pendingEncoder?: GPUCommandEncoder; private pendingLease?: GpuLease3D; private pendingQuery = false;
  readonly ownerGeneration = nextGeometryOwner++;
  private constructor(readonly device: GPUDevice, readonly gate: GpuExclusive3D, readonly plan: Readonly<InkGeometryPlan3D>, private readonly budget: () => InkFieldBudget3D) {}
  get residentBytes() { return this.disposed ? 0 : this.plan.residentBytes; }
  get simultaneousBytes() { return this.residentBytes + this.stageBytes; }
  get diagnosticBusy() { return this.busy; }
  get geometryRevision() { return this.publication?.geometryRevision ?? 0; }
  get status() { return this.closed ? 'closed' : this.faults ? 'faulted' : !this.publication ? 'empty' : this.validatedRevision === this.revision ? 'complete' : 'pending'; }
  /** Pure common growth validation, immediately before physical/M4/caller adoption. */
  validateCandidate(lease:GpuLease3D):void{this.check(lease);if(this.publication||this.pendingEncoder)throw new InkGeometryError3D('busy');if(this.faults)throw new InkGeometryError3D('faulted');checkInkGeometryBudget3D(this.plan,this.budget());}
  static async create(device: GPUDevice, gate: GpuExclusive3D, lease: GpuLease3D, plan: Readonly<InkGeometryPlan3D>, budget: () => InkFieldBudget3D, signal?: AbortSignal): Promise<InkGeometryGpu3D> {
    gate.check(lease); signal?.throwIfAborted(); checkInkGeometryBudget3D(plan, budget());
    const canonical = inkGeometryResourcePlan3D(plan.capacity, {queryCapacity: plan.queryCapacity, budgetScale: plan.budgetScale}, device.limits.minUniformBufferOffsetAlignment);
    if (Object.keys(canonical).some(key => canonical[key as keyof InkGeometryPlan3D] !== plan[key as keyof InkGeometryPlan3D])) throw new InkGeometryError3D('invalid'); plan = canonical;
    const limit = device.limits;
    if (plan.packageBytes > limit.maxBufferSize || plan.packageBytes > limit.maxStorageBufferBindingSize || plan.uniformBytes > limit.maxBufferSize
      || plan.queryOutputBytes > limit.maxStorageBufferBindingSize || plan.queryOutputBytes > limit.maxBufferSize || limit.maxStorageBuffersPerShaderStage < (plan.queryCapacity ? 3 : 1)
      || Math.ceil(plan.leafCount / 64) > limit.maxComputeWorkgroupsPerDimension || plan.queryCapacity > limit.maxComputeWorkgroupsPerDimension) throw new InkGeometryError3D('budget');
    const owner = new InkGeometryGpu3D(device, gate, plan, budget);
    void device.lost.then(() => { owner.faults |= 0x80000000; owner.destroy(); });
    try {
      await checkedMaterialAllocation3D(device, () => {
        owner.data = device.createBuffer({label: 'ink3d.geometry.package', size: plan.packageBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST});
        owner.params = device.createBuffer({label: 'ink3d.geometry.control', size: plan.uniformBytes, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST});
        owner.diagnosticStage = device.createBuffer({label: 'ink3d.geometry.diagnostic-stage', size: 64, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST});
        if (plan.queryCapacity) {
          owner.queryInput = device.createBuffer({label: 'ink3d.geometry.queries', size: plan.queryInputBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST});
          owner.queryOutput = device.createBuffer({label: 'ink3d.geometry.results', size: plan.queryOutputBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC});
        }
        const module = device.createShaderModule({label: 'ink3d.geometry.build', code: INK_GEOMETRY_BUILD_3D_WGSL});
        for (const entry of ['geometryBegin', 'geometryLeaves', 'geometryFinalize'] as Entry[]) owner.pipelines[entry] = device.createComputePipeline({label: 'ink3d.' + entry, layout: 'auto', compute: {module, entryPoint: entry}});
        for (let level = plan.height - 1; level >= 0; level--) owner.reductions.push(device.createComputePipeline({label: 'ink3d.geometryReduce.' + level, layout: 'auto', compute: {module, entryPoint: 'geometryReduce', constants: {igLevelStart: 2 ** level - 1, igLevelCount: 2 ** level}}}));
        if (plan.queryCapacity) {
          const queries = device.createShaderModule({label: 'ink3d.geometry.queries-shared', code: INK_GEOMETRY_BATCH_3D_WGSL});
          owner.pipelines.geometryQuery = device.createComputePipeline({label: 'ink3d.geometryQuery', layout: 'auto', compute: {module: queries, entryPoint: 'geometryQuery'}});
        }
        owner.prepareGroups();
        return owner;
      }, () => owner.destroy(), signal);
      gate.check(lease); if (owner.closed || signal?.aborted) throw new InkGeometryError3D('aborted'); checkInkGeometryBudget3D(plan, budget()); return owner;
    } catch (error) { owner.destroy(); throw error; }
  }
  private prepareGroups(): void {
    const group = (pipeline: GPUComputePipeline, entry: Entry | 'reduce') => {
      const entries: GPUBindGroupEntry[] = [{binding: 0, resource: {buffer: this.data}}];
      if (entry !== 'geometryFinalize' && entry !== 'reduce') entries.push({binding: 1, resource: {buffer: this.params, size: 128}});
      if (entry === 'geometryQuery') entries.push({binding: 2, resource: {buffer: this.queryInput!}}, {binding: 3, resource: {buffer: this.queryOutput!}});
      return this.device.createBindGroup({layout: pipeline.getBindGroupLayout(0), entries});
    };
    for (const entry of Object.keys(this.pipelines) as Entry[]) this.groups[entry] = group(this.pipelines[entry]!, entry);
    this.reductionGroups = this.reductions.map(p => group(p, 'reduce')); this.prepared = true;
  }
  private check(lease: GpuLease3D): void {
    this.gate.check(lease); if (this.closed) throw new InkGeometryError3D('aborted'); if (this.busy || this.borrowing) throw new InkGeometryError3D('busy');
  }
  private inputsCheck(inputs: Readonly<InkProxyFrameInputs3D>): void {
    this.check(inputs.lease);
    if (this.pendingEncoder) throw new InkGeometryError3D('busy');
    if (inputs.gate !== this.gate || inputs.source.lease.token !== inputs.lease.token) throw new InkGeometryError3D('invalid');
    if (this.faults) throw new InkGeometryError3D('faulted');
    if (!inputs.isCurrent() || !inputs.source.isCurrent(true)) throw new InkGeometryError3D('stale');
    if (inputs.capacity !== this.plan.capacity || inputs.source.identity.capacity !== this.plan.capacity) throw new InkGeometryError3D('stale');
    if (!inputs.source.proxies.ready || inputs.source.profile.diffusionPerSecond !== 0) throw new InkGeometryError3D('unsupported');
    if (this.revision >= 0xffffffff || this.queryRevision >= 0xffffffff || Object.values(inputs.source.identity).some(v => !Number.isSafeInteger(v) || v < 0 || v > 0xffffffff)) throw new InkGeometryError3D('budget');
    checkInkGeometryBudget3D(this.plan, this.budget());
  }
  /** Own groups only: no initial descriptor packet or scope inside a frame is required. */
  async prepare(inputs: Readonly<InkProxyFrameInputs3D>, signal?: AbortSignal): Promise<void> {
    if (!inputs.canPrepare()) throw new InkGeometryError3D('busy'); this.inputsCheck(inputs); signal?.throwIfAborted(); this.busy = true;
    const generation = this.generation;
    try {
      // The own groups were validated in create scopes, including the entire growth candidate.
      // Content revisions with unchanged own resources need no new groups/scopes per frame.
      await Promise.resolve();
      this.gate.check(inputs.lease); if (this.closed || signal?.aborted) throw new InkGeometryError3D('aborted');
      if (generation !== this.generation || !inputs.isCurrent() || !inputs.source.isCurrent(true)) throw new InkGeometryError3D('stale');
      checkInkGeometryBudget3D(this.plan, this.budget());
    } finally { this.busy = false; if (this.closed) this.disposeResources(); }
  }
  preflight(inputs: Readonly<InkProxyFrameInputs3D>): void { this.inputsCheck(inputs); if (!this.prepared) throw new InkGeometryError3D('source-unavailable'); }
  encodeBuild(encoder: GPUCommandEncoder, descriptors: GPUBuffer, packet: Readonly<InkProxyPublication3D>): void {
    this.preflight(packet); if (descriptors.size < 256 + 80 * this.plan.capacity || !(descriptors.usage & GPUBufferUsage.COPY_SRC)) throw new InkGeometryError3D('invalid');
    if (packet.uniforms.sph.length !== 16 || !packet.uniforms.sph.every(Number.isFinite) || packet.uniforms.sph[1] > 0.5) throw new InkGeometryError3D('unsupported');
    const revision = ++this.revision, generation = this.generation, source = packet.identity.source;
    this.pendingEncoder = encoder; this.pendingLease = packet.lease; this.pendingQuery = false;
    const control = new Uint32Array(32); control.set([this.plan.capacity, this.plan.leafCount, this.plan.nodeCount, this.plan.nodeOffset / 4]);
    control.set([revision, packet.identity.serial, source.materialEpoch, source.submittedMaterialRevision], 4);
    control.set([0, this.plan.queryStrideBytes / 4, this.plan.componentCapacity, this.plan.budgetScale], 8);
    control.set([source.ownerGeneration, source.physicalRevision, source.geometryRevision, packet.identity.allocationRevision,
      packet.identity.serial, packet.identity.guideOwner, packet.identity.guideRevision, packet.draw.kind,
      packet.draw.stride, packet.identity.fw, packet.identity.fh, packet.identity.guideOwner === 0 ? 0 : 1, source.renderProducerRevision], 16);
    const sph = packet.uniforms.sph, clip = new Float32Array(12); clip.set(sph.slice(4, 12)); clip[8] = sph[2]; clip[9] = sph[1];
    this.device.queue.writeBuffer(this.params, 0, control); this.device.queue.writeBuffer(this.data, 256, clip);
    encoder.copyBufferToBuffer(descriptors, 0, this.data, 0, 256); encoder.copyBufferToBuffer(descriptors, 256, this.data, 320, 80 * this.plan.capacity);
    const dispatch = (pipeline: GPUComputePipeline, group: GPUBindGroup, count: number, label: string) => { const pass = encoder.beginComputePass({label}); pass.setPipeline(pipeline); pass.setBindGroup(0, group); pass.dispatchWorkgroups(count); pass.end(); };
    dispatch(this.pipelines.geometryBegin!, this.groups.geometryBegin!, 1, 'ink3d.geometryBegin');
    dispatch(this.pipelines.geometryLeaves!, this.groups.geometryLeaves!, Math.ceil(this.plan.leafCount / 64), 'ink3d.geometryLeaves');
    this.reductions.forEach((pipeline, i) => dispatch(pipeline, this.reductionGroups[i], Math.ceil(2 ** (this.plan.height - 1 - i) / 64), 'ink3d.geometryReduce'));
    dispatch(this.pipelines.geometryFinalize!, this.groups.geometryFinalize!, 1, 'ink3d.geometryFinalize');
    const publication: Readonly<InkGeometryPublication3D> = Object.freeze({profile: INK_GEOMETRY_PROFILE_3D, ownerGeneration: this.ownerGeneration, geometryRevision: revision, packet,
      liquidStatus: 'unresolved', visibilityStatus: 'not-evaluated', isCurrent: () => !this.closed && !this.faults && this.generation === generation && this.publication === publication && packet.isCurrent()});
    this.publication = publication; this.validatedRevision = 0; this.queryCount = 0;
  }
  withGeometry<T>(lease: GpuLease3D, use: (data: GPUBuffer, publication: Readonly<InkGeometryPublication3D>) => T): T {
    this.check(lease); const publication = this.publication; if (!publication) throw new InkGeometryError3D('source-unavailable'); this.delivery(lease, publication);
    this.borrowing = true;
    try { const result = use(this.data, publication); this.delivery(lease, publication); if (result && typeof (result as {then?: unknown}).then === 'function') throw new InkGeometryError3D('invalid'); return result; }
    finally { this.borrowing = false; }
  }
  encodeQueries(encoder: GPUCommandEncoder, queries: readonly InkGeometryQuery3D[], lease: GpuLease3D): void {
    this.check(lease); const publication = this.publication; if (!publication) throw new InkGeometryError3D('source-unavailable'); this.delivery(lease, publication);
    if (this.pendingEncoder && (this.pendingEncoder !== encoder || this.pendingQuery)) throw new InkGeometryError3D('busy');
    if (!this.queryInput || !this.queryOutput || !this.groups.geometryQuery) throw new InkGeometryError3D('source-unavailable');
    if (this.queryRevision >= 0xffffffff) throw new InkGeometryError3D('budget'); const words = packInkGeometryQueries3D(this.plan, queries); checkInkGeometryBudget3D(this.plan, this.budget());
    const batch = new Uint32Array([queries.length, this.plan.queryStrideBytes / 4, this.plan.componentCapacity, this.plan.budgetScale, ++this.queryRevision, 0, 0, 0]);
    this.pendingEncoder = encoder; this.pendingLease = lease; this.pendingQuery = true;
    this.device.queue.writeBuffer(this.params, 32, batch); this.device.queue.writeBuffer(this.queryInput, 0, words);
    const pass = encoder.beginComputePass({label: 'ink3d.geometryQuery'}); pass.setPipeline(this.pipelines.geometryQuery!); pass.setBindGroup(0, this.groups.geometryQuery); pass.dispatchWorkgroups(queries.length); pass.end();
    this.queryGeometryRevision = publication.geometryRevision; this.queryCount = queries.length; this.queryIds = queries.map((q, i) => q.queryId ?? i);
  }
  /** Caller invokes this synchronously after submitting this exact encoder under the shared lease. */
  submitted(encoder: GPUCommandEncoder): void {
    if (!this.pendingLease || this.pendingEncoder !== encoder) throw new InkGeometryError3D('stale'); this.check(this.pendingLease);
    if (!this.publication) throw new InkGeometryError3D('stale'); this.delivery(this.pendingLease, this.publication);
    this.pendingEncoder = undefined; this.pendingLease = undefined; this.pendingQuery = false;
  }
  private delivery(lease: GpuLease3D, publication: Readonly<InkGeometryPublication3D>, signal?: AbortSignal): void {
    this.gate.check(lease); if (this.closed || signal?.aborted) throw new InkGeometryError3D('aborted');
    if (this.faults) throw new InkGeometryError3D('faulted'); if (this.publication !== publication || !publication.isCurrent()) throw new InkGeometryError3D('stale');
  }
  private async diagnosticsOwned(lease: GpuLease3D, signal?: AbortSignal): Promise<InkGeometryDiagnostics3D> {
    const publication = this.publication; if (!publication) throw new InkGeometryError3D('source-unavailable'); this.delivery(lease, publication, signal);
    try {
      const encoder = this.device.createCommandEncoder(); encoder.copyBufferToBuffer(this.data, 0, this.diagnosticStage, 0, 64); this.device.queue.submit([encoder.finish()]);
      await this.diagnosticStage.mapAsync(GPUMapMode.READ); this.delivery(lease, publication, signal);
      const words = new Uint32Array(this.diagnosticStage.getMappedRange().slice(0));
      if (words[0] !== 1 || words[2] !== publication.packet.identity.serial || words[11] !== this.plan.capacity || words[12] !== publication.packet.identity.source.materialEpoch
        || words[13] !== publication.packet.identity.source.submittedMaterialRevision || words[14] !== publication.geometryRevision) throw new InkGeometryError3D('stale');
      this.faults |= words[1]; const componentStatus = this.faults ? 'faulted' : words[15] === 1 ? 'complete' : words[15] === 2 ? 'unsupported' : 'unresolved';
      if (componentStatus === 'complete') this.validatedRevision = publication.geometryRevision;
      return {componentStatus, faultFlags: this.faults, words, publication, liquidStatus: 'unresolved', visibilityStatus: 'not-evaluated'};
    } catch (error) { if (this.closed || signal?.aborted) throw new InkGeometryError3D('aborted'); throw error; }
    finally { try { this.diagnosticStage.unmap(); } catch { /* Device loss invalidates maps. */ } }
  }
  async readDiagnostics(lease: GpuLease3D, signal?: AbortSignal): Promise<InkGeometryDiagnostics3D> {
    this.check(lease); if (this.pendingEncoder) throw new InkGeometryError3D('stale'); this.busy = true; try { return await this.diagnosticsOwned(lease, signal); } finally { this.busy = false; if (this.closed) this.disposeResources(); }
  }
  async readQueries(lease: GpuLease3D, signal?: AbortSignal) {
    this.check(lease); const publication = this.publication, queryRevision = this.queryRevision, count = this.queryCount;
    if (this.pendingEncoder) throw new InkGeometryError3D('stale');
    if (!publication || !count || !this.queryOutput || this.queryGeometryRevision !== publication.geometryRevision) throw new InkGeometryError3D('source-unavailable');
    const bytes = count * this.plan.queryStrideBytes; checkInkGeometryBudget3D(this.plan, this.budget(), bytes); this.stageBytes = bytes; this.busy = true; let stage: GPUBuffer | undefined;
    const guard = () => { this.delivery(lease, publication, signal); if (this.queryRevision !== queryRevision || this.queryCount !== count) throw new InkGeometryError3D('stale'); };
    try {
      const diagnostic = await this.diagnosticsOwned(lease, signal); if (diagnostic.componentStatus === 'faulted') throw new InkGeometryError3D('faulted'); guard();
      stage = await checkedMaterialAllocation3D(this.device, () => this.device.createBuffer({label: 'ink3d.geometry.query-stage', size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST}), candidate => candidate?.destroy(), signal);
      guard(); checkInkGeometryBudget3D(this.plan, this.budget(), bytes); const encoder = this.device.createCommandEncoder(); encoder.copyBufferToBuffer(this.queryOutput, 0, stage, 0, bytes); this.device.queue.submit([encoder.finish()]);
      await stage.mapAsync(GPUMapMode.READ); guard(); const words = new Uint32Array(stage.getMappedRange().slice(0)); guard();
      for (let i = 0; i < count; i++) { const at = i * this.plan.queryStrideBytes / 4; if (words[at + 8] !== publication.geometryRevision || words[at + 14] !== queryRevision || words[at + 15] !== this.queryIds[i]) throw new InkGeometryError3D('stale'); }
      for (let i = 0; i < count; i++) { if (words[i * this.plan.queryStrideBytes / 4] === 5) { this.faults |= 16; throw new InkGeometryError3D('faulted'); } }
      return {words, count, componentCapacity: this.plan.componentCapacity, queryStrideBytes: this.plan.queryStrideBytes, queryRevision, diagnostic, publication};
    } catch (error) { if (this.closed || signal?.aborted) throw new InkGeometryError3D('aborted'); throw error; }
    finally { try { stage?.unmap(); } catch { /* Device loss invalidates maps. */ } stage?.destroy(); this.stageBytes = 0; this.busy = false; if (this.closed) this.disposeResources(); }
  }
  invalidateSource(): void { if (this.borrowing) throw new InkGeometryError3D('busy'); this.generation++; this.publication = undefined; this.validatedRevision = 0; this.queryCount = 0; }
  private disposeResources(): void { if (this.disposed) return; this.disposed = true; this.data?.destroy(); this.params?.destroy(); this.diagnosticStage?.destroy(); this.queryInput?.destroy(); this.queryOutput?.destroy(); }
  destroy(): void { if (this.borrowing) throw new InkGeometryError3D('busy'); if (this.closed) return; this.closed = true; this.generation++; this.publication = undefined; if (!this.busy) this.disposeResources(); }
}
