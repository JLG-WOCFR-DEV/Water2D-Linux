import { ellipsoidProgram } from './shaders/3d/ssfrPass';
import { checkedMaterialAllocation3D, MATERIAL_3D_RESIDENT_LIMIT, MATERIAL_3D_PEAK_LIMIT } from './fluidMaterialGpu3d';
import { INK_COMMON_RESIDENT_LIMIT_3D, INK_COMMON_SIMULTANEOUS_LIMIT_3D, type InkFieldBudget3D } from './inkField3d';
import { InkProxyError3D, type InkProxyFrameInputs3D, type InkProxyPublication3D } from './inkProxyProducer3d';
import type { GpuExclusive3D, GpuLease3D } from './gpuExclusive3d';

export const INK_NATIVE_FRONT_PROFILE_3D = 'native-observed-front-point-v1' as const;
export interface InkNativeFrontPlan3D {
  readonly capacity:number; readonly width:number; readonly height:number; readonly maxQueries:number;
  readonly rowBytes:number; readonly copyBytes:number; readonly uniformBytes:number;
  readonly sparseBytes:number; readonly residentBytes:number;
}
export function inkNativeFrontResourcePlan3D(capacity:number,width:number,height:number,maxQueries=8,alignment=256):Readonly<InkNativeFrontPlan3D>{
  if(![capacity,width,height,maxQueries,alignment].every(Number.isSafeInteger)||capacity<1||capacity>65536
    ||width<1||height<1||maxQueries<1||maxQueries>8||alignment<1)throw new InkProxyError3D('invalid');
  const rowBytes=Math.ceil(8*width/256)*256,copyBytes=rowBytes*height,uniformBytes=Math.ceil(64/alignment)*alignment,sparseBytes=256*maxQueries;
  const residentBytes=28*width*height+2*copyBytes+320+uniformBytes+sparseBytes;
  if(![rowBytes,copyBytes,residentBytes].every(Number.isSafeInteger))throw new InkProxyError3D('budget');
  return Object.freeze({capacity,width,height,maxQueries,rowBytes,copyBytes,uniformBytes,sparseBytes,residentBytes});
}
export interface InkNativeFrontQuery3D {readonly pixel:readonly [number,number];readonly label?:string;}
export interface InkNativeFrontPublication3D {
  readonly profile:typeof INK_NATIVE_FRONT_PROFILE_3D; readonly packet:Readonly<InkProxyPublication3D>;
  readonly actualFrontPipeline:GPURenderPipeline; readonly bg:GPUBindGroup;
  readonly target0:GPUTexture; readonly depth:GPUTexture; readonly tags:GPUTexture;
  readonly tagView:GPUTextureView; readonly tagGeneration:number;
  readonly queries:readonly Readonly<InkNativeFrontQuery3D>[]; readonly isCurrent:()=>boolean;readonly isSubmitted:()=>boolean;
}
export interface InkNativeFrontRendererTargets3D {
  readonly width:number;readonly height:number;readonly legacyPipeline:GPURenderPipeline;readonly bg:GPUBindGroup;
  readonly target0:GPUTexture;readonly target0View:GPUTextureView;readonly depth:GPUTexture;readonly depthView:GPUTextureView;
  readonly isCurrent:()=>boolean;
}
export interface InkNativeFrontFrameRequest3D {
  readonly preflight:(inputs:Readonly<InkProxyFrameInputs3D>,targets:Readonly<InkNativeFrontRendererTargets3D>)=>unknown;
  readonly begin:(packet:Readonly<InkProxyPublication3D>,targets:Readonly<InkNativeFrontRendererTargets3D>)=>Readonly<InkNativeFrontPublication3D>;
  readonly encodeAfterFront:(encoder:GPUCommandEncoder,publication:Readonly<InkNativeFrontPublication3D>)=>unknown;
  readonly submitted:(publication:Readonly<InkNativeFrontPublication3D>)=>void;
}
function insertOnce(source:string,anchor:string,replacement:string){
  const i=source.indexOf(anchor);if(i<0||source.indexOf(anchor,i+anchor.length)>=0)throw new Error('Native front provenance anchor changed: '+anchor);
  return source.slice(0,i)+replacement+source.slice(i+anchor.length);
}
const additions=[
  ['struct FlexVS {','override nativeCapacity:u32=65536u;\nstruct FlexVS {'],
  ['  @location(6) @interpolate(flat) bulkWall : u32,','  @location(6) @interpolate(flat) bulkWall : u32,\n  @location(7) @interpolate(flat) nativePi : u32,'],
  ['  o.id = id;','  o.id = id;\n  o.nativePi = pi;'],
  ['  @builtin(frag_depth) depth : f32,','  @builtin(frag_depth) depth : f32,\n  @location(1) nativeTag : vec4u,'],
  ['  o.depth = clip.z / max(clip.w, 1e-6);','  o.depth = clip.z / max(clip.w, 1e-6);\n  o.nativeTag = vec4u(bitcast<vec3u>(hit), (in.nativePi << 16u) | in.id);\n  if (in.nativePi > 65535u || in.id > 65535u || in.nativePi >= nativeCapacity || in.id >= nativeCapacity) { o.nativeTag.x = 0x7fc00000u; }'],
] as const;
/** Outputs only. Removing these unique additions restores the legacy source exactly. */
export const INK_NATIVE_FRONT_3D_WGSL=additions.reduce((s,[anchor,replacement])=>insertOnce(s,anchor,replacement),ellipsoidProgram);
export function restoreInkNativeFrontSource3D(source=INK_NATIVE_FRONT_3D_WGSL){return additions.reduce((s,[anchor,replacement])=>insertOnce(s,replacement,anchor),source);}
if(restoreInkNativeFrontSource3D()!==ellipsoidProgram)throw new Error('Native front source restoration failed');
export const INK_NATIVE_FRONT_COMPARE_3D_WGSL=/* wgsl */`
struct Control { image:vec4u, reserved0:vec4u, reserved1:vec4u, reserved2:vec4u, };
@group(0) @binding(0) var<uniform> ctl:Control;
@group(0) @binding(1) var<storage,read> actual:array<u32>;
@group(0) @binding(2) var<storage,read> legacy:array<u32>;
@group(0) @binding(3) var tags:texture_2d<u32>;
@group(0) @binding(4) var<storage,read_write> header:array<atomic<u32>>;
@group(0) @binding(5) var<storage,read> materialState:array<u32>;
@compute @workgroup_size(64) fn compareFront(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=ctl.image.x*ctl.image.y){return;}
 let x=i%ctl.image.x;let y=i/ctl.image.x;let at=y*ctl.image.z+2u*x;
 atomicAdd(&header[8],1u);
 if(actual[at]!=legacy[at]||actual[at+1u]!=legacy[at+1u]){atomicAdd(&header[10],1u);}
 let alpha=actual[at+1u]>>16u;
 if(alpha!=0u){
  atomicAdd(&header[9],1u);let t=textureLoad(tags,vec2i(i32(x),i32(y)),0);
  let slot=t.w&65535u;let pi=t.w>>16u;
  if(alpha!=0x3c00u||any((t.xyz&vec3u(0x7f800000u))==vec3u(0x7f800000u))||slot>=ctl.image.w||pi>=ctl.image.w){atomicOr(&header[1],1u);atomicAdd(&header[11],1u);}
 }
 if(i==0u&& (materialState[1]!=0u||materialState[2]!=atomicLoad(&header[4])||materialState[3]!=atomicLoad(&header[5]))){atomicOr(&header[1],2u);}
}
`;
function budgetCheck(plan:InkNativeFrontPlan3D,b:InkFieldBudget3D){
  if([b.materialResidentBytes,b.materialSimultaneousBytes,b.otherResidentBytes,b.otherSimultaneousBytes].some(v=>!Number.isSafeInteger(v)||v<0))throw new InkProxyError3D('invalid');
  if(b.materialResidentBytes>MATERIAL_3D_RESIDENT_LIMIT||b.materialSimultaneousBytes>MATERIAL_3D_PEAK_LIMIT
    ||b.materialSimultaneousBytes<b.materialResidentBytes||b.otherSimultaneousBytes<b.otherResidentBytes
    ||b.materialResidentBytes+b.otherResidentBytes+plan.residentBytes>INK_COMMON_RESIDENT_LIMIT_3D
    ||b.materialSimultaneousBytes+b.otherSimultaneousBytes+plan.residentBytes>INK_COMMON_SIMULTANEOUS_LIMIT_3D)throw new InkProxyError3D('budget');
}
function sameBindings(a:InkProxyFrameInputs3D,b:InkProxyFrameInputs3D){return a.capacity===b.capacity&&a.kind===b.kind
  &&a.r===b.r&&a.sph===b.sph&&a.env===b.env&&a.parts===b.parts&&a.gdata===b.gdata&&a.renderIndices===b.renderIndices&&a.waveState===b.waveState
  &&a.source.materialStateGPU===b.source.materialStateGPU&&a.draw.kind===b.draw.kind&&a.draw.buffer===b.draw.buffer&&a.draw.offset===b.draw.offset
  &&a.boundRanges.length===b.boundRanges.length&&a.boundRanges.every((r,i)=>{const q=b.boundRanges[i];return r.binding===q.binding&&r.buffer===q.buffer&&r.offset===q.offset&&r.size===q.size;});}
