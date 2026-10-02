import { InkDiffusionGpu2D } from './inkDiffusionGpu2d';
import { checkInkDiffusionBudget, diffusionCoefficient, inkDiffusionLayout2D, offInkDiffusionStatus, InkDiffusionError, type InkDiffusionBudgetContext, type InkDiffusionStatus, type InkDiffusionSolid2D } from './inkDiffusion2d';
import { GpuExclusive3D } from './gpuExclusive3d';
import { checkedRenderTargetAllocation3D, checkRenderTargetBudget3D } from './renderTargetAllocation3d';
import {
  MATERIAL_JOURNAL_LIMIT,
  MATERIAL_PEAK_LIMIT,
  MATERIAL_RESIDENT_LIMIT,
  MaterialError,
  PassiveInkState,
  type InkProfile,
  type MaterialEvent,
  type InkCommand,
  type MaterialResult,
} from './fluidMaterial';
import { materialSnapshot, type MaterialSnapshotV1 } from './fluidMaterialSnapshot';

export class MaterialBusyError extends Error {
  constructor() {
    super('Passive ink owner busy');
    this.name = 'MaterialBusyError';
  }
}
type Kernel = { pipe: GPUComputePipeline; layout: GPUBindGroupLayout };
type Sources = { pv: GPUBuffer; alive: GPUBuffer; aliveDst: GPUBuffer; counters: GPUBuffer; obstacles?:GPUBuffer };
const WG = 64;
const HEADER = `
struct Mat { id:u32, material:u32, c:f32, reserved:u32 };
struct Prm { cap:u32, n:u32, idBase:u32, eventIndex:u32,
 epoch:u32, sequence:u32, revision:u32, kind:u32,
 emitter:f32, cx:f32, cy:f32, radius:f32, dose:f32, pad0:f32, pad1:f32, pad2:f32 };
@group(0) @binding(0) var<uniform> P:Prm;
`;
const INIT =
  HEADER +
  `
@group(0) @binding(1) var<storage,read> alive:array<u32>;
@group(0) @binding(2) var<storage,read_write> mat:array<Mat>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) gid:vec3u) {
 let i=gid.x; if(i>=P.cap){return;}
 mat[i]=Mat(0u,0u,0.0,0u); if(alive[i]!=0u){mat[i].id=P.idBase+i;}
}`;
const INJECT =
  HEADER +
  `
@group(0) @binding(1) var<storage,read> alive:array<u32>;
@group(0) @binding(2) var<storage,read> pv:array<vec4f>;
@group(0) @binding(3) var<storage,read_write> mat:array<Mat>;
@group(0) @binding(4) var<storage,read_write> contributions:array<vec4f>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) gid:vec3u) {
 let i=gid.x; if(i>=P.cap){return;} contributions[i]=vec4f(0.0);
 if(alive[i]==0u){return;}
 let raw=pv[i].xy-vec2f(P.cx,P.cy);if(any(abs(raw)>vec2f(P.radius))){return;}
 let delta=raw/P.radius;
 let w=max(0.0,1.0-dot(delta,delta));
 let dose=P.dose*w*w*w; let old=mat[i].c; let next=min(1.0,old+dose);
 mat[i].c=next; contributions[i]=vec4f(next-old,0.0,0.0,max(0.0,dose-(1.0-old)));
}`;
const COMPACT =
  HEADER +
  `
@group(0) @binding(1) var<storage,read> alive:array<u32>;
@group(0) @binding(2) var<storage,read> dst:array<u32>;
@group(0) @binding(3) var<storage,read> mat:array<Mat>;
@group(0) @binding(4) var<storage,read_write> work:array<Mat>;
@group(0) @binding(5) var<storage,read_write> contributions:array<vec4f>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) gid:vec3u) {
 let i=gid.x; if(i>=P.cap){return;} contributions[i]=vec4f(0.0);
 if(i>=P.n){return;} if(alive[i]!=0u){work[dst[i]]=mat[i];}
 else {contributions[i].z=mat[i].c;}
}`;
const PUBLISH =
  HEADER +
  `
@group(0) @binding(1) var<storage,read> counters:array<u32>;
@group(0) @binding(2) var<storage,read> work:array<Mat>;
@group(0) @binding(3) var<storage,read_write> mat:array<Mat>;
@group(0) @binding(4) var<storage,read_write> contributions:array<vec4f>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) gid:vec3u) {
 let i=gid.x; if(i>=P.cap){return;} let live=counters[5]; let total=counters[0];
 if(i<live){mat[i]=work[i];}
 else if(i<total){mat[i]=Mat(P.idBase+i-live,0u,P.emitter,0u);contributions[i].y=P.emitter;}
 else {mat[i]=Mat(0u,0u,0.0,0u);}
}`;
const REDUCE =
  HEADER +
  `
@group(0) @binding(1) var<storage,read> contributions:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> blocks:array<vec4f>;
var<workgroup> sums:array<vec4f,64>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) gid:vec3u,@builtin(local_invocation_id) lid:vec3u,@builtin(workgroup_id) wid:vec3u){
 let t=lid.x; sums[t]=vec4f(0.0);if(gid.x<P.cap){sums[t]=contributions[gid.x];}workgroupBarrier();
 for(var d=32u;d>0u;d>>=1u){if(t<d){sums[t]+=sums[t+d];}workgroupBarrier();}
 if(t==0u){blocks[wid.x]=sums[0];}
}`;
const JOURNAL =
  HEADER +
  `
struct Event { epoch:u32,sequence:u32,revision:u32,kind:u32,quantity:vec4f };
@group(0) @binding(1) var<storage,read> blocks:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> journal:array<Event>;
var<workgroup> sums:array<vec4f,256>;
@compute @workgroup_size(256) fn main(@builtin(local_invocation_id) lid:vec3u){
 let t=lid.x;sums[t]=vec4f(0.0);if(t<(P.cap+63u)/64u){sums[t]=blocks[t];}workgroupBarrier();
 for(var d=128u;d>0u;d>>=1u){if(t<d){sums[t]+=sums[t+d];}workgroupBarrier();}
 if(t==0u){journal[P.eventIndex]=Event(P.epoch,P.sequence,P.revision,P.kind,sums[0]);}
}`;
const CENSUS =
  HEADER +
  `
@group(0) @binding(1) var<storage,read> alive:array<u32>;
@group(0) @binding(2) var<storage,read> mat:array<Mat>;
@group(0) @binding(3) var<storage,read_write> state:array<u32>;
var<workgroup> counts:array<u32,256>;var<workgroup> errors:array<u32,256>;var<workgroup> invalid:u32;
@compute @workgroup_size(256) fn main(@builtin(local_invocation_id) lid:vec3u){
 let t=lid.x;var count=0u;var bad=0u;
 for(var i=t;i<P.cap;i+=256u){if(alive[i]!=0u){count++;if(mat[i].id==0u||!(mat[i].c>=0.0&&mat[i].c<=1.0)||mat[i].material!=0u||mat[i].reserved!=0u){bad++;}}else{if(mat[i].id!=0u||mat[i].c!=0.0||mat[i].material!=0u||mat[i].reserved!=0u){bad++;}}}
 counts[t]=count;errors[t]=bad;workgroupBarrier();
 for(var d=128u;d>0u;d>>=1u){if(t<d){counts[t]+=counts[t+d];errors[t]+=errors[t+d];}workgroupBarrier();}
 if(t==0u){invalid=errors[0];}workgroupBarrier();let n=counts[0]; var sparse=0u;
 for(var i=t;i<P.cap;i+=256u){if((i<n)!=(alive[i]!=0u)){sparse++;}}
 errors[t]=sparse;workgroupBarrier();
 for(var d=128u;d>0u;d>>=1u){if(t<d){errors[t]+=errors[t+d];}workgroupBarrier();}
 if(t==0u){state[0]=n;state[1]=errors[0]+invalid;state[2]=P.epoch;state[3]=P.revision;}
}`;

