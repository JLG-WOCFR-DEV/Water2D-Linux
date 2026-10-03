// Deliberate isolated faulty orchestration/pipeline consumers. No product edit,
// no expected material/source writes. Every red is checked against frozen raw data.
import {MATERIAL_3D_WGSL} from '/src/fluidMaterialGpu3d.ts';
import {createSim,mixedPattern,snapshotRecords,oneStep} from './browser-probe.mjs';
import {StepTrace3D,decodeRecords} from './gpu-trace.mjs';
import {auditRawStep} from './audit-step.mjs';
import {auditPhysicalGather,doseF64,quantity,liveIndex} from './oracle.mjs';
const check=(v,m)=>{if(!v)throw Error(m);};
const accepted=r=>{check(r?.ok,'Material refusal '+JSON.stringify(r));return r;};
async function save(name,raw){let text='';const a=new Uint8Array(raw);for(let i=0;i<a.length;i+=16384)text+=String.fromCharCode(...a.subarray(i,i+16384));return window.saveM4Raw(name,btoa(text));}
async function archive(trace,name){const files={};for(const key of ['beforeB','sorted','beforeCompactB','final'])files[key]=await save(name+'-'+key.toLowerCase(),trace[key].raw);return files;}
async function largePure(sim){await sim.growCapacity(36000);sim.maxN=32768;await sim.fitBoxForParticleCount(32768);await sim.resetPassiveInkWater(1);
  const initial=await sim.getMaterialSnapshot();check(initial.liveCount===32768,'Large fault fixture not real32768');
  const trace=new StepTrace3D(sim,()=>sim.ink.current);trace.attach();const ids=new Set(initial.particleIds);
  try{sim.tap.on=true;sim.tap.rate=120;const birth=await oneStep(sim,trace,{emitter:0,knownIds:ids});sim.tap.on=false;check(birth.audit.total===32769&&birth.audit.born.length===1,'Large fault fixture did not cross32768 by true emitter');}
  finally{trace.detach();sim.tap.on=false;}await sim.syncTelemetry();return sim.getMaterialSnapshot();}
async function requireTerminal(sim,rawEvidence){const observations={rawEvidence,beforeValidationState:{...sim.materialState}};let result,snapshotError,stepError;
  try{result=await sim.validateMaterialState();observations.result=result;observations.afterValidationState={...sim.materialState};
    check(!result.ok&&result.reason==='faulted'&&sim.materialState.faulted,'Deliberate corruption did not produce terminal material fault');
    try{await sim.getMaterialSnapshot();}catch(e){snapshotError={reason:e.reason,message:e.message};}observations.snapshotError=snapshotError;
    try{sim.step(1/120,false,true);}catch(e){stepError={reason:e.reason,message:e.message};}observations.stepError=stepError;observations.afterRefusalState={...sim.materialState};
    check(snapshotError?.reason==='faulted'&&stepError?.reason==='faulted','Terminal epoch still published a snapshot or advanced');
    const oldEpoch=sim.materialState.epoch;await sim.resetPassiveInkWater(1);const fresh=await sim.getMaterialSnapshot();observations.recovery={oldEpoch,newEpoch:fresh.epoch,Q:fresh.QLive,liveCount:fresh.liveCount};observations.afterRecoveryState={...sim.materialState};
    check(fresh.epoch!==oldEpoch&&fresh.QLive===0&&!sim.materialState.faulted,'Reset did not recover corruption into new pure epoch');
    return{result,snapshotError,stepError,recovery:observations.recovery,diagnosticStates:{before:observations.beforeValidationState,validated:observations.afterValidationState,refused:observations.afterRefusalState,recovered:observations.afterRecoveryState},postSubmitPhysicalRollbackClaim:false};
  }catch(error){observations.lastObservedState={...sim.materialState};error.m4Evidence={terminalRequirement:observations};throw error;}}
