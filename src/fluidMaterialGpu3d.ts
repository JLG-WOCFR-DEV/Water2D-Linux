import { GpuExclusive3D, type GpuLease3D } from './gpuExclusive3d';
import { checkRenderTargetBudget3D } from './renderTargetAllocation3d';
import {
  PassiveInkState, MaterialError, MATERIAL_COMMAND_LIMIT, MATERIAL_JOURNAL_LIMIT,
  validConcentration, type InkProfile, type InkCommand, type MaterialResult, type MaterialEvent,
} from './fluidMaterial';
import { materialSnapshot3D, type MaterialSnapshot3DV1 } from './fluidMaterialSnapshot';

/** Candidate creation is synchronous; all three GPU scope results precede publication. */
export async function checkedMaterialAllocation3D<T>(device:GPUDevice,allocate:()=>T,dispose:(candidate?:T)=>void,signal?:AbortSignal):Promise<T>{
  signal?.throwIfAborted();device.pushErrorScope('out-of-memory');device.pushErrorScope('validation');device.pushErrorScope('internal');
  let candidate:T|undefined,error:unknown,failed=false;
  try{candidate=allocate();}catch(e){failed=true;error=e;}
  const reads:Promise<GPUError|null>[]=[];
  for(let i=0;i<3;i++){try{reads.push(device.popErrorScope());}catch(e){failed=true;error??=e;}}
  const scopes=await Promise.allSettled(reads);
  for(const r of scopes){if(r.status==='rejected'){failed=true;error??=r.reason;}else if(r.value){failed=true;error??=new Error(r.value.message);}}
  if(signal?.aborted){failed=true;error=new MaterialError('aborted');}
  if(failed){dispose(candidate);throw error;}return candidate!;
}
export const MATERIAL_3D_RESIDENT_LIMIT = 8 * 1024 * 1024;
export const MATERIAL_3D_PEAK_LIMIT = 16 * 1024 * 1024;
export interface InkMaterialSources3D {
  pv: GPUBuffer; vel: GPUBuffer; alive: GPUBuffer; aliveDst: GPUBuffer;
  counters: GPUBuffer; sidx: GPUBuffer; gstart: GPUBuffer; nCells: number;
}
export interface InkMaterialState3D {
  enabled: boolean; epoch: number; revision: number; submittedRevision: number; executedRevision: number;
  capacity: number; residentBytes: number; profile?: InkProfile; faulted: boolean; closed: boolean;
}
export type MaterialPreflight3D = {ok:true} | {ok:false;reason:'invalid'|'unsupported'|'budget'|'id-exhausted'|'busy'|'faulted'|'aborted'};
export function materialLayout3D(capacity:number,alignment=256) {
  if(!Number.isSafeInteger(capacity)||capacity<1||capacity>100000||!Number.isSafeInteger(alignment)||alignment<1)throw new MaterialError('invalid');
  const stride=Math.ceil(96/alignment)*alignment,blocks=Math.ceil(capacity/64);
  return {capacity,blocks,stride,residentBytes:52*capacity+16*blocks+32896+33*stride,snapshotBytes:48*capacity+32832};
}
export function validInkCommand3D(c:InkCommand):boolean {
  return !!c&&Number.isSafeInteger(c.epoch)&&Array.isArray(c.center)&&c.center.length===3
    &&c.center.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e12)&&Number.isFinite(c.radius)
    &&Math.fround(c.radius)>=2**-126&&c.radius<=1e12&&validConcentration(c.dose01);
}
const HEADER=`
struct Params {cap:u32,n:u32,idBase:u32,eventIndex:u32,epoch:u32,sequence:u32,revision:u32,kind:u32,
 sphere:vec4f,dose:f32,emitter:f32,nCells:u32,phase:u32,_pad0:vec4u,_pad1:vec4u};
struct Mat {id:u32,material:u32,c:f32,reserved:u32};
@group(0) @binding(0) var<uniform> P:Params;
fn finite(x:f32)->bool{return (bitcast<u32>(x)&0x7f800000u)!=0x7f800000u;}
fn valid(m:Mat)->bool{return m.id!=0u&&m.material==0u&&m.reserved==0u&&finite(m.c)&&m.c>=0.0&&m.c<=1.0;}
fn zero()->Mat{return Mat(0u,0u,0.0,0u);}
`;
const STATE=`fn fail(bit:u32){atomicOr(&state[1],bit);}`;
export const MATERIAL_3D_WGSL = {
  init:HEADER+`
@group(0) @binding(1) var<storage,read> alive:array<u32>;
@group(0) @binding(2) var<storage,read_write> mat:array<Mat>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g:vec3u){let i=g.x;if(i>=P.cap){return;}
 mat[i]=zero();if(alive[i]!=0u){mat[i]=Mat(P.idBase+i,0u,0.0,0u);}}
`,
  inject:HEADER+`
@group(0) @binding(1) var<storage,read> alive:array<u32>;
@group(0) @binding(2) var<storage,read> pv:array<vec4f>;
@group(0) @binding(3) var<storage,read_write> mat:array<Mat>;
@group(0) @binding(4) var<storage,read_write> contributions:array<vec4f>;
@group(0) @binding(5) var<storage,read_write> state:array<atomic<u32>>;
`+STATE+`
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g:vec3u){let i=g.x;if(i>=P.cap){return;}
 contributions[i]=vec4f(0.0);if(atomicLoad(&state[1])!=0u||alive[i]==0u){return;}
 let m=mat[i];let p=pv[i].xyz;if(!valid(m)||!finite(p.x)||!finite(p.y)||!finite(p.z)){fail(1u);return;}
 if(any(abs(p)>vec3f(2e12))){return;}let delta=p-P.sphere.xyz;if(any(abs(delta)>vec3f(P.sphere.w))){return;}
 let d=delta/P.sphere.w;let w=max(0.0,1.0-dot(d,d));let dose=P.dose*w*w*w;
 let c=min(1.0,m.c+dose);mat[i].c=c;contributions[i]=vec4f(c-m.c,0.0,0.0,max(0.0,dose-(1.0-m.c)));
}
`,
  gridGather:HEADER+`
@group(0) @binding(1) var<storage,read> sidx:array<u32>;
@group(0) @binding(2) var<storage,read> starts:array<u32>;
@group(0) @binding(3) var<storage,read> alive:array<u32>;
@group(0) @binding(4) var<storage,read> current:array<Mat>;
@group(0) @binding(5) var<storage,read_write> work:array<Mat>;
@group(0) @binding(6) var<storage,read_write> marks:array<atomic<u32>>;
@group(0) @binding(7) var<storage,read_write> state:array<atomic<u32>>;
`+STATE+`
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g:vec3u){let i=g.x;if(i>=P.cap){return;}
 work[i]=zero();if(atomicLoad(&state[1])!=0u){return;}
 if(P.nCells>=arrayLength(&starts)){fail(2u);return;}let n=starts[P.nCells];
 if(n>P.n||n>P.cap){fail(2u);return;}if(i>=n){return;}let src=sidx[i];
 if(src>=P.n||src>=P.cap){fail(2u);return;}if(alive[src]==0u||!valid(current[src])){fail(2u);return;}
 if(atomicAdd(&marks[src],1u)!=0u){fail(2u);return;}work[i]=current[src];
}
`,
  gridCertify:HEADER+`
@group(0) @binding(1) var<storage,read> alive:array<u32>;
@group(0) @binding(2) var<storage,read> starts:array<u32>;
@group(0) @binding(3) var<storage,read_write> marks:array<atomic<u32>>;
@group(0) @binding(4) var<storage,read_write> state:array<atomic<u32>>;
`+STATE+`
var<workgroup> counts:array<u32,256>;
@compute @workgroup_size(256) fn main(@builtin(local_invocation_id) l:vec3u){let t=l.x;var n=0u;
 for(var i=t;i<P.cap;i+=256u){let live=alive[i]!=0u;let mark=atomicLoad(&marks[i]);
 if(live){n++;if(i>=P.n||mark!=1u){fail(2u);}}else if(mark!=0u){fail(2u);}}
 counts[t]=n;workgroupBarrier();for(var d=128u;d>0u;d>>=1u){if(t<d){counts[t]+=counts[t+d];}workgroupBarrier();}
 if(t==0u){if(P.nCells>=arrayLength(&starts)){fail(2u);}else if(starts[P.nCells]!=counts[0]){fail(2u);}
 atomicStore(&state[4],counts[0]);}
}
`,
  gridPublish:HEADER+`
@group(0) @binding(1) var<storage,read> work:array<Mat>;
@group(0) @binding(2) var<storage,read_write> current:array<Mat>;
@group(0) @binding(3) var<storage,read_write> state:array<atomic<u32>>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g:vec3u){if(g.x<P.cap&&atomicLoad(&state[1])==0u){current[g.x]=work[g.x];}}
`,
  compactGather:HEADER+`
@group(0) @binding(1) var<storage,read> alive:array<u32>;
@group(0) @binding(2) var<storage,read> dst:array<u32>;
@group(0) @binding(3) var<storage,read> current:array<Mat>;
@group(0) @binding(4) var<storage,read_write> work:array<Mat>;
@group(0) @binding(5) var<storage,read_write> contributions:array<vec4f>;
@group(0) @binding(6) var<storage,read_write> marks:array<atomic<u32>>;
@group(0) @binding(7) var<storage,read_write> state:array<atomic<u32>>;
@group(0) @binding(8) var<storage,read> counters:array<u32>;
`+STATE+`
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g:vec3u){let i=g.x;if(i>=P.cap){return;}
 contributions[i]=vec4f(0.0);if(atomicLoad(&state[1])!=0u){return;}
 let m=current[i];if(alive[i]!=0u){let dest=dst[i];
 if(i>=P.n||!valid(m)||dest>=counters[5]||dest>=P.cap){fail(4u);return;}
 if(atomicAdd(&marks[dest],1u)!=0u){fail(4u);return;}work[dest]=m;
 }else{if(m.id!=0u){if(!valid(m)){fail(4u);return;}contributions[i].z=m.c;}}
}
`,
  compactCertify:HEADER+`
@group(0) @binding(1) var<storage,read> counters:array<u32>;
@group(0) @binding(2) var<storage,read_write> marks:array<atomic<u32>>;
@group(0) @binding(3) var<storage,read_write> state:array<atomic<u32>>;
`+STATE+`
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g:vec3u){let i=g.x;if(i>=P.cap){return;}
 let n=counters[5];let finalTotal=counters[0];if(n>P.cap||finalTotal<n||finalTotal>P.cap||finalTotal>P.n||finalTotal-n>P.phase||n>atomicLoad(&state[4])){fail(4u);return;}
 let expected=select(0u,1u,i<n);if(atomicLoad(&marks[i])!=expected){fail(4u);}
}
`,
  publish:HEADER+`
@group(0) @binding(1) var<storage,read> counters:array<u32>;
@group(0) @binding(2) var<storage,read> work:array<Mat>;
@group(0) @binding(3) var<storage,read_write> current:array<Mat>;
@group(0) @binding(4) var<storage,read_write> contributions:array<vec4f>;
@group(0) @binding(5) var<storage,read_write> state:array<atomic<u32>>;
`+STATE+`
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g:vec3u){let i=g.x;if(i>=P.cap||atomicLoad(&state[1])!=0u){return;}
 let live=counters[5];let total=counters[0];if(total>P.n||total>P.cap||live>total){fail(8u);return;}
 if(i==0u){atomicStore(&state[0],total);}
 if(i<live){current[i]=work[i];}else if(i<total){current[i]=Mat(P.idBase+i-live,0u,P.emitter,0u);contributions[i].y=P.emitter;}else{current[i]=zero();}
}
`,
  reduce:HEADER+`
@group(0) @binding(1) var<storage,read> contributions:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> blocks:array<vec4f>;
var<workgroup> sums:array<vec4f,64>;
@compute @workgroup_size(64) fn main(@builtin(local_invocation_id) l:vec3u,@builtin(global_invocation_id) g:vec3u,@builtin(workgroup_id) w:vec3u){
 sums[l.x]=vec4f(0.0);if(g.x<P.cap){sums[l.x]=contributions[g.x];}workgroupBarrier();
 for(var d=32u;d>0u;d>>=1u){if(l.x<d){sums[l.x]+=sums[l.x+d];}workgroupBarrier();}if(l.x==0u){blocks[w.x]=sums[0];}}
`,
  journal:HEADER+`
struct Event {epoch:u32,sequence:u32,revision:u32,kind:u32,quantity:vec4f};
@group(0) @binding(1) var<storage,read> blocks:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> journal:array<Event>;
@group(0) @binding(3) var<storage,read_write> state:array<atomic<u32>>;
var<workgroup> sums:array<vec4f,256>;
@compute @workgroup_size(256) fn main(@builtin(local_invocation_id) l:vec3u){let t=l.x;var s=vec4f(0.0);
 for(var i=t;i<(P.cap+63u)/64u;i+=256u){s+=blocks[i];}sums[t]=s;workgroupBarrier();
 for(var d=128u;d>0u;d>>=1u){if(t<d){sums[t]+=sums[t+d];}workgroupBarrier();}
 if(t==0u&&atomicLoad(&state[1])==0u){journal[P.eventIndex]=Event(P.epoch,P.sequence,P.revision,P.kind,sums[0]);atomicStore(&state[3],P.revision);}}
`,
  census:HEADER+`
@group(0) @binding(1) var<storage,read> pv:array<vec4f>;
@group(0) @binding(2) var<storage,read> vel:array<vec4f>;
@group(0) @binding(3) var<storage,read> alive:array<u32>;
@group(0) @binding(4) var<storage,read> current:array<Mat>;
@group(0) @binding(5) var<storage,read_write> state:array<atomic<u32>>;
`+STATE+`
var<workgroup> counts:array<u32,256>;
@compute @workgroup_size(256) fn main(@builtin(local_invocation_id) l:vec3u){let t=l.x;var n=0u;
 for(var i=t;i<P.cap;i+=256u){if(alive[i]!=0u){n++;let p=pv[i];let v=vel[i];
 if(!finite(p.x)||!finite(p.y)||!finite(p.z)||!finite(p.w)||!finite(v.x)||!finite(v.y)||!finite(v.z)||!finite(v.w)){fail(16u);}
 if(!valid(current[i])){fail(16u);}}else{let m=current[i];if(m.id!=0u||m.material!=0u||m.reserved!=0u||bitcast<u32>(m.c)!=0u){fail(16u);}}}
 counts[t]=n;workgroupBarrier();for(var d=128u;d>0u;d>>=1u){if(t<d){counts[t]+=counts[t+d];}workgroupBarrier();}
 let total=counts[0];for(var i=t;i<P.cap;i+=256u){if((i<total)!=(alive[i]!=0u)){fail(16u);}}
 if(t==0u){atomicStore(&state[0],total);atomicStore(&state[2],P.epoch);}
}
`,
};
type Name=keyof typeof MATERIAL_3D_WGSL;
type Pipe={pipeline:GPUComputePipeline;layout:GPUBindGroupLayout};
export interface MaterialResources3D {current:GPUBuffer;work:GPUBuffer;contributions:GPUBuffer;marks:GPUBuffer;blocks:GPUBuffer;journal:GPUBuffer;uniforms:GPUBuffer;state:GPUBuffer;diagnosticStage:GPUBuffer;groups:Record<Name,GPUBindGroup>;capacity:number;sources:InkMaterialSources3D;buffers:GPUBuffer[];}
const KINDS:Record<Name,string[]>={init:['r','w'],inject:['r','r','w','w','w'],gridGather:['r','r','r','r','w','w','w'],gridCertify:['r','r','w','w'],gridPublish:['r','w','w'],compactGather:['r','r','r','w','w','w','w','r'],compactCertify:['r','w','w'],publish:['r','r','w','w','w'],reduce:['r','w'],journal:['r','w','w'],census:['r','r','r','r','w']};
export class PassiveInkGpu3D extends PassiveInkState {
  private resources!:MaterialResources3D;
  private pipelines={} as Record<Name,Pipe>;
  private generation=0;
  private publicationGeneration=0;
  private renderBorrow=false;
  get renderBorrowed(){return this.renderBorrow;}
  private readonly lifetime=new AbortController();
  private fault=false;
  private journalCount=0;
  private sequence=0;
  private consumedSequence=0;
  submittedRevision=0;
  private pending?:{n:number;idBase:number;revision:number;emitter:number;emits:number};
  readonly stride:number;
  constructor(epoch:number,profile:InkProfile,readonly device:GPUDevice,readonly gate:GpuExclusive3D,capacity:number,source:InkMaterialSources3D){
    super(epoch,profile);this.stride=materialLayout3D(capacity,device.limits.minUniformBufferOffsetAlignment).stride;
    this.initialCapacity=capacity;this.initialSource=source;
  }
  private initialCapacity:number;
  private initialSource:InkMaterialSources3D;
  get capacity(){return this.resources?.capacity??this.initialCapacity;}
  get current(){return this.resources.current;}
  /** Internal synchronous render borrow; no census, dose flush or map. */
  withRenderPublication<T>(lease:GpuLease3D,use:(publication:Readonly<{material:GPUBuffer;state:GPUBuffer;ownerGeneration:number}>)=>T):T{
    this.check(lease);if(this.fault)throw new MaterialError('faulted');
    if(this.pending||this.renderBorrow)throw new MaterialError('busy');
    const generation=this.generation;this.renderBorrow=true;
    try{
      const result=use({material:this.resources.current,state:this.resources.state,ownerGeneration:this.publicationGeneration});
      this.check(lease);if(generation!==this.generation)throw new MaterialError('stale');
      if(result&&typeof (result as {then?:unknown}).then==='function')throw new MaterialError('invalid');
      return result;
    }finally{this.renderBorrow=false;}
  }

