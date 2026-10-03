// Parent-owned new scope. Reuses only utilities and references from acquired scopes.
import {checkedMaterialAllocation3D} from '/src/fluidMaterialGpu3d.ts';
import {InkFieldGpu3D,INK_FIELD_3D_WGSL} from '/src/inkFieldGpu3d.ts';
import {inkFieldResourcePlan3D} from '/src/inkField3d.ts';
import {InkNativeFrontGpu3D,inkNativeFrontResourcePlan3D} from '/src/inkNativeFrontGpu3d.ts';
import {proxyHarness as H,withFreshProxyDevice} from '../2026-10-03-ink-appearance-3d/browser-proxy-probe.mjs';
import {canonicalSource,domainForSource} from '../2026-10-03-ink-appearance-3d/oracle.mjs';
import {observedProxyParameters,referenceDescriptors,decodeDescriptorPacket,compareDescriptors} from '../2026-10-03-ink-appearance-3d/proxy-oracle.mjs';
import {declareNativeFrontQueries,auditNativeFrontPixels,declareNativeFrontNodes,auditNativeFrontSupport} from './proxy-native-front-oracle.mjs';

const check=H.check, NODE_BYTES=131072;
const eq=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const rawWords=a=>new Uint32Array(a.buffer,a.byteOffset,a.byteLength/4);
async function archiveUniforms(name,uniforms){const exact=new Float32Array(80);exact.set(uniforms.sph,0);exact.set(uniforms.env,16);exact.set(uniforms.r,48);return{...await H.archive(name+'-exact-host-upload-uniforms',exact.buffer),layout:[{name:'Sph',offset:0,bytes:64},{name:'ENV',offset:64,bytes:128},{name:'R',offset:192,bytes:128}],provenance:'host f32 copies of actual uploads, preserves signed zero; not GPU uniform readback'};}
function guard(ctx,lease,packet){
  ctx.gate.check(lease);
  check(packet?.isCurrent()&&packet.source.isCurrent(true),'Current actual source/renderer publication required');
}
function sourceOf(ctx,frozen){return canonicalSource({pv:frozen.fields.pv,alive:frozen.fields.alive,material:frozen.fields.material,capacity:ctx.sim.CAP,identity:frozen.identity.source});}
async function finishCopy(ctx,lease,copy,packet){
  try{
    await copy.stage.mapAsync(GPUMapMode.READ);guard(ctx,lease,packet);
    const raw=copy.stage.getMappedRange().slice(0),fields={};
    for(const e of copy.entries){const bytes=raw.slice(e.offset,e.offset+e.bytes);fields[e.key]=['pv','parts','g','wave'].includes(e.key)?new Float32Array(bytes):new Uint32Array(bytes);}
    guard(ctx,lease,packet);
    return{raw,fields,layout:copy.entries.map(({key,bytes,offset})=>({key,bytes,offset})),identity:copy.identity,uniforms:copy.uniforms};
  }finally{H.releaseObservation(ctx,copy);}
}
async function legacyInputs(ctx,lease,name){
  const inputs=await H.ensureOwner(ctx,lease),copy=await H.createObservationCopy(ctx,inputs);let packet;
  try{
    ctx.sim.withInkRenderSource(lease,source=>ctx.renderer.frame(ctx.sim.N,ctx.sim.materialSeconds,H.envFor(ctx),99,{
      gate:ctx.gate,lease,source,preflight:i=>ctx.owner.preflight(i),encode:(e,p)=>{packet=p;ctx.owner.encode(e,p);H.encodeObservation(ctx,copy,e,p,lease);}
    }));
    const frozen=await finishCopy(ctx,lease,copy,packet),raw=await H.archive(name+'-legacy-inputs',frozen.raw);
    const exactUniforms=await archiveUniforms(name+'-legacy',frozen.uniforms),source=sourceOf(ctx,frozen),params=observedProxyParameters(frozen.uniforms),draw=frozen.fields.draw??inputs.draw.args;
    const expected=referenceDescriptors({parts:frozen.fields.parts,g:frozen.fields.g,index:frozen.fields.index,wave:frozen.fields.wave,capacity:ctx.sim.CAP,instanceCount:draw[1],parameters:params});
    const packetData=decodeDescriptorPacket(frozen.fields.packetRaw,ctx.sim.CAP),comparison=compareDescriptors(packetData,expected,params,source);
    const diagnostics=await ctx.owner.readDiagnostics(lease);
    await window.saveM5ProxyMetadata(name+'-legacy-inputs-before-assert',{raw,exactUniforms,layout:frozen.layout,identity:frozen.identity,uniforms:frozen.uniforms,comparison,diagnostics:{status:diagnostics.status,faultFlags:diagnostics.faultFlags,words:Array.from(diagnostics.words)}});
    check(comparison.ok&&diagnostics.status==='complete'&&diagnostics.faultFlags===0,'Native inputs require valid exhaustive proxy package');
    check(source.liveCount===ctx.expectedCount,'Exact full CAP census required');
    return{inputs,frozen,source,params,draw,expected,packet,raw};
  }catch(error){H.releaseObservation(ctx,copy);throw error;}
}
function fieldDomain(ctx,base){
  const regions=[{min:base.inputs.source.emitter.map(v=>v-64),max:base.inputs.source.emitter.map(v=>v+64)}];
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];let regular=0;
  for(const d of base.expected)if(d.geometryStatus==='regular'&&d.extents){regular++;for(let a=0;a<3;a++){min[a]=Math.min(min[a],d.center[a]-Math.sqrt(1.08)*d.extents[a]);max[a]=Math.max(max[a],d.center[a]+Math.sqrt(1.08)*d.extents[a]);}}
  if(regular)regions.push({min,max});
  const domain=domainForSource(base.source,{min:ctx.sim.boxMin,max:ctx.sim.boxMax},{birthRegions:regions});
  return{min:domain.origin,max:domain.max};
}
function ownerBudget(ctx,ownBytes){const b=H.budget(ctx);return{...b,otherResidentBytes:b.otherResidentBytes+ctx.owner.residentBytes-ownBytes,otherSimultaneousBytes:b.otherSimultaneousBytes+ctx.owner.residentBytes-ownBytes};}
function serializablePublication(p){return{profile:p.profile,packet:H.identityJSON(p.packet),tagGeneration:p.tagGeneration,actualFrontPipeline:'new actual instrumented pipeline object',legacyFrontPipeline:'original pipeline object',actualPipelineIsLegacy:p.actualFrontPipeline===p.packet.frontPipeline,target0:{width:p.target0.width,height:p.target0.height,format:p.target0.format},tags:{width:p.tags.width,height:p.tags.height,format:p.tags.format},depth:{width:p.depth.width,height:p.depth.height,format:p.depth.format},current:p.isCurrent(),submitted:p.isSubmitted()};}
async function captureFinal(ctx,lease,packet,name){
  guard(ctx,lease,packet);const texture=ctx.renderer.frameColorTex;
  check(texture&&['rgba8unorm','bgra8unorm'].includes(texture.format)&&(texture.usage&GPUTextureUsage.COPY_SRC)!==0,'Actual final color texture must be copyable RGBA8/BGRA8');
  const pitch=Math.ceil(4*texture.width/256)*256,bytes=pitch*texture.height;H.reserveOracle(ctx,0,bytes);let stage;
  try{
    stage=await checkedMaterialAllocation3D(ctx.device,()=>ctx.device.createBuffer({label:'m5.native.harness.final-stage',size:bytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),b=>b?.destroy());
    guard(ctx,lease,packet);const e=ctx.device.createCommandEncoder();e.copyTextureToBuffer({texture},{buffer:stage,bytesPerRow:pitch},[texture.width,texture.height]);ctx.device.queue.submit([e.finish()]);
    await stage.mapAsync(GPUMapMode.READ);guard(ctx,lease,packet);
    const raw=stage.getMappedRange().slice(0),packed=new Uint8Array(4*texture.width*texture.height),u=new Uint8Array(raw);
    for(let y=0;y<texture.height;y++)packed.set(u.subarray(pitch*y,pitch*y+4*texture.width),4*texture.width*y);
    const archive=await H.archive(name,raw);guard(ctx,lease,packet);
    return{archive,packed,width:texture.width,height:texture.height,format:texture.format,pitch};
  }finally{try{stage?.unmap();}catch{}stage?.destroy();ctx.oracleStage-=bytes;}
}
function observeShaders(ctx){const previous=ctx.device.createShaderModule,pending=[],sources=[];ctx.device.createShaderModule=function(desc){const code=String(desc.code);if(String(desc.label).includes('native')||desc.label==='ink3d.field'){const record={label:desc.label,sameFieldExport:desc.label==='ink3d.field'?code===INK_FIELD_3D_WGSL:undefined};sources.push(record);pending.push((async()=>{record.artifact=await window.saveM5ProxySource('native-'+String(desc.label).replaceAll(/[^a-z0-9]+/gi,'-').toLowerCase(),code);})());}return previous.call(ctx.device,desc);};return{sources,async flush(){await Promise.all(pending);},restore(){ctx.device.createShaderModule=previous;}};}
async function observation(ctx,lease,name,{capture=false}={}){
  const base=await legacyInputs(ctx,lease,name),declaration=declareNativeFrontQueries({source:base.source,expected:base.expected,params:base.params,width:ctx.renderer.fw,height:ctx.renderer.fh});
  await window.saveM5ProxyMetadata(name+'-declaration-before-native',{declaration,sourceIdentity:base.source.identity,raw:base.raw,layout:base.frozen.layout,uniforms:base.frozen.uniforms,draw:Array.from(base.draw),geometryOnly:true,colorSelection:false,legacyWinningPointQualified:false});
  const captureQueries=declaration.queries.filter(q=>q.inViewport).map(q=>({pixel:q.pixel,label:q.label}));
  if(captureQueries.length===0){const entry={name,ok:true,useful:false,status:'not-admissible-native-query',declaration,sourceIdentity:base.source.identity,qualification:{observedNewFrontPoint:false,nativeLegacyWinner:false,nativeRay:false,back:false,G:false,O:false,appearance:false,application:false}};ctx.evidence.push(entry);await window.saveM5ProxyMetadata(name+'-no-admissible-query',entry);return entry;}
  const finalLegacy=capture?await captureFinal(ctx,lease,base.packet,name+'-legacy-final-clear'):null;
  const fieldPlan=inkFieldResourcePlan3D(ctx.sim.CAP,fieldDomain(ctx,base),[],ctx.device.limits.minUniformBufferOffsetAlignment);
  const nativePlan=inkNativeFrontResourcePlan3D(ctx.sim.CAP,ctx.renderer.fw,ctx.renderer.fh,8,ctx.device.limits.minUniformBufferOffsetAlignment);
  const nativeResident=nativePlan.residentBytes,fieldResident=fieldPlan.residentBytes,S=Math.ceil(8*ctx.renderer.fw/256)*256*ctx.renderer.fh,extraStage=NODE_BYTES+2*S;
  H.reserveOracle(ctx,nativeResident+fieldResident,extraStage);
  let native,field,copy,nodesStage,frontStage,packet,fieldHeader;
  const objects=[],entry={name,profile:'native-observed-front-point-v1',actualPopulation:ctx.expectedCount,capacity:ctx.sim.CAP,kind:ctx.kind,ptR:ctx.renderer.ptR,declaration,fieldPlan,nativePlan,sourceIdentity:base.source.identity,ledger:{...H.budget(ctx),proxyResidentBytes:ctx.owner.residentBytes,additionalStageBytes:extraStage,combinedResidentBytes:H.budget(ctx).materialResidentBytes+ctx.owner.residentBytes+ctx.oracleResident,combinedSimultaneousBytes:H.budget(ctx).materialSimultaneousBytes+ctx.owner.residentBytes+ctx.oracleResident+ctx.oracleStage,driverMemoryMeasured:false}};
  ctx.evidence.push(entry);
  try{
    field=await InkFieldGpu3D.create(ctx.device,ctx.gate,lease,fieldPlan,()=>ownerBudget(ctx,fieldResident));
    native=await InkNativeFrontGpu3D.create(ctx.device,ctx.gate,lease,nativePlan,()=>ownerBudget(ctx,nativeResident));
    await native.prepare(base.inputs,ctx.renderer.pipeSph,ctx.renderer.bgSph);
    await checkedMaterialAllocation3D(ctx.device,()=>{nodesStage=ctx.device.createBuffer({label:'m5.native.harness.nodes-stage',size:NODE_BYTES,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});objects.push(nodesStage);frontStage=ctx.device.createBuffer({label:'m5.native.harness.full-front-stage',size:2*S,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});objects.push(frontStage);},()=>objects.forEach(o=>o.destroy()));
    const inputs=await H.ensureOwner(ctx,lease);copy=await H.createObservationCopy(ctx,inputs);
    ctx.sim.withInkRenderSource(lease,source=>ctx.renderer.frame(ctx.sim.N,ctx.sim.materialSeconds,H.envFor(ctx),99,{
      gate:ctx.gate,lease,source,preflight:i=>ctx.owner.preflight(i),encode:(e,p)=>{packet=p;ctx.owner.encode(e,p);field.encode(e,p.source);H.encodeObservation(ctx,copy,e,p,lease);}
    },native.frameRequest(captureQueries)));
    const frozen=await finishCopy(ctx,lease,copy,packet);copy=null;
    entry.raw=await H.archive(name+'-native-actual-inputs',frozen.raw);entry.layout=frozen.layout;entry.uniforms=frozen.uniforms;entry.identity=frozen.identity;
    entry.exactUniforms=await archiveUniforms(name+'-native',frozen.uniforms);
    const diagnostic=await ctx.owner.readDiagnostics(lease);check(diagnostic.status==='complete'&&diagnostic.faultFlags===0,'Native source census must remain valid');
    const result=await native.readQueries(lease);entry.publication=serializablePublication(result.publication);
    check(!entry.publication.actualPipelineIsLegacy&&entry.publication.submitted&&result.publication.bg===ctx.renderer.bgSph,'Actual submitted instrumented producer/BG required');
    entry.queryRaw=await H.archive(name+'-native-sparse-tags',result.rawWords.buffer.slice(result.rawWords.byteOffset,result.rawWords.byteOffset+result.rawWords.byteLength));
    entry.queryWords=result.queries.map(q=>({pixel:q.pixel,tagWords:Array.from(q.tagWords),target0HalfWords:Array.from(q.target0HalfWords)}));
    entry.diagnostics={...result.diagnostics,publication:undefined,words:result.diagnostics.words?Array.from(result.diagnostics.words):undefined};
    native.withCopies(lease,(a,b,p)=>{check(p.isCurrent(),'Native full-front publication current');const e=ctx.device.createCommandEncoder();e.copyBufferToBuffer(a,0,frontStage,0,S);e.copyBufferToBuffer(b,0,frontStage,S,S);ctx.device.queue.submit([e.finish()]);});
    await frontStage.mapAsync(GPUMapMode.READ);check(result.publication.isCurrent(),'Native publication before mapped fullfront');guard(ctx,lease,packet);const frontRaw=frontStage.getMappedRange().slice(0);frontStage.unmap();entry.frontRaw=await H.archive(name+'-full-native-and-legacy-front',frontRaw);
    const front=new Uint8Array(frontRaw);let differingWords=0,admittedPixels=0;
    const frontU=new Uint32Array(frontRaw);for(let y=0;y<ctx.renderer.fh;y++)for(let x=0;x<ctx.renderer.fw;x++){const at=(y*(S/ctx.renderer.fh)+8*x)/4,ref=at+S/4;for(let c=0;c<2;c++)if(frontU[at+c]!==frontU[ref+c])differingWords++;if(frontU[at+1]>>>16===0x3c00)admittedPixels++;}
    void front;entry.fullFrontComparison={pixels:ctx.renderer.fw*ctx.renderer.fh,differingWords,admittedPixels,bitExact:differingWords===0,paddingExcluded:true};
    if(capture){const current=await captureFinal(ctx,lease,packet,name+'-native-final-clear');entry.clearFinalComparison={legacy:finalLegacy.archive,native:current.archive,width:current.width,height:current.height,format:current.format,bitExact:current.format===finalLegacy.format&&eq(current.packed,finalLegacy.packed),differentBytes:current.packed.reduce((s,v,i)=>s+(v!==finalLegacy.packed[i]?1:0),0)};}
    const source=sourceOf(ctx,frozen),params=observedProxyParameters(frozen.uniforms),draw=frozen.fields.draw??inputs.draw.args;
    for(const key of ['sph','env','r'])check(eq(rawWords(new Float32Array(frozen.uniforms[key])),rawWords(new Float32Array(base.frozen.uniforms[key]))),'Same declared '+key+' uploads');
    const expected=referenceDescriptors({parts:frozen.fields.parts,g:frozen.fields.g,index:frozen.fields.index,wave:frozen.fields.wave,capacity:ctx.sim.CAP,instanceCount:draw[1],parameters:params});
    entry.currentDescriptors=compareDescriptors(decodeDescriptorPacket(frozen.fields.packetRaw,ctx.sim.CAP),expected,params,source);
    entry.pixels=auditNativeFrontPixels({declaration,result,source,expected,params,draw,index:frozen.fields.index});
    field.withField(lease,header=>{fieldHeader=header;});
    const selection=declareNativeFrontNodes({pixels:entry.pixels,fieldPlan,sourceIdentity:source.identity,fieldRevision:fieldHeader.fieldRevision});entry.selection=selection;
    await window.saveM5ProxyMetadata(name+'-raw-and-nodes-before-ab',{...entry,selectedBeforeAB:true});
    const fieldDiagnostic=await field.readDiagnostics(lease);check(fieldDiagnostic.status==='complete'&&fieldDiagnostic.faultFlags===0,'Field requires complete matching source');
    field.withField(lease,header=>{check(header.fieldRevision===selection.fieldRevision,'Same field revision for sparse coins');const e=ctx.device.createCommandEncoder();for(const n of selection.nodes)e.copyTextureToBuffer({texture:header.texture,origin:n.xyz},{buffer:nodesStage,offset:n.offset,bytesPerRow:256,rowsPerImage:1},[1,1,1]);ctx.device.queue.submit([e.finish()]);});
    await nodesStage.mapAsync(GPUMapMode.READ);guard(ctx,lease,packet);check(result.publication.isCurrent(),'Native identity before mapped coins');
    let nodeRaw;field.withField(lease,current=>{check(current.texture===fieldHeader.texture&&current.fieldRevision===selection.fieldRevision&&Object.keys(fieldHeader.identity).every(k=>current.identity[k]===fieldHeader.identity[k]),'Current field owner/source/texture before mapped coins');nodeRaw=nodesStage.getMappedRange().slice(0);});
    nodesStage.unmap();entry.nodeRaw=await H.archive(name+'-sparse-eight-coins',nodeRaw);
    entry.support=auditNativeFrontSupport({selection,pixels:entry.pixels,nodeWords:new Uint32Array(nodeRaw),source,fieldIdentity:{identity:fieldHeader.identity,fieldRevision:fieldHeader.fieldRevision,domain:fieldPlan.domain,grid:selection.grid}});
    entry.useful=entry.pixels.pixels.some(p=>p.qualified)&&entry.support.usefulNodalAcquisition&&entry.support.counts.completePointComparisons>0&&entry.support.ok;
    entry.qualification={observedNewFrontPoint:entry.useful,nativeLegacyWinner:false,nativeRay:false,back:false,G:false,O:false,appearance:false,application:false,h28Unchanged:true};
    await window.saveM5ProxyMetadata(name+'-observed-before-assert',entry);
    check(entry.fullFrontComparison.bitExact,'Instrumentation changed whole native target0 values');check(!capture||entry.clearFinalComparison.bitExact,'Instrumentation changed actual final clear image');check(entry.currentDescriptors.ok&&entry.pixels.ok&&entry.support.ok,'Independent current descriptor/provenance or sparse field oracle failed');
    entry.ok=true;await window.saveM5ProxyMetadata(name+'-complete',entry);return entry;
  }finally{
    if(copy)H.releaseObservation(ctx,copy);for(const o of objects){try{o.unmap();}catch{}o.destroy();}native?.destroy();field?.destroy();
    ctx.oracleResident-=nativeResident+fieldResident;ctx.oracleStage-=extraStage;
  }
}
async function caseRun(device,count,kind){
  const ctx=await H.makeContext(device,count,{kind,guide:kind==='hybrid'}),shaderObserver=observeShaders(ctx),observations=[];ctx.renderer.temporalWeight=0;
  let result;
  try{
    const startB=ctx.instrument.buffers.length,startT=ctx.instrument.textures.length,startP=ctx.instrument.passes.length;ctx.renderer.frame(ctx.sim.N,ctx.sim.materialSeconds,H.envFor(ctx));await device.queue.onSubmittedWorkDone();
    check(!ctx.instrument.buffers.slice(startB).some(r=>r.label.includes('native'))&&!ctx.instrument.textures.slice(startT).some(r=>r.label.includes('native'))&&!ctx.instrument.passes.slice(startP).some(r=>r.label.includes('native')),'Default renderer allocated native diagnostic resources');
    for(const radius of [15,32]){ctx.renderer.ptR=radius;observations.push(await H.leased(ctx,lease=>observation(ctx,lease,kind+'-'+count+'-r'+radius+'-clear',{capture:true})));}
    const command=await H.color(ctx,kind+'-'+count+'-native');
    for(const radius of [15,32]){ctx.renderer.ptR=radius;observations.push(await H.leased(ctx,lease=>observation(ctx,lease,kind+'-'+count+'-r'+radius+'-ink')));}
    check(ctx.oracleResident===0&&ctx.oracleStage===0,'All root diagnostic reservations must be released');
    for(let i=0;i<2;i++)if(observations[i].queryWords&&observations[i+2].queryWords)check(eq(observations[i].queryWords.flatMap(q=>q.tagWords),observations[i+2].queryWords.flatMap(q=>q.tagWords))&&observations[i].frontRaw.sha256===observations[i+2].frontRaw.sha256,'Real ink injection changed native geometry');
    result={name:kind+'-'+count,ok:true,command,observations,offZeroNativeResources:true,usefulObservations:observations.filter(o=>o.useful).length,materialSeconds:ctx.sim.materialSeconds,memoryReservations:ctx.reservations,nativeDeviceLimits:{maxColorAttachments:device.limits.maxColorAttachments,maxColorAttachmentBytesPerSample:device.limits.maxColorAttachmentBytesPerSample,maxInterStageShaderVariables:device.limits.maxInterStageShaderVariables,requiredColorBytesPerSample:24,formats:['rgba16float','rgba32uint'],newDeviceLimitsRequested:false}};return result;
  }finally{
    let flushError;try{await shaderObserver.flush();}catch(error){flushError=error;}finally{shaderObserver.restore();try{await H.dispose(ctx);}finally{ctx.instrument.restore();}}
    if(result){result.sources=shaderObserver.sources;result.acquiredSources=ctx.instrument.sources;result.buffers=ctx.instrument.buffers;result.textures=ctx.instrument.textures;result.cleanup={privateBuffersDestroyed:ctx.instrument.buffers.filter(r=>r.label.includes('native')||r.label==='ink3d.AB'||r.label.startsWith('ink3d.')).every(r=>r.destroyed),privateTexturesDestroyed:ctx.instrument.textures.filter(r=>r.label.includes('native')||r.label==='ink3d.AB').every(r=>r.destroyed),rootReservedResident:ctx.oracleResident,rootReservedStage:ctx.oracleStage};check(result.cleanup.privateBuffersDestroyed&&result.cleanup.privateTexturesDestroyed,'Native private resources not destroyed');}
    if(flushError)throw flushError;
  }
}
export async function runNativeFront(){
  const report={ok:false,cases:[],qualification:{frontPoints:false,back:false,nativeLegacyWinner:false,nativeRay:false,G:false,O:false,appearance:false,application:false},userAgent:navigator.userAgent};
  try{for(const count of [600,12000])for(const kind of ['ssfr','hybrid']){console.log('N1 begin '+kind+' '+count);report.cases.push(await withFreshProxyDevice('native-'+kind+'-'+count,device=>caseRun(device,count,kind)));}report.ok=true;report.qualification.frontPoints=report.cases.every(c=>c.usefulObservations>0);}catch(error){report.failure=error.stack||String(error);report.failureEvidence=error.m5Evidence;report.hardware=error.m5Hardware;}
  return report;
}
