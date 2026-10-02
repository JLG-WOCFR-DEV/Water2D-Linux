import type { InkProfile } from './fluidMaterial';
import { checkedRenderTargetAllocation3D, checkRenderTargetBudget3D } from './renderTargetAllocation3d';
import { INK_OPTICS_WGSL, INK_QUERY_WGSL } from './inkOptics2d';

export const INK_NODE_SPACING = 5.5;
export const INK_RADIUS = 26;
export const INK_RESIDENT_LIMIT = 16 * 1024 * 1024;
export const INK_TRANSITION_LIMIT = 32 * 1024 * 1024;
export const INK_SOLID_LIMIT = 32;
export type InkSolid2D = { kind:'circle'; x:number; y:number; radius:number }
  | { kind:'aabb'; minX:number; minY:number; maxX:number; maxY:number };
export type InkSourceIdentity2D = {capacity:number;epoch:number;revision:number;profile:InkProfile;width:number;height:number;residentBytes:number};
export type InkCpuSource2D = InkSourceIdentity2D & {kind:'cpu'; visit:(visit:(index:number,x:number,y:number,c:number)=>void)=>void};
export type InkGpuSource2D = InkSourceIdentity2D & {kind:'gpu';pv:GPUBuffer;alive:GPUBuffer;material:GPUBuffer};
export type InkSource2D = InkCpuSource2D | InkGpuSource2D;
export interface InkRenderSourceOwner2D {readonly materialBusy?:boolean;withInkRenderSource<T>(operation:(source:InkSource2D)=>T):T;}
export type InkAppearanceReason = 'unsupported-lighting'|'unsupported-geometry'|'support'|'unresolved'|'budget'|'allocation'|'stale'|'aborted';
export type InkAppearanceState = {requested:boolean;effective:boolean;pending:boolean;reason?:InkAppearanceReason;epoch:number;revision:number;
 fieldRevision:number;physicalRevision:number;geometryRevision:number;ownerGeneration:number;slabDepthUnits:number;
 nodeSpacingUnits:number;residentBytes:number;transitionBytes:number};
export type InkAppearanceOptions = {slabDepthUnits?:number;sourceCellBudget?:number;sourceCutBudget?:number;renderWidth?:number};
export type InkFieldOptions2D = InkAppearanceOptions & {width:number;height:number;capacity:number;profile:InkProfile;cpu:boolean;
 materialResidentBytes:number;previousBytes?:number};

const COMPUTE_COMMON = INK_OPTICS_WGSL
 .replace('var<storage,read> inkNodes','var<storage,read_write> inkNodes')
 .replace('var<storage,read> inkSourceCache','var<storage,read_write> inkSourceCache');
