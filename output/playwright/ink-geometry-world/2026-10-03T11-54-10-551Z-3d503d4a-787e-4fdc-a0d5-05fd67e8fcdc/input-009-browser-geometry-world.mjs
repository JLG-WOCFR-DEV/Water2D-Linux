// G1 only: real product owner and shared kernels. Historical recipes are not called.
import * as H from '../2026-10-03-ink-appearance-3d/browser-proxy-probe.mjs';
import {observedProxyParameters,referenceDescriptors,decodeDescriptorPacket,compareDescriptors,expectedRecordFlags} from '../2026-10-03-ink-appearance-3d/proxy-oracle.mjs';
import {InkGeometryGpu3D} from '/src/inkGeometryGpu3d.ts';
import {inkGeometryResourcePlan3D,packInkGeometryQueries3D,INK_GEOMETRY_STATUS_3D,INK_GEOMETRY_REASON_3D} from '/src/inkGeometry3d.ts';
import {checkedMaterialAllocation3D} from '/src/fluidMaterialGpu3d.ts';
import {declareGeometrySegments,geometryReference,decodeGeometryDescriptorWords,decodeGeometryQueryWords,compareGeometryBuild,compareGeometryQueries} from './geometry-oracle.mjs';
const statusNames=Object.fromEntries(Object.entries(INK_GEOMETRY_STATUS_3D).map(([k,v])=>[v,k]));
const reasonNames=Object.fromEntries(Object.entries(INK_GEOMETRY_REASON_3D).map(([k,v])=>[v,k]));
export const sameWords=(a,b)=>a.byteLength===b.byteLength&&new Uint32Array(a.buffer,a.byteOffset,a.byteLength/4).every((v,i)=>v===new Uint32Array(b.buffer,b.byteOffset,b.byteLength/4)[i]);
export function geometryShaders(device){
  const original=device.createShaderModule,pending=[],records=[];
  device.createShaderModule=function(descriptor){if(String(descriptor.label).startsWith('ink3d.geometry.')){const record={label:descriptor.label};records.push(record);pending.push(window.saveM5ProxySource(descriptor.label.replaceAll('.','-'),String(descriptor.code)).then(a=>{record.artifact=a;}));}return original.call(device,descriptor);};
  return{records,flush:()=>Promise.all(pending),restore:()=>{device.createShaderModule=original;}};
}
export async function createGeometry(ctx,lease,{capacity=ctx.sim.CAP,budgetScale=1,queryCapacity=64}={}){
  const plan=inkGeometryResourcePlan3D(capacity,{budgetScale,queryCapacity},ctx.device.limits.minUniformBufferOffsetAlignment);
  H.reserveOracle(ctx,plan.residentBytes,0);let owner,released=false;
  const budget=()=>({materialResidentBytes:ctx.sim.materialState.residentBytes,materialSimultaneousBytes:ctx.sim.materialState.residentBytes,
    otherResidentBytes:ctx.oracleResident-plan.residentBytes+(ctx.owner?.residentBytes||0),otherSimultaneousBytes:ctx.oracleResident-plan.residentBytes+(ctx.owner?.residentBytes||0)+ctx.oracleStage});
  try{owner=await InkGeometryGpu3D.create(ctx.device,ctx.gate,lease,plan,budget);}catch(e){ctx.oracleResident-=plan.residentBytes;throw e;}
  return{owner,plan,destroy(){if(released)return;owner.destroy();ctx.oracleResident-=plan.residentBytes;released=true;}};
}
export async function packageStage(ctx,geometry){
  const bytes=geometry.plan.packageBytes;H.reserveOracle(ctx,0,bytes);let stage,released=false;
  const release=()=>{if(released)return;released=true;try{stage?.unmap();}catch{}stage?.destroy();ctx.oracleStage-=bytes;};
  try{await checkedMaterialAllocation3D(ctx.device,()=>{stage=ctx.device.createBuffer({label:'g1.geometry-full-package-stage',size:bytes,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});return stage;},release);return{bytes,stage,release};}catch(e){release();throw e;}
}
export function copyGeometryStage(geometry,stage,encoder,lease){geometry.owner.withGeometry(lease,(buffer,publication)=>{stage.publication=publication;stage.revision=publication.geometryRevision;encoder.copyBufferToBuffer(buffer,0,stage.stage,0,geometry.plan.packageBytes);});}
function guardPackage(ctx,geometry,stage,lease){ctx.gate.check(lease);H.check(stage.publication?.isCurrent()&&stage.publication.geometryRevision===stage.revision&&geometry.owner.geometryRevision===stage.revision&&stage.publication.packet.source.isCurrent(true),'G full-package stage attribution stale');}
export function decodeNodes(words,plan){const f=new Float32Array(words.buffer,words.byteOffset,words.length),start=plan.nodeOffset/4;return Array.from({length:plan.nodeCount},(_,i)=>{const o=start+8*i;return{min:Array.from(f.subarray(o,o+3)),count:words[o+3],max:Array.from(f.subarray(o+4,o+7)),flags:words[o+7]};});}
export function diagnosticView(diagnostic,words,plan){return{current:diagnostic.publication.isCurrent(),faultFlags:diagnostic.faultFlags,geometryRevision:diagnostic.publication.geometryRevision,submittedGeometryRevision:words[14],componentStatus:diagnostic.componentStatus,
  capacity:words[11],drawCount:words[3],valid:words[4],absent:words[5],invalid:words[6],outside:words[7],nodeCount:words[10],nodeLeafCount:words[78],matrixUnsupported:words[8],clipUnresolved:words[9],emptyClipped:words[79],profile:diagnostic.publication.profile,liquidStatus:diagnostic.liquidStatus,visibilityStatus:diagnostic.visibilityStatus,expectedNodeCount:plan.nodeCount};}
