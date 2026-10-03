// Real growth and distinct threshold epoch; no artificial live count or material writes.
import {createSim,mixedPattern,snapshotRecords,snapshotSummary,inject,oneStep} from './browser-probe.mjs';
import {StepTrace3D} from './gpu-trace.mjs';
import {auditGrowth,f32Bits} from './oracle.mjs';
import {resourceLedger} from './gpu-api.mjs';
const check=(v,m)=>{if(!v)throw Error(m);};const accepted=r=>{check(r?.ok,'Material refusal '+JSON.stringify(r));return r;};
const equalBits=(a,b)=>a.length===b.length&&a.every((v,i)=>f32Bits(v)===f32Bits(b[i]));
export async function growthAndThreshold(device){const {sim}=await createSim(device,12000),proof={requested:36000,effectiveExpected:36096,thresholdUsesDistinctResetEpoch:true};let trace;
  try{proof.injections=await mixedPattern(sim);
    // Real grid replacement exercises the same candidate group preparation as
    // growth. Restore the original domain before the three audited substeps.
    const preGrid=await sim.getMaterialSnapshot(),scale=sim.boxScale,grid=sim._gstart,nCells=sim._nc;
    await sim.setBoxScale(scale+.1);const expanded=await sim.getMaterialSnapshot(),expandedGrid=sim._gstart,expandedCells=sim._nc;
    check(expandedGrid!==grid&&expandedCells!==nCells,'Real regrid did not replace candidate buffers/cell count');
    const gridPreserved=(s)=>s.epoch===preGrid.epoch&&s.liveCount===preGrid.liveCount&&equalBits(preGrid.positions,s.positions)&&equalBits(preGrid.velocities,s.velocities)&&preGrid.material.every((v,i)=>v===s.material[i]);
    check(gridPreserved(expanded),'Regrid changed canonical ID/c/PV/velocity source');await sim.setBoxScale(scale);const restored=await sim.getMaterialSnapshot();
    check(sim._gstart!==expandedGrid&&sim._nc===nCells&&gridPreserved(restored),'Restoring actual grid changed canonical source/domain grid');
    proof.regrid={scope:'real setBoxScale candidate grid replacement then original domain restore; no particle/material source writes',beforeCells:nCells,expandedCells,restoredCells:sim._nc,before:await snapshotSummary(preGrid),expanded:await snapshotSummary(expanded),restored:await snapshotSummary(restored),canonicalFullCAPBitExact:true};
    trace=new StepTrace3D(sim,()=>sim.ink.current);trace.attach();const preIds=new Set(restored.particleIds);proof.newHostHashPreGrowthSteps=[];
    for(let i=0;i<3;i++){const result=await oneStep(sim,trace,{emitter:0,knownIds:preIds,archiveName:'alias-complement-p12000-s'+i});check(result.audit.total===12000,'Post-alias complement lost actual12k before growth');proof.newHostHashPreGrowthSteps.push({step:i+1,active:result.audit.active,total:result.audit.total,movedSlots:result.audit.movedSlots,Q:result.audit.newQ,raw:result.archives});}
    trace.detach();trace=undefined;await sim.syncTelemetry();
    const before=await sim.getMaterialSnapshot();proof.before=await snapshotSummary(before);proof.memoryBefore=resourceLedger(sim);
    const oldBuffers={pv:sim.pvBuf,vel:sim.velBuf,alive:sim.aliveBuf,material:sim.ink.current};let prepared,committed=0;
    proof.result=await sim.growCapacity(36000,undefined,next=>{check(next.capacity===36096,'Candidate physical capacity wrong');check(next.pv!==oldBuffers.pv&&next.vel!==oldBuffers.vel,'Candidate physical bindings alias old set');prepared={capacity:next.capacity,pvBytes:next.pv.size,velBytes:next.vel.size};return()=>{committed++;};});
    const after=await sim.getMaterialSnapshot();check(sim.CAP===36096&&proof.result.capacity===36096&&committed===1,'Growth capacity/commit not published atomically');
    check(after.epoch===before.epoch&&after.profile.diffusionPerSecond===0,'Growth reset epoch/profile');
    check(equalBits(before.positions,after.positions.subarray(0,before.positions.length))&&equalBits(before.velocities,after.velocities.subarray(0,before.velocities.length)),'Growth did not copy full oldCAP physical channels bit exactly');
    check(before.material.every((v,i)=>v===after.material[i]),'Growth did not copy full oldCAP material');check(after.material.subarray(before.material.length).every(v=>v===0),'New material tail not zero');
    const preservation=auditGrowth(snapshotRecords(before),snapshotRecords(after));check(preservation.ok,'Independent growth ID/PV/vel/c preservation failed');proof.memoryAfter=resourceLedger(sim);proof.materialGrowthPeakBytes=proof.memoryBefore.actualResidentBytes+proof.memoryAfter.actualResidentBytes;proof.preservation={...preservation,prepared,committed,after:await snapshotSummary(after)};
    trace=new StepTrace3D(sim,()=>sim.ink.current);trace.attach();const known=new Set(after.particleIds);proof.sameEpochSteps=[];
    for(let i=0;i<3;i++){const result=await oneStep(sim,trace,{emitter:0,knownIds:known,archiveName:'growth-preserved-s'+i});proof.sameEpochSteps.push({active:result.audit.active,total:result.audit.total,movedSlots:result.audit.movedSlots,raw:result.archives});}
    trace.detach();trace=undefined;await sim.syncTelemetry();
    const previousEpoch=sim.materialState.epoch;sim.maxN=32768;await sim.fitBoxForParticleCount(32768);await sim.resetPassiveInkWater(1);
    const threshold=await sim.getMaterialSnapshot();check(threshold.epoch!==previousEpoch&&threshold.liveCount===32768&&threshold.QLive===0,'Distinct threshold reset did not spawn real32768 pure water');
    proof.thresholdInitial=await snapshotSummary(threshold);proof.thresholdInjections=await mixedPattern(sim);
    const beyond16384=16385,last=32767,p=(await sim.getMaterialSnapshot()).positions;
    proof.extendedJournalInjections=[];for(const index of [beyond16384,last])proof.extendedJournalInjections.push(await inject(sim,{center:Array.from(p.subarray(index*4,index*4+3)),radius:24,dose01:.37}));
    trace=new StepTrace3D(sim,()=>sim.ink.current);trace.attach();const thresholdIds=new Set(threshold.particleIds);
    const mono=await oneStep(sim,trace,{emitter:0,knownIds:thresholdIds,archiveName:'threshold32768-mono'});check(mono.audit.total===32768&&!sim.hierarchicalAliveScanActive,'32768 actual mono scan not demonstrated');await sim.syncTelemetry();
    accepted(sim.setInkEmitter(0));accepted(await sim.flushMaterialCommands());sim.tap.on=true;sim.tap.rate=120;
    const crossed=await oneStep(sim,trace,{emitter:0,knownIds:thresholdIds,archiveName:'threshold32769-birth'});sim.tap.on=false;
    check(crossed.audit.total===32769&&crossed.audit.born.length===1&&sim.hierarchicalAliveScanActive,'True one birth crossing32768 did not use hierarchy');await sim.syncTelemetry();
    proof.threshold={sameEpochAfterReset:true,monogroup:{count:mono.audit.total,raw:mono.archives},hierarchical:{count:crossed.audit.total,born:crossed.audit.born,raw:crossed.archives},hostN:sim.N};
    trace.detach();trace=undefined;const post=await sim.getMaterialSnapshot();proof.lastBlockInjection=await inject(sim,{center:Array.from(post.positions.subarray(32768*4,32768*4+3)),radius:24,dose01:.83});
    trace=new StepTrace3D(sim,()=>sim.ink.current);trace.attach();proof.hierarchicalFollowup=[];
    for(let i=0;i<2;i++){const result=await oneStep(sim,trace,{emitter:0,knownIds:thresholdIds,archiveName:'hierarchical-followup-s'+i});check(sim.hierarchicalAliveScanActive&&result.audit.total>=32769,'Hierarchy actual population not retained');proof.hierarchicalFollowup.push({total:result.audit.total,raw:result.archives,Q:result.audit.newQ});}
    proof.final=await snapshotSummary(await sim.getMaterialSnapshot());proof.ok=true;return proof;
  }finally{trace?.detach();sim.disposePassiveInk();}}