  get residentBytes(){return materialLayout3D(this.capacity,this.device.limits.minUniformBufferOffsetAlignment).residentBytes;}
  override get terminalFaulted(){return this.fault;}
  get needsFlush(){return this.commands.length>0||this.journalCount>=MATERIAL_JOURNAL_LIMIT-64;}
  get hasCommands(){return this.commands.length>0;}
  get journalNeedsDrain(){return this.journalCount>0;}
  get status():Readonly<InkMaterialState3D>{return {enabled:!this.closed,epoch:this.epoch,revision:this.revision,submittedRevision:this.submittedRevision,executedRevision:this.executedRevision,capacity:this.capacity,residentBytes:this.closed?0:this.residentBytes,profile:this.profile,faulted:this.fault,closed:this.closed};}
  invalidateReads(){this.generation++;}
  check(lease:GpuLease3D,signal?:AbortSignal){this.gate.check(lease);signal?.throwIfAborted();if(this.closed)throw new MaterialError('aborted');}
  async owned<T>(kind:string,operation:(lease:GpuLease3D)=>Promise<T>,signal?:AbortSignal,provided?:GpuLease3D,allowFault=false,allowGenerationChange=false):Promise<T>{
    if(this.renderBorrow)throw new MaterialError('busy');
    const generation=this.generation;
    const abort=new AbortController();const stop=()=>abort.abort();this.lifetime.signal.addEventListener('abort',stop,{once:true});signal?.addEventListener('abort',stop,{once:true});if(this.closed||signal?.aborted)abort.abort();
    let lease:GpuLease3D;try{lease=provided??await this.gate.acquire(kind,{signal:abort.signal});}catch(error){this.lifetime.signal.removeEventListener('abort',stop);signal?.removeEventListener('abort',stop);throw error;}
    try{this.check(lease,signal);if(!allowGenerationChange&&generation!==this.generation)throw new MaterialError('stale');if(this.fault&&!allowFault)throw new MaterialError('faulted');
      const result=await operation(lease);this.check(lease,signal);if(generation!==this.generation&&!allowGenerationChange)throw new MaterialError('stale');
      if(this.fault&&!allowFault)throw new MaterialError('faulted');return result;
    }catch(error){if(this.closed||signal?.aborted)throw new MaterialError('aborted');if(!allowGenerationChange&&generation!==this.generation)throw new MaterialError('stale');throw error;}
    finally{if(!provided)this.gate.release(lease);this.lifetime.signal.removeEventListener('abort',stop);signal?.removeEventListener('abort',stop);}
  }
  override add(command:InkCommand):MaterialResult{
    if(this.renderBorrow)return {ok:false,reason:'busy'};
    if(this.closed||this.fault)return this.result();if(!validInkCommand3D(command))return {ok:false,reason:'invalid'};
    if(command.epoch!==this.epoch)return {ok:false,reason:'stale'};
    if(this.commands.length>=MATERIAL_COMMAND_LIMIT||this.journalCount+this.commands.length>=MATERIAL_JOURNAL_LIMIT||this.revision>=0xffffffff||this.sequence+this.commands.length>=0xffffffff)return {ok:false,reason:'budget'};
    this.commands.push({...command,center:command.center.map(Math.fround),radius:Math.fround(command.radius),dose01:Math.fround(command.dose01),revision:++this.revision});return this.result();
  }
  override setEmitter(value:number):MaterialResult{if(this.renderBorrow)return {ok:false,reason:'busy'};return super.setEmitter(value);}
  preflight(steps:number,emissions:number):MaterialPreflight3D{
    if(this.renderBorrow)return {ok:false,reason:'busy'};
    if(this.closed)return {ok:false,reason:'aborted'};if(this.fault)return {ok:false,reason:'faulted'};
    if(!Number.isSafeInteger(steps)||steps<0||!Number.isSafeInteger(emissions)||emissions<0)return {ok:false,reason:'invalid'};
    if(this.nextId+emissions>0x100000000)return {ok:false,reason:'id-exhausted'};
    if(this.journalCount+this.commands.length+steps>MATERIAL_JOURNAL_LIMIT||this.sequence+this.commands.length+steps>0xffffffff||this.revision+steps>0xffffffff)return {ok:false,reason:'budget'};
    return {ok:true};
  }
  private groups(r:MaterialResources3D){const s=r.sources;
    const bindings:Record<Name,GPUBuffer[]>={init:[s.alive,r.current],inject:[s.alive,s.pv,r.current,r.contributions,r.state],gridGather:[s.sidx,s.gstart,s.alive,r.current,r.work,r.marks,r.state],gridCertify:[s.alive,s.gstart,r.marks,r.state],gridPublish:[r.work,r.current,r.state],compactGather:[s.alive,s.aliveDst,r.current,r.work,r.contributions,r.marks,r.state,s.counters],compactCertify:[s.counters,r.marks,r.state],publish:[s.counters,r.work,r.current,r.contributions,r.state],reduce:[r.contributions,r.blocks],journal:[r.blocks,r.journal,r.state],census:[s.pv,s.vel,s.alive,r.current,r.state]};
    return Object.fromEntries((Object.keys(bindings) as Name[]).map(name=>[name,this.device.createBindGroup({layout:this.pipelines[name].layout,entries:[{binding:0,resource:{buffer:r.uniforms,size:96}},...bindings[name].map((buffer,i)=>({binding:i+1,resource:{buffer}}))]})])) as Record<Name,GPUBindGroup>;
  }
  private allocate(capacity:number,sources:InkMaterialSources3D):MaterialResources3D{
    const layout=materialLayout3D(capacity,this.device.limits.minUniformBufferOffsetAlignment);const buffers:GPUBuffer[]=[];
    const make=(size:number,usage=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST)=>{const b=this.device.createBuffer({size,usage});buffers.push(b);return b;};
    try{const r={capacity,sources,buffers,current:make(capacity*16),work:make(capacity*16),contributions:make(capacity*16),marks:make(capacity*4),blocks:make(layout.blocks*16),journal:make(32768),uniforms:make(33*layout.stride,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST),state:make(64),diagnosticStage:make(64,GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST),groups:{} as Record<Name,GPUBindGroup>};r.groups=this.groups(r);return r;}
    catch(error){for(const b of buffers)b.destroy();throw error;}
  }
  async initialize(signal?:AbortSignal):Promise<void>{
    const layout=materialLayout3D(this.capacity,this.device.limits.minUniformBufferOffsetAlignment);
    this.checkBudget(0,layout.residentBytes);if(this.device.limits.maxStorageBuffersPerShaderStage<8||this.capacity*16>this.device.limits.maxStorageBufferBindingSize||33*this.stride>this.device.limits.maxBufferSize||Math.ceil(this.capacity/64)>this.device.limits.maxComputeWorkgroupsPerDimension)throw new MaterialError('budget');
    let allocated:MaterialResources3D|undefined;
    await checkedMaterialAllocation3D(this.device,()=>{
      for(const name of Object.keys(MATERIAL_3D_WGSL) as Name[]){const layout=this.device.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform',hasDynamicOffset:true,minBindingSize:96}},...KINDS[name].map((k,i)=>({binding:i+1,visibility:GPUShaderStage.COMPUTE,buffer:{type:k==='r'?'read-only-storage' as const:'storage' as const}}))]});
        const module=this.device.createShaderModule({code:MATERIAL_3D_WGSL[name]});const pipeline=this.device.createComputePipeline({layout:this.device.createPipelineLayout({bindGroupLayouts:[layout]}),compute:{module,entryPoint:'main'}});this.pipelines[name]={layout,pipeline};}
      allocated=this.allocate(this.capacity,this.initialSource);return allocated;
    },()=>{if(allocated)this.destroyResources(allocated);},signal);
    this.resources=allocated!;signal?.throwIfAborted();const idBase=this.reserveIds(this.capacity);this.params(32,{idBase});const e=this.device.createCommandEncoder();this.pass(e,'init',32);this.pass(e,'census',32,true);this.device.queue.submit([e.finish()]);
    await this.readDiagnostics(signal);if(this.fault)throw new MaterialError('stale');
  }
  checkBudget(oldBytes:number,candidateBytes:number){checkRenderTargetBudget3D(oldBytes,candidateBytes,{candidateBytes:MATERIAL_3D_RESIDENT_LIMIT,transitionBytes:MATERIAL_3D_PEAK_LIMIT});}
  prepareGrowth(capacity:number,sources:InkMaterialSources3D):MaterialResources3D{if(this.renderBorrow)throw new MaterialError('busy');
    if(this.hasCommands)throw new MaterialError('busy');this.checkBudget(this.residentBytes,materialLayout3D(capacity,this.device.limits.minUniformBufferOffsetAlignment).residentBytes);return this.allocate(capacity,sources);
  }
  encodeGrowth(e:GPUCommandEncoder,candidate:MaterialResources3D){if(this.renderBorrow)throw new MaterialError('busy');const r=this.resources;e.copyBufferToBuffer(r.current,0,candidate.current,0,r.capacity*16);e.copyBufferToBuffer(r.state,0,candidate.state,0,64);e.copyBufferToBuffer(r.journal,0,candidate.journal,0,32768);}
  adoptGrowth(candidate:MaterialResources3D){if(this.renderBorrow)throw new MaterialError('busy');const old=this.resources;this.resources=candidate;this.initialCapacity=candidate.capacity;this.initialSource=candidate.sources;this.generation++;this.publicationGeneration++;return ()=>this.destroyResources(old);}
  prepareSourceGroups(sources:InkMaterialSources3D){if(this.renderBorrow)throw new MaterialError('busy');const next={...this.resources,sources};next.groups=this.groups(next);return ()=>{this.resources=next;this.initialSource=sources;};}
  destroyResources(r:MaterialResources3D){for(const b of r.buffers)b.destroy();}
  private params(slot:number,fields:Partial<{n:number;idBase:number;eventIndex:number;sequence:number;revision:number;kind:number;cx:number;cy:number;cz:number;radius:number;dose:number;emitter:number;emits:number}>={}){
    const data=new ArrayBuffer(96),u=new Uint32Array(data),f=new Float32Array(data);
    u.set([this.capacity,fields.n??this.capacity,fields.idBase??0,fields.eventIndex??0,this.epoch,fields.sequence??0,fields.revision??this.submittedRevision,fields.kind??0]);
    f.set([fields.cx??0,fields.cy??0,fields.cz??0,fields.radius??1,fields.dose??0,fields.emitter??this.emitter],8);u[14]=this.resources.sources.nCells;u[15]=fields.emits??0;
    this.device.queue.writeBuffer(this.resources.uniforms,slot*this.stride,data);
  }
  private pass(e:GPUCommandEncoder,name:Name,slot:number,one=false){const p=e.beginComputePass();p.setPipeline(this.pipelines[name].pipeline);p.setBindGroup(0,this.resources.groups[name],[slot*this.stride]);p.dispatchWorkgroups(one?1:Math.ceil(this.capacity/64));p.end();}
  private event(revision:number,kind:number){if(this.journalCount>=1024||this.sequence>=0xffffffff)throw new MaterialError('budget');return {eventIndex:this.journalCount++,sequence:++this.sequence,revision,kind};}
  private reduce(e:GPUCommandEncoder,slot:number){this.pass(e,'reduce',slot);this.pass(e,'journal',slot,true);}
  encodeInjections(e:GPUCommandEncoder){if(this.renderBorrow)throw new MaterialError('busy');const admission=this.preflight(0,0);if(!admission.ok)throw new MaterialError(admission.reason);
    const transport=this.pending?1:0;if(this.journalCount+this.commands.length+transport>MATERIAL_JOURNAL_LIMIT||this.sequence+this.commands.length+transport>0xffffffff)throw new MaterialError('budget');this.pass(e,'census',32,true);const commands=this.commands.splice(0);
    for(let i=0;i<commands.length;i++){const c=commands[i];this.params(i,{...this.event(c.revision,1),cx:c.center[0],cy:c.center[1],cz:c.center[2],radius:c.radius,dose:c.dose01});this.pass(e,'inject',i);this.reduce(e,i);this.submittedRevision=Math.max(c.revision,this.submittedRevision);}}
  prepareStep(n:number,emits:number){const a=this.preflight(1,emits);if(!a.ok)throw new MaterialError(a.reason);this.pending={n,idBase:this.reserveIds(emits),revision:++this.revision,emitter:this.emitter,emits};this.params(32,this.pending);}
  encodeBeginStep(){if(!this.pending)throw new MaterialError('stale');this.params(32,{...this.pending,...this.event(this.pending.revision,2)});}
  encodeGridGather(e:GPUCommandEncoder){e.clearBuffer(this.resources.marks);this.pass(e,'gridGather',32);this.pass(e,'gridCertify',32,true);}
  encodeGridPublish(e:GPUCommandEncoder){this.pass(e,'gridPublish',32);}
  encodeCompact(e:GPUCommandEncoder){e.clearBuffer(this.resources.marks);e.clearBuffer(this.resources.work);this.pass(e,'compactGather',32);this.pass(e,'compactCertify',32);}
  encodePublish(e:GPUCommandEncoder){if(this.renderBorrow)throw new MaterialError('busy');this.pass(e,'publish',32);this.reduce(e,32);this.submittedRevision=this.pending!.revision;this.pending=undefined;}
  resetMaterial(epoch:number){if(this.renderBorrow)throw new MaterialError('busy');super.reset(epoch);this.generation++;this.publicationGeneration++;this.fault=false;this.journalCount=0;this.sequence=0;this.consumedSequence=0;this.submittedRevision=0;this.pending=undefined;
    const first=this.reserveIds(this.capacity);this.params(32,{idBase:first});const e=this.device.createCommandEncoder();e.clearBuffer(this.resources.state);this.pass(e,'init',32);this.pass(e,'census',32,true);this.device.queue.submit([e.finish()]);}
  private consumeJournal(data:ArrayBuffer,offset:number,count:number){const events:MaterialEvent[]=[];let previous=this.consumedSequence;
    for(let i=0;i<count;i++){const u=new Uint32Array(data,offset+i*32,4),f=new Float32Array(data,offset+i*32+16,4);
      if(u[0]!==this.epoch||u[1]!==previous+1||u[2]>this.submittedRevision||![1,2].includes(u[3])||Array.from(f).some(v=>!Number.isFinite(v)||v<0))throw new MaterialError('stale');previous=u[1];
      events.push({sequence:u[1],revision:u[2],kind:u[3]===1?'injection':'transport',acceptedQ:f[0],emittedQ:f[1],removedQ:f[2],clippedQ:f[3]});}
    for(const event of events)this.record(event);this.consumedSequence=previous;this.journalCount=0;
  }
  async readDiagnostics(signal?:AbortSignal,validateCurrent=false){
    if(this.renderBorrow)throw new MaterialError('busy');const generation=this.generation,epoch=this.epoch;signal?.throwIfAborted();if(this.closed)throw new MaterialError('aborted');
    const r=this.resources,e=this.device.createCommandEncoder();if(validateCurrent){this.params(32);this.pass(e,'census',32,true);}e.copyBufferToBuffer(r.state,0,r.diagnosticStage,0,64);this.device.queue.submit([e.finish()]);
    try{await r.diagnosticStage.mapAsync(GPUMapMode.READ);if(this.closed||signal?.aborted)throw new MaterialError('aborted');if(generation!==this.generation||epoch!==this.epoch)throw new MaterialError('stale');
      const words=new Uint32Array(r.diagnosticStage.getMappedRange().slice(0));if(words[2]!==this.epoch)throw new MaterialError('stale');
      if(words[1])this.fault=true;
      // A terminal pass deliberately leaves its journal revision unpublished.
      if(!this.fault&&words[3]!==this.submittedRevision)throw new MaterialError('stale');if(!this.fault)this.executedRevision=this.submittedRevision;return words;
    }catch(error){if(this.closed||signal?.aborted)throw new MaterialError('aborted');if(generation!==this.generation)throw new MaterialError('stale');throw error;}
    finally{try{r.diagnosticStage.unmap();}catch{ /* Device destruction can invalidate an already mapped range. */ }}
  }
  private async stage<T>(bytes:number,encode:(e:GPUCommandEncoder,b:GPUBuffer)=>void,consume:(data:ArrayBuffer)=>T,signal?:AbortSignal):Promise<T>{
    checkRenderTargetBudget3D(this.residentBytes,bytes,{candidateBytes:MATERIAL_3D_PEAK_LIMIT,transitionBytes:MATERIAL_3D_PEAK_LIMIT});const generation=this.generation,epoch=this.epoch;let b:GPUBuffer|undefined;
    try{b=await checkedMaterialAllocation3D(this.device,()=>this.device.createBuffer({size:bytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),candidate=>candidate?.destroy(),signal);
      if(this.closed||signal?.aborted)throw new MaterialError('aborted');if(generation!==this.generation)throw new MaterialError('stale');const e=this.device.createCommandEncoder();encode(e,b);this.device.queue.submit([e.finish()]);
      await b.mapAsync(GPUMapMode.READ);if(this.closed||signal?.aborted)throw new MaterialError('aborted');if(generation!==this.generation||epoch!==this.epoch)throw new MaterialError('stale');const data=b.getMappedRange().slice(0);b.unmap();return consume(data);
    }catch(error){if(this.closed||signal?.aborted)throw new MaterialError('aborted');if(generation!==this.generation)throw new MaterialError('stale');throw error;}
    finally{try{b?.unmap();}catch{ /* Mapping may have been invalidated. */ }b?.destroy();}
  }
  async drainJournal(signal?:AbortSignal,lease?:GpuLease3D){return this.owned('material-journal-drain',async()=>{
    await this.readDiagnostics(signal,true);if(this.fault)throw new MaterialError('faulted');
    const count=this.journalCount;if(count)await this.stage(count*32,(e,b)=>e.copyBufferToBuffer(this.resources.journal,0,b,0,count*32),data=>this.consumeJournal(data,0,count),signal);
  },signal,lease);}
  async flush(signal?:AbortSignal,lease?:GpuLease3D){return this.owned('material-flush',async()=>{await this.readDiagnostics(signal,true);if(this.fault)throw new MaterialError('faulted');const a=this.preflight(0,0);if(!a.ok)throw new MaterialError(a.reason);
    if(this.commands.length){const e=this.device.createCommandEncoder();this.encodeInjections(e);this.device.queue.submit([e.finish()]);}await this.device.queue.onSubmittedWorkDone();await this.readDiagnostics(signal);if(this.fault)throw new MaterialError('faulted');
    const count=this.journalCount;if(count)await this.stage(count*32,(e,b)=>e.copyBufferToBuffer(this.resources.journal,0,b,0,count*32),data=>this.consumeJournal(data,0,count),signal);
  },signal,lease);}
  async snapshot(time:()=>number,signal?:AbortSignal,lease?:GpuLease3D):Promise<MaterialSnapshot3DV1>{return this.owned('material-snapshot',async()=>{
    await this.readDiagnostics(signal);if(this.fault)throw new MaterialError('faulted');if(this.commands.length){const e=this.device.createCommandEncoder();this.encodeInjections(e);this.device.queue.submit([e.finish()]);}
    this.params(32);const r=this.resources,e=this.device.createCommandEncoder();this.pass(e,'census',32,true);this.device.queue.submit([e.finish()]);const count=this.journalCount,revision=this.submittedRevision,offset=this.capacity*48+64,seconds=time();
    return this.stage(offset+count*32,(copy,b)=>{copy.copyBufferToBuffer(r.sources.pv,0,b,0,this.capacity*16);copy.copyBufferToBuffer(r.sources.vel,0,b,this.capacity*16,this.capacity*16);copy.copyBufferToBuffer(r.current,0,b,this.capacity*32,this.capacity*16);copy.copyBufferToBuffer(r.state,0,b,this.capacity*48,64);if(count)copy.copyBufferToBuffer(r.journal,0,b,offset,count*32);},data=>{
      const state=new Uint32Array(data,this.capacity*48,16);if(state[1]){this.fault=true;throw new MaterialError('faulted');}if(state[2]!==this.epoch||state[3]!==revision||state[0]>this.capacity)throw new MaterialError('stale');
      let result:MaterialSnapshot3DV1;try{result=materialSnapshot3D(this.epoch,revision,this.profile,this.capacity,state[0],16,seconds,new Float32Array(data.slice(0,this.capacity*16)),new Float32Array(data.slice(this.capacity*16,this.capacity*32)),new Uint32Array(data.slice(this.capacity*32,this.capacity*48)),this.ledger());}catch{this.fault=true;throw new MaterialError('faulted');}
      this.consumeJournal(data,offset,count);this.executedRevision=revision;result.ledger=this.ledger();return result;
    },signal);
  },signal,lease);}
  destroy(){if(this.renderBorrow)throw new MaterialError('busy');if(this.closed)return;this.closed=true;this.lifetime.abort();this.generation++;if(this.resources)this.destroyResources(this.resources);}
}
