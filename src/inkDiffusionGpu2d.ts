/** Optional M3 graph owner; no resources are prepared for D=0. */
import { checkedRenderTargetAllocation3D } from './renderTargetAllocation3d';
import { diffusionCoefficient, inkDiffusionLayout2D, offInkDiffusionStatus, packDiffusionSolids, preflightInkDiffusion,
 InkDiffusionError, type InkDiffusionSolid2D, type InkDiffusionStatus } from './inkDiffusion2d';
export type InkDiffusionGpuSource={pv:GPUBuffer;alive:GPUBuffer;material:GPUBuffer;obstacles?:GPUBuffer;obstacleCount?:number};
export type InkDiffusionGpuOptions={capacity:number;D:number;epoch:number;configurationRevision:number;source:InkDiffusionGpuSource};
export const INK_DIFFUSION_WGSL=/* wgsl */`
struct Prm {cap:u32,buckets:u32,staticCount:u32,rockCount:u32,epoch:u32,configuration:u32,revision:u32,kCap:u32,
 dt:f32,beta:f32,h:f32,pad:f32};
struct Mat {id:u32,material:u32,c:f32,reserved:u32};
struct Solid {a:vec4f,b:vec4f};
@group(0) @binding(0) var<uniform> P:Prm;
@group(0) @binding(1) var<storage,read> pv:array<vec4f>;
@group(0) @binding(2) var<storage,read> alive:array<u32>;
@group(0) @binding(3) var<storage,read_write> material:array<Mat>;
@group(0) @binding(4) var<storage,read_write> index:array<atomic<u32>>;
@group(0) @binding(5) var<storage,read_write> solids:array<Solid>;
@group(0) @binding(6) var<storage,read> before:array<f32>;
@group(0) @binding(7) var<storage,read_write> after:array<f32>;
@group(0) @binding(8) var<storage,read_write> diagnostics:array<atomic<u32>>;
const END:u32=0xffffffffu;
fn finite(v:f32)->bool{return (bitcast<u32>(v)&0x7f800000u)!=0x7f800000u;}
fn fault(bit:u32){atomicOr(&diagnostics[0],bit);}
fn cell(p:vec2f)->vec2i{return vec2i(clamp(floor(p/26.0),vec2f(-1048575.0),vec2f(1048575.0)));}
fn hash(c:vec2i)->u32{return ((bitcast<u32>(c.x)*0x8da6b343u)^(bitcast<u32>(c.y)*0xd8163841u))&(P.buckets-1u);}
fn blocked(a:vec2f,b:vec2f)->bool{
 let d=b-a;
 for(var i=0u;i<P.staticCount+P.rockCount;i++){
  let s=solids[i];
  if(s.a.x==1.0){let q=a-s.a.yz;let r=s.a.w+0.0001;
   if(any(max(a,b)<s.a.yz-vec2f(r))||any(min(a,b)>s.a.yz+vec2f(r))){continue;}
   let ll=dot(d,d);var t=0.0;
   if(ll>0.0){t=clamp(-dot(q,d)/ll,0.0,1.0);}let v=q+t*d;if(dot(v,v)<=r*r){return true;}
  }else if(s.a.x==2.0){let mn=s.a.yz-vec2f(0.0001);let mx=vec2f(s.a.w,s.b.x)+vec2f(0.0001);var lo=0.0;var hi=1.0;var hit=true;
   if(any(max(a,b)<mn)||any(min(a,b)>mx)){continue;}
   for(var axis=0u;axis<2u;axis++){
    if(a[axis]>=mn[axis]&&a[axis]<=mx[axis]&&b[axis]>=mn[axis]&&b[axis]<=mx[axis]){continue;}
    if(d[axis]>0.0){
     if(a[axis]<mn[axis]){lo=max(lo,(mn[axis]-a[axis])/d[axis]);}
     if(b[axis]>mx[axis]){hi=min(hi,(mx[axis]-a[axis])/d[axis]);}
    }else if(d[axis]<0.0){
     if(a[axis]>mx[axis]){lo=max(lo,(mx[axis]-a[axis])/d[axis]);}
     if(b[axis]<mn[axis]){hi=min(hi,(mn[axis]-a[axis])/d[axis]);}
    }else{hit=false;}
   }
   if(hit&&lo<=hi){return true;}
  }
 }
 return false;
}
fn coefficient(i:u32,j:u32)->f32{
 let pi=pv[i].xy;let pj=pv[j].xy;
 if(((pi.x<0.0)!=(pj.x<0.0)&&max(abs(pi.x),abs(pj.x))>=26.0)
  ||((pi.y<0.0)!=(pj.y<0.0)&&max(abs(pi.y),abs(pj.y))>=26.0)){return 0.0;}
 let delta=pi-pj;if(any(abs(delta)>=vec2f(26.0))){return 0.0;}
 let r2=dot(delta,delta)/676.0;if(r2>=1.0){return 0.0;}
 var a=pv[i].xy;var b=pv[j].xy;
 if(material[i].id>material[j].id){a=pv[j].xy;b=pv[i].xy;}
 if(material[i].id==material[j].id){fault(1u);return 0.0;}
 if(blocked(a,b)){return 0.0;}let w=1.0-r2;return P.beta*w*w*w;
}
fn gather(i:u32,differences:bool)->f32{
 let center=cell(pv[i].xy);var keys:array<u32,9>;var keyCount=0u;var value=0.0;
 for(var y=-1;y<=1;y++){for(var x=-1;x<=1;x++){
  let bucket=hash(center+vec2i(x,y));var duplicate=false;
  for(var k=0u;k<keyCount;k++){if(keys[k]==bucket){duplicate=true;}}
  if(duplicate){continue;}keys[keyCount]=bucket;keyCount++;
  var j=atomicLoad(&index[bucket]);var visits=0u;
  loop {if(j==END){break;}
   if(j>=P.cap||visits>=P.cap){fault(2u);break;}visits++;if(!differences){atomicAdd(&diagnostics[8],1u);}
   if(j!=i){let rate=coefficient(i,j);if(differences){value+=rate*(before[j]-before[i]);}else{value+=rate;}}
   j=atomicLoad(&index[P.buckets+j]);
  }
 }}
 return value;
}
@compute @workgroup_size(64) fn clear(@builtin(global_invocation_id) gid:vec3u){
 if(gid.x<P.buckets){atomicStore(&index[gid.x],END);}
 if(gid.x==0u){atomicStore(&diagnostics[1],P.epoch);atomicStore(&diagnostics[2],P.revision);atomicStore(&diagnostics[3],P.configuration);
  atomicStore(&diagnostics[4],P.kCap);atomicStore(&diagnostics[5],0u);atomicStore(&diagnostics[6],0u);atomicStore(&diagnostics[7],0u);
  atomicStore(&diagnostics[8],0u);atomicStore(&diagnostics[12],bitcast<u32>(P.beta));atomicStore(&diagnostics[13],bitcast<u32>(P.dt));}
}
// Reuse the private heads/links to certify stable IDs globally before rebuilding spatial buckets.
@compute @workgroup_size(64) fn idIndex(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=P.cap||atomicLoad(&diagnostics[0])!=0u){return;}let m=material[i];
 if(alive[i]==0u){if(m.id!=0u||m.material!=0u||m.c!=0.0||m.reserved!=0u){fault(1u);}return;}
 if(alive[i]!=1u||m.id==0u||m.material!=0u||m.reserved!=0u||!finite(m.c)||m.c<0.0||m.c>1.0
  ||!finite(pv[i].x)||!finite(pv[i].y)||!finite(pv[i].z)||!finite(pv[i].w)){fault(1u);return;}
 let bucket=(m.id*0x8da6b343u)&(P.buckets-1u);
 atomicStore(&index[P.buckets+i],atomicExchange(&index[bucket],i));
}
@compute @workgroup_size(64) fn ids(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=P.cap||alive[i]==0u||atomicLoad(&diagnostics[0])!=0u){return;}
 let id=material[i].id;var j=atomicLoad(&index[(id*0x8da6b343u)&(P.buckets-1u)]);var visits=0u;
 loop{if(j==END){break;}if(j>=P.cap||visits>=P.cap){fault(2u);return;}visits++;
  if(j!=i&&material[j].id==id){fault(1u);return;}j=atomicLoad(&index[P.buckets+j]);}
}
@compute @workgroup_size(64) fn build(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=P.cap||atomicLoad(&diagnostics[0])!=0u){return;}
 let m=material[i];
 if(alive[i]==0u){if(m.id!=0u||m.material!=0u||m.c!=0.0||m.reserved!=0u){fault(1u);}after[i]=0.0;return;}
 if(alive[i]!=1u||m.id==0u||m.material!=0u||m.reserved!=0u||!finite(m.c)||m.c<0.0||m.c>1.0
  ||!finite(pv[i].x)||!finite(pv[i].y)||!finite(pv[i].z)||!finite(pv[i].w)){fault(1u);return;}
 let bucket=hash(cell(pv[i].xy));atomicStore(&index[P.buckets+i],atomicExchange(&index[bucket],i));after[i]=m.c;
 atomicAdd(&diagnostics[7],1u);
}
@compute @workgroup_size(64) fn rates(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=P.cap){return;}after[i]=0.0;if(alive[i]==0u||atomicLoad(&diagnostics[0])!=0u){return;}
 let rate=gather(i,false);if(!finite(rate)||rate<0.0){fault(4u);return;}after[i]=rate;
}
var<workgroup> maxima:array<u32,64>;
@compute @workgroup_size(64) fn maximum(@builtin(global_invocation_id) gid:vec3u,@builtin(local_invocation_id) lid:vec3u,@builtin(workgroup_id) wid:vec3u){
 let t=lid.x;maxima[t]=0u;if(gid.x<P.cap){maxima[t]=bitcast<u32>(before[gid.x]);}workgroupBarrier();
 for(var d=32u;d>0u;d>>=1u){if(t<d){maxima[t]=max(maxima[t],maxima[t+d]);}workgroupBarrier();}
 if(t==0u){after[wid.x]=bitcast<f32>(maxima[0]);}
}
@compute @workgroup_size(64) fn update(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=P.cap||atomicLoad(&diagnostics[0])!=0u){return;}if(alive[i]==0u){after[i]=0.0;return;}
 let delta=P.dt/f32(atomicLoad(&diagnostics[5]));let value=before[i]+delta*gather(i,true);
 if(!finite(value)||value<0.0||value>1.0){fault(16u);return;}after[i]=value;
}
fn finalValue(i:u32)->f32{if((atomicLoad(&diagnostics[5])&1u)==0u){return before[i];}return after[i];}
@compute @workgroup_size(64) fn validate(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=P.cap||atomicLoad(&diagnostics[0])!=0u||alive[i]==0u){return;}
 let value=finalValue(i);if(!finite(value)||value<0.0||value>1.0){fault(16u);}
}
@compute @workgroup_size(64) fn commit(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=P.cap||atomicLoad(&diagnostics[0])!=0u||alive[i]==0u){return;}material[i].c=finalValue(i);
}
`;
export const INK_DIFFUSION_SOLIDS_WGSL=/* wgsl */`
struct Prm {cap:u32,buckets:u32,staticCount:u32,rockCount:u32,epoch:u32,configuration:u32,revision:u32,kCap:u32,dt:f32,beta:f32,h:f32,pad:f32};
struct Solid {a:vec4f,b:vec4f};
@group(0) @binding(0) var<uniform> P:Prm;
@group(0) @binding(1) var<storage,read> obstacles:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> solids:array<Solid>;
@group(0) @binding(3) var<storage,read_write> diagnostics:array<atomic<u32>>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=P.rockCount){return;}let rock=obstacles[i];
 if(any((vec4u(bitcast<u32>(rock.x),bitcast<u32>(rock.y),bitcast<u32>(rock.z),bitcast<u32>(rock.w))&vec4u(0x7f800000u))==vec4u(0x7f800000u))){atomicOr(&diagnostics[0],32u);return;}
 if(rock.z<0.0||any(abs(rock.xyz)>vec3f(1e12))){atomicOr(&diagnostics[0],32u);return;}
 let kind=select(0.0,1.0,rock.z>0.0);solids[P.staticCount+i]=Solid(vec4f(kind,rock.xyz),vec4f(0.0));
}
`;
/** Indirect dispatch storage stays u32: integer bit patterns must not pass through subnormal f32. */
export const INK_DIFFUSION_CONTROL_WGSL=/* wgsl */`
struct Prm {cap:u32,buckets:u32,staticCount:u32,rockCount:u32,epoch:u32,configuration:u32,revision:u32,kCap:u32,dt:f32,beta:f32,h:f32,pad:f32};
@group(0) @binding(0) var<uniform> P:Prm;
@group(0) @binding(1) var<storage,read> maxima:array<u32>;
@group(0) @binding(2) var<storage,read_write> indirect:array<u32>;
@group(0) @binding(3) var<storage,read_write> diagnostics:array<atomic<u32>>;
@compute @workgroup_size(1) fn main(){
 var bits=0u;for(var i=0u;i<(P.cap+63u)/64u;i++){bits=max(bits,maxima[i]);}
 let rate=bitcast<f32>(bits);var k=0u;
 if(atomicLoad(&diagnostics[0])==0u){
  let raw=ceil(P.dt*rate/0.9);
  if((bitcast<u32>(raw)&0x7f800000u)==0x7f800000u||raw>f32(P.kCap)||raw>64.0){atomicOr(&diagnostics[0],8u);}
  else{k=max(1u,u32(raw));}
 }
 atomicStore(&diagnostics[5],k);atomicStore(&diagnostics[6],bits);
 for(var i=0u;i<64u;i++){indirect[i*3u]=select(0u,(P.cap+63u)/64u,i<k&&atomicLoad(&diagnostics[0])==0u);
  indirect[i*3u+1u]=1u;indirect[i*3u+2u]=1u;}
}
`;
export class InkDiffusionGpu2D {
 readonly layout:ReturnType<typeof inkDiffusionLayout2D>;readonly residentBytes:number;
 readonly index:GPUBuffer;readonly cA:GPUBuffer;readonly cB:GPUBuffer;readonly rate:GPUBuffer;readonly maxima:GPUBuffer;
 readonly indirect:GPUBuffer;readonly uniforms:GPUBuffer;readonly solids:GPUBuffer;readonly diagnostics:GPUBuffer;readonly staging:GPUBuffer;
 private readonly buffers:GPUBuffer[];private groupLayout!:GPUBindGroupLayout;private seedLayout!:GPUBindGroupLayout;
 private kernels:Record<string,GPUComputePipeline>={};private seedPipeline!:GPUComputePipeline;
 private readonly groups=new Map<GPUBuffer,Map<GPUBuffer,GPUBindGroup>>();private seedGroup!:GPUBindGroup;private controlGroup!:GPUBindGroup;private controlPipeline!:GPUComputePipeline;
 private status:InkDiffusionStatus;private closed=false;
 private readingIdentity?:{epoch:number;configurationRevision:number};
 private reading?:Promise<{values:Uint32Array<ArrayBuffer>;epoch:number;configurationRevision:number;revision:number}>;
 private solidData=new Float32Array(256);private params=new ArrayBuffer(256);
 constructor(readonly device:GPUDevice,readonly options:InkDiffusionGpuOptions,created:GPUBuffer[]=[]){
  if(!Number.isSafeInteger(options.epoch)||options.epoch<0||options.epoch>0xffffffff
   ||!Number.isSafeInteger(options.configurationRevision)||options.configurationRevision<0||options.configurationRevision>0xffffffff)
   throw new InkDiffusionError('invalid','Invalid diffusion identity');
  if(!options.source||options.source.pv.size<options.capacity*16||options.source.alive.size<options.capacity*4
   ||options.source.material.size<options.capacity*16)throw new InkDiffusionError('invalid','Source buffers are smaller than capacity');
  this.options={...options,source:{...options.source}};
  this.layout=inkDiffusionLayout2D(options.capacity);this.residentBytes=this.layout.residentBytes;
  const beta=diffusionCoefficient(options.D);if(options.D===0)throw new InkDiffusionError('invalid','D=0 does not allocate diffusion');
  if(device.limits.maxStorageBuffersPerShaderStage<8||Math.ceil(this.layout.buckets/64)>device.limits.maxComputeWorkgroupsPerDimension
   ||Object.values(this.layout.sizes).some(n=>n>device.limits.maxBufferSize||n>device.limits.maxStorageBufferBindingSize))
   throw new InkDiffusionError('budget','Diffusion device limit');
  this.buffers=created;const make=(size:number,usage=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST)=>{
   const buffer=device.createBuffer({size,usage});created.push(buffer);return buffer;};
  const s=this.layout.sizes;this.index=make(s.index);this.cA=make(s.cA);this.cB=make(s.cB);this.rate=make(s.rate);this.maxima=make(s.max);
  this.indirect=make(s.indirect,GPUBufferUsage.STORAGE|GPUBufferUsage.INDIRECT|GPUBufferUsage.COPY_DST);
  this.uniforms=make(s.uniform,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST);this.solids=make(s.solids);this.diagnostics=make(64);
  this.staging=make(64,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ);
  device.queue.writeBuffer(this.diagnostics,0,new Uint32Array(16));
  this.status={...offInkDiffusionStatus(options.epoch,options.configurationRevision),requestedD:options.D,effectiveCoefficient:beta,state:'ready',residentBytes:this.residentBytes};
 }
 static async create(device:GPUDevice,options:InkDiffusionGpuOptions,signal?:AbortSignal):Promise<InkDiffusionGpu2D>{
  const made:GPUBuffer[]=[];let owner:InkDiffusionGpu2D|undefined;let internalOpen=true;device.pushErrorScope('internal');
  try{
   owner=await checkedRenderTargetAllocation3D(device,()=>new InkDiffusionGpu2D(device,options,made),()=>{for(const b of made.splice(0))b.destroy();},signal);
   await owner.initialize(signal);const internal=await device.popErrorScope();internalOpen=false;if(internal)throw new InkDiffusionError('device',internal.message);
   signal?.throwIfAborted();return owner;
  }catch(error){owner?.destroy();for(const b of made.splice(0))b.destroy();
   if(internalOpen)await device.popErrorScope().catch(()=>null);throw error;}
 }
 private async initialize(signal?:AbortSignal):Promise<void>{
  this.device.pushErrorScope('out-of-memory');this.device.pushErrorScope('validation');
  let failure:unknown;
  try{
   this.groupLayout=this.device.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform'}},
    ...[1,2,3,4,5,6,7,8].map(binding=>({binding,visibility:GPUShaderStage.COMPUTE,
     buffer:{type:binding===1||binding===2||binding===6?'read-only-storage' as const:'storage' as const}}))]});
   const module=this.device.createShaderModule({code:INK_DIFFUSION_WGSL});
   const messages=await module.getCompilationInfo();if(messages.messages.some(m=>m.type==='error'))throw new InkDiffusionError('allocation',messages.messages.map(m=>m.message).join('\n'));
   for(const name of ['clear','idIndex','ids','build','rates','maximum','update','validate','commit']){
    this.kernels[name]=await this.device.createComputePipelineAsync({layout:this.device.createPipelineLayout({bindGroupLayouts:[this.groupLayout]}),compute:{module,entryPoint:name}});
   }
   this.seedLayout=this.device.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform'}},
    ...[1,2,3].map(binding=>({binding,visibility:GPUShaderStage.COMPUTE,buffer:{type:binding===1?'read-only-storage' as const:'storage' as const}}))]});
   const seed=this.device.createShaderModule({code:INK_DIFFUSION_SOLIDS_WGSL});
   this.seedPipeline=await this.device.createComputePipelineAsync({layout:this.device.createPipelineLayout({bindGroupLayouts:[this.seedLayout]}),compute:{module:seed,entryPoint:'main'}});
   const controlLayout=this.device.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform'}},
    ...[1,2,3].map(binding=>({binding,visibility:GPUShaderStage.COMPUTE,buffer:{type:binding===1?'read-only-storage' as const:'storage' as const}}))]});
   const control=this.device.createShaderModule({code:INK_DIFFUSION_CONTROL_WGSL});
   this.controlPipeline=await this.device.createComputePipelineAsync({layout:this.device.createPipelineLayout({bindGroupLayouts:[controlLayout]}),compute:{module:control,entryPoint:'main'}});
   this.controlGroup=this.device.createBindGroup({layout:controlLayout,entries:[this.uniforms,this.maxima,this.indirect,this.diagnostics].map((buffer,binding)=>({binding,resource:{buffer}}))});
   const source=this.options.source;
   for(const [input,output] of [[this.cB,this.cA],[this.cA,this.cB],[this.cA,this.rate],[this.rate,this.maxima]]){
    let outputs=this.groups.get(input);if(!outputs){outputs=new Map();this.groups.set(input,outputs);}
    outputs.set(output,this.makeGroup(source,input,output));
   }
   this.seedGroup=this.device.createBindGroup({layout:this.seedLayout,entries:[{binding:0,resource:{buffer:this.uniforms}},
    {binding:1,resource:{buffer:source.obstacles??source.pv}},{binding:2,resource:{buffer:this.solids}},{binding:3,resource:{buffer:this.diagnostics}}]});
  }catch(error){failure=error;}
  const scoped=await Promise.allSettled([this.device.popErrorScope(),this.device.popErrorScope()]);
  signal?.throwIfAborted();
  for(const result of scoped){if(result.status==='rejected')throw result.reason;if(result.value)throw new InkDiffusionError('allocation',result.value.message);}
  if(failure)throw failure;
 }
 get state():Readonly<InkDiffusionStatus>{return {...this.status};}
 get faulted():boolean{return this.status.state==='faulted';}
 reset(epoch:number):void{
  this.options.epoch=epoch;this.device.queue.writeBuffer(this.diagnostics,0,new Uint32Array(16));
  this.status={...this.status,epoch,state:'ready',reason:undefined,submittedRevision:0,validatedRevision:0,kCap:0,kActual:undefined,maxRate:undefined};
 }
 private makeGroup(source:InkDiffusionGpuSource,input:GPUBuffer,output:GPUBuffer):GPUBindGroup{
  return this.device.createBindGroup({layout:this.groupLayout,entries:[{binding:0,resource:{buffer:this.uniforms}},
   ...[source.pv,source.alive,source.material,this.index,this.solids,input,output,this.diagnostics].map((buffer,i)=>({binding:i+1,resource:{buffer}}))]});
 }
 encode(encoder:GPUCommandEncoder,source:InkDiffusionGpuSource,dt:number,solids:readonly InkDiffusionSolid2D[],revision:number):void{
  if(this.closed||this.faulted)throw new InkDiffusionError('invariant','Diffusion owner is terminal');
  const a=preflightInkDiffusion(this.options.D,dt,this.options.capacity,this.options.configurationRevision);
  if(!a.ok)throw new InkDiffusionError(a.reason==='budget'?'budget':'invalid','Diffusion encode not admitted');
  if(dt===0)return;
  const bound=this.options.source;
  if(source.pv!==bound.pv||source.alive!==bound.alive||source.material!==bound.material||source.obstacles!==bound.obstacles)
   throw new InkDiffusionError('stale','Authoritative source buffers changed');
  const rocks=source.obstacleCount??0;
  if(!Number.isSafeInteger(rocks)||rocks<0||rocks+solids.length>32||(rocks>0&&(!source.obstacles||source.obstacles.size<rocks*16)))throw new InkDiffusionError('unsupported','Too many solids');
  packDiffusionSolids(solids,this.solidData);this.device.queue.writeBuffer(this.solids,0,this.solidData);
  const u=new Uint32Array(this.params),f=new Float32Array(this.params);u.fill(0);
  u.set([this.options.capacity,this.layout.buckets,solids.length,rocks,this.options.epoch,this.options.configurationRevision,revision,a.kCap]);
  f.set([a.dt,this.status.effectiveCoefficient,26,0],8);this.device.queue.writeBuffer(this.uniforms,0,this.params);
  const pass=(name:string,input:GPUBuffer,output:GPUBuffer,count:number,indirectOffset?:number)=>{
   const p=encoder.beginComputePass({label:'ink-diffusion.'+name});p.setPipeline(this.kernels[name]);const group=this.groups.get(input)?.get(output);if(!group)throw new InkDiffusionError('invariant','Unprepared diffusion binding');p.setBindGroup(0,group);
   if(indirectOffset!==undefined)p.dispatchWorkgroupsIndirect(this.indirect,indirectOffset);else p.dispatchWorkgroups(count);p.end();
  };
  pass('clear',this.cB,this.cA,Math.ceil(this.layout.buckets/64));
  pass('idIndex',this.cB,this.cA,this.layout.groups);pass('ids',this.cB,this.cA,this.layout.groups);
  pass('clear',this.cB,this.cA,Math.ceil(this.layout.buckets/64));
  if(rocks){const seed=encoder.beginComputePass({label:'ink-diffusion.solids'});seed.setPipeline(this.seedPipeline);
   seed.setBindGroup(0,this.seedGroup);seed.dispatchWorkgroups(1);seed.end();}
  pass('build',this.cB,this.cA,this.layout.groups);pass('rates',this.cA,this.rate,this.layout.groups);
  pass('maximum',this.rate,this.maxima,this.layout.groups);
  const ctl=encoder.beginComputePass({label:'ink-diffusion.control'});ctl.setPipeline(this.controlPipeline);ctl.setBindGroup(0,this.controlGroup);ctl.dispatchWorkgroups(1);ctl.end();
  for(let k=0;k<a.kCap;k++)pass('update',k%2===0?this.cA:this.cB,k%2===0?this.cB:this.cA,0,k*12);
  pass('validate',this.cA,this.cB,this.layout.groups);pass('commit',this.cA,this.cB,this.layout.groups);
  this.status={...this.status,state:'submitted',effectiveDt:a.dt,kCap:a.kCap,submittedRevision:revision};
 }
 async readDiagnostics():Promise<Uint32Array<ArrayBuffer>>{
  if(this.closed)throw new InkDiffusionError('aborted','Diffusion closed');
  if(this.status.submittedRevision===0)return new Uint32Array(16);
  if(!this.reading){const epoch=this.options.epoch,configurationRevision=this.options.configurationRevision,revision=this.status.submittedRevision;
   this.readingIdentity={epoch,configurationRevision};
   this.reading=(async()=>{const encoder=this.device.createCommandEncoder();encoder.copyBufferToBuffer(this.diagnostics,0,this.staging,0,64);
    this.device.queue.submit([encoder.finish()]);let mapped=false;
    try{await this.staging.mapAsync(GPUMapMode.READ);mapped=true;return {values:new Uint32Array(this.staging.getMappedRange()).slice(),epoch,configurationRevision,revision};}
    finally{if(mapped)this.staging.unmap();}
   })();}
  const reading=this.reading,identity=this.readingIdentity!;let result:Awaited<typeof reading>;
  try{result=await reading;}catch(error){if(!this.closed&&this.options.epoch===identity.epoch&&this.options.configurationRevision===identity.configurationRevision){this.status={...this.status,state:'faulted',reason:'device'};}throw error;}
  finally{if(this.reading===reading){this.reading=undefined;this.readingIdentity=undefined;}}
  if(!this.closed&&result.epoch===this.options.epoch&&result.configurationRevision===this.options.configurationRevision){
   const v=result.values;
   if(v[0]!==0)this.status={...this.status,state:'faulted',reason:(v[0]&33)!==0?'source-invalid':'invariant'};
   else if(!this.faulted&&result.revision===this.status.submittedRevision&&v[1]===result.epoch&&v[2]===result.revision&&v[3]===result.configurationRevision){
    this.status={...this.status,state:'validated',validatedRevision:result.revision,kActual:v[5],maxRate:new Float32Array(v.buffer)[6]};
   }
  }
  return result.values;
 }
 async validateSubmission():Promise<void>{
  const epoch=this.options.epoch,configuration=this.options.configurationRevision,revision=this.status.submittedRevision;
  if(this.faulted)throw new InkDiffusionError(this.status.reason??'invariant','Terminal diffusion fault');
  if(revision!==0&&this.status.validatedRevision===revision&&this.status.state==='validated')return;
  await this.readDiagnostics();if(this.closed||epoch!==this.options.epoch)throw new InkDiffusionError('aborted','Diffusion identity closed');
  if(this.faulted)throw new InkDiffusionError(this.status.reason??'invariant','Terminal diffusion fault');
  if(configuration!==this.options.configurationRevision||revision!==this.status.submittedRevision
   ||(revision!==0&&this.status.validatedRevision!==revision))throw new InkDiffusionError('stale','Diffusion submission is not validated');
 }
 destroy():void{this.closed=true;for(const b of this.buffers.splice(0))b.destroy();}
}
