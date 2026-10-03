import { ellipsoidProgram } from './shaders/3d/ssfrPass';
import { checkedMaterialAllocation3D, MATERIAL_3D_RESIDENT_LIMIT, MATERIAL_3D_PEAK_LIMIT } from './fluidMaterialGpu3d';
import { INK_COMMON_RESIDENT_LIMIT_3D, INK_COMMON_SIMULTANEOUS_LIMIT_3D, type InkFieldBudget3D } from './inkField3d';
import { INK_ELLIPSOID_CENTER_3D, INK_ELLIPSOID_EXTENTS_3D, InkProxyError3D,
  type InkProxyFrameInputs3D, type InkProxyPublication3D } from './inkProxyProducer3d';
import type { GpuExclusive3D, GpuLease3D } from './gpuExclusive3d';
import type { ParticleCapacityCommit3D } from './sim3d';

export const INK_PROXY_FLAGS_3D={code:256,nonfinite:512,alive:1024,identity:2048,count:4096,deviceLoss:8192} as const;
export interface InkProxyPlan3D {readonly capacity:number;readonly packageBytes:number;readonly uniformBytes:number;readonly residentBytes:number;}
export function inkProxyResourcePlan3D(capacity:number,alignment=256):Readonly<InkProxyPlan3D>{
  if(!Number.isSafeInteger(capacity)||capacity<1||capacity>100000||!Number.isSafeInteger(alignment)||alignment<1)throw new InkProxyError3D('invalid');
  const packageBytes=256+80*capacity,uniformBytes=Math.ceil(64/alignment)*alignment;
  return Object.freeze({capacity,packageBytes,uniformBytes,residentBytes:packageBytes+uniformBytes+64});
}
function budgetCheck(plan:InkProxyPlan3D,budget:InkFieldBudget3D,stage=0){
  const values=[budget.materialResidentBytes,budget.materialSimultaneousBytes,budget.otherResidentBytes,budget.otherSimultaneousBytes,stage];
  if(values.some(v=>!Number.isSafeInteger(v)||v<0))throw new InkProxyError3D('invalid');
  if(budget.materialResidentBytes>MATERIAL_3D_RESIDENT_LIMIT||budget.materialSimultaneousBytes>MATERIAL_3D_PEAK_LIMIT
    ||budget.materialSimultaneousBytes<budget.materialResidentBytes||budget.otherSimultaneousBytes<budget.otherResidentBytes
    ||budget.materialResidentBytes+budget.otherResidentBytes+plan.residentBytes>INK_COMMON_RESIDENT_LIMIT_3D
    ||budget.materialSimultaneousBytes+budget.otherSimultaneousBytes+plan.residentBytes+stage>INK_COMMON_SIMULTANEOUS_LIMIT_3D)throw new InkProxyError3D('budget');
}
// Diagnostic determinant prefix is extracted from the same historical inverse.
const inverseStart=ellipsoidProgram.indexOf('fn kernelInverse(i: u32)'),inverseEnd=ellipsoidProgram.indexOf('  let inv =',inverseStart);
if(inverseStart<0||inverseEnd<0)throw new Error('SSFR inverse provenance anchor changed');
const determinant=ellipsoidProgram.slice(inverseStart,inverseEnd).replace('fn kernelInverse(i: u32) -> mat3x3f','fn proxyDet(i: u32) -> f32')+'  return det;\n}\n';
/** Historical producer remains byte-identical; only new compute entrypoints are appended. */
export const INK_PROXY_3D_WGSL=ellipsoidProgram+'\n'+determinant+/* wgsl */`
struct ProxyControl {token:vec4u,directDraw:vec4u,options:vec4u,reserved:vec4u,};
@group(1) @binding(0) var<uniform> PC:ProxyControl;
@group(1) @binding(1) var<storage,read> proxyAlive:array<u32>;
@group(1) @binding(2) var<storage,read> proxyMaterialState:array<u32>;
@group(1) @binding(3) var<storage,read> proxyDraw:array<u32>;
@group(1) @binding(4) var<storage,read_write> proxyPackage:array<atomic<u32>>;
fn proxyFinite(v:f32)->bool{return (bitcast<u32>(v)&0x7f800000u)!=0x7f800000u;}
fn proxyFail(bits:u32){atomicOr(&proxyPackage[1],bits);}
fn proxyFloat(at:u32,v:f32){atomicStore(&proxyPackage[at],bitcast<u32>(v));}
@compute @workgroup_size(64) fn proxyClear(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;
 if(i<16u&&i!=1u){atomicStore(&proxyPackage[i],0u);}
 if(i>=32u&&i<64u){atomicStore(&proxyPackage[i],0u);}
 storageBarrier();workgroupBarrier();
 if(i==0u){
  var args=PC.directDraw;if(PC.options.x!=0u){args=vec4u(proxyDraw[0],proxyDraw[1],proxyDraw[2],proxyDraw[3]);}
  for(var j=0u;j<4u;j++){atomicStore(&proxyPackage[16u+j],args[j]);}
  atomicStore(&proxyPackage[0],1u);atomicStore(&proxyPackage[2],PC.token.y);atomicStore(&proxyPackage[3],args.y);
  atomicStore(&proxyPackage[11],PC.token.x);atomicStore(&proxyPackage[12],PC.token.z);atomicStore(&proxyPackage[13],PC.token.w);atomicStore(&proxyPackage[14],PC.options.y);
  if(args.x!=6u||args.z!=0u||args.w!=0u||args.y>PC.token.x){proxyFail(4096u);}
  if(proxyMaterialState[1]!=0u||proxyMaterialState[2]!=PC.token.z||proxyMaterialState[3]!=PC.token.w){proxyFail(2048u);}
 }
 if(i<PC.token.x){for(var j=0u;j<20u;j++){atomicStore(&proxyPackage[64u+20u*i+j],0u);}}
}
@compute @workgroup_size(64) fn proxyExtract(@builtin(global_invocation_id) gid:vec3u){
 let pi=gid.x;if(pi>=PC.token.x){return;}let at=64u+20u*pi;
 atomicStore(&proxyPackage[at+19u],pi);
 if(pi>=atomicLoad(&proxyPackage[3])){atomicAdd(&proxyPackage[7],1u);return;}
 var invalid=0u;
 if(atomicLoad(&proxyPackage[3])>PC.token.x){invalid=4096u;}
 if(surfaceSelection()&&pi>=arrayLength(&renderIndices)){invalid|=256u;}
 if(invalid!=0u){atomicStore(&proxyPackage[at+17u],3u|invalid);atomicAdd(&proxyPackage[6],1u);proxyFail(invalid);return;}
 let sourceCode=renderCode(pi);let sourceSlot=sourceCode&0x3fffffffu;
 atomicStore(&proxyPackage[at+15u],sourceCode);atomicStore(&proxyPackage[at+18u],sourceSlot);
 if(sourceSlot>=PC.token.x||sourceSlot>=arrayLength(&parts)||sourceSlot>=arrayLength(&proxyAlive)||sourceSlot*2u+1u>=arrayLength(&gdata)){
  atomicStore(&proxyPackage[at+17u],3u|256u);atomicAdd(&proxyPackage[6],1u);proxyFail(256u);return;
 }
 let raw=parts[sourceSlot];let g0=gdata[sourceSlot*2u];let g1=gdata[sourceSlot*2u+1u];
 if(!all(vec4<bool>(proxyFinite(raw.x),proxyFinite(raw.y),proxyFinite(raw.z),proxyFinite(raw.w)))
   ||!all(vec4<bool>(proxyFinite(g0.x),proxyFinite(g0.y),proxyFinite(g0.z),proxyFinite(g0.w)))
   ||!all(vec4<bool>(proxyFinite(g1.x),proxyFinite(g1.y),proxyFinite(g1.z),proxyFinite(g1.w)))){invalid|=512u;}
 if(invalid!=0u){atomicStore(&proxyPackage[at+17u],3u|invalid);atomicAdd(&proxyPackage[6],1u);proxyFail(invalid);return;}
`+INK_ELLIPSOID_CENTER_3D+INK_ELLIPSOID_EXTENTS_3D+/* wgsl */`
 let isolation=isolatedDropWeight(gdata[id*2u+1u].w);
 let bulk=bulkWallSupport(id,rawC,code);
 var flags=select(0u,4u,(code&0x80000000u)!=0u)|select(0u,8u,(code&0x40000000u)!=0u)|select(0u,16u,bulk);
 let absentSelection=surfaceSelection()&&(code&0x80000000u)==0u;let absentSentinel=c.y< -9000.0;
 let det=proxyDet(id);if(abs(det)<1.0e-20||!proxyFinite(det)){flags|=128u;atomicAdd(&proxyPackage[10],1u);}
 if(!all(vec3<bool>(proxyFinite(c.x),proxyFinite(c.y),proxyFinite(c.z)))||!proxyFinite(sc)||!proxyFinite(isolation)
   ||!all(vec3<bool>(proxyFinite(e.x),proxyFinite(e.y),proxyFinite(e.z)))){invalid|=512u;}
 if(!absentSelection&&!absentSentinel&&proxyAlive[id]!=1u){invalid|=1024u;}
 if(proxyAlive[id]>1u){invalid|=1024u;}
 proxyFloat(at,c.x);proxyFloat(at+1u,c.y);proxyFloat(at+2u,c.z);proxyFloat(at+3u,sc);
 proxyFloat(at+4u,g0.x);proxyFloat(at+5u,g0.y);proxyFloat(at+6u,g0.z);proxyFloat(at+7u,g0.w);proxyFloat(at+8u,g1.x);proxyFloat(at+9u,g1.y);
 proxyFloat(at+10u,g1.w);proxyFloat(at+11u,isolation);proxyFloat(at+12u,e.x);proxyFloat(at+13u,e.y);proxyFloat(at+14u,e.z);
 atomicStore(&proxyPackage[at+16u],weight);
 if(invalid!=0u){flags|=3u|invalid;atomicAdd(&proxyPackage[6],1u);proxyFail(invalid);}
 else if(absentSelection||absentSentinel){flags|=1u|select(0u,32u,absentSelection)|select(0u,64u,absentSentinel);atomicAdd(&proxyPackage[5],1u);}
 else{flags|=2u;atomicAdd(&proxyPackage[4],1u);}
 if((flags&4u)!=0u){atomicAdd(&proxyPackage[8],1u);}if(bulk){atomicAdd(&proxyPackage[9],1u);}
 atomicStore(&proxyPackage[at+17u],flags);
}
@compute @workgroup_size(1) fn proxyFinalize(){
 if(atomicLoad(&proxyPackage[4])+atomicLoad(&proxyPackage[5])+atomicLoad(&proxyPackage[6])+atomicLoad(&proxyPackage[7])!=PC.token.x){proxyFail(4096u);}
}
`;
type Entry='proxyClear'|'proxyExtract'|'proxyFinalize';
export type InkProxyCapacityBindings3D=Pick<InkProxyFrameInputs3D,'capacity'|'kind'|'r'|'sph'|'env'|'parts'|'gdata'|'renderIndices'|'waveState'|'draw'|'boundRanges'>
  &Readonly<{alive:GPUBuffer;materialStateGPU:GPUBuffer}>;