export async function growthRefusals(device){const {sim}=await createSim(device,12000),proofs=[];
  try{await mixedPattern(sim);
    for(const kind of ['pre-abort','allocation-throw','rebind-validation','abort-before-copy','abort-after-copy','consumer-budget-injected']){
      const old=await sim.getMaterialSnapshot(),before=await snapshotSummary(old),oldRefs=[sim.pvBuf,sim.velBuf,sim.aliveBuf,sim.ink.current],control=new AbortController();
      const create=device.createBuffer,queueDone=device.queue.onSubmittedWorkDone,createEncoder=device.createCommandEncoder,created=[],destroyed=new Map();let copies=false,commits=0,error,result;
      device.createBuffer=function(desc){if(kind==='allocation-throw'&&created.length===4)throw new DOMException('Injected candidate allocation refusal','OperationError');const b=create.call(device,desc);created.push(b);const destroy=b.destroy.bind(b);b.destroy=()=>{destroyed.set(b,(destroyed.get(b)||0)+1);return destroy();};return b;};
      device.createCommandEncoder=function(...args){const e=createEncoder.apply(device,args),copy=e.copyBufferToBuffer.bind(e);e.copyBufferToBuffer=(source,...rest)=>{if(oldRefs.includes(source))copies=true;return copy(source,...rest);};return e;};
      device.queue.onSubmittedWorkDone=async function(){await queueDone.call(device.queue);if(kind==='abort-after-copy'&&copies)control.abort();};
      if(kind==='pre-abort')control.abort();
      const layout=kind==='rebind-validation'?device.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:'read-only-storage'}}]}):undefined;
      try{result=await sim.growCapacity(36000,control.signal,next=>{
        if(kind==='abort-before-copy')control.abort();
        if(kind==='consumer-budget-injected'){const e=new Error('Injected consumer budget admission refusal');e.reason='budget';throw e;}
        if(kind==='rebind-validation')device.createBindGroup({layout,entries:[{binding:0,resource:{buffer:next.pv,size:next.pv.size+4}}]});
        return()=>{commits++;};
      });}catch(e){error={name:e.name,reason:e.reason,message:e.message};}
      finally{device.createBuffer=create;device.createCommandEncoder=createEncoder;device.queue.onSubmittedWorkDone=queueDone;}
      check(error&&!result&&commits===0,'Refused candidate grew/published: '+kind);check(sim.CAP===old.capacity&&[sim.pvBuf,sim.velBuf,sim.aliveBuf,sim.ink.current].every((b,i)=>b===oldRefs[i]),'Growth refusal changed old owners');
      const next=await sim.getMaterialSnapshot(),preserved=auditGrowth(snapshotRecords(old),snapshotRecords(next));check(preserved.ok&&JSON.stringify(before)===JSON.stringify(await snapshotSummary(next)),'Growth refusal changed full source/ledger');
      check(created.every(b=>destroyed.get(b)===1),'Candidate buffers not destroyed exactly once');check(kind!=='pre-abort'||created.length===0,'Pre-abort allocated candidate');
      proofs.push({kind,error,candidateBuffers:created.length,candidateDestroyCounts:created.map(b=>destroyed.get(b)),commits,copies,sourcePreserved:preserved,injectedBudgetNotHardwareClaim:kind==='consumer-budget-injected'});
    }
    sim.step(1/120,false,true);accepted(await sim.validateMaterialState());proofs.push({name:'old-owner-usable-after-refusals',pass:true});return proofs;
  }finally{sim.disposePassiveInk();}}