export const INK_RECONSTRUCTION_WGSL = /* wgsl */ `
${COMPUTE_COMMON}
@group(0) @binding(0) var<storage,read> positions:array<vec4f>;
@group(0) @binding(1) var<storage,read> alive:array<u32>;
@group(0) @binding(2) var<storage,read> materials:array<vec4u>;
@group(0) @binding(3) var<storage,read_write> heads:array<atomic<u32>>;
@group(0) @binding(4) var<storage,read_write> diagnostics:array<atomic<u32>>;
const SENTINEL:u32=0xffffffffu;
fn inkLive(i:u32)->bool {if(IC.options.z==1u){return positions[i].w>0.5;}return alive[i]!=0u;}
fn inkConcentration(i:u32)->f32 {if(IC.options.z==1u){return positions[i].z;}return bitcast<f32>(materials[i].z);}
@compute @workgroup_size(64) fn clear(@builtin(global_invocation_id) id:vec3u){
 if(id.x<IC.dims.z*IC.dims.w){atomicStore(&heads[id.x],SENTINEL);}
 if(id.x<16u){atomicStore(&diagnostics[id.x],0u);}
}
@compute @workgroup_size(64) fn index(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;if(i>=IC.options.x||!inkLive(i)){return;}
 atomicAdd(&diagnostics[0],1u);let p=positions[i].xy;
 if(inkConcentration(i)>0.0){atomicAdd(&diagnostics[5],1u);}
 if(!inkInside(p)||any(p!=p)||inkConcentration(i)!=inkConcentration(i)||inkConcentration(i)<0.0||inkConcentration(i)>1.0){atomicAdd(&diagnostics[1],1u);return;}
 let cell=min(vec2u(floor((p-IC.domain.xy)/IC.domain.w)),IC.dims.zw-vec2u(1u));
 atomicStore(&heads[IC.dims.z*IC.dims.w+i],atomicExchange(&heads[cell.y*IC.dims.z+cell.x],i));
}
@compute @workgroup_size(64) fn field(@builtin(global_invocation_id) id:vec3u){
 let at=id.x;if(at>=IC.dims.x*IC.dims.y){return;}
 let node=vec2u(at%IC.dims.x,at/IC.dims.x);let p=IC.domain.xy+vec2f(node)*IC.domain.z;
 var ab=vec2f(0.0);
 if(!inkSolid(p)){
 let center=vec2i(floor((p-IC.domain.xy)/IC.domain.w));
 for(var y=-1;y<=1;y++){for(var x=-1;x<=1;x++){
 let cell=center+vec2i(x,y);if(any(cell<vec2i(0))||any(cell>=vec2i(IC.dims.zw))){continue;}
 var i=atomicLoad(&heads[u32(cell.y)*IC.dims.z+u32(cell.x)]);var visits=0u;
 loop {if(i==SENTINEL){break;}
  if(i>=IC.options.x||visits>=IC.options.x){atomicAdd(&diagnostics[2],1u);break;}
  visits++;atomicAdd(&diagnostics[3],1u);
  let q=positions[i].xy;let r2=dot(p-q,p-q)/(IC.domain.w*IC.domain.w);
  if(r2<1.0&&inkFirstOpaque(p,q)>1.0){let w=(1.0-r2)*(1.0-r2)*(1.0-r2);ab+=vec2f(w*inkConcentration(i),w);}
  i=atomicLoad(&heads[IC.dims.z*IC.dims.w+i]);
 }
 }}
 }
 inkNodes[at]=ab;
}
@compute @workgroup_size(64) fn source(@builtin(global_invocation_id) id:vec3u){
 let column=id.x;if(column>=u32(IC.screen.y)){return;}
 let x=((f32(column)+0.5)/IC.screen.y*IC.screen.x-IC.view.x-IC.view.z)/IC.view.y+IC.view.x;
 var integral=vec2f(0.0);var visible=1.0;var status=select(-1.0,0.0,atomicLoad(&diagnostics[5])>0u);
 if(atomicLoad(&diagnostics[1])>0u||atomicLoad(&diagnostics[2])>0u){status=4.0;}
 for(var row=0u;row<IC.dims.y;row++){
  if(row>IC.options.w){status=2.0;}
  if(status>0.0){atomicAdd(&diagnostics[6u+min(u32(status),4u)],1u);}
  inkSourceCache[column*IC.dims.y+row]=vec4f(integral,visible,status);
  if(row>=IC.dims.y-1u||row>=IC.options.w||status>0.0){continue;}
  let a=vec2f(x,IC.domain.y+f32(row)*IC.domain.z);let b=a+vec2f(0.0,IC.domain.z);
  if(!inkInside(a)||!inkInside(b)){status=1.0;continue;}
  if(visible>0.5){let segment=inkSegment(a,b);integral+=segment.xy;if(segment.z>0.0){status=segment.z;}
   if(inkFirstOpaque(a,b)<=1.0){visible=0.0;}}
  let diff=abs(exp(-IC.optics.xyz*integral.x)-exp(-IC.optics.xyz*integral.y));
  if(max(max(diff.x,diff.y),diff.z)>0.001){atomicAdd(&diagnostics[4],1u);}
 }
}
`;

export function inkFieldLayout2D(width:number,height:number,renderWidth:number,capacity:number,cpu:boolean){
 if(![width,height,renderWidth,capacity].every(v=>Number.isFinite(v)&&v>0)
  ||!Number.isSafeInteger(renderWidth)||!Number.isSafeInteger(capacity))throw new Error('Ink field invalid domain');
 const nx=Math.ceil((width+2*INK_RADIUS)/INK_NODE_SPACING)+1;
 const ny=Math.ceil((height+2*INK_RADIUS)/INK_NODE_SPACING)+1;
 const cx=Math.ceil((width+2*INK_RADIUS)/INK_RADIUS)+1,cy=Math.ceil((height+2*INK_RADIUS)/INK_RADIUS)+1;
 const count=renderWidth;
 const sizes={field:nx*ny*8,heads:(cx*cy+capacity)*4,next:0,uniform:128,solids:INK_SOLID_LIMIT*32,
  diagnostics:64,diagnosticStaging:64,source:count*ny*16,cpu:cpu?capacity*16:0};
 return {nx,ny,cx,cy,renderWidth:count,sizes,residentBytes:Object.values(sizes).reduce((a,b)=>a+b,0)};
}