export class InkNativeFrontGpu3D {
  private tag!:GPUTexture; private tagView!:GPUTextureView; private replay!:GPUTexture; private replayView!:GPUTextureView;
  private replayDepth!:GPUTexture; private replayDepthView!:GPUTextureView;
  private actualCopy!:GPUBuffer; private legacyCopy!:GPUBuffer; private header!:GPUBuffer; private control!:GPUBuffer;
  private diagnosticStage!:GPUBuffer; private sparseStage!:GPUBuffer;
  private pipeline?:GPURenderPipeline; private compare!:GPUComputePipeline; private compareGroup?:GPUBindGroup;
  private prepared?:Readonly<InkProxyFrameInputs3D>; private legacyPipeline?:GPURenderPipeline; private legacyBG?:GPUBindGroup;
  private publication?:Readonly<InkNativeFrontPublication3D>;private submittedPublication?:Readonly<InkNativeFrontPublication3D>; private generation=1; private closed=false; private disposed=false; private busy=false; private borrowing=false; private faults=0; private validatedSerial=0;
  private constructor(readonly device:GPUDevice,readonly gate:GpuExclusive3D,readonly plan:Readonly<InkNativeFrontPlan3D>,private readonly budget:()=>InkFieldBudget3D){}
  get residentBytes(){return this.disposed?0:this.plan.residentBytes;}
  get simultaneousBytes(){return this.residentBytes;}
  get diagnosticBusy(){return this.busy;}
  get status(){return this.closed?'closed':this.faults?'faulted':this.publication?(this.validatedSerial===this.publication.packet.identity.serial?'complete':'pending'):'empty';}
  static async create(device:GPUDevice,gate:GpuExclusive3D,lease:GpuLease3D,plan:Readonly<InkNativeFrontPlan3D>,budget:()=>InkFieldBudget3D,signal?:AbortSignal){
    gate.check(lease);signal?.throwIfAborted();
    const canonical=inkNativeFrontResourcePlan3D(plan.capacity,plan.width,plan.height,plan.maxQueries,device.limits.minUniformBufferOffsetAlignment);
    if(Object.keys(canonical).some(k=>canonical[k as keyof InkNativeFrontPlan3D]!==plan[k as keyof InkNativeFrontPlan3D]))throw new InkProxyError3D('invalid');
    budgetCheck(plan,budget());const l=device.limits;
    if(l.maxColorAttachments<2||l.maxColorAttachmentBytesPerSample<24||l.maxInterStageShaderVariables<8
      ||plan.width>l.maxTextureDimension2D||plan.height>l.maxTextureDimension2D||plan.copyBytes>l.maxBufferSize||plan.copyBytes>l.maxStorageBufferBindingSize
      ||plan.sparseBytes>l.maxBufferSize||Math.ceil(plan.width*plan.height/64)>l.maxComputeWorkgroupsPerDimension||l.maxStorageBuffersPerShaderStage<4)throw new InkProxyError3D('budget');
    const owner=new InkNativeFrontGpu3D(device,gate,Object.freeze({...plan}),budget);
    void device.lost.then(()=>{owner.faults|=4;owner.destroy();});
    try{await checkedMaterialAllocation3D(device,()=>{
      const texture=(label:string,format:GPUTextureFormat,usage:number)=>device.createTexture({label,size:[plan.width,plan.height],format,usage});
      owner.tag=texture('ink3d.native-front.tags','rgba32uint',GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_SRC);owner.tagView=owner.tag.createView();
      owner.replay=texture('ink3d.native-front.legacy','rgba16float',GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC);owner.replayView=owner.replay.createView();
      owner.replayDepth=texture('ink3d.native-front.legacy-depth','depth24plus',GPUTextureUsage.RENDER_ATTACHMENT);owner.replayDepthView=owner.replayDepth.createView();
      const buffer=(label:string,size:number,usage:number)=>device.createBuffer({label,size,usage});
      owner.actualCopy=buffer('ink3d.native-front.actual-copy',plan.copyBytes,GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC|GPUBufferUsage.STORAGE);
      owner.legacyCopy=buffer('ink3d.native-front.legacy-copy',plan.copyBytes,GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC|GPUBufferUsage.STORAGE);
      owner.header=buffer('ink3d.native-front.header',256,GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC|GPUBufferUsage.STORAGE);
      owner.control=buffer('ink3d.native-front.control',plan.uniformBytes,GPUBufferUsage.COPY_DST|GPUBufferUsage.UNIFORM);
      owner.diagnosticStage=buffer('ink3d.native-front.diagnostic-stage',64,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ);
      owner.sparseStage=buffer('ink3d.native-front.query-stage',plan.sparseBytes,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ);
      const module=device.createShaderModule({label:'ink3d.native-front.compare',code:INK_NATIVE_FRONT_COMPARE_3D_WGSL});
      owner.compare=device.createComputePipeline({label:'ink3d.native-front.compare',layout:'auto',compute:{module,entryPoint:'compareFront'}});
      return owner;
    },()=>owner.destroy(),signal);gate.check(lease);signal?.throwIfAborted();if(owner.closed)throw new InkProxyError3D('aborted');budgetCheck(plan,budget());
      const p=new Uint32Array(16);p.set([plan.width,plan.height,plan.rowBytes/4,plan.capacity]);device.queue.writeBuffer(owner.control,0,p);return owner;
    }catch(error){owner.destroy();throw error;}
  }
  private check(lease:GpuLease3D){this.gate.check(lease);if(this.closed)throw new InkProxyError3D('aborted');if(this.busy||this.borrowing)throw new InkProxyError3D('busy');if(this.faults)throw new InkProxyError3D('faulted');budgetCheck(this.plan,this.budget());}
  private inputsCheck(inputs:Readonly<InkProxyFrameInputs3D>){
    this.check(inputs.lease);if(inputs.gate!==this.gate||inputs.source.lease.token!==inputs.lease.token)throw new InkProxyError3D('invalid');
    if(!inputs.isCurrent()||!inputs.source.isCurrent(true))throw new InkProxyError3D('stale');
    if(inputs.capacity!==this.plan.capacity||inputs.source.identity.capacity!==this.plan.capacity||!inputs.source.proxies.ready||inputs.source.profile.diffusionPerSecond!==0)throw new InkProxyError3D('unsupported');
    if(inputs.boundRanges.some(r=>r.offset!==0||r.size!==r.buffer.size)||inputs.source.materialStateGPU.size<64)throw new InkProxyError3D('unsupported');
    const C=this.plan.capacity;
    if(inputs.r.size<128||inputs.sph.size<64||inputs.env.size<128||inputs.parts.size<16*C||inputs.gdata.size<32*C
      ||inputs.draw.offset!==0||inputs.draw.buffer&&inputs.draw.buffer.size<16||inputs.draw.kind===2&&inputs.renderIndices.size<4*C)throw new InkProxyError3D('invalid');
    if(inputs.draw.args&&(inputs.draw.args.length!==4||inputs.draw.args.some(v=>!Number.isSafeInteger(v)||v<0||v>0xffffffff)
      ||inputs.draw.args[0]!==6||inputs.draw.args[1]>C||inputs.draw.args[2]!==0||inputs.draw.args[3]!==0))throw new InkProxyError3D('invalid');
    if(Object.values(inputs.source.identity).some(v=>!Number.isSafeInteger(v)||v<0||v>0xffffffff))throw new InkProxyError3D('budget');
    budgetCheck(this.plan,this.budget());
  }
  async prepare(inputs:Readonly<InkProxyFrameInputs3D>,legacyPipeline:GPURenderPipeline,legacyBG:GPUBindGroup,signal?:AbortSignal){
    if(!inputs.canPrepare())throw new InkProxyError3D('busy');this.inputsCheck(inputs);signal?.throwIfAborted();this.busy=true;const generation=this.generation;
    try{const candidate=await checkedMaterialAllocation3D(this.device,()=>{
      const module=this.device.createShaderModule({label:'ink3d.native-front.exact-producer',code:INK_NATIVE_FRONT_3D_WGSL});
      const pipeline=this.device.createRenderPipeline({label:'ink3d.native-front.depth',layout:this.device.createPipelineLayout({bindGroupLayouts:[legacyPipeline.getBindGroupLayout(0)]}),
        vertex:{module,entryPoint:'vs'},fragment:{module,entryPoint:'fs',constants:{nativeCapacity:this.plan.capacity},targets:[{format:'rgba16float'},{format:'rgba32uint'}]},primitive:{topology:'triangle-list'},
        depthStencil:{format:'depth24plus',depthWriteEnabled:true,depthCompare:'less'}});
      const group=this.device.createBindGroup({layout:this.compare.getBindGroupLayout(0),entries:[
        {binding:0,resource:{buffer:this.control,size:64}},{binding:1,resource:{buffer:this.actualCopy}},{binding:2,resource:{buffer:this.legacyCopy}},
        {binding:3,resource:this.tagView},{binding:4,resource:{buffer:this.header}},{binding:5,resource:{buffer:inputs.source.materialStateGPU}}]});return {pipeline,group};
    },()=>{},signal);this.gate.check(inputs.lease);signal?.throwIfAborted();if(this.closed)throw new InkProxyError3D('aborted');
      if(generation!==this.generation||!inputs.isCurrent()||!inputs.source.isCurrent(true))throw new InkProxyError3D('stale');budgetCheck(this.plan,this.budget());
      this.pipeline=candidate.pipeline;this.compareGroup=candidate.group;this.prepared=inputs;this.legacyPipeline=legacyPipeline;this.legacyBG=legacyBG;
    }finally{this.busy=false;if(this.closed)this.disposeResources();}
  }
  preflight(inputs:Readonly<InkProxyFrameInputs3D>,queries:readonly InkNativeFrontQuery3D[]){
    this.inputsCheck(inputs);if(!this.prepared||!this.pipeline||!this.compareGroup||!sameBindings(inputs,this.prepared))throw new InkProxyError3D('source-unavailable');
    if(queries.length<1||queries.length>this.plan.maxQueries||queries.some(q=>q.pixel.length!==2||!q.pixel.every(Number.isSafeInteger)))throw new InkProxyError3D('invalid');
  }
  frameRequest(queries:readonly InkNativeFrontQuery3D[]):Readonly<InkNativeFrontFrameRequest3D>{
    const frozen=Object.freeze(queries.map(q=>Object.freeze({...q,pixel:Object.freeze([...q.pixel]) as readonly [number,number]})));
    return Object.freeze({preflight:(inputs:Readonly<InkProxyFrameInputs3D>,targets:Readonly<InkNativeFrontRendererTargets3D>)=>{
        this.preflight(inputs,frozen);this.targetsCheck(targets);},
      begin:(packet:Readonly<InkProxyPublication3D>,targets:Readonly<InkNativeFrontRendererTargets3D>)=>this.begin(packet,targets,frozen),
      encodeAfterFront:(encoder:GPUCommandEncoder,pub:Readonly<InkNativeFrontPublication3D>)=>this.encodeAfterFront(encoder,pub),
      submitted:(pub:Readonly<InkNativeFrontPublication3D>)=>{this.check(pub.packet.lease);if(this.publication!==pub||!pub.isCurrent())throw new InkProxyError3D('stale');this.submittedPublication=pub;}});
  }
  private targetsCheck(targets:Readonly<InkNativeFrontRendererTargets3D>){
    if(!targets.isCurrent()||targets.width!==this.plan.width||targets.height!==this.plan.height||targets.legacyPipeline!==this.legacyPipeline||targets.bg!==this.legacyBG
      ||targets.target0.width!==this.plan.width||targets.target0.height!==this.plan.height||targets.target0.format!=='rgba16float'
      ||!(targets.target0.usage&GPUTextureUsage.COPY_SRC)||targets.target0.sampleCount!==1
      ||targets.depth.width!==this.plan.width||targets.depth.height!==this.plan.height||targets.depth.format!=='depth24plus'||targets.depth.sampleCount!==1)throw new InkProxyError3D('stale');
  }
  private begin(packet:Readonly<InkProxyPublication3D>,targets:Readonly<InkNativeFrontRendererTargets3D>,queries:readonly Readonly<InkNativeFrontQuery3D>[]){
    this.preflight(packet,queries);this.targetsCheck(targets);if(!packet.isCurrent()||packet.frontPipeline!==this.legacyPipeline
      ||packet.identity.fw!==this.plan.width||packet.identity.fh!==this.plan.height)throw new InkProxyError3D('stale');
    const {target0,depth,bg}=targets;
    const generation=this.generation,pipeline=this.pipeline!,tag=this.tag;
    const pub:Readonly<InkNativeFrontPublication3D>=Object.freeze({profile:INK_NATIVE_FRONT_PROFILE_3D,packet,actualFrontPipeline:pipeline,bg,target0,depth,tags:tag,tagView:this.tagView,tagGeneration:generation,queries,
      isCurrent:()=>!this.closed&&this.generation===generation&&this.publication===pub&&this.pipeline===pipeline&&this.tag===tag&&targets.isCurrent()&&packet.isCurrent(),isSubmitted:()=>this.submittedPublication===pub});
    const words=new Uint32Array(62);words.set([packet.identity.serial,packet.identity.source.ownerGeneration,packet.identity.source.materialEpoch,packet.identity.source.submittedMaterialRevision,this.plan.width,this.plan.height]);
    this.device.queue.writeBuffer(this.header,0,new Uint32Array([1]));this.device.queue.writeBuffer(this.header,8,words);
    this.publication=pub;this.submittedPublication=undefined;this.validatedSerial=0;return pub;
  }
  private encodeAfterFront(encoder:GPUCommandEncoder,pub:Readonly<InkNativeFrontPublication3D>){
    this.check(pub.packet.lease);if(this.publication!==pub||!pub.isCurrent())throw new InkProxyError3D('stale');
    const copy=(texture:GPUTexture,buffer:GPUBuffer)=>encoder.copyTextureToBuffer({texture},{buffer,bytesPerRow:this.plan.rowBytes},[this.plan.width,this.plan.height]);
    copy(pub.target0,this.actualCopy);
    encoder.clearBuffer(this.sparseStage);
    pub.queries.forEach((q,i)=>{
      if(q.pixel[0]<0||q.pixel[1]<0||q.pixel[0]>=this.plan.width||q.pixel[1]>=this.plan.height)return;
      const origin={x:q.pixel[0],y:q.pixel[1]};encoder.copyTextureToBuffer({texture:this.tag,origin},{buffer:this.sparseStage,offset:256*i,bytesPerRow:256},[1,1]);
      encoder.copyTextureToBuffer({texture:pub.target0,origin},{buffer:this.sparseStage,offset:256*i+16,bytesPerRow:256},[1,1]);
    });
    const p=encoder.beginRenderPass({label:'ink3d.native-front.legacy-replay',colorAttachments:[{view:this.replayView,clearValue:[0,0,0,0],loadOp:'clear',storeOp:'store'}],
      depthStencilAttachment:{view:this.replayDepthView,depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'store'}});
    p.setPipeline(this.legacyPipeline!);p.setBindGroup(0,pub.bg);const draw=pub.packet.draw;
    if(draw.buffer)p.drawIndirect(draw.buffer,draw.offset);else p.draw(...draw.args!);p.end();copy(this.replay,this.legacyCopy);
    const c=encoder.beginComputePass({label:'ink3d.native-front.compare'});c.setPipeline(this.compare);c.setBindGroup(0,this.compareGroup!);c.dispatchWorkgroups(Math.ceil(this.plan.width*this.plan.height/64));c.end();
  }
  private delivery(lease:GpuLease3D,pub:Readonly<InkNativeFrontPublication3D>,generation:number,signal?:AbortSignal){
    this.gate.check(lease);if(this.closed||signal?.aborted)throw new InkProxyError3D('aborted');
    if(generation!==this.generation||this.publication!==pub||!pub.isCurrent()||!pub.isSubmitted())throw new InkProxyError3D('stale');
    budgetCheck(this.plan,this.budget());
  }
  private async diagnosticOwned(lease:GpuLease3D,pub:Readonly<InkNativeFrontPublication3D>,generation:number,signal?:AbortSignal){
    this.delivery(lease,pub,generation,signal);const e=this.device.createCommandEncoder();e.copyBufferToBuffer(this.header,0,this.diagnosticStage,0,64);this.device.queue.submit([e.finish()]);
    try{await this.diagnosticStage.mapAsync(GPUMapMode.READ);this.delivery(lease,pub,generation,signal);const words=new Uint32Array(this.diagnosticStage.getMappedRange().slice(0));
      if(words[0]!==1||words[2]!==pub.packet.identity.serial||words[4]!==pub.packet.identity.source.materialEpoch||words[5]!==pub.packet.identity.source.submittedMaterialRevision)throw new InkProxyError3D('stale');
      this.faults|=words[1];if(words[8]!==this.plan.width*this.plan.height)this.faults|=8;
      if(!this.faults)this.validatedSerial=pub.packet.identity.serial;
      return {neutrality:words[10]===0?'equal' as const:'different' as const,status:this.faults?'faulted' as const:'complete' as const,faultFlags:this.faults,words,publication:pub};
    }finally{try{this.diagnosticStage.unmap();}catch{/* Device loss invalidates maps. */}}
  }
  async readDiagnostics(lease:GpuLease3D,signal?:AbortSignal){
    this.check(lease);const pub=this.publication;if(!pub)throw new InkProxyError3D('source-unavailable');this.busy=true;
    try{return await this.diagnosticOwned(lease,pub,this.generation,signal);}catch(error){if(this.closed||signal?.aborted)throw new InkProxyError3D('aborted');throw error;}
    finally{this.busy=false;if(this.closed)this.disposeResources();}
  }
  async readQueries(lease:GpuLease3D,signal?:AbortSignal){
    this.check(lease);const pub=this.publication,generation=this.generation;if(!pub)throw new InkProxyError3D('source-unavailable');this.busy=true;
    try{const diagnostics=await this.diagnosticOwned(lease,pub,generation,signal);if(diagnostics.status==='faulted')throw new InkProxyError3D('faulted');
      await this.sparseStage.mapAsync(GPUMapMode.READ);this.delivery(lease,pub,generation,signal);const rawWords=new Uint32Array(this.sparseStage.getMappedRange().slice(0));
      const queries=pub.queries.map((q,i)=>({pixel:q.pixel,label:q.label,status:q.pixel[0]<0||q.pixel[1]<0||q.pixel[0]>=this.plan.width||q.pixel[1]>=this.plan.height?'out-of-viewport' as const:'sampled' as const,tagWords:rawWords.slice(64*i,64*i+4),target0HalfWords:rawWords.slice(64*i+4,64*i+6)}));
      this.delivery(lease,pub,generation,signal);return {publication:pub,rawWords,queries,diagnostics};
    }catch(error){if(this.closed||signal?.aborted)throw new InkProxyError3D('aborted');throw error;}
    finally{try{this.sparseStage.unmap();}catch{/* Device loss invalidates maps. */}this.busy=false;if(this.closed)this.disposeResources();}
  }
  withCopies<T>(lease:GpuLease3D,use:(actual:GPUBuffer,legacy:GPUBuffer,publication:Readonly<InkNativeFrontPublication3D>)=>T):T{
    this.check(lease);const pub=this.publication;if(!pub||!pub.isCurrent())throw new InkProxyError3D('stale');this.borrowing=true;
    try{const result=use(this.actualCopy,this.legacyCopy,pub);this.delivery(lease,pub,this.generation);if(result&&typeof (result as {then?:unknown}).then==='function')throw new InkProxyError3D('invalid');return result;}
    finally{this.borrowing=false;}
  }
  invalidateSource(){if(this.borrowing)throw new InkProxyError3D('busy');this.generation++;this.publication=undefined;this.validatedSerial=0;}
  private disposeResources(){if(this.disposed)return;this.disposed=true;for(const t of [this.tag,this.replay,this.replayDepth])t?.destroy();
    for(const b of [this.actualCopy,this.legacyCopy,this.header,this.control,this.diagnosticStage,this.sparseStage])b?.destroy();}
  destroy(){if(this.borrowing)throw new InkProxyError3D('busy');if(this.closed)return;this.closed=true;this.generation++;this.publication=undefined;if(!this.busy)this.disposeResources();}
}