/** Optional 2D material owner. No calls to this class exist on the default path. */
export class PassiveInkGpu extends PassiveInkState {
  readonly lock = new GpuExclusive3D();
  private readGeneration = 0;
  private current!: GPUBuffer;
  private work!: GPUBuffer;
  private contributions!: GPUBuffer;
  private blocks!: GPUBuffer;
  private journal!: GPUBuffer;
  private uniforms!: GPUBuffer;
  private state!: GPUBuffer;
  private kernels!: Record<string, Kernel>;
  private created: GPUBuffer[] = [];
  private journalCount = 0;
  private sequence = 0;
  private lastConsumedSequence = 0;
  private submittedRevision = 0;
  private pendingStep?: { n: number; idBase: number; revision: number; emitter: number };
  private stride: number;
  private readonly baseResidentBytes: number;
  private diffusion?:InkDiffusionGpu2D;
  get residentBytes():number{return this.baseResidentBytes+(this.diffusion?.residentBytes??0);}
  override get terminalFaulted():boolean{return this.diffusion?.faulted??false;}
  get diffusionState():Readonly<InkDiffusionStatus>{return this.diffusion?.state??offInkDiffusionStatus(this.epoch,this.configurationRevision);}
  initialLiveCount = 0;
  constructor(
    epoch: number,
    profile: InkProfile,
    private device: GPUDevice,
    readonly capacity: number,
    private sources: Sources,
  ) {
    super(epoch, profile);
    this.stride = Math.max(64, device.limits.minUniformBufferOffsetAlignment);
    this.baseResidentBytes =
      capacity * 48 + Math.ceil(capacity / WG) * 16 + MATERIAL_JOURNAL_LIMIT * 32 + 33 * this.stride + 64;
  }
  get busy(): boolean {
    return this.lock.busy || this.closed;
  }
  get needsFlush(): boolean {
    return this.journalCount >= MATERIAL_JOURNAL_LIMIT - 64;
  }
  override add(command: InkCommand): MaterialResult {
    if (this.closed) return { ok: false, reason: 'aborted' };
    if (this.sequence + this.commands.length + 1 > 0xffffffff) return { ok: false, reason: 'budget' };
    return super.add(command);
  }
  assertMutable(): void {
    if (this.closed) throw new MaterialError('aborted');
    if(this.terminalFaulted)throw new MaterialError('faulted');
    if (this.lock.busy) throw new MaterialBusyError();
  }
  /** Synchronous borrowing ends after encoding/submission on this same queue. */
  withRenderSource<T>(operation: (source: {
    pv: GPUBuffer; alive: GPUBuffer; material: GPUBuffer;
    capacity: number; epoch: number; revision: number; profile: InkProfile; residentBytes: number;
  }) => T): T {
    this.assertMutable();
    const lease = this.lock.tryAcquire('material-render-encode');
    if (!lease) throw new MaterialBusyError();
    try {
      return operation({ ...this.sources, material: this.current, capacity: this.capacity,
        epoch: this.epoch, revision: this.submittedRevision, profile: this.profile, residentBytes: this.residentBytes });
    } finally { this.lock.release(lease); }
  }
  invalidateReads(): void {
    this.readGeneration++;
  }
  canBatch(steps: number, emitReservation: number): boolean {
    return (
      !this.busy && !this.terminalFaulted &&
      this.journalCount + this.commands.length + steps <= MATERIAL_JOURNAL_LIMIT &&
      this.nextId + emitReservation <= 0x100000000 &&
      this.sequence + this.commands.length + steps <= 0xffffffff &&
      this.revision + steps <= 0xffffffff
    );
  }
  async owned<T>(kind: string, operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const lease = await this.lock.acquire(kind, { signal });
    try {
      this.lock.check(lease);
      signal?.throwIfAborted();
      if(this.terminalFaulted&&kind!=='material-reset')throw new MaterialError('faulted');
      if(['material-speed-read','material-physical-read','material-body-read'].includes(kind))await this.validateDiffusion();
      const value = await operation();
      this.lock.check(lease);
      signal?.throwIfAborted();
      return value;
    } finally {
      this.lock.release(lease);
    }
  }
  private diffusionSource(obstacleCount=0){return {pv:this.sources.pv,alive:this.sources.alive,material:this.current,obstacles:this.sources.obstacles,obstacleCount};}
  async refreshDiffusionDiagnostics(signal?:AbortSignal):Promise<Readonly<InkDiffusionStatus>> {
    if(this.closed||signal?.aborted)throw new MaterialError('aborted');
    if(!this.diffusion||this.terminalFaulted)return this.diffusionState;
    return this.owned('material-diffusion-read',async()=>{
      signal?.throwIfAborted();await this.diffusion!.readDiagnostics();signal?.throwIfAborted();return this.diffusionState;
    },signal);
  }
  private async validateDiffusion():Promise<void>{
    if(!this.diffusion)return;
    try{await this.diffusion.validateSubmission();}catch(error){
      if(this.closed)throw new MaterialError('aborted');
      if(error instanceof InkDiffusionError&&error.reason==='aborted')throw new MaterialError('stale');
      throw new MaterialError(this.terminalFaulted?'faulted':'stale');
    }
  }
  async configureDiffusion(D:number,context?:InkDiffusionBudgetContext,signal?:AbortSignal):Promise<MaterialResult>{
    if(this.closed||signal?.aborted)return {ok:false,reason:'aborted'};
    if(this.busy)return {ok:false,reason:'busy'};
    if(this.terminalFaulted)return {ok:false,reason:'faulted'};
    let candidate:InkDiffusionGpu2D|undefined;
    try{
      diffusionCoefficient(D);
      return await this.owned('material-diffusion-configure',async()=>{
        if(this.commands.length>0)return {ok:false,reason:'busy'} as MaterialResult;
        if(D===this.profile.diffusionPerSecond)return this.result();
        if(this.revision>=0xffffffff||this.configurationRevision>=0xffffffff)return {ok:false,reason:'budget'} as MaterialResult;
        const epoch=this.epoch,generation=this.readGeneration;
        const bytes=D>0?inkDiffusionLayout2D(this.capacity).residentBytes:0;
        checkInkDiffusionBudget(this.baseResidentBytes,this.diffusion?.residentBytes??0,bytes,this.capacity,context);
        await this.device.queue.onSubmittedWorkDone();
        await this.validateDiffusion();
        signal?.throwIfAborted();
        if(this.closed)throw new MaterialError('aborted');
        if(epoch!==this.epoch||generation!==this.readGeneration)throw new MaterialError('stale');
        if(D>0)candidate=await InkDiffusionGpu2D.create(this.device,{capacity:this.capacity,D,epoch,configurationRevision:this.configurationRevision+1,source:this.diffusionSource()},signal);
        signal?.throwIfAborted();
        if(this.closed)throw new MaterialError('aborted');
        if(epoch!==this.epoch||generation!==this.readGeneration||this.commands.length>0)throw new MaterialError('stale');
        const old=this.diffusion;this.commitDiffusionProfile(D);this.diffusion=candidate;candidate=undefined;
        this.submittedRevision=this.revision;this.executedRevision=this.revision;old?.destroy();
        return this.result();
      },signal);
    }catch(error){candidate?.destroy();return {ok:false,reason:signal?.aborted||this.closed?'aborted':error instanceof MaterialError?error.reason
      :error instanceof InkDiffusionError&&error.reason==='invalid'?'invalid'
      :error&&typeof error==='object'&&'reason' in error&&error.reason==='budget'?'budget':'allocation'};}
  }
  encodeDiffusion(enc:GPUCommandEncoder,dt:number,solids:readonly InkDiffusionSolid2D[],obstacleCount:number):void {
    if(this.diffusion)this.diffusion.encode(enc,this.diffusionSource(obstacleCount),dt,solids,this.pendingStep?.revision??this.revision);
  }
  async initialize(signal?: AbortSignal): Promise<void> {
    if(this.profile.diffusionPerSecond>0)checkInkDiffusionBudget(this.baseResidentBytes,0,inkDiffusionLayout2D(this.capacity).residentBytes,this.capacity);

    checkRenderTargetBudget3D(0, this.residentBytes, {
      candidateBytes: MATERIAL_RESIDENT_LIMIT,
      transitionBytes: MATERIAL_PEAK_LIMIT,
    });
    if (
      this.capacity > 16384 ||
      this.device.limits.maxStorageBuffersPerShaderStage < 5 ||
      this.capacity * 16 > this.device.limits.maxStorageBufferBindingSize ||
      33 * this.stride > this.device.limits.maxBufferSize
    )
      throw new MaterialError('budget');
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    const make = (size: number, usage = storage) => {
      const b = this.device.createBuffer({ size, usage });
      this.created.push(b);
      return b;
    };
    try {
      await checkedRenderTargetAllocation3D(
        this.device,
        () => {
          this.current = make(this.capacity * 16);
          this.work = make(this.capacity * 16);
          this.contributions = make(this.capacity * 16);
          this.blocks = make(Math.ceil(this.capacity / WG) * 16);
          this.journal = make(MATERIAL_JOURNAL_LIMIT * 32);
          this.uniforms = make(33 * this.stride, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
          this.state = make(64);
        },
        () => this.destroyBuffers(),
        signal,
      );
      const code = {
        init: INIT,
        inject: INJECT,
        compact: COMPACT,
        publish: PUBLISH,
        reduce: REDUCE,
        journal: JOURNAL,
        census: CENSUS,
      };
      const kinds: Record<string, string[]> = {
        init: ['r', 'w'],
        inject: ['r', 'r', 'w', 'w'],
        compact: ['r', 'r', 'r', 'w', 'w'],
        publish: ['r', 'r', 'w', 'w'],
        reduce: ['r', 'w'],
        journal: ['r', 'w'],
        census: ['r', 'r', 'w'],
      };
      this.kernels = {};
      for (const [name, source] of Object.entries(code)) {
        await checkedRenderTargetAllocation3D(
          this.device,
          () => {
            const module = this.device.createShaderModule({ code: source });
            const layout = this.device.createBindGroupLayout({
              entries: [
                {
                  binding: 0,
                  visibility: GPUShaderStage.COMPUTE,
                  buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 64 },
                },
                ...kinds[name].map((type, i) => ({
                  binding: i + 1,
                  visibility: GPUShaderStage.COMPUTE,
                  buffer: { type: type === 'w' ? ('storage' as const) : ('read-only-storage' as const) },
                })),
              ],
            });
            this.kernels[name] = {
              layout,
              pipe: this.device.createComputePipeline({
                layout: this.device.createPipelineLayout({ bindGroupLayouts: [layout] }),
                compute: { module, entryPoint: 'main' },
              }),
            };
          },
          () => {},
          signal,
        );
      }
      signal?.throwIfAborted();
      this.resetParticles(this.epoch);
      await this.device.queue.onSubmittedWorkDone();
      signal?.throwIfAborted();
      this.writeParams(32, { revision: 0 });
      this.initialLiveCount = await this.stage(
        64,
        (enc, b) => {
          this.pass(enc, 'census', [this.sources.alive, this.current, this.state], 32, true);
          enc.copyBufferToBuffer(this.state, 0, b, 0, 64);
        },
        (data) => {
          const state = new Uint32Array(data);
          if (state[1] !== 0 || state[0] > this.capacity || state[2] !== this.epoch)
            throw new MaterialError('stale');
          return state[0];
        },
        signal,
      );
      if(this.profile.diffusionPerSecond>0)this.diffusion=await InkDiffusionGpu2D.create(this.device,{capacity:this.capacity,D:this.profile.diffusionPerSecond,
        epoch:this.epoch,configurationRevision:this.configurationRevision,source:this.diffusionSource()},signal);
    } catch (error) {
      this.destroy();
      throw error;
    }
  }
  resetParticles(epoch: number): void {
    super.reset(epoch);
    this.diffusion?.reset(epoch);
    this.journalCount = 0;
    this.sequence = 0;
    this.lastConsumedSequence = 0;
    this.submittedRevision = 0;
    this.readGeneration++;
    const base = this.reserveIds(this.capacity);
    this.writeParams(0, { idBase: base });
    const enc = this.device.createCommandEncoder();
    this.pass(enc, 'init', [this.sources.alive, this.current], 0);
    this.device.queue.submit([enc.finish()]);
  }
  private writeParams(
    slot: number,
    fields: {
      n?: number;
      idBase?: number;
      eventIndex?: number;
      sequence?: number;
      revision?: number;
      kind?: number;
      emitter?: number;
      cx?: number;
      cy?: number;
      radius?: number;
      dose?: number;
    },
  ): void {
    const data = new ArrayBuffer(64),
      u = new Uint32Array(data),
      f = new Float32Array(data);
    u.set([
      this.capacity,
      fields.n ?? this.capacity,
      fields.idBase ?? 0,
      fields.eventIndex ?? 0,
      this.epoch,
      fields.sequence ?? 0,
      fields.revision ?? this.submittedRevision,
      fields.kind ?? 0,
    ]);
    f.set(
      [fields.emitter ?? this.emitter, fields.cx ?? 0, fields.cy ?? 0, fields.radius ?? 1, fields.dose ?? 0],
      8,
    );
    this.device.queue.writeBuffer(this.uniforms, slot * this.stride, data);
  }
  private pass(
    enc: GPUCommandEncoder,
    name: string,
    buffers: GPUBuffer[],
    slot: number,
    single = false,
  ): void {
    const k = this.kernels[name];
    const group = this.device.createBindGroup({
      layout: k.layout,
      entries: [
        { binding: 0, resource: { buffer: this.uniforms, size: 64 } },
        ...buffers.map((buffer, i) => ({ binding: i + 1, resource: { buffer } })),
      ],
    });
    const p = enc.beginComputePass();
    p.setPipeline(k.pipe);
    p.setBindGroup(0, group, [slot * this.stride]);
    p.dispatchWorkgroups(single ? 1 : Math.ceil(this.capacity / WG));
    p.end();
  }
  private reduce(enc: GPUCommandEncoder, slot: number): void {
    this.pass(enc, 'reduce', [this.contributions, this.blocks], slot);
    this.pass(enc, 'journal', [this.blocks, this.journal], slot, true);
  }
  private eventParams(
    revision: number,
    kind: number,
  ): { eventIndex: number; sequence: number; revision: number; kind: number } {
    if (this.journalCount >= MATERIAL_JOURNAL_LIMIT || this.sequence === 0xffffffff)
      throw new MaterialError('budget');
    return { eventIndex: this.journalCount++, sequence: ++this.sequence, revision, kind };
  }
  encodeInjections(enc: GPUCommandEncoder): void {
    if (
      this.journalCount + this.commands.length > MATERIAL_JOURNAL_LIMIT ||
      this.sequence + this.commands.length > 0xffffffff
    )
      throw new MaterialError('budget');
    const commands = this.commands.splice(0);
    for (let i = 0; i < commands.length; i++) {
      const c = commands[i];
      this.writeParams(i, {
        ...this.eventParams(c.revision, 1),
        cx: c.center[0],
        cy: c.center[1],
        radius: c.radius,
        dose: c.dose01,
      });
      this.pass(enc, 'inject', [this.sources.alive, this.sources.pv, this.current, this.contributions], i);
      this.reduce(enc, i);
      this.submittedRevision = Math.max(this.submittedRevision, c.revision);
    }
  }
  prepareStep(n: number, emitCount: number): void {
    this.assertMutable();
    if (!this.canBatch(1, emitCount))
      throw new MaterialError(this.nextId + emitCount > 0x100000000 ? 'id-exhausted' : 'budget');
    const idBase = this.reserveIds(emitCount);
    const revision = ++this.revision;
    this.pendingStep = { n, idBase, revision, emitter: this.emitter };
  }
  encodeCompact(enc: GPUCommandEncoder): void {
    const step = this.pendingStep;
    if (!step) throw new MaterialError('stale');
    this.writeParams(32, { ...step, ...this.eventParams(step.revision, 2) });
    this.submittedRevision = step.revision;
    this.pendingStep = undefined;
    this.pass(
      enc,
      'compact',
      [this.sources.alive, this.sources.aliveDst, this.current, this.work, this.contributions],
      32,
    );
  }
  encodePublish(enc: GPUCommandEncoder): void {
    this.pass(enc, 'publish', [this.sources.counters, this.work, this.current, this.contributions], 32);
    this.reduce(enc, 32);
  }