let ownerGeneration=0;
export class InkField2D {
 readonly generation=++ownerGeneration;
 readonly layout:ReturnType<typeof inkFieldLayout2D>;
 readonly residentBytes:number;
 readonly transitionBytes:number;
 readonly fieldBuffer:GPUBuffer;
 readonly sourceBuffer:GPUBuffer;
 readonly uniformBuffer:GPUBuffer;
 readonly solidsBuffer:GPUBuffer;
 readonly diagnosticsBuffer:GPUBuffer;
 readonly diagnosticStagingBuffer:GPUBuffer;
 readonly headsBuffer:GPUBuffer;
 readonly nextBuffer:GPUBuffer;
 readonly cpuBuffer?:GPUBuffer;
 private cpuData?:Float32Array<ArrayBuffer>;
 private buffers:GPUBuffer[]=[];
 private kernels!:Record<string,GPUComputePipeline>;
 private queryKernel?:GPUComputePipeline;
 private diagnosticRead?:Promise<Uint32Array<ArrayBuffer>>;
 private diagnosticIdentity?:{epoch:number;fieldRevision:number};
 private computeLayout!:GPUBindGroupLayout;
 private opticsLayout!:GPUBindGroupLayout;
 private computeOptics!:GPUBindGroup;
 readonly options:InkFieldOptions2D;
 private uniforms=new ArrayBuffer(128);
 private solidData=new Float32Array(INK_SOLID_LIMIT*8);
 closed=false;epoch=0;revision=0;fieldRevision=0;physicalRevision=0;geometryRevision=0;
 get diagnosticBusy():boolean{return !!this.diagnosticRead;}
 get diagnosticReadIdentity():Readonly<{epoch:number;fieldRevision:number}>|undefined{
  return this.diagnosticIdentity?{...this.diagnosticIdentity}:undefined;
 }
 async waitForDiagnostics():Promise<void>{await this.diagnosticRead;}
 constructor(readonly device:GPUDevice,options:InkFieldOptions2D,created?:GPUBuffer[]){
  this.options={...options,slabDepthUnits:options.slabDepthUnits??22,sourceCellBudget:options.sourceCellBudget??1024,sourceCutBudget:options.sourceCutBudget??512};
  if(!Number.isFinite(this.options.slabDepthUnits)||this.options.slabDepthUnits!<=0)throw new Error('Ink field invalid slab');
  if(!Number.isSafeInteger(this.options.sourceCellBudget)||this.options.sourceCellBudget!<1||this.options.sourceCellBudget!>2048)throw new Error('Ink field invalid source budget');
  if(!Number.isSafeInteger(this.options.sourceCutBudget)||this.options.sourceCutBudget!<1||this.options.sourceCutBudget!>1024)throw new Error('Ink field invalid source cut budget');
  this.layout=inkFieldLayout2D(options.width,options.height,options.renderWidth??options.width,options.capacity,options.cpu);
  this.residentBytes=this.layout.residentBytes;
  this.transitionBytes=options.materialResidentBytes+(options.previousBytes??0)+this.residentBytes;
  checkRenderTargetBudget3D(options.previousBytes??0,options.materialResidentBytes+this.residentBytes,
   {candidateBytes:INK_RESIDENT_LIMIT,transitionBytes:INK_TRANSITION_LIMIT});
  if(device.limits.maxStorageBuffersPerShaderStage<8)throw new Error('Ink field storage binding limit');
  for(const size of Object.values(this.layout.sizes))if(size>device.limits.maxBufferSize||size>device.limits.maxStorageBufferBindingSize)throw new Error('Ink field device buffer limit');
  if(Math.ceil(Math.max(options.capacity,this.layout.nx*this.layout.ny,this.layout.renderWidth)/64)>device.limits.maxComputeWorkgroupsPerDimension)throw new Error('Ink field dispatch limit');
  const make=(size:number,usage:number)=>{const b=device.createBuffer({size,usage});this.buffers.push(b);created?.push(b);return b;};
  const storage=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC;
  this.fieldBuffer=make(this.layout.sizes.field,storage);this.sourceBuffer=make(this.layout.sizes.source,storage);
  this.headsBuffer=make(this.layout.sizes.heads,storage);this.nextBuffer=this.headsBuffer;
  this.uniformBuffer=make(128,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST);
  this.solidsBuffer=make(this.layout.sizes.solids,storage);this.diagnosticsBuffer=make(64,storage);
  this.diagnosticStagingBuffer=make(64,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ);
  if(options.cpu){this.cpuBuffer=make(this.layout.sizes.cpu,storage);this.cpuData=new Float32Array(options.capacity*4);}
 }
 static async create(device:GPUDevice,options:InkFieldOptions2D,signal?:AbortSignal):Promise<InkField2D>{
  const created:GPUBuffer[]=[];
  const owner=await checkedRenderTargetAllocation3D(device,()=>new InkField2D(device,options,created),()=>{for(const buffer of created)buffer.destroy();},signal);
  try{await checkedRenderTargetAllocation3D(device,()=>owner!.initialize(signal),()=>owner!.destroy(),signal);
   signal?.throwIfAborted();return owner;}catch(error){owner.destroy();throw error;}
 }
 private async initialize(signal?:AbortSignal){
  const d=this.device;
  this.computeLayout=d.createBindGroupLayout({entries:[0,1,2,3,4].map(binding=>({binding,visibility:GPUShaderStage.COMPUTE,
   buffer:{type:binding<3?'read-only-storage' as const:'storage' as const}}))});
  this.opticsLayout=d.createBindGroupLayout({entries:[
   {binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform'}},
   {binding:1,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}},
   {binding:2,visibility:GPUShaderStage.COMPUTE,buffer:{type:'read-only-storage'}},
   {binding:3,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}}]});
  const mod=d.createShaderModule({code:INK_RECONSTRUCTION_WGSL,label:'ink2d.private-field'});
  const info=await mod.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw new Error(info.messages.filter(m=>m.type==='error').map(m=>m.message).join('\n'));
  this.kernels={};for(const name of ['clear','index','field','source']){
   this.kernels[name]=await checkedRenderTargetAllocation3D(d,()=>d.createComputePipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[this.computeLayout,this.opticsLayout]}),compute:{module:mod,entryPoint:name},label:'ink2d.'+name}),()=>{},signal);signal?.throwIfAborted();}
  this.computeOptics=await checkedRenderTargetAllocation3D(d,()=>d.createBindGroup({layout:this.opticsLayout,entries:this.opticsEntries()}),()=>{},signal);
 }
 opticsEntries(fragmentDiagnostics=false):GPUBindGroupEntry[]{
  const buffers=[this.uniformBuffer,this.fieldBuffer,this.solidsBuffer,this.sourceBuffer];
  if(fragmentDiagnostics)buffers.push(this.diagnosticsBuffer);
  return buffers.map((buffer,binding)=>({binding,resource:{buffer}}));
 }
 encode(enc:GPUCommandEncoder,source:InkSource2D,settings:{solids:readonly InkSolid2D[];viewCx:number;viewZoom:number;viewPanX:number;cssWidth:number;diagnosticMode?:number}):void {
  if(this.closed)throw new Error('Ink field aborted');
  if(source.width!==this.options.width||source.height!==this.options.height||source.capacity!==this.options.capacity||settings.solids.length>INK_SOLID_LIMIT)throw new Error('Ink field stale domain');
  if(settings.solids.some(s=>Object.values(s).some(v=>typeof v==='number'&&!Number.isFinite(v))
    ||(s.kind==='circle'?s.radius<=0:s.minX>=s.maxX||s.minY>=s.maxY)))throw new Error('Ink field invalid solid');
  const l=this.layout,u=new Uint32Array(this.uniforms),f=new Float32Array(this.uniforms);
  u.set([l.nx,l.ny,l.cx,l.cy]);f.set([-INK_RADIUS,-INK_RADIUS,INK_NODE_SPACING,INK_RADIUS],4);
  u.set([source.capacity,settings.solids.length,source.kind==='cpu'?1:0,this.options.sourceCellBudget!],8);
  f.set([...source.profile.absorptionPerUnitAtReference,this.options.slabDepthUnits!],12);
  f.set([1e-4,0.05,settings.diagnosticMode??0,0],16);
  f.set([settings.viewCx,Math.max(settings.viewZoom,0.001),settings.viewPanX,0],20);
  f.set([settings.cssWidth,l.renderWidth,this.options.sourceCutBudget!,0],24);
  this.epoch=source.epoch;this.revision=source.revision;this.fieldRevision++;this.physicalRevision++;this.geometryRevision++;
  u.set([this.epoch,this.revision,this.physicalRevision,this.geometryRevision],28);
  const data=this.solidData;data.fill(0);settings.solids.forEach((s,i)=>{
   if(s.kind==='circle')data.set([0,s.x,s.y,s.radius],i*8);
   else data.set([1,s.minX,s.minY,s.maxX,s.maxY],i*8);
  });
  const q=this.device.queue;q.writeBuffer(this.uniformBuffer,0,this.uniforms);q.writeBuffer(this.solidsBuffer,0,data);
  let pv:GPUBuffer,alive:GPUBuffer,material:GPUBuffer;
  if(source.kind==='cpu'){
   const upload=this.cpuData!;upload.fill(0);source.visit((i,x,y,c)=>{upload.set([x,y,c,1],i*4);});q.writeBuffer(this.cpuBuffer!,0,upload);
   pv=this.cpuBuffer!;alive=pv;material=pv;
  }else{pv=source.pv;alive=source.alive;material=source.material;}
  const inputs=this.device.createBindGroup({layout:this.computeLayout,entries:[pv,alive,material,this.headsBuffer,this.diagnosticsBuffer].map((buffer,binding)=>({binding,resource:{buffer}}))});
  for(const [name,count] of [['clear',Math.max(l.cx*l.cy,16)],['index',source.capacity],['field',l.nx*l.ny],['source',l.renderWidth]] as const){
   const pass=enc.beginComputePass({label:'ink2d.'+name});pass.setPipeline(this.kernels[name]);pass.setBindGroup(0,inputs);pass.setBindGroup(1,this.computeOptics);pass.dispatchWorkgroups(Math.ceil(count/64));pass.end();
  }
 }
 /** Separate diagnostic pipeline is compiled only on explicit probe request. */
 async prepareDiagnosticQueries(signal?:AbortSignal):Promise<void>{
  if(this.queryKernel)return;const mod=this.device.createShaderModule({code:INK_QUERY_WGSL,label:'ink2d.queries'});
  this.queryKernel=await this.device.createComputePipelineAsync({layout:'auto',compute:{module:mod,entryPoint:'query'}});signal?.throwIfAborted();
 }
 readDiagnostics():Promise<Uint32Array<ArrayBuffer>> {
  if(this.diagnosticRead)return this.diagnosticRead;
  this.diagnosticIdentity={epoch:this.epoch,fieldRevision:this.fieldRevision};
  const run=async()=>{
   if(this.closed)throw new DOMException('Ink field closed','AbortError');
   const enc=this.device.createCommandEncoder();enc.copyBufferToBuffer(this.diagnosticsBuffer,0,this.diagnosticStagingBuffer,0,64);
   this.device.queue.submit([enc.finish()]);let mapped=false;
   try{await this.diagnosticStagingBuffer.mapAsync(GPUMapMode.READ);mapped=true;
    if(this.closed)throw new DOMException('Ink field closed','AbortError');
    return new Uint32Array(this.diagnosticStagingBuffer.getMappedRange()).slice();
   }finally{if(mapped)this.diagnosticStagingBuffer.unmap();}
  };
  this.diagnosticRead=run().finally(()=>{this.diagnosticRead=undefined;this.diagnosticIdentity=undefined;});return this.diagnosticRead;
 }
 encodeDiagnosticQueries(enc:GPUCommandEncoder,points:GPUBuffer,out:GPUBuffer,count:number):void{
  if(!this.queryKernel||this.closed)throw new Error('Ink diagnostic unavailable');
  const d=this.device,pipe=this.queryKernel;
  const bg=d.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:points,size:count*8}},{binding:1,resource:{buffer:out,size:count*64}}]});
  // The exact-query shader doesn't consume the optional screen cache.
  const optics=d.createBindGroup({layout:pipe.getBindGroupLayout(1),entries:this.opticsEntries().slice(0,3)});
  const p=enc.beginComputePass({label:'ink2d.queries'});p.setPipeline(pipe);p.setBindGroup(0,bg);p.setBindGroup(1,optics);p.dispatchWorkgroups(Math.ceil(count/64));p.end();
 }
 destroy():void{if(this.closed)return;this.closed=true;for(const b of this.buffers)b.destroy();this.buffers=[];}
}