export async function gatherFault(device,kind){const {sim}=await createSim(device,kind==='truncate32768'?12000:600);let trace,owner,originalGather,originalPass,originalOwnerPass;
  try{if(kind==='truncate32768')await largePure(sim);await mixedPattern(sim);const before=await sim.getMaterialSnapshot();owner=sim.ink;
    trace=new StepTrace3D(sim,()=>owner.current);trace.attach();originalGather=owner.encodeGridGather;originalPass=sim._pass;originalOwnerPass=owner.pass;let lateCalls=0,truncatedCalls=0;
    if(kind==='skip')owner.encodeGridGather=()=>{};
    else if(kind==='lateB'){owner.encodeGridGather=()=>{};sim._pass=function(e,name,...args){const result=originalPass.call(this,e,name,...args);if(name==='gridReorderB'){lateCalls++;originalGather.call(owner,e);}return result;};}
    else if(kind==='truncate32768')owner.pass=function(e,name,slot,one=false){if(name!=='gridGather')return originalOwnerPass.call(this,e,name,slot,one);
      truncatedCalls++;const p=e.beginComputePass();p.setPipeline(this.pipelines[name].pipeline);p.setBindGroup(0,this.resources.groups[name],[slot*this.stride]);p.dispatchWorkgroups(512);p.end();};
    else throw Error('Unknown gather fault');
    trace.begin();try{sim.step(1/120,false,true);}finally{trace.end();}
    const raw=await trace.read(),files=await archive(raw,'red-gather-'+kind.toLowerCase());let rawFailure;
    try{auditRawStep(raw,{nCells:sim._nc,emitterConcentration:0,knownIds:new Set(before.particleIds)});}catch(e){rawFailure=e.message;}
    check(rawFailure,'Faulty gather unexpectedly passed independent raw oracle');
    const pre=decodeRecords(raw.beforeB.fields),sorted=decodeRecords(raw.sorted.fields);let tupleAudit;try{tupleAudit=auditPhysicalGather(pre,sorted);}catch(e){tupleAudit={ok:false,error:e.message};}
    const moved=Array.from(raw.beforeB.fields.sidx.subarray(0,raw.beforeB.fields.gstart[sim._nc])).filter((slot,i)=>slot!==i).length;
    check(moved>0,'Fault fixture did not exercise nontrivial permutation');
    owner.encodeGridGather=originalGather;owner.pass=originalOwnerPass;sim._pass=originalPass;trace.detach();trace=undefined;
    let terminal,unchangedQuantity;
    if(kind==='lateB'){check(lateCalls===1&&!tupleAudit.ok,'Late-B fault did not discriminate physical coupling');const after=await sim.getMaterialSnapshot();
      unchangedQuantity=quantity(snapshotRecords(before))===quantity(snapshotRecords(after));check(unchangedQuantity,'Late-B discriminant unexpectedly changed Q');}
    else{check(kind!=='truncate32768'||truncatedCalls===1,'32k fault did not truncate actual gather');terminal=await requireTerminal(sim,{kind,rawFailure,tupleAudit,movedSlots:moved,lateCalls,truncatedCalls,actualLiveCount:before.liveCount,files,materialOwnerState:Array.from(raw.final.fields.materialOwnerState)});}
    return{kind,ok:true,expectedRed:true,rawFailure,tupleAudit,movedSlots:moved,unchangedQuantity,lateCalls,truncatedCalls,actualLiveCount:before.liveCount,files,terminal};
  }finally{if(owner){if(originalGather)owner.encodeGridGather=originalGather;if(originalOwnerPass)owner.pass=originalOwnerPass;}if(originalPass&&trace)sim._pass=originalPass;trace?.detach();sim.disposePassiveInk();}}
export async function journal256Fault(device){const {sim}=await createSim(device,12000);let owner,oldPipeline;
  try{await largePure(sim);await mixedPattern(sim);const before=await sim.getMaterialSnapshot(),oldQ=quantity(snapshotRecords(before)),index=32768;
    check(before.liveCount===32769,'Journal fault requires real contribution beyond32768');const command={epoch:before.epoch,center:Array.from(before.positions.subarray(index*4,index*4+3)),radius:24,dose01:.83},expected=doseF64(snapshotRecords(before),command);
    check(expected.changes.find(c=>c.id===before.particleIds[index])?.accepted>0,'Known last-block contribution absent');owner=sim.ink;oldPipeline=owner.pipelines.journal.pipeline;
    const needle='for(var i=t;i<(P.cap+63u)/64u;i+=256u){s+=blocks[i];}';check(MATERIAL_3D_WGSL.journal.includes(needle),'Frozen journal fault anchor changed');
    const code=MATERIAL_3D_WGSL.journal.replace(needle,'if(t<min(256u,(P.cap+63u)/64u)){s+=blocks[t];}');
    device.pushErrorScope('validation');let error;try{const module=device.createShaderModule({label:'m4-deliberate-old-256-block-journal',code}),info=await module.getCompilationInfo();check(!info.messages.some(m=>m.type==='error'),'Fault pipeline compile error');
      owner.pipelines.journal.pipeline=await device.createComputePipelineAsync({layout:device.createPipelineLayout({bindGroupLayouts:[owner.pipelines.journal.layout]}),compute:{module,entryPoint:'main'}});
    }finally{error=await device.popErrorScope();}check(!error,'Fault pipeline invalid before intended discriminant');
    accepted(sim.addInk(command));accepted(await sim.flushMaterialCommands());owner.pipelines.journal.pipeline=oldPipeline;
    const after=await sim.getMaterialSnapshot(),actual=liveIndex(snapshotRecords(after)),newQ=quantity(snapshotRecords(after));let cError=0;
    for(const c of expected.changes)cError=Math.max(cError,Math.abs(actual.get(c.id).c-c.afterF64));check(cError<=2e-6,'Journal red changed canonical injection');
    const ledgerDelta=after.ledger.injectedQ-before.ledger.injectedQ,canonicalDelta=newQ-oldQ,omitted=canonicalDelta-ledgerDelta;
    check(omitted>1e-5*Math.max(1,canonicalDelta),'Old256 final did not fail independent f64 Q gate');
    return{ok:true,expectedRed:true,name:'old-final-256-block-truncation',actualLiveCount:after.liveCount,actualCapacity:after.capacity,workgroup64Blocks:Math.ceil(after.capacity/64),knownLastSlot:index,knownLastBlock:Math.floor(index/64),canonicalDelta,ledgerDelta,omitted,cError,
      faultScope:'only journal pipeline ignores block offsets >=256; canonical dose and physical source unchanged',raw:{before:await save('red-journal-before',before.material.buffer.slice(0)),after:await save('red-journal-after',after.material.buffer.slice(0))}};
  }finally{if(owner&&oldPipeline)owner.pipelines.journal.pipeline=oldPipeline;sim.disposePassiveInk();}}
