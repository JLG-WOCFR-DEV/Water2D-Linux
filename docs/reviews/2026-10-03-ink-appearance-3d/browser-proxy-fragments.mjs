// New diagnostic R/F acquisition only. Product programs, uniforms and bindings stay intact.
import {ellipsoidProgram} from '/src/shaders/3d/ssfrPass.ts';
import {checkedMaterialAllocation3D} from '/src/fluidMaterialGpu3d.ts';
import {proxyHarness as H,withFreshProxyDevice} from './browser-proxy-probe.mjs';
import {domainForSource} from './oracle.mjs';
import {declareRasterQueries,auditProxyRaster} from './proxy-raster-oracle.mjs';

export const PROXY_FRAGMENT_RECORD_WORDS=80;
const LABEL='m5.proxy.harness.fragments.';
const sentinel=0xffffffff;
const check=H.check;
async function sha(code){const bytes=typeof code==='string'?new TextEncoder().encode(code):code;return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');}
function once(code,anchor,replacement){check(code.split(anchor).length===2,'Historical output anchor must be unique '+anchor);return code.replace(anchor,replacement);}
function body(code,name){const start=code.indexOf('fn '+name+'(');check(start>=0,'Historical fragment body missing');const opening=code.indexOf('{',start);let nesting=1,end=opening+1;for(;end<code.length&&nesting;end++){if(code[end]==='{')nesting++;else if(code[end]==='}')nesting--;}check(nesting===0,'Historical body braces');return code.slice(start,end);}

/** textureLoad gives f32 values; pack2x16float RE-ENCODES these, not native texture bytes. */
export const PROXY_NATIVE_LOAD_WGSL=`
@group(0) @binding(0) var frontLoad:texture_2d<f32>;
@group(0) @binding(1) var backLoad:texture_2d<f32>;
@group(0) @binding(2) var<storage,read> loadQueries:array<vec4u>;
@group(0) @binding(3) var<storage,read_write> loadRecords:array<atomic<u32>>;
@group(0) @binding(4) var<uniform> loadControl:vec4u;
@compute @workgroup_size(1) fn readNative(){
  let qi=loadControl.x;let q=loadQueries[qi];let base=qi*80u+loadControl.y;
  let dimensions=textureDimensions(frontLoad);
  if(q.x>=dimensions.x||q.y>=dimensions.y){return;}
  var value=textureLoad(frontLoad,vec2i(q.xy),0);
  if(q.w==1u){value=textureLoad(backLoad,vec2i(q.xy),0);}
  for(var i=0u;i<4u;i++){atomicStore(&loadRecords[base+i],bitcast<u32>(value[i]));}
  atomicStore(&loadRecords[base+4u],pack2x16float(value.xy));
  atomicStore(&loadRecords[base+5u],pack2x16float(value.zw));
}`;

const FRAGMENT_OUTPUT_WGSL=`
@group(1) @binding(0) var<storage,read> fragmentQueries:array<vec4u>;
@group(1) @binding(1) var<storage,read_write> fragmentRecords:array<atomic<u32>>;
@group(1) @binding(2) var<uniform> fragmentControl:vec4u;
fn finiteFragment(v:f32)->bool{return (bitcast<u32>(v)&0x7f800000u)!=0x7f800000u;}
fn tupleStore(base:u32,offset:u32,value:vec3f){for(var k=0u;k<3u;k++){atomicStore(&fragmentRecords[base+offset+k],bitcast<u32>(value[k]));}}
fn fragmentQuery(in:FlexVS,qi:u32,phase:u32)->bool{
  let q=fragmentQueries[qi];
  return q.w==phase&&q.z==in.diagnosticInstance&&q.x==u32(in.pos.x)&&q.y==u32(in.pos.y);
}
// Before any historical discard: a missing invocation is never assigned a GPU discard reason.
fn recordInvocation(in:FlexVS,phase:u32){
  for(var qi=0u;qi<fragmentControl.x;qi++){
    if(!fragmentQuery(in,qi,phase)){continue;}let base=qi*80u;
    let previous=atomicAdd(&fragmentRecords[base+34u],1u);
    if(previous==0u){tupleStore(base,72u,in.world);tupleStore(base,76u,R.camPos.xyz);
      atomicStore(&fragmentRecords[base+75u],in.diagnosticInstance);atomicStore(&fragmentRecords[base+79u],in.id);}
  }
}
// First tuple is retained only for investigation. Host refuses it whenever invocationCount!=1.
fn recordAccepted(in:FlexVS,t:f32,rd:vec3f,point:vec3f,owner:f32,depth:f32,phase:u32){
  for(var qi=0u;qi<fragmentControl.x;qi++){
    if(!fragmentQuery(in,qi,phase)){continue;}let base=qi*80u;
    let previous=atomicAdd(&fragmentRecords[base+18u],1u);
    if(!finiteFragment(t)||!all(vec3<bool>(finiteFragment(rd.x),finiteFragment(rd.y),finiteFragment(rd.z)))
      ||!all(vec3<bool>(finiteFragment(point.x),finiteFragment(point.y),finiteFragment(point.z)))){
      atomicAdd(&fragmentRecords[base+37u],1u);
    }
    if(previous==0u){tupleStore(base,52u,point);atomicStore(&fragmentRecords[base+55u],bitcast<u32>(t));
      tupleStore(base,56u,rd);atomicStore(&fragmentRecords[base+59u],bitcast<u32>(owner));
      atomicStore(&fragmentRecords[base+60u],in.diagnosticInstance);atomicStore(&fragmentRecords[base+61u],in.id);
      atomicStore(&fragmentRecords[base+62u],bitcast<u32>(depth));atomicStore(&fragmentRecords[base+63u],bitcast<u32>(in.isolation));
      tupleStore(base,64u,in.world);tupleStore(base,68u,R.camPos.xyz);}
  }
}`;

/** Exact historical operations remain byte-identical after removing these output-only hooks. */
function instrumentFragments(){
  const edits=[
    ['  @location(6) @interpolate(flat) bulkWall : u32,\n};','  @location(6) @interpolate(flat) bulkWall : u32,\n  @location(7) @interpolate(flat) diagnosticInstance : u32,\n};'],
    ['  var o : FlexVS;','  var o : FlexVS;\n  o.diagnosticInstance = pi;'],
    ['fn fs(in: FlexVS) -> FSOut {','fn fs(in: FlexVS) -> FSOut {\n  recordInvocation(in,0u);'],
    ['fn fsBack(in: FlexVS) -> BackOut {','fn fsBack(in: FlexVS) -> BackOut {\n  recordInvocation(in,1u);'],
    ['  o.depth = clip.z / max(clip.w, 1e-6);','  o.depth = clip.z / max(clip.w, 1e-6);\n  recordAccepted(in,tHit,rd,hit,owner,o.depth,0u);'],
    ['  return BackOut(vec4f(tHit, 0.0, 0.0, 1.0));','  recordAccepted(in,tHit,rd,pb,0.0,0.0,1u);\n  return BackOut(vec4f(tHit, 0.0, 0.0, 1.0));'],
  ];
  let modified=ellipsoidProgram;for(const [a,b] of edits)modified=once(modified,a,b);
  let restored=modified;for(const [a,b] of [...edits].reverse())restored=once(restored,b,a);
  check(restored===ellipsoidProgram,'Output-only removal differs from historical producer');
  return{code:modified+FRAGMENT_OUTPUT_WGSL,edits,restored,historical:{vs:body(ellipsoidProgram,'vs'),fs:body(ellipsoidProgram,'fs'),fsBack:body(ellipsoidProgram,'fsBack')}};
}
export const PROXY_FRAGMENT_F32_WGSL=instrumentFragments().code;

function resources(ctx,declaration,packet){
  const N=declaration.queries.length,U=Math.max(16,ctx.device.limits.minUniformBufferOffsetAlignment),width=packet.identity.fw,height=packet.identity.fh;
  const queries=16*N,records=320*N,loadControls=3*N*U,fragmentControls=2*U,targets=20*width*height;
  const resident=queries+records+loadControls+fragmentControls+targets,stage=records;
  check(Number.isInteger(N)&&N>0&&N<=96&&Number.isSafeInteger(resident),'Declared query/resource size');
  check(width===declaration.width&&height===declaration.height&&width>0&&height>0&&width<=ctx.device.limits.maxTextureDimension2D&&height<=ctx.device.limits.maxTextureDimension2D,'Exact native target dimensions');
  for(const size of [queries,records,loadControls,fragmentControls])check(size<=ctx.device.limits.maxBufferSize,'Private device buffer bound');
  check(records<=ctx.device.limits.maxStorageBufferBindingSize&&queries<=ctx.device.limits.maxStorageBufferBindingSize,'Private storage binding bound');
  return{N,U,width,height,queries,records,loadControls,fragmentControls,targets,resident,stage,
    depthBytesPerTexel:4,depthByteBasis:'logical ledger estimate, not driver allocation measurement',format:'rgba16float',depthFormat:'depth24plus',privateColorTargets:2,privateDepthTargets:1,uniformHostCopiesSeparate:320,groupsAndPipelinesByteSizeUnknown:true};
}
function release(ctx,candidate){if(candidate.released)return;candidate.released=true;try{candidate.stage?.unmap();}catch{}for(const object of candidate.objects)object.destroy();ctx.oracleResident-=candidate.plan.resident;ctx.oracleStage-=candidate.plan.stage;}
function current(ctx,lease,packet,refs){ctx.gate.check(lease);check(packet.isCurrent()&&packet.source.isCurrent(true),'Raster source/publication stale');check(ctx.renderer.bgSph===refs.bg&&ctx.renderer.fieldRaw===refs.nativeFront&&ctx.renderer.fieldBack===refs.nativeBack&&ctx.renderer.pipeSph===packet.frontPipeline&&ctx.renderer.pipeBack===packet.backPipeline,'Exact native producer references changed');}
async function prepare(ctx,lease,packet,declaration){
  const plan=resources(ctx,declaration,packet),candidate={plan,objects:[],released:false,loadGroups:[]};
  const refs={bg:ctx.renderer.bgSph,nativeFront:ctx.renderer.fieldRaw,nativeBack:ctx.renderer.fieldBack};current(ctx,lease,packet,refs);
  H.reserveOracle(ctx,plan.resident,plan.stage);
  const fSource=instrumentFragments();
  try{
    await checkedMaterialAllocation3D(ctx.device,()=>{
      const buffer=(suffix,size,usage)=>{const b=ctx.device.createBuffer({label:LABEL+suffix,size,usage});candidate.objects.push(b);return b;};
      const texture=(suffix,format,usage)=>{const t=ctx.device.createTexture({label:LABEL+suffix,size:[plan.width,plan.height],format,usage});candidate.objects.push(t);return t;};
      candidate.front=texture('front','rgba16float',GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING);
      candidate.back=texture('back','rgba16float',GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING);
      candidate.depth=texture('depth','depth24plus',GPUTextureUsage.RENDER_ATTACHMENT);
      candidate.queryBuffer=buffer('queries',plan.queries,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST);
      candidate.recordBuffer=buffer('records',plan.records,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST);
      candidate.stage=buffer('stage',plan.stage,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ);
      candidate.loadControls=buffer('load-controls',plan.loadControls,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST);
      candidate.fragmentControls=buffer('f32-controls',plan.fragmentControls,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST);
      const queryData=new Uint32Array(4*plan.N),initial=new Uint32Array(80*plan.N),loadData=new Uint32Array(plan.loadControls/4),fData=new Uint32Array(plan.fragmentControls/4);
      for(const q of declaration.queries){const p=4*q.index;queryData.set([q.pixel[0]>>>0,q.pixel[1]>>>0,q.instanceIndex??sentinel,q.phase==='front'?0:1],p);initial[80*q.index+36]=q.phase==='front'?0:1;
        for(let mode=0;mode<3;mode++)loadData.set([q.index,6*mode,0,0],(3*q.index+mode)*plan.U/4);}
      fData.set([plan.N,0,0,0],0);fData.set([plan.N,1,0,0],plan.U/4);
      ctx.device.queue.writeBuffer(candidate.queryBuffer,0,queryData);ctx.device.queue.writeBuffer(candidate.recordBuffer,0,initial);
      ctx.device.queue.writeBuffer(candidate.loadControls,0,loadData);ctx.device.queue.writeBuffer(candidate.fragmentControls,0,fData);
      const loadModule=ctx.device.createShaderModule({label:LABEL+'native-load',code:PROXY_NATIVE_LOAD_WGSL});
      candidate.loadPipeline=ctx.device.createComputePipeline({layout:'auto',compute:{module:loadModule,entryPoint:'readNative'}});
      for(const q of declaration.queries){const modes=[];for(let mode=0;mode<3;mode++)modes.push(ctx.device.createBindGroup({layout:candidate.loadPipeline.getBindGroupLayout(0),entries:[
        {binding:0,resource:(mode===0?refs.nativeFront:candidate.front).createView()},{binding:1,resource:(mode===0?refs.nativeBack:candidate.back).createView()},
        {binding:2,resource:{buffer:candidate.queryBuffer}},{binding:3,resource:{buffer:candidate.recordBuffer}},
        {binding:4,resource:{buffer:candidate.loadControls,offset:(3*q.index+mode)*plan.U,size:16}},
      ]}));candidate.loadGroups.push(modes);}
      const fLayout=ctx.device.createBindGroupLayout({entries:[
        {binding:0,visibility:GPUShaderStage.FRAGMENT,buffer:{type:'read-only-storage'}},
        {binding:1,visibility:GPUShaderStage.FRAGMENT,buffer:{type:'storage'}},
        {binding:2,visibility:GPUShaderStage.FRAGMENT,buffer:{type:'uniform'}},
      ]});
      const module=ctx.device.createShaderModule({label:LABEL+'f32-outputs-only',code:fSource.code});
      const layout=ctx.device.createPipelineLayout({bindGroupLayouts:[packet.frontPipeline.getBindGroupLayout(0),fLayout]});
      const common={layout,vertex:{module,entryPoint:'vs'},primitive:{topology:'triangle-list'},multisample:{count:1}};
      candidate.fFront=ctx.device.createRenderPipeline({...common,fragment:{module,entryPoint:'fs',targets:[{format:'rgba16float'}]},depthStencil:{format:'depth24plus',depthWriteEnabled:false,depthCompare:'always'}});
      candidate.fBack=ctx.device.createRenderPipeline({...common,fragment:{module,entryPoint:'fsBack',targets:[{format:'rgba16float',blend:{color:{srcFactor:'one',dstFactor:'one',operation:'max'},alpha:{srcFactor:'one',dstFactor:'one',operation:'max'}}}]}});
      candidate.fGroups=[0,1].map(phase=>ctx.device.createBindGroup({layout:fLayout,entries:[{binding:0,resource:{buffer:candidate.queryBuffer}},{binding:1,resource:{buffer:candidate.recordBuffer}},{binding:2,resource:{buffer:candidate.fragmentControls,offset:phase*plan.U,size:16}}]}));
      return candidate;
    },()=>release(ctx,candidate));
    current(ctx,lease,packet,refs);candidate.refs=refs;candidate.fSource=fSource;return candidate;
  }catch(error){release(ctx,candidate);throw error;}
}
function fullDraw(pass,packet){if(packet.draw.kind===0)pass.draw(...packet.draw.args);else pass.drawIndirect(packet.draw.buffer,packet.draw.offset);}
function pass(candidate,encoder,packet,phase,{instance=null,f32=false}={}){
  const front=phase==='front',attachments={colorAttachments:[{view:(front?candidate.front:candidate.back).createView(),loadOp:'clear',storeOp:'store',clearValue:{r:0,g:0,b:0,a:0}}]};
  if(front)attachments.depthStencilAttachment={view:candidate.depth.createView(),depthLoadOp:'clear',depthStoreOp:'store',depthClearValue:1};
  const p=encoder.beginRenderPass({label:LABEL+(f32?'Fiso-':'R-')+phase,...attachments});
  p.setPipeline(f32?(front?candidate.fFront:candidate.fBack):(front?packet.frontPipeline:packet.backPipeline));p.setBindGroup(0,candidate.refs.bg);
  if(f32)p.setBindGroup(1,candidate.fGroups[front?0:1]);
  if(instance===null)fullDraw(p,packet);else p.draw(6,1,0,instance);p.end();
}
function load(candidate,encoder,query,mode){const p=encoder.beginComputePass({label:LABEL+'load-'+mode+'-query-'+query.index});p.setPipeline(candidate.loadPipeline);p.setBindGroup(0,candidate.loadGroups[query.index][mode]);p.dispatchWorkgroups(1);p.end();}
function encode(ctx,candidate,lease,packet,declaration){
  current(ctx,lease,packet,candidate.refs);const encoder=ctx.device.createCommandEncoder({label:LABEL+'R-and-F-diagnostics'});
  for(const q of declaration.queries)load(candidate,encoder,q,0);
  for(const phase of ['front','back'])pass(candidate,encoder,packet,phase);
  for(const q of declaration.queries)load(candidate,encoder,q,1);
  const instances=[...new Set(declaration.queries.filter(q=>q.kind==='diagnostic-fragment').map(q=>q.instanceIndex))];
  for(const pi of instances){
    for(const phase of ['front','back'])pass(candidate,encoder,packet,phase,{instance:pi});
    for(const q of declaration.queries.filter(q=>q.instanceIndex===pi))load(candidate,encoder,q,2);
    // One isolated draw per actual pi and phase. Multiple queries never repeat the draw.
    for(const phase of ['front','back'])pass(candidate,encoder,packet,phase,{instance:pi,f32:true});
  }
  encoder.copyBufferToBuffer(candidate.recordBuffer,0,candidate.stage,0,candidate.plan.records);
  current(ctx,lease,packet,candidate.refs);ctx.device.queue.submit([encoder.finish()]);
}
function decode(raw,declaration){
  const words=new Uint32Array(raw),floats=new Float32Array(raw),records=[],read3=(base,start)=>Array.from(floats.subarray(base+start,base+start+3));
  for(const q of declaration.queries){const base=q.index*80,inViewport=q.pixel[0]>=0&&q.pixel[1]>=0&&q.pixel[0]<declaration.width&&q.pixel[1]<declaration.height;
    const native=(variant,offset)=>{const values=Array.from(floats.subarray(base+offset,base+offset+4)),halfBits=words[base+offset+4]&65535,exponent=halfBits&0x7c00;
      return{queryIndex:q.index,pixel:[...q.pixel],phase:q.phase,side:q.side,instanceIndex:q.instanceIndex,variant,status:inViewport?'texture-loaded':'outside-viewport',
        admitted:inViewport&&values[3]>0,values,halfBits,reencodedHalfWords:Array.from(words.subarray(base+offset+4,base+offset+6)),
        storageAmbiguous:values.some(v=>!Number.isFinite(v))||(values[3]>0&&(exponent===0||exponent===0x7c00||(halfBits&0x8000)!==0)),
        provenance:'finite native half values re-encoded from textureLoad; no original texture bytes, NaN payload, FTZ or signed-zero guarantee',nativeRayCertified:false};};
    if(q.kind==='native-pixel')records.push(native('native-global',0));
    records.push(native('native-replay',6));
    if(q.kind!=='diagnostic-fragment')continue;
    records.push(native('native-isolated',12));
    const invocationCount=words[base+34],acceptedCount=words[base+18],nonfiniteCount=words[base+37];
    const unique=invocationCount===1&&acceptedCount<=1&&nonfiniteCount===0;
    const status=invocationCount===0?'not-invoked':!unique?'ambiguous':acceptedCount===1?'accepted':'discarded';
    const accepted=status==='accepted';
    const record={queryIndex:q.index,pixel:[...q.pixel],phase:q.phase,side:q.side,instanceIndex:q.instanceIndex,variant:'diagnostic-f32-fragment',status,invocationCount,acceptedCount,nonfiniteCount,admitted:accepted,
      endpoint:unique?read3(base,accepted?64:72):null,origin:unique?read3(base,accepted?68:76):null,
      t:accepted?floats[base+55]:null,point:accepted?read3(base,52):null,owner:accepted?floats[base+59]:null,
      direction:accepted?read3(base,56):null,sourceSlot:unique?words[base+(accepted?61:79)]:null,
      actualInstance:unique?words[base+(accepted?60:75)]:null,depth:accepted?floats[base+62]:null,isolation:accepted?floats[base+63]:null,
      nativeWitness:false,nativeWinnerQualified:false,
      tupleInvestigationOnly:{firstAccepted:Array.from(words.subarray(base+52,base+71)),firstInvoked:Array.from(words.subarray(base+72,base+80))}};
    records.push(record);
  }
  return records;
}
/** Equality concerns the values re-encoded after textureLoad, never original texel bits. */
function compareReplay(records){
  const results=[];
  for(const native of records.filter(r=>r.variant==='native-global')){
    const replay=records.find(r=>r.variant==='native-replay'&&r.queryIndex===native.queryIndex);
    const half=(record,k)=>(record.reencodedHalfWords[k>>1]>>>((k&1)*16))&65535;
    const channels=[0,1,2,3].map(k=>{const a=half(native,k),b=half(replay,k),ea=a&0x7c00,eb=b&0x7c00,za=(a&0x7fff)===0,zb=(b&0x7fff)===0;
      if(!Number.isFinite(native.values[k])||!Number.isFinite(replay.values[k]))return{channel:k,native:a,replay:b,equal:null,status:'unresolved-nonfinite-textureLoad'};
      if([native.values[k],replay.values[k]].some(v=>v!==0&&Math.abs(v)<2**-14))return{channel:k,native:a,replay:b,equal:null,status:'unresolved-subnormal-textureLoad-or-half-FTZ'};
      if(ea===0x7c00||eb===0x7c00)return{channel:k,native:a,replay:b,equal:null,status:'unresolved-nonfinite-native-storage'};
      if((ea===0&&!za)||(eb===0&&!zb))return{channel:k,native:a,replay:b,equal:null,status:'unresolved-native-FTZ'};
      if(za&&zb&&a!==b)return{channel:k,native:a,replay:b,equal:null,status:'unresolved-native-zero-sign'};
      return{channel:k,native:a,replay:b,equal:a===b,status:za&&zb?'equal-reencoded-zero-native-zero-sign-not-certified':'finite-reencoded-half-compared'};
    });
    const finite=native.values.every(Number.isFinite)&&replay.values.every(Number.isFinite),admissionEqual=finite?native.admitted===replay.admitted:null;
    const differs=admissionEqual===false||channels.some(c=>c.equal===false),compared=admissionEqual===true&&channels.every(c=>c.equal===true);
    results.push({queryIndex:native.queryIndex,phase:native.phase,pixel:native.pixel,nativeAdmitted:native.admitted,replayAdmitted:replay.admitted,admissionEqual,channels,differs,compared,
      scope:'four finite half values re-encoded from textureLoad and admission only; no winner, ray, original texel bits or native support claim'});
  }
  const phases=['front','back'].map(phase=>({phase,compared:results.filter(r=>r.phase===phase&&r.compared).length,nativeAdmittedCompared:results.filter(r=>r.phase===phase&&r.compared&&r.nativeAdmitted).length}));
  const sampleValidated=phases.every(p=>p.nativeAdmittedCompared>=1);
  return{results,phases,differences:results.filter(r=>r.differs),sampleValidated,status:sampleValidated?'validated-predeclared-native-half-sample':'not-acquired-useful-native-replay',
    minimumNativeAdmittedComparedPerPhase:1,explanation:sampleValidated?'useful finite sample compared in both phases':'at least one phase lacks a useful admitted native-global comparison; no pixels added after outputs'};
}
function cameraProvenance(raw,records,r){
  const words=new Uint32Array(raw),camera=new Uint32Array(new Float32Array(r).buffer),results=[];
  for(const record of records.filter(r=>r.variant==='diagnostic-f32-fragment'&&r.invocationCount===1&&r.status!=='ambiguous')){
    const offset=80*record.queryIndex+(record.status==='accepted'?68:76),channels=[0,1,2].map(axis=>{const actual=words[offset+axis],expected=camera[16+axis],zeroSignOnly=actual!==expected&&(actual&0x7fffffff)===0&&(expected&0x7fffffff)===0;
      return{axis,actual,expected,status:actual===expected?'same-upload-bits':zeroSignOnly?'unresolved-zero-sign':'mismatch',zeroSignOnly};});
    record.originZeroSignAmbiguous=channels.some(c=>c.zeroSignOnly);results.push({queryIndex:record.queryIndex,channels,mismatch:channels.some(c=>c.status==='mismatch')});
  }
  return results;
}
function qualification(audit,useful,replay){return{nativeRasterCollectionOnly:!replay.sampleValidated,replaySampleValidated:replay.sampleValidated,nativeReplaySamples:replay.sampleValidated,nativeRasterLawVerified:false,fragmentLaws:useful&&!audit.fragmentFailures.length,diagnosticFragmentSupportOnly:true,nativeRayEnclosure:false,nativeCoverageQualified:false,coverage99:false,coverage999Plume:false,G:false,O:false,application:false};}
async function acquireFragments(device,count,kind){
  const name='fragments-'+kind+'-'+count,ctx=await H.makeContext(device,count,{kind,guide:kind==='hybrid'});let candidate,failure,result;
  try{
    await H.color(ctx,name);
    // New R/F observation boundary, not a replay of nominal/selection/lifecycle assertions.
    const observation=await H.observe(ctx,name+'-inputs');
    result=await H.leased(ctx,async lease=>{
      let packet;ctx.owner.withDescriptors(lease,(_,value)=>{packet=value;});
      const declaration=declareRasterQueries({expected:observation.expected,params:observation.params,capacity:ctx.sim.CAP,kind,width:packet.identity.fw,height:packet.identity.fh},{maxQueries:96});
      const source=H.rawSummary(ctx,observation.frozen).source,domain=domainForSource(source,{min:observation.report.input.boxMin,max:observation.report.input.boxMax},{birthRegions:[{min:observation.report.input.emitter.map(v=>v-64),max:observation.report.input.emitter.map(v=>v+64)}]});
      const auditInput={source,grid:{origin:domain.origin,spacing:8,counts:domain.counts},expected:observation.expected,params:observation.params};
      const intent={name,declaration,identity:H.identityJSON(packet),domain,limits:{queries:96,fullAliveNodes:512},usefulnessMinimum:{uniqueAcceptedFPerPhase:1,matchedAcceptedFPerPhase:1,admittedIsolatedRPerPhase:1,nativeAdmittedReplayPerPhase:1,policy:'fixed before any pixel result; empty scopes are not acquired'},resourcePlan:resources(ctx,declaration,packet),
        R:{native:'actual fieldRaw/fieldBack before filters',replay:'actual front/back pipeline and bgSph, full actual draw',isolation:'actual front/back pipeline and bgSph, draw(6,1,0,pi)',frontDepth:'depth24plus LESS/write=true',backBlend:'RGBA16F MAX',multisample:1},
        F:{scope:'distinct diagnostic compilation with output-only hooks, per-instance isolation',frontDepth:'depth24plus ALWAYS/write=false, no native winner claim',backBlend:'RGBA16F MAX',lawsRestoredByteExact:true,multisample:1},
        data:'finite native half values re-encoded from textureLoad, not native byte readback',nativeRayEnclosure:false,noPixelDrivenQuerySelection:true};
      await window.saveM5ProxyMetadata(name+'-declaration-before-pixels',intent);ctx.evidence.push(intent);
      candidate=await prepare(ctx,lease,packet,declaration);
      const codeHashes={historicalProgram:await sha(ellipsoidProgram),historicalVs:await sha(candidate.fSource.historical.vs),historicalFs:await sha(candidate.fSource.historical.fs),historicalFsBack:await sha(candidate.fSource.historical.fsBack),expectedDiagnostic:await sha(candidate.fSource.code),expectedLoad:await sha(PROXY_NATIVE_LOAD_WGSL),hooks:candidate.fSource.edits.map(([from,to])=>({from,to}))};
      await window.saveM5ProxyMetadata(name+'-program-provenance-before-pixels',codeHashes);
      // Source borrow protects the actual publication during synchronous diagnostic encoding.
      ctx.sim.withInkRenderSource(lease,sourceNow=>{check(sourceNow.isCurrent(true)&&packet.source.isCurrent(true),'New borrow does not match retained source');encode(ctx,candidate,lease,packet,declaration);});
      await candidate.stage.mapAsync(GPUMapMode.READ);current(ctx,lease,packet,candidate.refs);
      const raw=candidate.stage.getMappedRange().slice(0);candidate.stage.unmap();
      const archived=await H.archive(name+'-r-f-records-before-assert',raw),records=decode(raw,declaration);
      const replay=compareReplay(records),camera=cameraProvenance(raw,records,observation.frozen.uniforms.r);
      const rawMetadata={name,raw:archived,recordStrideBytes:320,recordWords:80,declaration,records,replay,cameraProvenance:camera,provenance:codeHashes,identity:intent.identity,resourcePlan:candidate.plan,reservations:ctx.reservations,nativeRayEnclosure:false};
      await window.saveM5ProxyMetadata(name+'-decoded-before-audit',rawMetadata);ctx.evidence.push(rawMetadata);
      current(ctx,lease,packet,candidate.refs);
      const audit=auditProxyRaster({queries:declaration,records,observation:auditInput,nodeBudget:512,provenance:{...codeHashes,nativeRayCertified:false,native:'textureLoad re-encoded half; no certified ray interpolation enclosure',F:'isolated outputs-only diagnostic shader; unique tuple required'}});
      const summary={name,ok:false,actualPopulation:count,kind,inputs:observation.report,raw:archived,recordStrideBytes:320,declaration,audit,qualification:qualification(audit,false,replay),replay,resources:candidate.plan};
      await ctx.instrument.flush();summary.shaderSources=ctx.instrument.sources;
      const emittedF=ctx.instrument.sources.find(s=>s.label===LABEL+'f32-outputs-only'),emittedLoad=ctx.instrument.sources.find(s=>s.label===LABEL+'native-load');
      summary.observedProgramsMatch={F:emittedF?.sha256===codeHashes.expectedDiagnostic,load:emittedLoad?.sha256===codeHashes.expectedLoad};
      summary.counts={declaredQueries:declaration.queries.length,diagnosticQueries:declaration.queries.filter(q=>q.kind==='diagnostic-fragment').length,uniqueInvocations:records.filter(r=>r.variant==='diagnostic-f32-fragment'&&r.invocationCount===1).length,acceptedUnique:records.filter(r=>r.variant==='diagnostic-f32-fragment'&&r.status==='accepted').length,ambiguous:records.filter(r=>r.variant==='diagnostic-f32-fragment'&&r.status==='ambiguous').length,diagnosticMissing:audit.diagnosticMissing.length,nativeMissing:audit.nativeMissing.length,fragmentFailures:audit.fragmentFailures.length};
      summary.usefulness=['front','back'].map(phase=>({phase,uniqueAcceptedF:records.filter(r=>r.variant==='diagnostic-f32-fragment'&&r.phase===phase&&r.status==='accepted').length,matchedAcceptedF:audit.results.filter(r=>r.variant==='diagnostic-f32-fragment'&&r.phase===phase&&r.record.status==='accepted'&&r.fragment?.ok===true&&r.fragment.supportPointQualified===true).length,unresolvedF:audit.results.filter(r=>r.variant==='diagnostic-f32-fragment'&&r.phase===phase&&(r.fragment?.ok==null||r.fragment?.provenance?.ok==null)).length,admittedIsolatedR:records.filter(r=>r.variant==='native-isolated'&&r.phase===phase&&r.admitted===true).length}));
      const useful=summary.usefulness.every(v=>v.uniqueAcceptedF>=intent.usefulnessMinimum.uniqueAcceptedFPerPhase&&v.matchedAcceptedF>=intent.usefulnessMinimum.matchedAcceptedFPerPhase&&v.admittedIsolatedR>=intent.usefulnessMinimum.admittedIsolatedRPerPhase);
      summary.qualification=qualification(audit,useful,replay);summary.acquisitionStatus=useful?'useful-collected':'refused-empty-scope';
      await window.saveM5ProxyMetadata(name+'-audit-before-assert',summary);ctx.evidence.push(summary);
      check(summary.observedProgramsMatch.F&&summary.observedProgramsMatch.load,'Observed distinct programs differ from exported diagnostic sources');
      const uniqueRecords=records.filter(r=>r.variant==='diagnostic-f32-fragment'&&r.invocationCount===1&&r.status!=='ambiguous');
      check(uniqueRecords.every(r=>r.actualInstance===r.instanceIndex&&r.sourceSlot===observation.expected[r.instanceIndex].slot),'Isolated invocation instance/slot provenance differs');
      check(camera.every(r=>!r.mismatch),'Actual nonzero fragment origin bits differ from camera upload');
      check(useful,'R/F scope lacks predeclared useful front/back minima');
      check(replay.differences.length===0,'Finite re-encoded half/admission differs at a predeclared native-global replay pixel');
      check(audit.nodeBudget.nodesEvaluated<=512&&declaration.queries.length<=96,'Shared query/node budget exceeded');
      check(audit.fragmentFailures.length===0,'Distinct diagnostic historical fragment law differs from independent reference');
      // Missing support is preserved as an explicit result; it is not silently promoted to M5-G coverage.
      summary.ok=true;summary.scope='R/F acquisition and fragment-law gate; h28 missing witnesses preserved, native support unresolved without enclosure';
      await window.saveM5ProxyMetadata(name+'-complete',summary);return summary;
    });
  }catch(error){failure=error;error.m5Evidence={name,observations:ctx.evidence,buffers:ctx.instrument.buffers,textures:ctx.instrument.textures,reservations:ctx.reservations};}
  finally{if(candidate)release(ctx,candidate);try{await H.dispose(ctx);}catch(error){failure??=error;}}
  const ownedBuffers=ctx.instrument.buffers.filter(b=>b.label.startsWith(LABEL)),ownedTextures=ctx.instrument.textures.filter(t=>t.label.startsWith(LABEL));
  const cleanup={name,ownedBuffers,ownedTextures,oracleResident:ctx.oracleResident,oracleStage:ctx.oracleStage};await window.saveM5ProxyMetadata(name+'-cleanup-before-assert',cleanup);
  if(failure)throw failure;check(ownedBuffers.every(b=>b.destroyed)&&ownedTextures.every(t=>t.destroyed)&&ctx.oracleResident===0&&ctx.oracleStage===0,'Private R/F resource/reservation survived cleanup');
  return{...result,cleanup};
}
export function proxyFragmentCases(){return[600,12000].flatMap(count=>['ssfr','hybrid'].map(kind=>({name:'fragments-'+kind+'-'+count,run:device=>acquireFragments(device,count,kind)})));}
export async function runProxyFragments(){const report={ok:false,scope:'fragments-support',cases:[],qualification:{nativeRasterCollectionOnly:false,nativeRasterLawVerified:false,diagnosticFragmentLaws:false,replaySampleValidated:false,nativeCoverageQualified:false,G:false,O:false},nominalReplayed:false};try{for(const entry of proxyFragmentCases())report.cases.push(await withFreshProxyDevice(entry.name,entry.run));report.ok=true;report.qualification.nativeRasterCollectionOnly=true;report.qualification.diagnosticFragmentLaws=true;report.qualification.replaySampleValidated=report.cases.every(c=>c.replay.sampleValidated);}catch(error){report.failure=H.errorOf(error);report.evidence=error.m5Evidence;report.hardware=error.m5Hardware;}return report;}