type BindingKey=Omit<InkProxyCapacityBindings3D,'alive'|'materialStateGPU'>&Readonly<{source:Readonly<{alive:GPUBuffer;materialStateGPU:GPUBuffer}>}>;
export interface InkProxyDiagnostics3D {readonly status:'complete'|'faulted';readonly faultFlags:number;readonly words:Uint32Array;readonly identity:InkProxyPublication3D['identity'];}
function sameBindings(a:BindingKey,b:BindingKey){return a.capacity===b.capacity&&a.kind===b.kind
  &&a.r===b.r&&a.sph===b.sph&&a.env===b.env&&a.parts===b.parts&&a.gdata===b.gdata&&a.renderIndices===b.renderIndices&&a.waveState===b.waveState
  &&a.source.alive===b.source.alive&&a.source.materialStateGPU===b.source.materialStateGPU&&a.draw.kind===b.draw.kind&&a.draw.buffer===b.draw.buffer&&a.draw.offset===b.draw.offset
  &&a.boundRanges.length===b.boundRanges.length&&a.boundRanges.every((r,i)=>{const q=b.boundRanges[i];return r.binding===q.binding&&r.buffer===q.buffer&&r.offset===q.offset&&r.size===q.size;});}
export class InkProxyGpu3D {
  private data!:GPUBuffer;private params!:GPUBuffer;private diagnosticStage!:GPUBuffer;
  private pipelines={} as Record<Entry,GPUComputePipeline>;
  private groups?:Record<Entry,GPUBindGroup[]>;private prepared?:Readonly<BindingKey>;
  private packet?:Readonly<InkProxyPublication3D>;private closed=false;private disposed=false;private busy=false;private borrowing=false;
  private generation=0;private faults=0;private stageBytes=0;private validatedSerial=0;
  private constructor(readonly device:GPUDevice,readonly gate:GpuExclusive3D,readonly plan:Readonly<InkProxyPlan3D>,private readonly budget:()=>InkFieldBudget3D){}
  get residentBytes(){return this.disposed?0:this.plan.residentBytes;}
  get simultaneousBytes(){return this.residentBytes+this.stageBytes;}
  get diagnosticBusy(){return this.busy;}
  get status(){return this.closed?'closed':this.faults?'faulted':!this.packet?'empty':this.validatedSerial===this.packet.identity.serial?'complete':'pending';}
  static async create(device:GPUDevice,gate:GpuExclusive3D,lease:GpuLease3D,capacity:number,budget:()=>InkFieldBudget3D,signal?:AbortSignal){
    gate.check(lease);signal?.throwIfAborted();const plan=inkProxyResourcePlan3D(capacity,device.limits.minUniformBufferOffsetAlignment);budgetCheck(plan,budget());
    const l=device.limits;if(plan.packageBytes>l.maxBufferSize||plan.packageBytes>l.maxStorageBufferBindingSize||plan.uniformBytes>l.maxBufferSize
      ||l.maxStorageBuffersPerShaderStage<8||Math.ceil(capacity/64)>l.maxComputeWorkgroupsPerDimension)throw new InkProxyError3D('budget');
    const owner=new InkProxyGpu3D(device,gate,plan,budget);
    void device.lost.then(()=>{owner.faults|=INK_PROXY_FLAGS_3D.deviceLoss;owner.destroy();});
    try{await checkedMaterialAllocation3D(device,()=>{
      owner.data=device.createBuffer({label:'ink3d.proxy.package',size:plan.packageBytes,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST});
      owner.params=device.createBuffer({label:'ink3d.proxy.control',size:plan.uniformBytes,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
      owner.diagnosticStage=device.createBuffer({label:'ink3d.proxy.diagnostic-stage',size:64,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
      const module=device.createShaderModule({label:'ink3d.proxy.exact-producer',code:INK_PROXY_3D_WGSL});
      for(const entry of ['proxyClear','proxyExtract','proxyFinalize'] as Entry[])owner.pipelines[entry]=device.createComputePipeline({label:'ink3d.'+entry,layout:'auto',compute:{module,entryPoint:entry}});
      return owner;
    },()=>owner.destroy(),signal);gate.check(lease);budgetCheck(plan,budget());if(owner.closed||signal?.aborted)throw new InkProxyError3D('aborted');return owner;
    }catch(error){owner.destroy();throw error;}
  }
  private check(lease:GpuLease3D){this.gate.check(lease);if(this.closed)throw new InkProxyError3D('aborted');if(this.busy||this.borrowing)throw new InkProxyError3D('busy');}
  private inputsCheck(inputs:Readonly<InkProxyFrameInputs3D>){
    this.check(inputs.lease);if(inputs.gate!==this.gate||inputs.source.lease.token!==inputs.lease.token)throw new InkProxyError3D('invalid');
    if(this.faults)throw new InkProxyError3D('faulted');if(!inputs.isCurrent()||!inputs.source.isCurrent(true))throw new InkProxyError3D('stale');
    if(inputs.capacity!==this.plan.capacity||inputs.source.identity.capacity!==this.plan.capacity)throw new InkProxyError3D('stale');
    if(!inputs.source.proxies.ready||inputs.source.profile.diffusionPerSecond!==0)throw new InkProxyError3D('unsupported');
    const tokens=[...Object.values(inputs.source.identity),inputs.guide?.ownerGeneration??0,inputs.guide?.revision??0];
    if(tokens.some(v=>!Number.isSafeInteger(v)||v<0||v>0xffffffff))throw new InkProxyError3D('budget');
    if(inputs.draw.offset!==0)throw new InkProxyError3D('unsupported');
    if(inputs.draw.args&&inputs.draw.args.some(v=>!Number.isSafeInteger(v)||v<0||v>0xffffffff))throw new InkProxyError3D('invalid');
    const l=this.device.limits,C=this.plan.capacity;
    for(const r of inputs.boundRanges){if(r.offset!==0||r.size!==r.buffer.size)throw new InkProxyError3D('unsupported');
      if(r.size>l.maxStorageBufferBindingSize&&[2,3,4,6].includes(r.binding))throw new InkProxyError3D('budget');}
    if(inputs.parts.size<16*C||inputs.gdata.size<32*C||inputs.source.alive.size<4*C||inputs.source.materialStateGPU.size<64
      ||inputs.r.size<128||inputs.sph.size<64||inputs.env.size<128||inputs.draw.buffer&&inputs.draw.buffer.size<inputs.draw.offset+16)throw new InkProxyError3D('invalid');
    if(inputs.draw.kind===2&&inputs.renderIndices.size<4*C)throw new InkProxyError3D('invalid');
    if(inputs.guide&&inputs.waveState.size<8*inputs.guide.resolution**2)throw new InkProxyError3D('invalid');
    budgetCheck(this.plan,this.budget());
  }
  /** Rebind is asynchronous under scopes and lease; never called from frame. */
  async prepare(inputs:Readonly<InkProxyFrameInputs3D>,signal?:AbortSignal):Promise<void>{
    if(!inputs.canPrepare())throw new InkProxyError3D('busy');
    this.inputsCheck(inputs);signal?.throwIfAborted();const reuse=this.groups&&this.prepared&&sameBindings(inputs,this.prepared);
    this.busy=true;const generation=this.generation;
    try{const groups=reuse?await Promise.resolve(this.groups!):await checkedMaterialAllocation3D(this.device,()=>{
      const result={} as Record<Entry,GPUBindGroup[]>;
      const renderer:Record<number,GPUBuffer>={0:inputs.r,1:inputs.sph,2:inputs.parts,3:inputs.gdata,4:inputs.renderIndices,5:inputs.env,6:inputs.waveState};
      const own:Record<number,GPUBuffer>={0:this.params,1:inputs.source.alive,2:inputs.source.materialStateGPU,3:inputs.draw.buffer??this.params,4:this.data};
      const slots:Record<Entry,[number[],number[]]>={proxyClear:[[],[0,2,3,4]],proxyExtract:[[1,2,3,4,5,6],[0,1,4]],proxyFinalize:[[],[0,4]]};
      for(const entry of ['proxyClear','proxyExtract','proxyFinalize'] as Entry[]){const pipeline=this.pipelines[entry];
        result[entry]=slots[entry].map((bindings,group)=>this.device.createBindGroup({layout:pipeline.getBindGroupLayout(group),entries:bindings.map(binding=>({binding,resource:{buffer:(group===0?renderer:own)[binding],...(group===1&&binding===0?{size:64}:{})}}))}));
      }return result;
    },()=>{},signal);this.gate.check(inputs.lease);if(this.closed||signal?.aborted)throw new InkProxyError3D('aborted');
      if(generation!==this.generation||!inputs.isCurrent()||!inputs.source.isCurrent(true))throw new InkProxyError3D('stale');budgetCheck(this.plan,this.budget());this.groups=groups;this.prepared=inputs;
    }finally{this.busy=false;if(this.closed)this.disposeResources();}
  }
  /** Synchronous candidate staging under the enclosing Sim3D allocation scopes. No future source is fabricated. */
  stageCapacityBindings(bindings:Readonly<InkProxyCapacityBindings3D>,lease:GpuLease3D):ParticleCapacityCommit3D{
    this.check(lease);if(this.faults)throw new InkProxyError3D('faulted');if(this.packet)throw new InkProxyError3D('busy');
    const C=this.plan.capacity,l=this.device.limits;
    if(bindings.capacity!==C||bindings.parts.size<16*C||bindings.gdata.size<32*C||bindings.alive.size<4*C||bindings.materialStateGPU.size<64
      ||bindings.r.size<128||bindings.sph.size<64||bindings.env.size<128||bindings.draw.offset!==0
      ||bindings.draw.buffer&&bindings.draw.buffer.size<16||bindings.draw.kind===2&&bindings.renderIndices.size<4*C)throw new InkProxyError3D('invalid');
    for(const r of bindings.boundRanges){if(r.offset!==0||r.size!==r.buffer.size)throw new InkProxyError3D('unsupported');
      if([2,3,4,6].includes(r.binding)&&r.size>l.maxStorageBufferBindingSize)throw new InkProxyError3D('budget');}
    budgetCheck(this.plan,this.budget());const generation=this.generation;
    const key:Readonly<BindingKey>=Object.freeze({...bindings,source:Object.freeze({alive:bindings.alive,materialStateGPU:bindings.materialStateGPU}),
      boundRanges:Object.freeze(bindings.boundRanges.map(r=>Object.freeze({...r}))),draw:Object.freeze({...bindings.draw,args:bindings.draw.args?Object.freeze([...bindings.draw.args]) as readonly [number,number,number,number]:undefined})});
    const renderer:Record<number,GPUBuffer>={0:key.r,1:key.sph,2:key.parts,3:key.gdata,4:key.renderIndices,5:key.env,6:key.waveState};
    const own:Record<number,GPUBuffer>={0:this.params,1:bindings.alive,2:bindings.materialStateGPU,3:key.draw.buffer??this.params,4:this.data};
    const slots:Record<Entry,[number[],number[]]>={proxyClear:[[],[0,2,3,4]],proxyExtract:[[1,2,3,4,5,6],[0,1,4]],proxyFinalize:[[],[0,4]]};
    const groups={} as Record<Entry,GPUBindGroup[]>;
    for(const entry of ['proxyClear','proxyExtract','proxyFinalize'] as Entry[]){groups[entry]=slots[entry].map((bs,group)=>this.device.createBindGroup({layout:this.pipelines[entry].getBindGroupLayout(group),
      entries:bs.map(binding=>({binding,resource:{buffer:(group===0?renderer:own)[binding],...(group===1&&binding===0?{size:64}:{})}}))}));}
    let committed=false;
    const commit:ParticleCapacityCommit3D=()=>{this.groups=groups;this.prepared=key;committed=true;};
    commit.validate=()=>{this.check(lease);if(committed||generation!==this.generation||this.packet)throw new InkProxyError3D('stale');budgetCheck(this.plan,this.budget());};
    return commit;
  }
  /** Pure preflight: zero buffer writes, scopes, allocations and submissions. */
  preflight(inputs:Readonly<InkProxyFrameInputs3D>):void{
    this.inputsCheck(inputs);if(!this.groups||!this.prepared||!sameBindings(inputs,this.prepared))throw new InkProxyError3D('source-unavailable');
  }
  encode(encoder:GPUCommandEncoder,packet:Readonly<InkProxyPublication3D>):void{
    this.preflight(packet);if(!packet.isCurrent())throw new InkProxyError3D('stale');
    const I=packet.identity,S=I.source;
    const tokens=[I.serial,S.materialEpoch,S.submittedMaterialRevision,S.ownerGeneration,S.physicalRevision,S.geometryRevision,I.allocationRevision,I.guideOwner,I.guideRevision,S.renderProducerRevision];
    if(tokens.some(v=>!Number.isSafeInteger(v)||v<0||v>0xffffffff))throw new InkProxyError3D('budget');
    const p=new Uint32Array(16);p.set([this.plan.capacity,I.serial,S.materialEpoch,S.submittedMaterialRevision]);if(packet.draw.args)p.set(packet.draw.args,4);
    p.set([packet.draw.kind,S.renderProducerRevision,I.guideOwner===0?0:1,0],8);
    const header=new Uint32Array([S.ownerGeneration,S.physicalRevision,S.geometryRevision,I.allocationRevision,I.serial,I.guideOwner,I.guideRevision,packet.draw.kind,packet.draw.stride,I.fw,I.fh,I.guideOwner===0?0:1]);
    this.device.queue.writeBuffer(this.params,0,p);this.device.queue.writeBuffer(this.data,80,header);
    for(const entry of ['proxyClear','proxyExtract','proxyFinalize'] as Entry[]){const pass=encoder.beginComputePass({label:'ink3d.'+entry});pass.setPipeline(this.pipelines[entry]);this.groups![entry].forEach((group,i)=>pass.setBindGroup(i,group));pass.dispatchWorkgroups(entry==='proxyFinalize'?1:Math.ceil(this.plan.capacity/64));pass.end();}
    this.packet=packet;this.validatedSerial=0;
  }
  invalidateSource(){if(this.borrowing)throw new InkProxyError3D('busy');this.generation++;this.packet=undefined;this.validatedSerial=0;}
  private deliveryCheck(lease:GpuLease3D,generation:number,packet:Readonly<InkProxyPublication3D>,signal?:AbortSignal){
    this.gate.check(lease);if(this.closed||signal?.aborted)throw new InkProxyError3D('aborted');
    if(generation!==this.generation||this.packet!==packet||!packet.isCurrent())throw new InkProxyError3D('stale');
  }
  private async diagnosticsOwned(lease:GpuLease3D,signal?:AbortSignal):Promise<InkProxyDiagnostics3D>{
    const packet=this.packet,generation=this.generation;if(!packet)throw new InkProxyError3D('source-unavailable');this.deliveryCheck(lease,generation,packet,signal);
    try{const e=this.device.createCommandEncoder();e.copyBufferToBuffer(this.data,0,this.diagnosticStage,0,64);this.device.queue.submit([e.finish()]);
      await this.diagnosticStage.mapAsync(GPUMapMode.READ);this.deliveryCheck(lease,generation,packet,signal);
      const words=new Uint32Array(this.diagnosticStage.getMappedRange().slice(0));
      if(words[0]!==1||words[2]!==packet.identity.serial||words[11]!==this.plan.capacity||words[12]!==packet.identity.source.materialEpoch||words[13]!==packet.identity.source.submittedMaterialRevision)throw new InkProxyError3D('stale');
      this.faults|=words[1];if(words[4]+words[5]+words[6]+words[7]!==this.plan.capacity)this.faults|=INK_PROXY_FLAGS_3D.count;
      if(!this.faults)this.validatedSerial=packet.identity.serial;
      return {status:this.faults?'faulted':'complete',faultFlags:this.faults,words,identity:packet.identity};
    }catch(error){if(this.closed||signal?.aborted)throw new InkProxyError3D('aborted');throw error;}
    finally{try{this.diagnosticStage.unmap();}catch{ /* A lost device invalidates maps. */ }}
  }
  async readDiagnostics(lease:GpuLease3D,signal?:AbortSignal){
    this.check(lease);this.busy=true;try{return await this.diagnosticsOwned(lease,signal);}finally{this.busy=false;if(this.closed)this.disposeResources();}
  }
  async readDescriptors(lease:GpuLease3D,signal?:AbortSignal){
    this.check(lease);budgetCheck(this.plan,this.budget(),this.plan.packageBytes);
    this.stageBytes=this.plan.packageBytes;this.busy=true;let stage:GPUBuffer|undefined;
    try{const diagnostic=await this.diagnosticsOwned(lease,signal);if(diagnostic.status==='faulted')throw new InkProxyError3D('faulted');
      const packet=this.packet!,generation=this.generation;budgetCheck(this.plan,this.budget(),this.stageBytes);
      stage=await checkedMaterialAllocation3D(this.device,()=>this.device.createBuffer({label:'ink3d.proxy.descriptor-stage',size:this.stageBytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),candidate=>candidate?.destroy(),signal);
      this.deliveryCheck(lease,generation,packet,signal);budgetCheck(this.plan,this.budget(),this.stageBytes);
      const e=this.device.createCommandEncoder();e.copyBufferToBuffer(this.data,0,stage,0,this.plan.packageBytes);this.device.queue.submit([e.finish()]);
      await stage.mapAsync(GPUMapMode.READ);this.deliveryCheck(lease,generation,packet,signal);
      const words=new Uint32Array(stage.getMappedRange().slice(0));this.deliveryCheck(lease,generation,packet,signal);
      return {status:'complete' as const,geometryCertified:false as const,identity:packet.identity,words,
        uniforms:{sph:new Float32Array(packet.uniforms.sph),env:new Float32Array(packet.uniforms.env),r:new Float32Array(packet.uniforms.r)}};
    }catch(error){if(this.closed||signal?.aborted)throw new InkProxyError3D('aborted');throw error;}
    finally{try{stage?.unmap();}catch{ /* A lost device invalidates maps. */ }stage?.destroy();this.stageBytes=0;this.busy=false;if(this.closed)this.disposeResources();}
  }
  /** Internal diagnostic borrow; reentrant encode/read/destroy refused. */
  withDescriptors<T>(lease:GpuLease3D,use:(data:GPUBuffer,packet:Readonly<InkProxyPublication3D>)=>T):T{
    this.check(lease);const packet=this.packet;if(!packet||!packet.isCurrent())throw new InkProxyError3D('stale');if(this.faults)throw new InkProxyError3D('faulted');this.borrowing=true;
    try{const result=use(this.data,packet);this.deliveryCheck(lease,this.generation,packet);if(result&&typeof (result as {then?:unknown}).then==='function')throw new InkProxyError3D('invalid');return result;}
    finally{this.borrowing=false;}
  }
  private disposeResources(){if(this.disposed)return;this.disposed=true;this.data?.destroy();this.params?.destroy();this.diagnosticStage?.destroy();}
  destroy(){if(this.borrowing)throw new InkProxyError3D('busy');if(this.closed)return;this.closed=true;this.generation++;this.packet=undefined;if(!this.busy)this.disposeResources();}
}
