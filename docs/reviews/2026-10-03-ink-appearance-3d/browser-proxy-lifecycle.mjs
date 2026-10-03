// M5-P fault/lifecycle extension only. No expected geometry or changed product WGSL.
import {InkProxyGpu3D,inkProxyResourcePlan3D} from '/src/inkProxyGpu3d.ts';
import {checkedMaterialAllocation3D} from '/src/fluidMaterialGpu3d.ts';
import {proxyHarness as H,withFreshProxyDevice} from './browser-proxy-probe.mjs';
const MIB=1024*1024;
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
const outcome=promise=>promise.then(value=>({ok:true,status:value?.status}),error=>({ok:false,error:H.errorOf(error)}));
const refused=(result,reason)=>!result.ok&&(result.error.reason===reason||reason==='aborted'&&result.error.name==='AbortError');
function effects(ctx){return{buffers:ctx.instrument.buffers.length,writes:ctx.instrument.writes.length,submits:ctx.lifecycleSubmits};}
function sameEffects(a,b){return a.buffers===b.buffers&&a.writes===b.writes&&a.submits===b.submits;}
async function evidence(ctx,name,phase,value){const entry={name,phase,...value};ctx.evidence.push(entry);await window.saveM5ProxyMetadata(name+'-'+phase,entry);return entry;}
async function inContext(device,name,run,{guide=false}={}){
  const ctx=await H.makeContext(device,600,{kind:guide?'hybrid':'ssfr',guide});const submit=device.queue.submit;
  ctx.lifecycleSubmits=0;device.queue.submit=function(...args){ctx.lifecycleSubmits++;return submit.apply(this,args);};
  let value,failure;
  try{value=await H.leased(ctx,lease=>run(ctx,lease));}
  catch(error){failure=error;error.m5Evidence={name,observations:ctx.evidence,allocations:ctx.instrument.buffers,reservations:ctx.reservations};}
  finally{device.queue.submit=submit;try{await H.dispose(ctx);}catch(error){failure??=error;}}
  const owned=ctx.instrument.buffers.filter(b=>b.label.startsWith('ink3d.proxy')||b.label.startsWith('m5.proxy.oracle')||b.label==='m5.proxy.lifecycle.budget-filler');
  await evidence(ctx,name,'cleanup-before-assert',{owned,oracleResident:ctx.oracleResident,oracleStage:ctx.oracleStage,ownerResident:ctx.owner?.residentBytes||0});
  if(failure)throw failure;
  H.check(owned.every(b=>b.destroyed)&&ctx.oracleResident===0&&ctx.oracleStage===0&&(ctx.owner?.residentBytes||0)===0,'Whole proxy or diagnostic reservation survived cleanup');
  return value;
}
/** Raw source, uniforms and full packet copied after extraction, same encoder. */
async function acquire(ctx,lease,name,tamper){
  const inputs=await H.ensureOwner(ctx,lease);
  await evidence(ctx,name,'intent-before-frame',{inputs:H.manifestInputs(inputs),faultInjection:tamper?.intent||null});
  if(tamper)tamper.apply(inputs);
  const copy=await H.createObservationCopy(ctx,inputs);let frozen;
  try{ctx.sim.withInkRenderSource(lease,source=>ctx.renderer.frame(ctx.sim.N,ctx.sim.materialSeconds,H.envFor(ctx),99,{gate:ctx.gate,lease,source,
    preflight:i=>ctx.owner.preflight(i),encode:(encoder,packet)=>{ctx.owner.encode(encoder,packet);H.encodeObservation(ctx,copy,encoder,packet,lease);}}));
    frozen=await H.finishObservation(ctx,copy);
  }catch(error){H.releaseObservation(ctx,copy);throw error;}
  const raw=await H.archive(name+'-source-packet-before-assert',frozen.raw),uniforms=new Float32Array(80);
  uniforms.set(frozen.uniforms.sph,0);uniforms.set(frozen.uniforms.env,16);uniforms.set(frozen.uniforms.r,48);
  const uniformCopiesRaw=await H.archive(name+'-actual-upload-host-uniforms',uniforms.buffer);
  await evidence(ctx,name,'raw-before-assert',{raw,layout:frozen.layout,identity:frozen.identity,uniforms:frozen.uniforms,uniformCopiesRaw,
    uniformCopiesProvenance:'host f32 copies of actual uploads, not GPU readback; binary preserves signed zero',
    uniformByteLayout:[{key:'sph',offset:0,bytes:64},{key:'env',offset:64,bytes:128},{key:'r',offset:192,bytes:128}],
    plan:ctx.owner.plan,reservations:ctx.reservations});
  return{inputs,frozen};
}
async function fault(device,name,type){return inContext(device,name,async(ctx,lease)=>{
  const tamper=type==='alive'?{intent:{target:'actual canonical alive[0]',word:2,expectedGlobalBit:1024},apply:i=>ctx.device.queue.writeBuffer(i.source.alive,0,new Uint32Array([2]))}
    :type==='draw'?{intent:{target:'actual indirect vertexCount',word:7,expectedGlobalBit:4096},apply:i=>ctx.device.queue.writeBuffer(i.draw.buffer,0,new Uint32Array([7]))}
      :{intent:{target:'actual M4 GPU state fault word',word:1,expectedGlobalBit:2048},apply:i=>ctx.device.queue.writeBuffer(i.source.materialStateGPU,4,new Uint32Array([1]))};
  await acquire(ctx,lease,name,tamper);let rawPackage;
  ctx.owner.withDescriptors(lease,buffer=>{rawPackage=buffer;});
  const diagnostic=await ctx.owner.readDiagnostics(lease),raw=await H.archive(name+'-actual-fault-diagnostic',diagnostic.words.buffer.slice(0));
  const result=await evidence(ctx,name,'diagnostic-before-assert',{raw,words:Array.from(diagnostic.words),status:diagnostic.status,faultFlags:diagnostic.faultFlags});
  H.check(diagnostic.status==='faulted'&&(diagnostic.faultFlags&tamper.intent.expectedGlobalBit)!==0,'Expected GPU flag missing '+name);
  // Deliberate diagnostic-only fault erase: test a known host latch, not geometry.
  await evidence(ctx,name,'old-zero-intent-before-write',{target:'borrowed private diagnostic word1 only',word:0,knownFaultFlags:diagnostic.faultFlags});
  ctx.device.queue.writeBuffer(rawPackage,4,new Uint32Array([0]));
  const oldZero=await ctx.owner.readDiagnostics(lease),oldRaw=await H.archive(name+'-controlled-zero-diagnostic',oldZero.words.buffer.slice(0));
  const delivered=await outcome(ctx.owner.readDescriptors(lease));let encoded;
  try{ctx.owner.preflight(H.borrowInputs(ctx,lease));encoded={ok:true};}catch(error){encoded={ok:false,error:H.errorOf(error)};}
  await evidence(ctx,name,'sticky-before-assert',{oldRaw,rawFaultWord:oldZero.words[1],status:oldZero.status,faultFlags:oldZero.faultFlags,delivered,encoded});
  H.check(oldZero.words[1]===0&&oldZero.status==='faulted'&&oldZero.faultFlags===diagnostic.faultFlags,'Old zero cleared known fault');
  H.check(refused(delivered,'faulted')&&refused(encoded,'faulted'),'Faulted owner delivered or admitted another frame');
  return{name,ok:true,diagnostic:result,stickyHostFault:true,fixtureInjectionOnly:true,unexpectedErrorsExpected:0};
});}
async function allocationScope(device,name){return inContext(device,name,async(ctx,lease)=>{
  await evidence(ctx,name,'intent-before-allocation',{target:'candidate package createBuffer usage',injectedUsage:0,expected:'validation scope rejection, no uncaptured error'});
  const before=effects(ctx),create=device.createBuffer;let hit=0;
  device.createBuffer=function(desc){if(desc.label==='ink3d.proxy.package'&&hit++===0)return create.call(this,{...desc,usage:0});return create.call(this,desc);};
  let result;try{result=await outcome(InkProxyGpu3D.create(device,ctx.gate,lease,ctx.sim.CAP,()=>H.budget(ctx)).then(owner=>{ctx.owner=owner;return owner;}));}finally{device.createBuffer=create;}
  const candidates=ctx.instrument.buffers.slice(before.buffers),after=effects(ctx);
  await evidence(ctx,name,'scope-result-before-assert',{result,candidates,before,after,materialState:ctx.sim.materialState});
  H.check(hit===1&&!result.ok,'Controlled invalid candidate escaped scopes');
  H.check(candidates.length===3&&candidates.every(b=>b.destroyed),'Rejected candidate leaked owned buffers');
  H.check(after.writes===before.writes&&after.submits===before.submits&&ctx.sim.materialState.enabled&&!ctx.sim.materialState.faulted,'Allocation failure changed source');
  return{name,ok:true,scopedValidationFailure:true,OOMClaim:false,unexpectedErrorsExpected:0};
});}
async function budgetCase(device,name,fullRead){return inContext(device,name,async(ctx,lease)=>{
  if(fullRead)await acquire(ctx,lease,name);
  const material=ctx.sim.materialState.residentBytes,plan=ctx.owner?.plan||inkProxyResourcePlan3D(ctx.sim.CAP,device.limits.minUniformBufferOffsetAlignment);
  const bytes=fullRead?64*MIB-material-plan.residentBytes-plan.packageBytes+4:32*MIB-material-plan.residentBytes+4;
  await evidence(ctx,name,'reservation-intent-before-allocation',{bytes,kind:fullRead?'real unrelated staging buffer':'real unrelated resident buffer',reservedByHarness:true,expectedRefusal:'budget'});
  H.check(bytes>0&&bytes<=device.limits.maxBufferSize,'Filler reservation exceeds actual device limit');
  H.reserveOracle(ctx,fullRead?0:bytes,fullRead?bytes:0);let filler;
  try{filler=await checkedMaterialAllocation3D(device,()=>device.createBuffer({label:'m5.proxy.lifecycle.budget-filler',size:bytes,
      usage:fullRead?GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),candidate=>candidate?.destroy());
    const before=effects(ctx),result=await outcome(fullRead?ctx.owner.readDescriptors(lease):InkProxyGpu3D.create(device,ctx.gate,lease,ctx.sim.CAP,()=>H.budget(ctx)).then(owner=>{ctx.owner=owner;return owner;})),after=effects(ctx);
    await evidence(ctx,name,'refusal-before-assert',{before,after,result,fillerBytes:filler.size,plan,reservations:ctx.reservations});
    H.check(refused(result,'budget')&&sameEffects(before,after),'Budget refusal happened after allocation/write/submit');
    return{name,ok:true,realFillerBytes:bytes,fullStagingAdmission:fullRead,refusalBeforeEffects:true};
  }finally{filler?.destroy();ctx.oracleResident-=fullRead?0:bytes;ctx.oracleStage-=fullRead?bytes:0;}
});}
/** Hold only AFTER the real full descriptor map has resolved and been archived. */
function holdDescriptorMap(ctx,name){
  const create=ctx.device.createBuffer,ready=deferred(),release=deferred();let stage,held=false,rangeCalls=0;
  ctx.device.createBuffer=function(desc){const buffer=create.call(this,desc);
    if(desc.label==='ink3d.proxy.descriptor-stage'){
      stage=buffer;const map=buffer.mapAsync.bind(buffer),range=buffer.getMappedRange.bind(buffer);
      buffer.getMappedRange=(...args)=>{rangeCalls++;return range(...args);};
      buffer.mapAsync=async(...args)=>{try{await map(...args);held=true;const raw=buffer.getMappedRange().slice(0);
        const artifact=await H.archive(name+'-actually-mapped-package-before-invalidation',raw);
        ready.resolve({artifact,bytes:raw.byteLength,mapState:buffer.mapState,rangeCalls});await release.promise;
      }catch(error){ready.reject(error);throw error;}};
    }return buffer;
  };
  return{ready:ready.promise,release:()=>release.resolve(),restore:()=>{ctx.device.createBuffer=create;release.resolve();},get stage(){return stage;},get held(){return held;},get rangeCalls(){return rangeCalls;}};
}
async function mapCase(device,name,action,{guide=false,expected='stale'}={}){return inContext(device,name,async(ctx,lease)=>{
  await acquire(ctx,lease,name);const controller=new AbortController(),hold=holdDescriptorMap(ctx,name);
  const read=outcome(ctx.owner.readDescriptors(lease,controller.signal));let mapped;
  try{mapped=await Promise.race([hold.ready,read.then(result=>{throw Object.assign(Error('Descriptor read settled before a completed held map'),{m5EarlyRead:result});})]);
    await evidence(ctx,name,'intent-after-real-map-before-invalidation',{action,expected,mapped,ownerResident:ctx.owner.residentBytes,
      ownerSimultaneous:ctx.owner.simultaneousBytes,source:ctx.sim.materialState});
    if(action==='invalidate-owner'){
      const before=effects(ctx),readBusy=await outcome(ctx.owner.readDiagnostics(lease));let frameBusy;
      try{ctx.sim.withInkRenderSource(lease,source=>ctx.renderer.frame(ctx.sim.N,ctx.sim.materialSeconds,H.envFor(ctx),99,{gate:ctx.gate,lease,source,
        preflight:i=>ctx.owner.preflight(i),encode:(encoder,packet)=>ctx.owner.encode(encoder,packet)}));frameBusy={ok:true};}
      catch(error){frameBusy={ok:false,error:H.errorOf(error)};}
      const after=effects(ctx);await evidence(ctx,name,'exclusive-map-before-assert',{before,after,readBusy,frameBusy});
      H.check(refused(readBusy,'busy')&&refused(frameBusy,'busy')&&sameEffects(before,after),'Same lease admitted a concurrent read or frame during map');
    }
    let loss;
    switch(action){
      case 'invalidate-owner':ctx.owner.invalidateSource();break;
      case 'reset-source':await ctx.sim.resetPassiveInkWater(1,undefined,lease);break;
      case 'physical-publication':ctx.sim.step(1/120,false,true,lease);break;
      case 'renderer-rebind':ctx.renderer.attachParticles(ctx.sim.smoothBuf);break;
      case 'guide-publication':ctx.guide.waterLevel+=1;break;
      case 'source-close':ctx.sim.disposePassiveInk();break;
      case 'renderer-close':ctx.renderer.destroy();ctx.renderer.destroy=()=>{};break; // Cleanup already completed; avoid a second asset release.
      case 'owner-close':ctx.owner.destroy();break;
      case 'abort':controller.abort();break;
      case 'device-destroy':device.destroy();loss=await device.lost;break;
      default:throw Error('Unknown lifecycle action '+action);
    }
    const afterMutation={status:ctx.owner.status,resident:ctx.owner.residentBytes,simultaneous:ctx.owner.simultaneousBytes,loss:loss&&{reason:loss.reason,message:loss.message},mapState:hold.stage?.mapState};
    await evidence(ctx,name,'mutation-before-release',{afterMutation});hold.release();const result=await read;
    const stageRecord=ctx.instrument.labels.get(hold.stage),cleanup={stage:stageRecord,oracleResident:ctx.oracleResident,oracleStage:ctx.oracleStage,
      ownerResident:ctx.owner.residentBytes,ownerSimultaneous:ctx.owner.simultaneousBytes};
    await evidence(ctx,name,'delivery-before-assert',{result,cleanup,actualMapResolved:hold.held,rangeCalls:hold.rangeCalls,rangeCallsBeforeInvalidation:mapped.rangeCalls,afterMutation});
    H.check(hold.held&&mapped.bytes===ctx.owner.plan.packageBytes&&mapped.mapState==='mapped','Test did not hold a completed real descriptor map');
    H.check(refused(result,expected),'Old descriptor delivery accepted or wrong refusal '+name);
    H.check(hold.rangeCalls===mapped.rangeCalls,'Owner accessed mapped bytes after stale/abort/closure');
    H.check(stageRecord?.destroyed&&ctx.oracleResident===0&&ctx.oracleStage===0,'Held descriptor stage leaked');
    H.check(ctx.owner.simultaneousBytes===ctx.owner.residentBytes,'Owner staging reservation survived cleanup');
    if(action==='owner-close'||action==='device-destroy')H.check(afterMutation.resident===ctx.owner.plan.residentBytes&&ctx.owner.residentBytes===0,'Closed owner freed before cleanup or retained buffers afterwards');
    if(action==='device-destroy')H.check(loss?.reason==='destroyed','Test expected intentional device.destroy, not a hardware failure');
    return{name,ok:true,action,expected,actualMapResolved:true,artifact:mapped.artifact,cleanup,expectedDeviceLoss:action==='device-destroy'};
  }finally{hold.restore();await read;}
},{guide});}
export function proxyLifecycleCases(){return[
  {name:'proxy-scope-allocation',run:device=>allocationScope(device,'proxy-scope-allocation')},
  {name:'proxy-budget-resident',run:device=>budgetCase(device,'proxy-budget-resident',false)},
  {name:'proxy-budget-full-stage',run:device=>budgetCase(device,'proxy-budget-full-stage',true)},
  ...['alive','draw','material-state'].map(type=>({name:'proxy-gpu-fault-'+type,run:device=>fault(device,'proxy-gpu-fault-'+type,type)})),
  ...['invalidate-owner','reset-source','physical-publication','renderer-rebind','guide-publication','source-close','renderer-close','owner-close','abort','device-destroy'].map(action=>({
    name:'proxy-held-map-'+action,run:device=>mapCase(device,'proxy-held-map-'+action,action,{guide:action==='guide-publication',expected:['owner-close','abort','device-destroy'].includes(action)?'aborted':'stale'})})),
];}
export async function runProxyLifecycle(){const report={ok:false,scope:'faults-lifecycle',cases:[],qualification:{realScopes:false,realCompletedMaps:false,faults:false,geometry:false,support:false,G:false,O:false,application:false}};
  try{for(const test of proxyLifecycleCases())report.cases.push(await withFreshProxyDevice(test.name,device=>test.run(device)));report.ok=true;
    Object.assign(report.qualification,{realScopes:true,realCompletedMaps:true,faults:true});
  }catch(error){report.failure=H.errorOf(error);report.evidence=error.m5Evidence;}return report;
}
