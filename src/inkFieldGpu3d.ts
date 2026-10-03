import { MaterialError } from './fluidMaterial';
import { checkedMaterialAllocation3D } from './fluidMaterialGpu3d';
import type { GpuExclusive3D, GpuLease3D } from './gpuExclusive3d';
import { sameInkSourceIdentity3D, type InkRenderSource3D, type InkSourceIdentity3D } from './inkRenderSource3d';
import { checkInkFieldBudget3D, inkFieldResourcePlan3D, INK_KERNEL_INVERSE_NORMALIZER_F32_3D,
  type InkFieldBudget3D, type InkFieldPlan3D } from './inkField3d';

/** Flags are additive. A corrupt/out-of-domain source never becomes clear water. */
export const INK_FIELD_FAULT_3D={nonfinite:1,outsideDomain:2,material:4,materialFault:8,index:16,identity:32,census:64,alive:128,deviceLoss:512} as const;
/** Complete CAP index and reconstruction, separate from the physical grid. */
export const INK_FIELD_3D_WGSL=/* wgsl */`
struct Params {shape:vec4u,cells:vec4u,offsets:vec4u,lo:vec4f,hi:vec4f,token:vec4u,pad0:vec4u,pad1:vec4u};
struct Mat {id:u32,material:u32,c:f32,reserved:u32};
@group(0) @binding(0) var<uniform> P:Params;
@group(0) @binding(1) var<storage,read> pv:array<vec4f>;
@group(0) @binding(2) var<storage,read> alive:array<u32>;
@group(0) @binding(3) var<storage,read> mat:array<Mat>;
@group(0) @binding(4) var<storage,read> materialState:array<u32>;
@group(0) @binding(6) var<storage,read_write> data:array<atomic<u32>>;
@group(0) @binding(7) var AB:texture_storage_3d<rg32float,write>;
const END:u32=0xffffffffu;
const SOLID_EPS:f32=0.0001;
fn finite(x:f32)->bool{return (bitcast<u32>(x)&0x7f800000u)!=0x7f800000u;}
fn fail(bits:u32){atomicOr(&data[1],bits);atomicOr(&data[15],bits);}
fn cell(p:vec3f)->vec3u{return vec3u(floor((p-P.lo.xyz)/28.0));}
fn flat(c:vec3u)->u32{return c.x+P.cells.x*(c.y+P.cells.y*c.z);}
fn val(at:u32)->f32{return bitcast<f32>(atomicLoad(&data[at]));}
fn solidPoint(p:vec3f,at:u32)->bool{
 let a=vec3f(val(at+1u),val(at+2u),val(at+3u));let b=vec3f(val(at+4u),val(at+5u),val(at+6u));
 if(atomicLoad(&data[at])==2u){let d=p-a;let r=b.x+SOLID_EPS;return dot(d,d)<=r*r;}
 return all(p>=a-vec3f(SOLID_EPS))&&all(p<=b+vec3f(SOLID_EPS));
}
fn solidSegment(p0:vec3f,q0:vec3f,at:u32)->bool{
 var p=p0;var q=q0;
 if(p.x>q.x||(p.x==q.x&&(p.y>q.y||(p.y==q.y&&p.z>q.z)))){p=q0;q=p0;}
 var a=vec3f(val(at+1u),val(at+2u),val(at+3u));var b=vec3f(val(at+4u),val(at+5u),val(at+6u));
 if(atomicLoad(&data[at])==2u){
   let radius=b.x+SOLID_EPS;
   if(any(max(p,q)<a-vec3f(radius))||any(min(p,q)>a+vec3f(radius))){return false;}
   let d=q-p;let dd=dot(d,d);var t=0.0;if(dd>0.0){t=clamp(dot(a-p,d)/dd,0.0,1.0);}
   let v=p+d*t-a;return dot(v,v)<=radius*radius;
 }
 a-=vec3f(SOLID_EPS);b+=vec3f(SOLID_EPS);
 if(any(max(p,q)<a)||any(min(p,q)>b)){return false;}
 var t0=0.0;var t1=1.0;
 for(var axis=0u;axis<3u;axis++){
   // Only crossed slabs need division; every quotient is in [0,1].
   if(p[axis]<a[axis]){t0=max(t0,(a[axis]-p[axis])/(q[axis]-p[axis]));}
   else if(p[axis]>b[axis]){t0=max(t0,(b[axis]-p[axis])/(q[axis]-p[axis]));}
   if(q[axis]<a[axis]){t1=min(t1,(a[axis]-p[axis])/(q[axis]-p[axis]));}
   else if(q[axis]>b[axis]){t1=min(t1,(b[axis]-p[axis])/(q[axis]-p[axis]));}
 }
 return t0<=t1;
}
fn blocked(p:vec3f,q:vec3f)->bool{
 for(var k=0u;k<P.offsets.w;k++){if(solidSegment(p,q,P.offsets.z+8u*k)){return true;}}
 return false;
}
@compute @workgroup_size(64) fn clear(@builtin(global_invocation_id) g:vec3u){
 let i=g.x;if(i<15u){atomicStore(&data[i],0u);}storageBarrier();workgroupBarrier();if(i==0u){atomicStore(&data[2],P.token.x);atomicStore(&data[3],P.token.z);atomicStore(&data[4],P.token.y);}
 if(i<P.cells.w){atomicStore(&data[P.offsets.x+i],END);}if(i<P.shape.x){atomicStore(&data[P.offsets.y+i],END);}
}
@compute @workgroup_size(64) fn index(@builtin(global_invocation_id) g:vec3u){
 let i=g.x;if(i>=P.shape.x||alive[i]==0u){return;}
 atomicAdd(&data[0],1u);if(alive[i]!=1u){fail(128u);return;}
 let p=pv[i];if(!finite(p.x)||!finite(p.y)||!finite(p.z)||!finite(p.w)){fail(1u);return;}
 if(any(p.xyz-vec3f(28.0)<P.lo.xyz)||any(p.xyz+vec3f(28.0)>P.hi.xyz)){fail(2u);return;}
 let m=mat[i];if(m.id==0u||m.material!=0u||m.reserved!=0u||!finite(m.c)||m.c<0.0||m.c>1.0){fail(4u);return;}
 let c=cell(p.xyz);if(any(c>=P.cells.xyz)){fail(16u);return;}
 let old=atomicExchange(&data[P.offsets.x+flat(c)],i);atomicStore(&data[P.offsets.y+i],old);atomicAdd(&data[6],1u);
}
@compute @workgroup_size(1) fn certify(){
 atomicStore(&data[5],materialState[0]);
 if(materialState[1]!=0u){fail(8u);}
 if(materialState[2]!=P.token.x||materialState[3]!=P.token.y){fail(32u);}
 if(atomicLoad(&data[0])!=materialState[0]||atomicLoad(&data[6])!=atomicLoad(&data[0])){fail(64u);}
 atomicOr(&data[1],atomicLoad(&data[15]));
}
@compute @workgroup_size(64) fn reconstruct(@builtin(global_invocation_id) g:vec3u){
 let i=g.x;let total=P.shape.y*P.shape.z*P.shape.w;if(i>=total){return;}
 let ix=i%P.shape.y;let iy=(i/P.shape.y)%P.shape.z;let iz=i/(P.shape.y*P.shape.z);let xyz=vec3u(ix,iy,iz);
 let x=P.lo.xyz+vec3f(xyz)*8.0;var sum=vec2f(0.0);
 // Online pairwise reduction: 17*vec2f=136 B private scratch/invocation.
 var bins:array<vec2f,17>;var contributions=0u;
 if(atomicLoad(&data[1])==0u&&atomicLoad(&data[15])==0u){
   var inside=false;for(var s=0u;s<P.offsets.w;s++){inside=inside||solidPoint(x,P.offsets.z+s*8u);}
   if(!inside){
     let c=vec3i(cell(x));
     for(var z=max(c.z-1,0);z<=min(c.z+1,i32(P.cells.z)-1);z++){
       for(var y=max(c.y-1,0);y<=min(c.y+1,i32(P.cells.y)-1);y++){
         for(var xx=max(c.x-1,0);xx<=min(c.x+1,i32(P.cells.x)-1);xx++){
           var j=atomicLoad(&data[P.offsets.x+flat(vec3u(u32(xx),u32(y),u32(z)))]);var visits=0u;
           loop{if(j==END){break;}if(j>=P.shape.x||visits>=P.shape.x){fail(16u);break;}
             visits++;atomicAdd(&data[8],1u);let p=pv[j].xyz;let d=x-p;
             if(all(abs(d)<vec3f(28.0))){let r2=dot(d,d);if(r2<784.0&&!blocked(x,p)){
               let q=1.0-r2/784.0;let w=q*q*q*P.lo.w;var value=vec2f(w*mat[j].c,w);
               var bits=contributions;var level=0u;
               loop{if((bits&1u)==0u){bins[level]=value;break;}
                 value=bins[level]+value;bins[level]=vec2f(0.0);bits>>=1u;level++;
                 if(level>=17u){fail(16u);break;}
               }
               contributions++;
             }}
             j=atomicLoad(&data[P.offsets.y+j]);
           }
         }
       }
     }
   }
 }
 for(var level=0u;level<17u;level++){sum+=bins[level];}
 textureStore(AB,vec3i(xyz),vec4f(sum,0.0,0.0));atomicAdd(&data[7],1u);
}
@compute @workgroup_size(1) fn finalize(){
 if(atomicLoad(&data[7])!=P.shape.y*P.shape.z*P.shape.w){fail(16u);}
 atomicOr(&data[1],atomicLoad(&data[15]));
}
`;
type Entry='clear'|'index'|'certify'|'reconstruct'|'finalize';
export interface InkFieldDiagnostics3D {readonly status:'complete'|'partial'|'unsupported'|'faulted';readonly visibilityCertified:boolean;readonly faultFlags:number;readonly identity:InkSourceIdentity3D;readonly fieldRevision:number;readonly words:Uint32Array;}
export class InkFieldGpu3D {
  private field!:GPUTexture;
  private data!:GPUBuffer;
  private params!:GPUBuffer;
  private diagnosticStage!:GPUBuffer;
  private pipelines={} as Record<Entry,GPUComputePipeline>;
  private closed=false;
  private revision=0;
  private sourceIdentity?:InkSourceIdentity3D;
  private sourceGeneration=0;
  private reading=false;
  private fieldReading=false;
  private fieldBorrow=false;
  private faultBits=0;
  private fieldStagingBytes=0;
  private readonly lifetime=new AbortController();
  private constructor(readonly device:GPUDevice,readonly gate:GpuExclusive3D,readonly plan:InkFieldPlan3D){}
  get residentBytes(){return this.closed?0:this.plan.residentBytes;}
  get simultaneousBytes(){return this.residentBytes+this.fieldStagingBytes;}
  get diagnosticBusy(){return this.reading||this.fieldReading;}
  get faulted(){return this.faultBits!==0;}
  get fieldRevision(){return this.revision;}
  get identity(){return this.sourceIdentity?Object.freeze({...this.sourceIdentity}):undefined;}
  /** Reset request invalidates delivery before waiting for the shared gate. */
  invalidateSource():void{
    if(this.fieldBorrow)throw new MaterialError('busy');
    this.sourceGeneration++;this.sourceIdentity=undefined;
  }
  static async create(device:GPUDevice,gate:GpuExclusive3D,lease:GpuLease3D,plan:InkFieldPlan3D,
    budget:()=>InkFieldBudget3D,signal?:AbortSignal):Promise<InkFieldGpu3D>{
    gate.check(lease);
    const validated=inkFieldResourcePlan3D(plan.capacity,plan.domain,plan.solids,device.limits.minUniformBufferOffsetAlignment);
    for(const key of ['nx','ny','nz','nodes','cx','cy','cz','cells','uniformBytes','headsOffset','linksOffset','solidsOffset','packageBytes','residentBytes'] as const){if(plan[key]!==validated[key])throw new MaterialError('invalid');}
    plan=validated;checkInkFieldBudget3D(plan,budget());const solids=plan.solids;
    const l=device.limits;
    if(Math.max(plan.nx,plan.ny,plan.nz)>l.maxTextureDimension3D||plan.packageBytes>l.maxStorageBufferBindingSize
      ||plan.packageBytes>l.maxBufferSize||plan.uniformBytes>l.maxBufferSize||plan.capacity*16>l.maxStorageBufferBindingSize
      ||l.maxStorageBuffersPerShaderStage<4||l.maxStorageTexturesPerShaderStage<1
      ||Math.ceil(Math.max(plan.nodes,plan.cells,plan.capacity)/64)>l.maxComputeWorkgroupsPerDimension)throw new MaterialError('budget');
    const owner=new InkFieldGpu3D(device,gate,plan);
    void device.lost.then(()=>{owner.faultBits|=INK_FIELD_FAULT_3D.deviceLoss;owner.destroy();});
    try{
      await checkedMaterialAllocation3D(device,()=>{
        owner.field=device.createTexture({label:'ink3d.AB',size:[plan.nx,plan.ny,plan.nz],dimension:'3d',format:'rg32float',usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_SRC});
        owner.data=device.createBuffer({label:'ink3d.index-census-solids-diagnostic',size:plan.packageBytes,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC});
        owner.params=device.createBuffer({label:'ink3d.params',size:plan.uniformBytes,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
        owner.diagnosticStage=device.createBuffer({label:'ink3d.diagnostic-stage',size:64,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
        const module=device.createShaderModule({label:'ink3d.field',code:INK_FIELD_3D_WGSL});
        for(const entry of ['clear','index','certify','reconstruct','finalize'] as Entry[]){owner.pipelines[entry]=device.createComputePipeline({label:'ink3d.'+entry,layout:'auto',compute:{module,entryPoint:entry}});}
        if(solids.length){const words=new Uint32Array(solids.length*8),floats=new Float32Array(words.buffer);
          for(let i=0;i<solids.length;i++){const s=solids[i],at=i*8;words[at]=s.kind==='sphere'?2:1;
            floats.set(s.kind==='sphere'?s.center:s.min,at+1);floats.set(s.kind==='sphere'?[s.radius,0,0]:s.max,at+4);}
          device.queue.writeBuffer(owner.data,plan.solidsOffset*4,words);
        }
        return owner;
      },()=>owner.destroy(),signal);
      gate.check(lease);checkInkFieldBudget3D(plan,budget());signal?.throwIfAborted();if(owner.closed)throw new MaterialError('aborted');return owner;
    }catch(error){owner.destroy();throw error;}
  }
  /** Synchronous under the source lease. Caller submits this encoder before returning the borrow. */
  encode(encoder:GPUCommandEncoder,source:Readonly<InkRenderSource3D>):void{
    this.gate.check(source.lease);if(this.reading||this.fieldReading||this.fieldBorrow)throw new MaterialError('busy');if(this.closed)throw new MaterialError('aborted');
    if(this.faulted)throw new MaterialError('faulted');if(source.identity.capacity!==this.plan.capacity)throw new MaterialError('stale');
    if(this.revision>=0xffffffff)throw new MaterialError('budget');
    const cap=this.plan.capacity;
    if(source.pv.size<cap*16||source.alive.size<cap*4||source.material.size<cap*16||source.materialStateGPU.size<64)throw new MaterialError('invalid');
    const p=this.plan,raw=new ArrayBuffer(128),u=new Uint32Array(raw),f=new Float32Array(raw);
    u.set([cap,p.nx,p.ny,p.nz,p.cx,p.cy,p.cz,p.cells,p.headsOffset,p.linksOffset,p.solidsOffset,p.solidCount]);
    f.set([...p.domain.min,INK_KERNEL_INVERSE_NORMALIZER_F32_3D,...p.domain.max,1e-4],12);
    u.set([source.identity.materialEpoch,source.identity.submittedMaterialRevision,this.revision+1,0],20);
    const buffers:Record<number,GPUBuffer>={0:this.params,1:source.pv,2:source.alive,3:source.material,4:source.materialStateGPU,6:this.data};
    const bindings:Record<Entry,number[]>={clear:[0,6],index:[0,1,2,3,6],certify:[0,4,6],reconstruct:[0,1,3,6,7],finalize:[0,6]};
    // Prepare every group before changing the uniform or recording a pass.
    const groups={} as Record<Entry,GPUBindGroup>;
    for(const entry of ['clear','index','certify','reconstruct','finalize'] as Entry[]){groups[entry]=this.device.createBindGroup({layout:this.pipelines[entry].getBindGroupLayout(0),entries:bindings[entry].map(binding=>({binding,resource:binding===7?this.field.createView():{buffer:buffers[binding],...(binding===0?{size:128}:{})}}))});}
    this.device.queue.writeBuffer(this.params,0,raw);
    for(const entry of ['clear','index','certify','reconstruct','finalize'] as Entry[]){const pass=encoder.beginComputePass({label:'ink3d.'+entry});pass.setPipeline(this.pipelines[entry]);pass.setBindGroup(0,groups[entry]);
      const count=entry==='clear'?Math.max(15,p.cells,cap):entry==='index'?cap:entry==='reconstruct'?p.nodes:1;
      pass.dispatchWorkgroups(entry==='certify'||entry==='finalize'?1:Math.ceil(count/64));pass.end();}
    this.revision++;this.sourceIdentity=Object.freeze({...source.identity});
  }
  withField<T>(lease:GpuLease3D,use:(field:Readonly<{texture:GPUTexture;package:GPUBuffer;identity:InkSourceIdentity3D;fieldRevision:number}>)=>T):T{
    this.gate.check(lease);if(this.reading||this.fieldReading||this.fieldBorrow)throw new MaterialError('busy');
    if(this.closed)throw new MaterialError('aborted');if(this.faulted)throw new MaterialError('faulted');if(!this.sourceIdentity)throw new MaterialError('busy');
    const revision=this.revision,generation=this.sourceGeneration;this.fieldBorrow=true;
    try{const result=use({texture:this.field,package:this.data,identity:Object.freeze({...this.sourceIdentity}),fieldRevision:revision});
      this.gate.check(lease);if(this.closed)throw new MaterialError('aborted');if(revision!==this.revision||generation!==this.sourceGeneration)throw new MaterialError('stale');
      if(result&&typeof (result as {then?:unknown}).then==='function')throw new MaterialError('invalid');return result;
    }finally{this.fieldBorrow=false;}
  }
  async readDiagnostics(lease:GpuLease3D,signal?:AbortSignal):Promise<InkFieldDiagnostics3D>{
    if(this.fieldReading||this.fieldBorrow)throw new MaterialError('busy');
    return this.readDiagnosticsOwned(lease,signal);
  }
  private async readDiagnosticsOwned(lease:GpuLease3D,signal?:AbortSignal):Promise<InkFieldDiagnostics3D>{
    this.gate.check(lease);if(this.closed||signal?.aborted)throw new MaterialError('aborted');if(this.reading)throw new MaterialError('busy');
    const identity=this.sourceIdentity,revision=this.revision,generation=this.sourceGeneration;if(!identity)throw new MaterialError('busy');this.reading=true;
    try{const e=this.device.createCommandEncoder();e.copyBufferToBuffer(this.data,0,this.diagnosticStage,0,64);this.device.queue.submit([e.finish()]);
      await this.diagnosticStage.mapAsync(GPUMapMode.READ);this.gate.check(lease);if(this.closed||signal?.aborted)throw new MaterialError('aborted');if(generation!==this.sourceGeneration)throw new MaterialError('stale');
      const words=new Uint32Array(this.diagnosticStage.getMappedRange().slice(0));
      if(words[2]!==identity.materialEpoch)throw new MaterialError('stale');
      if(words[1]&&this.sourceIdentity?.materialEpoch===identity.materialEpoch)this.faultBits|=words[1];
      if(!this.sourceIdentity||!sameInkSourceIdentity3D(identity,this.sourceIdentity)||revision!==this.revision||words[3]!==revision||words[4]!==identity.submittedMaterialRevision)throw new MaterialError(this.faulted?'faulted':'stale');
      if(words[7]!==this.plan.nodes)this.faultBits|=INK_FIELD_FAULT_3D.index;
      const flags=this.faultBits,status=flags===0?(this.plan.solidCount?'partial':'complete'):
        ((flags&2)!==0&&(flags&~(2|64))===0?'unsupported':'faulted');
      return {status,visibilityCertified:this.plan.solidCount===0,faultFlags:flags,identity:Object.freeze({...identity}),fieldRevision:revision,words};
    }catch(error){if(this.closed||signal?.aborted||this.lifetime.signal.aborted)throw new MaterialError('aborted');throw error;}
    finally{try{this.diagnosticStage.unmap();}catch{ /* A closed device invalidates maps. */ }this.reading=false;}
  }
  async readField(lease:GpuLease3D,budget:()=>InkFieldBudget3D,signal?:AbortSignal){
    this.gate.check(lease);if(this.fieldBorrow||this.fieldReading||this.reading)throw new MaterialError('busy');this.fieldReading=true;
    try{return await this.readFieldOwned(lease,budget,signal);}finally{this.fieldReading=false;}
  }
  private async readFieldOwned(lease:GpuLease3D,budget:()=>InkFieldBudget3D,signal?:AbortSignal):Promise<Readonly<{
    identity:InkSourceIdentity3D;fieldRevision:number;a:Float32Array;b:Float32Array;
    status:'complete'|'partial';visibilityCertified:boolean;
    origin:readonly [number,number,number];spacing:8;nx:number;ny:number;nz:number;
  }>>{
    const diag=await this.readDiagnosticsOwned(lease,signal);if(diag.status==='faulted'||diag.status==='unsupported')throw new MaterialError(diag.status);
    const p=this.plan,pitch=Math.ceil(p.nx*8/256)*256,stageBytes=pitch*p.ny*p.nz;
    const reserve=()=>{const current=budget();checkInkFieldBudget3D(p,{...current,otherSimultaneousBytes:current.otherSimultaneousBytes+stageBytes});};
    reserve();this.gate.check(lease);signal?.throwIfAborted();if(stageBytes>this.device.limits.maxBufferSize)throw new MaterialError('budget');this.fieldStagingBytes=stageBytes;let stage:GPUBuffer|undefined;
    try{
      stage=await checkedMaterialAllocation3D(this.device,()=>this.device.createBuffer({label:'ink3d.field-readback',size:stageBytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),candidate=>candidate?.destroy(),signal);
      this.gate.check(lease);reserve();if(this.closed)throw new MaterialError('aborted');
      if(!this.sourceIdentity||!sameInkSourceIdentity3D(diag.identity,this.sourceIdentity)||diag.fieldRevision!==this.revision)throw new MaterialError('stale');
      const e=this.device.createCommandEncoder();e.copyTextureToBuffer({texture:this.field},{buffer:stage,bytesPerRow:pitch,rowsPerImage:p.ny},[p.nx,p.ny,p.nz]);this.device.queue.submit([e.finish()]);
      await stage.mapAsync(GPUMapMode.READ);this.gate.check(lease);if(this.closed||signal?.aborted)throw new MaterialError('aborted');
      if(!this.sourceIdentity||!sameInkSourceIdentity3D(diag.identity,this.sourceIdentity)||diag.fieldRevision!==this.revision)throw new MaterialError('stale');
      const raw=new Float32Array(stage.getMappedRange()),a=new Float32Array(p.nodes),b=new Float32Array(p.nodes);
      for(let z=0;z<p.nz;z++)for(let y=0;y<p.ny;y++)for(let x=0;x<p.nx;x++){
        const from=(z*p.ny+y)*pitch/4+2*x,to=x+p.nx*(y+p.ny*z);a[to]=raw[from];b[to]=raw[from+1];
      }
      return {status:diag.visibilityCertified?'complete':'partial',visibilityCertified:diag.visibilityCertified,identity:Object.freeze({...diag.identity}),fieldRevision:diag.fieldRevision,a,b,origin:[...p.domain.min],spacing:8,nx:p.nx,ny:p.ny,nz:p.nz};
    }catch(error){if(this.closed||signal?.aborted)throw new MaterialError('aborted');throw error;}
    finally{try{stage?.unmap();}catch{ /* Mapping can be invalidated by teardown. */ }stage?.destroy();this.fieldStagingBytes=0;}
  }
  destroy():void{if(this.fieldBorrow)throw new MaterialError('busy');if(this.closed)return;this.closed=true;this.lifetime.abort();this.field?.destroy();this.data?.destroy();this.params?.destroy();this.diagnosticStage?.destroy();}
}