  private async stage<T>(
    bytes: number,
    encode: (enc: GPUCommandEncoder, buffer: GPUBuffer) => void,
    consume: (data: ArrayBuffer) => T,
    signal?: AbortSignal,
  ): Promise<T> {
    checkRenderTargetBudget3D(this.residentBytes, bytes, {
      candidateBytes: MATERIAL_PEAK_LIMIT,
      transitionBytes: MATERIAL_PEAK_LIMIT,
    });
    const generation = this.readGeneration,
      epoch = this.epoch;
    let buffer: GPUBuffer | undefined;
    try {
      buffer = await checkedRenderTargetAllocation3D(
        this.device,
        () =>
          this.device.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
        (b) => b?.destroy(),
        signal,
      );
      if (this.closed || signal?.aborted) throw new MaterialError('aborted');
      if (epoch !== this.epoch || generation !== this.readGeneration) throw new MaterialError('stale');
      const enc = this.device.createCommandEncoder();
      encode(enc, buffer);
      this.device.queue.submit([enc.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      const data = buffer.getMappedRange().slice(0);
      buffer.unmap();
      if (this.closed || signal?.aborted) throw new MaterialError('aborted');
      if (epoch !== this.epoch || generation !== this.readGeneration) throw new MaterialError('stale');
      return consume(data);
    } finally {
      try {
        buffer?.unmap();
      } catch {}
      buffer?.destroy();
    }
  }
  /** Validate every row before atomically adding totals + ACK, so failed reads are retryable. */
  private consumeJournal(data: ArrayBuffer, offset: number, count: number): void {
    const events: MaterialEvent[] = [];
    let previous = this.lastConsumedSequence;
    for (let i = 0; i < count; i++) {
      const u = new Uint32Array(data, offset + i * 32, 4),
        f = new Float32Array(data, offset + i * 32 + 16, 4);
      if (
        u[0] !== this.epoch ||
        u[1] <= previous ||
        u[1] !== this.lastConsumedSequence + i + 1 ||
        ![1, 2].includes(u[3]) ||
        Array.from(f).some((v) => !Number.isFinite(v) || v < 0)
      )
        throw new MaterialError('stale');
      previous = u[1];
      events.push({
        sequence: u[1],
        revision: u[2],
        kind: u[3] === 1 ? 'injection' : 'transport',
        acceptedQ: f[0],
        emittedQ: f[1],
        removedQ: f[2],
        clippedQ: f[3],
      });
    }
    for (const e of events) this.record(e);
    this.lastConsumedSequence = previous;
    this.journalCount = 0;
  }
  private async drain(signal?: AbortSignal): Promise<void> {
    const count = this.journalCount;
    if (count === 0) return;
    await this.validateDiffusion();
    await this.stage(
      count * 32,
      (enc, b) => enc.copyBufferToBuffer(this.journal, 0, b, 0, count * 32),
      (data) => this.consumeJournal(data, 0, count),
      signal,
    );
  }
  async flush(signal?: AbortSignal): Promise<void> {
    const generation = this.readGeneration;
    await this.owned(
      'material-flush',
      async () => {
        if (generation !== this.readGeneration) throw new MaterialError('stale');
        await this.validateDiffusion();
        if (this.journalCount + this.commands.length > MATERIAL_JOURNAL_LIMIT) await this.drain(signal);
        if (this.commands.length) {
          const enc = this.device.createCommandEncoder();
          this.encodeInjections(enc);
          this.device.queue.submit([enc.finish()]);
        }
        await this.device.queue.onSubmittedWorkDone();
        signal?.throwIfAborted();
        if (this.closed) throw new MaterialError('aborted');
        if (generation !== this.readGeneration) throw new MaterialError('stale');
        this.executedRevision = this.submittedRevision;
        await this.drain(signal);
      },
      signal,
    );
  }
  async snapshot(spacing: number, time: () => number, signal?: AbortSignal): Promise<MaterialSnapshotV1> {
    const generation = this.readGeneration;
    return await this.owned(
      'material-snapshot',
      async () => {
        if (generation !== this.readGeneration) throw new MaterialError('stale');
        await this.validateDiffusion();
        if (this.journalCount + this.commands.length > MATERIAL_JOURNAL_LIMIT) await this.drain(signal);
        const enc = this.device.createCommandEncoder();
        this.encodeInjections(enc);
        this.writeParams(32, { revision: this.submittedRevision });
        this.pass(enc, 'census', [this.sources.alive, this.current, this.state], 32, true);
        this.device.queue.submit([enc.finish()]);
        const count = this.journalCount,
          revision = this.submittedRevision,
          seconds = time();
        const journalOffset = this.capacity * 32 + 64,
          bytes = journalOffset + count * 32;
        return await this.stage(
          bytes,
          (copy, b) => {
            copy.copyBufferToBuffer(this.sources.pv, 0, b, 0, this.capacity * 16);
            copy.copyBufferToBuffer(this.current, 0, b, this.capacity * 16, this.capacity * 16);
            copy.copyBufferToBuffer(this.state, 0, b, this.capacity * 32, 64);
            if (count) copy.copyBufferToBuffer(this.journal, 0, b, journalOffset, count * 32);
          },
          (data) => {
            if (generation !== this.readGeneration) throw new MaterialError('stale');
            const state = new Uint32Array(data, this.capacity * 32, 16);
            if (
              state[1] !== 0 ||
              state[0] > this.capacity ||
              state[2] !== this.epoch ||
              state[3] !== revision
            )
              throw new MaterialError('stale');
            const physical = new Float32Array(data.slice(0, this.capacity * 16));
            const material = new Uint32Array(data.slice(this.capacity * 16, this.capacity * 32));
            const result = materialSnapshot(
              this.epoch,
              revision,
              this.profile,
              this.capacity,
              state[0],
              spacing,
              seconds,
              physical,
              material,
              this.ledger(),
              this.diffusion?this.diffusionState:undefined,
            );
            this.consumeJournal(data, journalOffset, count);
            this.executedRevision = revision;
            result.ledger = this.ledger();
            return result;
          },
          signal,
        );
      },
      signal,
    );
  }
  private destroyBuffers(): void {
    for (const b of this.created.splice(0)) b.destroy();
  }
  destroy(): void {
    this.closed = true;
    this.commands.length = 0;
    this.invalidateReads();
    this.lock.close();
    this.diffusion?.destroy();this.diffusion=undefined;
    this.destroyBuffers();
  }
}