function clipParameters(p){return{min:p.min,max:p.max,tapXZ:p.tapXZ,lip:p.lip};}
function querySummary(actual){return{queries:actual.length,complete:actual.filter(q=>q.componentStatus==='complete').length,unresolved:actual.filter(q=>q.componentStatus==='unresolved').length,unsupported:actual.filter(q=>q.componentStatus==='unsupported').length,
  useful:actual.filter(q=>q.componentStatus==='complete'&&q.count>0).length,maximumNodes:Math.max(0,...actual.map(q=>q.nodeVisits)),maximumLeaves:Math.max(0,...actual.map(q=>q.leafTests)),maximumSweeps:Math.max(0,...actual.map(q=>q.sweeps)),maximumRoots:Math.max(0,...actual.map(q=>q.rootIterations)),maximumComponents:Math.max(0,...actual.map(q=>q.count))};}
async function finishSourceObservation(ctx,copy,lease,packet){try{await copy.stage.mapAsync(GPUMapMode.READ);ctx.gate.check(lease);H.check(packet?.isCurrent()&&packet.source.isCurrent(true),'Source copy attribution stale');const raw=copy.stage.getMappedRange().slice(0),fields={};for(const e of copy.entries){const bytes=raw.slice(e.offset,e.offset+e.bytes);fields[e.key]=['pv','parts','g','wave'].includes(e.key)?new Float32Array(bytes):new Uint32Array(bytes);}ctx.gate.check(lease);H.check(packet.isCurrent()&&packet.source.isCurrent(true),'Source copy attribution changed');return{raw,fields,layout:copy.entries.map(({key,bytes,offset})=>({key,bytes,offset})),identity:copy.identity,uniforms:copy.uniforms};}finally{H.releaseObservation(ctx,copy);}}
/** Reads and archives the new query result before comparing it to a non-BVH oracle. */
export async function finishGeometry(ctx,geometry,stage,lease,name,reference){
  let words;try{await stage.stage.mapAsync(GPUMapMode.READ);guardPackage(ctx,geometry,stage,lease);words=new Uint32Array(stage.stage.getMappedRange().slice(0));guardPackage(ctx,geometry,stage,lease);}finally{stage.release();}
  const packageRaw=await H.archive(name+'-full-geometry-package',words.buffer),result=await geometry.owner.readQueries(lease);
  const queryRaw=await H.archive(name+'-query-results',result.words.buffer.slice(0)),diRaw=await H.archive(name+'-diagnostic',result.diagnostic.words.buffer.slice(0));
  const diagnostic=diagnosticView(result.diagnostic,words,geometry.plan),actual=decodeGeometryQueryWords(result.words,result.count,result.componentCapacity,{statusNames,reasonNames});
  const report={name,plan:{...geometry.plan},packageRaw,queryRaw,diRaw,diagnostic,queryRevision:result.queryRevision,queries:actual,summary:querySummary(actual),sourceIdentity:{...result.publication.packet.identity.source},reference:{...reference,bounds:undefined,referenceBoundsCount:reference.bounds.length},
    statusScope:'published proxies only; liquid unresolved, visibility not evaluated'};
  await window.saveM5ProxyMetadata(name+'-raw-before-assert',report);
  H.check(words.subarray(0,16).every((v,i)=>v===result.diagnostic.words[i]),'G package/DI differs');
  H.check(words[78]===geometry.plan.leafCount&&words[10]===geometry.plan.nodeCount,'Actual index dimensions differ');
  report.buildComparison=compareGeometryBuild({reference,nodes:decodeNodes(words,geometry.plan),diagnostic,identity:report.sourceIdentity});
  report.queryComparison=compareGeometryQueries({reference,actual,identity:report.sourceIdentity,diagnostic,queryRevision:result.queryRevision,budgetScale:geometry.plan.budgetScale});
  report.ok=report.buildComparison.ok&&report.queryComparison.ok;
  await window.saveM5ProxyMetadata(name+'-comparison-before-assert',report);
  H.check(report.ok,'Independent G1 comparison differs: '+JSON.stringify({build:report.buildComparison,query:report.queryComparison}));
  return{report,words,queryWords:result.words,actual,publication:result.publication};
}
async function inputSnapshot(ctx,lease,name){
  const inputs=await H.ensureOwner(ctx,lease),copy=await H.createObservationCopy(ctx,inputs);let frozen,packet;
  await window.saveM5ProxyMetadata(name+'-input-acquisition-intent',H.manifestInputs(inputs));
  try{ctx.sim.withInkRenderSource(lease,source=>ctx.renderer.frame(ctx.sim.N,ctx.sim.materialSeconds,H.envFor(ctx),99,{gate:ctx.gate,lease,source,preflight:i=>ctx.owner.preflight(i),encode:(e,p)=>{ctx.owner.encode(e,p);packet=p;H.encodeObservation(ctx,copy,e,p,lease);}}));frozen=await finishSourceObservation(ctx,copy,lease,packet);}catch(e){H.releaseObservation(ctx,copy);throw e;}
  const raw=await H.archive(name+'-input-acquisition',frozen.raw),params=observedProxyParameters(frozen.uniforms),draw=Array.from(frozen.fields.draw??inputs.draw.args),expected=referenceDescriptors({parts:frozen.fields.parts,g:frozen.fields.g,index:frozen.fields.index,wave:frozen.fields.wave,instanceCount:draw[1],capacity:ctx.sim.CAP,parameters:params});
  const full=H.rawSummary(ctx,frozen),records=Array.from({length:ctx.sim.CAP},(_,pi)=>({instanceIndex:pi,flags:0}));
  for(const d of expected)records[d.instanceIndex]={center:d.center.map(Math.fround),sc:Math.fround(d.sc),packedG:[d.G[0],d.G[1],d.G[2],d.G[4],d.G[5],d.G[8]],neighbors:d.neighbors,isolation:Math.fround(d.isolation),extents:(d.extents??[0,0,0]).map(Math.fround),code:d.code,slot:d.slot,weight:d.weight,instanceIndex:d.instanceIndex,flags:expectedRecordFlags(d,params,full.source)};
  const declaration=declareGeometrySegments({records,capacity:ctx.sim.CAP,drawCount:draw[1],clip:clipParameters(params)});declaration.inputAuthority='f32 canonization of independent draw-input reference; no G/query results';
  await window.saveM5ProxyMetadata(name+'-declared-before-any-g-query',{raw,identity:frozen.identity,layout:frozen.layout,uniforms:frozen.uniforms,draw,declaration});
  return{frozen,params,draw,declaration};
}
export async function observeGeometry(ctx,name,{double=true,retain=false,preparedGeometry}={}){return H.leased(ctx,async lease=>{
  const acquisition=await inputSnapshot(ctx,lease,name),queries=acquisition.declaration.queries,inputs=H.borrowInputs(ctx,lease);
  let nominal,twice,copy,completed=false;const all=[],stages=[];
  const report={name,declaration:acquisition.declaration,observations:[],input: H.manifestInputs(inputs)};ctx.evidence.push(report);
  try{
    nominal=preparedGeometry??await createGeometry(ctx,lease);all.push(nominal);if(double){twice=await createGeometry(ctx,lease,{budgetScale:2});all.push(twice);}
    for(const geometry of all){await geometry.owner.prepare(inputs);stages.push(await packageStage(ctx,geometry));}
    copy=await H.createObservationCopy(ctx,inputs);const queryInputs=packInkGeometryQueries3D(nominal.plan,queries);report.queryInputRaw=await H.archive(name+'-declared-query-input',queryInputs.buffer);
    let submittedPacket;
    ctx.sim.withInkRenderSource(lease,source=>ctx.renderer.frame(ctx.sim.N,ctx.sim.materialSeconds,H.envFor(ctx),99,{gate:ctx.gate,lease,source,preflight:i=>ctx.owner.preflight(i),encode:(e,p)=>{ctx.owner.encode(e,p);H.encodeObservation(ctx,copy,e,p,lease);},
      geometry:{preflight:i=>all.forEach(g=>g.owner.preflight(i)),encode:(e,p)=>{submittedPacket=p;ctx.owner.withDescriptors(lease,(data,current)=>{H.check(p===current,'Proxy hook packet differs');all.forEach((g,i)=>{g.owner.encodeBuild(e,data,p);g.owner.encodeQueries(e,queries,lease);copyGeometryStage(g,stages[i],e,lease);});});},submitted:e=>{all.forEach(g=>g.owner.submitted(e));}}}));
    const frozen=await finishSourceObservation(ctx,copy,lease,submittedPacket),raw=await H.archive(name+'-same-frame-source-proxy',frozen.raw),params=observedProxyParameters(frozen.uniforms),full=H.rawSummary(ctx,frozen),draw=Array.from(frozen.fields.draw??inputs.draw.args);
    const uniforms=new Float32Array(80);uniforms.set(frozen.uniforms.sph);uniforms.set(frozen.uniforms.env,16);uniforms.set(frozen.uniforms.r,48);
    Object.assign(report,{raw,uniformHostRaw:await H.archive(name+'-actual-upload-uniforms',uniforms.buffer),uniformHostOnly:true,uniforms:frozen.uniforms,sourceLayout:frozen.layout,identity:frozen.identity,liveCount:full.liveCount,Q:full.Q,draw,packetCurrent:submittedPacket.isCurrent(),memory:{geometryPlans:all.map(g=>({...g.plan})),proxyPlan:{...ctx.owner.plan},reservationSamples:ctx.reservations,simCapacity:ctx.sim.CAP,rendererResourcesSeparate:true,hostCopiesSeparate:true}});
    await window.saveM5ProxyMetadata(name+'-same-frame-before-comparisons',report);
    const proxy=decodeDescriptorPacket(frozen.fields.packetRaw,ctx.sim.CAP),expected=referenceDescriptors({parts:frozen.fields.parts,g:frozen.fields.g,index:frozen.fields.index,wave:frozen.fields.wave,instanceCount:draw[1],capacity:ctx.sim.CAP,parameters:params});
    report.proxyComparison=compareDescriptors(proxy,expected,params,full.source);H.check(report.proxyComparison.ok,'Actual exhaustive proxy inputs differ');
    H.check(sameWords(acquisition.frozen.fields.packetRaw.subarray(64),frozen.fields.packetRaw.subarray(64)),'Input declaration proxy geometry changed before G');
    const records=decodeGeometryDescriptorWords(frozen.fields.packetRaw.subarray(64),ctx.sim.CAP),reference=geometryReference({records,capacity:ctx.sim.CAP,drawCount:draw[1],clip:clipParameters(params),queries,identity:frozen.identity.source});
    const results=[];for(let i=0;i<all.length;i++){const r=await finishGeometry(ctx,all[i],stages[i],lease,name+(i?'-double':'-nominal'),reference);H.check(sameWords(r.words.subarray(80,80+20*ctx.sim.CAP),frozen.fields.packetRaw.subarray(64)),'G descriptor copy differs');report.observations.push(r.report);results.push(r);}
    if(twice){const pairs=results[0].actual.map((q,i)=>{const d=results[1].actual[i],endpoints=q.componentStatus==='complete'&&d.componentStatus==='complete'?q.components.flatMap((c,j)=>['entry','exit'].map(side=>({j,side,nominal:[c[side].lo,c[side].hi],double:d.components[j]?[d.components[j][side].lo,d.components[j][side].hi]:null,intersect:Boolean(d.components[j]&&Math.max(c[side].lo,d.components[j][side].lo)<=Math.min(c[side].hi,d.components[j][side].hi))}))):[];return{i,nominal:q.componentStatus,double:d.componentStatus,counts:[q.count,d.count],endpoints,lengthIntersect:Math.max(q.length[0],d.length[0])<=Math.min(q.length[1],d.length[1])};});report.doubleComparison={pairs,nominalRefusalsPreserved:true,comparison:'direct overlap of endpoint and length enclosures; both separately contain independent exact reference'};for(const p of pairs)if(p.nominal==='complete')H.check(p.double==='complete'&&p.counts[0]===p.counts[1]&&p.endpoints.every(e=>e.intersect)&&p.lengthIntersect,'Double budgets changed a complete nominal topology/enclosure');}
    report.ok=true;report.qualification={actualFrame:true,exhaustiveDrawReference:true,proxyComponent:true,liquid:false,visibility:false,optics:false,application:false};await window.saveM5ProxyMetadata(name+'-complete',report);
    completed=true;return{report,frozen,geometryWords:results[0].words,queryWords:results[0].queryWords,declaration:acquisition.declaration,publication:results[0].publication,retainedGeometry:retain?nominal:undefined};
  }catch(e){e.m5Evidence={current:report,prior:ctx.evidence};throw e;}finally{if(copy)H.releaseObservation(ctx,copy);stages.forEach(s=>s.release());all.forEach(g=>{if(!(completed&&retain&&g===nominal))g.destroy();});}
});}
async function nominal(device,count,kind){const ctx=await H.makeContext(device,count,{kind,guide:kind==='hybrid'}),shaders=geometryShaders(device),report={name:'g1-'+kind+'-'+count,actualPopulation:count,observations:[],pairs:[]};try{
  const mark=ctx.instrument.buffers.length,passMark=ctx.instrument.passes.length;ctx.renderer.frame(ctx.sim.N,ctx.sim.materialSeconds,H.envFor(ctx));await device.queue.onSubmittedWorkDone();H.check(!ctx.instrument.buffers.slice(mark).some(b=>b.label.startsWith('ink3d.geometry'))&&!ctx.instrument.passes.slice(passMark).some(p=>p.label.startsWith('ink3d.geometry')),'OFF created geometry resources');report.offZeroGeometryResources=true;
  const clear=[];for(const radius of [15,32]){ctx.renderer.ptR=radius;const observed=await observeGeometry(ctx,report.name+'-r'+radius+'-clear');clear.push(observed);report.observations.push(observed.report);}
  report.injection=await H.color(ctx,report.name);for(const [i,radius]of[15,32].entries()){ctx.renderer.ptR=radius;const colored=await observeGeometry(ctx,report.name+'-r'+radius+'-ink'),before=clear[i];report.observations.push(colored.report);
    const checks={radius,sourceFields:['pv','alive','parts','g','index','wave','draw'].map(key=>({key,same:sameWords(before.frozen.fields[key],colored.frozen.fields[key])})),descriptorsSame:sameWords(before.frozen.fields.packetRaw.subarray(64),colored.frozen.fields.packetRaw.subarray(64)),clipsSame:sameWords(before.geometryWords.subarray(64,76),colored.geometryWords.subarray(64,76)),geometryNodesSame:sameWords(before.geometryWords.subarray(80),colored.geometryWords.subarray(80)),queriesSame:JSON.stringify(before.declaration)===JSON.stringify(colored.declaration),Q:[before.report.Q,colored.report.Q],velocityArchived:false};
    report.pairs.push(checks);await window.saveM5ProxyMetadata(report.name+'-r'+radius+'-pair-before-assert',checks);H.check(checks.sourceFields.every(c=>c.same)&&checks.descriptorsSame&&checks.clipsSame&&checks.geometryNodesSame&&checks.queriesSame,'Passive ink changed frozen geometry/input selection');H.check(checks.Q[0]===0&&checks.Q[1]>0,'Real injection did not change concentration');}
  H.check(report.observations.some(o=>o.observations[0].summary.useful>0),'No useful complete nominal G query for '+kind+'/'+count);report.ok=true;report.qualification={proxyComponent:true,geometryBitExactWithInk:true,liquid:false,visibility:false,nativeImage:false,performance:false};return report;
}catch(e){e.m5Evidence={...report,prior:ctx.evidence};throw e;}finally{try{await shaders.flush();report.shaderSources=shaders.records;}finally{shaders.restore();await H.dispose(ctx);}report.allocations={buffers:ctx.instrument.buffers,textures:ctx.instrument.textures,reservationsFinal:{resident:ctx.oracleResident,stage:ctx.oracleStage}};await window.saveM5ProxyMetadata(report.name+'-cleanup',report.allocations);H.check(!ctx.instrument.buffers.filter(b=>b.label.startsWith('ink3d.geometry')||b.label.startsWith('g1.')).some(b=>!b.destroyed)&&ctx.oracleResident===0&&ctx.oracleStage===0,'G1 cleanup/reservation leak');}}
export async function runGeometryWorld({scope}){const report={ok:false,scope,cases:[],historicalRecipesReplayed:false,qualification:{proxyComponent:false,liquid:false,visibility:false,optics:false,appearance:false,performance:false},userAgent:navigator.userAgent,platform:navigator.platform};H.check(navigator.gpu,'WebGPU unavailable');
  const run=async(name,use)=>{try{const result=await H.withFreshProxyDevice(name,use);report.cases.push(result);console.log(JSON.stringify({scope,name,ok:result.ok}));}catch(e){report.cases.push({name,ok:false,failure:H.errorOf(e),evidence:e.m5Evidence,hardware:e.m5Hardware});throw e;}};
  try{if(scope==='nominal'){for(const count of[600,12000])for(const kind of['ssfr','hybrid'])await run('g1-'+kind+'-'+count,d=>nominal(d,count,kind));report.qualification.proxyComponent=true;}
    else if(scope==='fixtures'){const {geometryFixtures}=await import('./browser-geometry-fixtures.mjs');await run('g1-finite-fixtures',geometryFixtures);report.qualification.syntheticSharedKernels=true;}
    else if(scope==='growth'){const {geometryGrowth}=await import('./browser-geometry-growth.mjs');await run('g1-real-growth-tail',geometryGrowth);report.qualification.growthTail=report.cases.every(c=>c.qualification?.growthTail);}
    else throw Error('Undeclared scope');report.ok=true;
  }catch(e){report.failure=H.errorOf(e);}return report;
}
