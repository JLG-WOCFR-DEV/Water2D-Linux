// Product adapter, separate from the independent CPU math oracle. Never runs on import.
import {Sim3D} from '/src/sim3d.ts';
import {gpuDeviceDescriptor} from '/src/renderSafety.ts';
import {StepTrace3D,decodeRecords} from './gpu-trace.mjs';
import {auditRawStep} from './audit-step.mjs';
import {doseF64,auditGrowth,auditAdvection,quantity,sumF64,f32Bits,liveIndex} from './oracle.mjs';
const check=(v,m)=>{if(!v)throw Error(m);};
const accepted=r=>{check(r?.ok,'Material API refused: '+JSON.stringify(r));return r;};
const PROFILE={schema:1,speciesId:1,reference:'artistic-dilute',absorptionPerUnitAtReference:[.04,.02,.01],diffusionPerSecond:0};
const DT=1/120,INJECTION_ERROR=2e-6,Q_RELATIVE_ERROR=1e-5;
function requireApi(sim){for(const name of ['enablePassiveInk','addInk','setInkEmitter','flushMaterialCommands','getMaterialSnapshot','resetPassiveInkWater','disposePassiveInk','drainMaterialJournal'])check(typeof sim[name]==='function','M4 stable API not yet implemented: '+name);
  check(sim.ink?.current,'M4 stable canonical material buffer not yet exposed by owner');}
function snapshotRecords(s){check(s.dimension===3&&s.spacing===16,'Snapshot dimension/spacing wrong');
  check(s.positions instanceof Float32Array&&s.velocities instanceof Float32Array,'Snapshot3D positions/velocities layout absent');
  check(s.material instanceof Uint32Array,'Snapshot3D raw material layout absent');
  check(s.positions.length===s.capacity*4&&s.velocities.length===s.capacity*4&&s.material.length===s.capacity*4,'Snapshot3D full CAP layout missing');
  const alive=new Uint32Array(s.capacity);alive.fill(1,0,s.liveCount);
  const records=decodeRecords({pv:new Uint32Array(s.positions.buffer,s.positions.byteOffset,s.positions.length),vel:new Uint32Array(s.velocities.buffer,s.velocities.byteOffset,s.velocities.length),material:s.material,alive});
  check(liveIndex(records).size===s.liveCount,'Snapshot3D real count/IDs mismatch');return records;
}
async function hash(raw){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),v=>v.toString(16).padStart(2,'0')).join('');}
async function archiveRaw(name,raw){let b='';const bytes=new Uint8Array(raw);for(let i=0;i<bytes.length;i+=16384)b+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return{bytes:raw.byteLength,sha256:await hash(raw),file:await window.saveM4Raw(name,btoa(b))};}
async function saveTrace(trace,name){const out={};for(const key of ['beforeB','sorted','beforeCompactB','final'])out[key]=await archiveRaw(name+'-'+key.toLowerCase(),trace[key].raw);return out;}
async function snapshotSummary(s){const raw=snapshotRecords(s),Q=quantity(raw),ledger=s.ledger;check(ledger,'Snapshot3D ledger absent');
  const ledgerBudget=ledger.initialQ+ledger.injectedQ+ledger.emittedQ-ledger.removedQ,ledgerAbs=Math.abs(ledger.initialQ)+ledger.injectedQ+ledger.emittedQ+ledger.removedQ;
  check(Math.abs(Q-ledgerBudget)<=Q_RELATIVE_ERROR*Math.max(1,ledgerAbs),'Product ledger differs from independent f64 snapshot sum');
  return{epoch:s.epoch,revision:s.revision,capacity:s.capacity,liveCount:s.liveCount,simulatedSeconds:s.simulatedSeconds,Q,profile:s.profile,
    ledger:{initialQ:ledger.initialQ,injectedQ:ledger.injectedQ,emittedQ:ledger.emittedQ,removedQ:ledger.removedQ,clippedQ:ledger.clippedQ,
      archivedEvents:ledger.archivedEvents,historyFromSequence:ledger.historyFromSequence,historyToSequence:ledger.historyToSequence,lastConsumedSequence:ledger.lastConsumedSequence},ledgerResidual:Q-ledgerBudget,
    signatures:{positions:await hash(s.positions.buffer.slice(s.positions.byteOffset,s.positions.byteOffset+s.positions.byteLength)),velocities:await hash(s.velocities.buffer.slice(s.velocities.byteOffset,s.velocities.byteOffset+s.velocities.byteLength)),material:await hash(s.material.buffer.slice(s.material.byteOffset,s.material.byteOffset+s.material.byteLength))}};
}
async function inject(sim,command){const before=await sim.getMaterialSnapshot(),records=snapshotRecords(before),expected=doseF64(records,command);
  accepted(sim.addInk({...command,epoch:before.epoch}));accepted(await sim.flushMaterialCommands());const after=await sim.getMaterialSnapshot(),next=liveIndex(snapshotRecords(after));let maxError=0;
  for(const e of expected.changes){const actual=next.get(e.id);check(actual,'Injection lost ID');maxError=Math.max(maxError,Math.abs(actual.c-e.afterF64));}
  check(maxError<=INJECTION_ERROR,'Spherical injection differs from independent f64 oracle');
  check(before.positions.every((v,i)=>f32Bits(v)===f32Bits(after.positions[i]))&&before.velocities.every((v,i)=>f32Bits(v)===f32Bits(after.velocities[i])),'Paused injection moved physical source');
  check(before.simulatedSeconds===after.simulatedSeconds,'Paused injection advanced time');
  return{command,maxError,acceptedQ:expected.acceptedQ,clippedQ:expected.clippedQ,before:await snapshotSummary(before),after:await snapshotSummary(after)};
}
async function mixedPattern(sim){const first=await sim.getMaterialSnapshot(),p=first.positions;const commands=[{center:[0,0,0],radius:1e12,dose01:.08},...[.15,.43,.79].map((f,i)=>{const k=Math.floor(first.liveCount*f);return{center:Array.from(p.subarray(k*4,k*4+3)),radius:56+i*7,dose01:.3+i*.2};})];
  const proofs=[];for(const command of commands)proofs.push(await inject(sim,command));return proofs;
}
async function physicalCull(sim,snapshot,n){const slots=[...Array.from({length:Math.ceil(n/3)},(_,i)=>i),...Array.from({length:Math.ceil(n/3)},(_,i)=>Math.floor(snapshot.liveCount/2)+i),...Array.from({length:n-2*Math.ceil(n/3)},(_,i)=>snapshot.liveCount-1-i)];
  const slotY=[];for(const [ordinal,slot] of slots.entries()){const pv=snapshot.positions.slice(slot*4,slot*4+4);pv[1]=sim.boxMin[1]-600-2*ordinal;slotY.push({slot,id:snapshot.particleIds[slot],ordinal,y:pv[1]});sim.device.queue.writeBuffer(sim.pvBuf,slot*16,pv);sim.device.queue.writeBuffer(sim.velBuf,slot*16,new Float32Array(4));}
  return{physicalSlots:slots,physicalIds:slots.map(i=>snapshot.particleIds[i]),metadata:{slotY,reason:'Distinct controlled y tags preserve independent physical tuple identity; previous common y and zero velocity merged two fixture slots in archived s101 raw',formula:'f32(minY-600-2*ordinal)',unchanged:'same slots,32/8 counts,timings,dt,x/z/w,zero velocities; no alive or material writes'},location:'y<minY-400 with real floor-off control for one substep',onlyPhysicalPvVelWrites:true,naturalDrainageQualified:false};
}
async function oneStep(sim,trace,{emitter=0,knownIds,archiveName}){trace.begin();try{sim.step(DT,false,true);}finally{trace.end();}
  const raw=await trace.read();let archives;
  const metadata={sameStepEncoder:true,capacity:raw.capacity,nCells:sim._nc,hostN:sim.N,dt:DT,emitterConcentration:emitter,materialState:sim.materialState,materialOwnerState:Array.from(raw.final.fields.materialOwnerState),
    counts:{active:raw.beforeB.fields.gstart[sim._nc],preSurvivors:raw.beforeCompactB.fields.stats[5],preTotal:raw.beforeCompactB.fields.stats[0],survivors:raw.final.fields.stats[5],total:raw.final.fields.stats[0]},
    diagnosticGpuBytes:raw.diagnosticGpuBytes,storageReadBridgeBytes:raw.storageReadBridgeBytes,
    layout:Object.fromEntries(trace.groups.map(g=>[g.name,{bytes:g.bytes,storageBridgeBytes:g.bridgeBytes,entries:g.layout.map(e=>({key:e.key,offset:e.offset,bytes:e.size}))}]))};
  try{
    // Selected raw snapshots are persisted before assertions can fail. Every
    // other audit failure also persists all four observed boundaries below.
    if(archiveName)archives=await saveTrace(raw,archiveName);
    const audit=auditRawStep(raw,{nCells:sim._nc,emitterConcentration:emitter,knownIds});for(const r of audit.finalRecords)if(r.alive)knownIds.add(r.id);
    return{audit,archives};
  }catch(error){const redName=archiveName||`red-p${sim.N}-r${sim.materialState.submittedRevision}`;let archiveFailure;
    if(!archives)try{archives=await saveTrace(raw,redName);}catch(e){archiveFailure=e.stack||String(e);}
    error.m4Evidence={name:redName,firstMismatch:error.m4Mismatch,metadata,archives,archiveFailure};throw error;
  }finally{trace.release();}}
async function createSim(device,count){const sim=await Sim3D.create(device,{capacity:12000,aniso:true});sim.maxN=count;
  await sim.fitBoxForParticleCount(count);sim.spawn(1);await device.queue.onSubmittedWorkDone();
  for(const name of ['enablePassiveInk','addInk','flushMaterialCommands','getMaterialSnapshot'])check(typeof sim[name]==='function','M4 API missing before harness integration: '+name);
  accepted(await sim.enablePassiveInk(PROFILE));requireApi(sim);const initial=await sim.getMaterialSnapshot();check(initial.liveCount===count&&quantity(snapshotRecords(initial))===0,'Actual population/pure activation mismatch');return{sim,initial};}
export async function nominalRuntime(device,count){const {sim,initial}=await createSim(device,count),trace=new StepTrace3D(sim,()=>sim.ink.current),entry={name:'actual-pbf-aniso-'+count,count,steps:600,initial:await snapshotSummary(initial),checkpoints:[],events:[]};
  trace.attach();try{const {resourceLedger}=await import('./gpu-api.mjs');entry.memory=resourceLedger(sim);entry.injections=await mixedPattern(sim);let budget=quantity(snapshotRecords(await sim.getMaterialSnapshot())),absoluteBudget=Math.abs(budget),last=await sim.getMaterialSnapshot(),knownIds=new Set(last.particleIds),nontrivialConsecutive=0,maxConsecutive=0;
    for(let step=1;step<=600;step++){let fixture,emitter=0;
      if([101,102,401,402].includes(step)){fixture=await physicalCull(sim,last,step%100===1?32:8);sim.floorOn=0;}
      if([102,402].includes(step)){emitter=step===102?0:1;accepted(sim.setInkEmitter(emitter));accepted(await sim.flushMaterialCommands());sim.tap.on=true;sim.tap.rate=240;}
      const result=await oneStep(sim,trace,{emitter,knownIds,archiveName:step<=2||step%50===0||fixture?`p${count}-s${step}`:undefined});sim.tap.on=false;sim.floorOn=1;
      budget+=result.audit.emittedQ-result.audit.removedQ;absoluteBudget+=result.audit.emittedQ+result.audit.removedQ;
      check(Math.abs(result.audit.newQ-budget)<=Q_RELATIVE_ERROR*Math.max(1,absoluteBudget),'Independent f64 runtime Q failed');
      nontrivialConsecutive=result.audit.nontrivial?nontrivialConsecutive+1:0;maxConsecutive=Math.max(maxConsecutive,nontrivialConsecutive);
      if(fixture||result.audit.born.length||result.audit.dead.length)entry.events.push({step,fixture,bornCount:result.audit.born.length,deadCount:result.audit.dead.length,emittedQ:result.audit.emittedQ,removedQ:result.audit.removedQ,firstBorn:result.audit.born.slice(0,8),firstDead:result.audit.dead.slice(0,8)});
      // Poll through the existing product telemetry, not an invented N. It is required before the next capacity-bound emitter attempt.
      if(step%50===0||fixture){accepted(await sim.drainMaterialJournal());await sim.syncTelemetry();last=await sim.getMaterialSnapshot();const summary=await snapshotSummary(last);check(summary.liveCount===result.audit.total&&sim.N===summary.liveCount,'Actual host/snapshot/GPU count contradiction');
        entry.checkpoints.push({step,...summary,budget,absoluteBudget,residual:summary.Q-budget,hostN:sim.N,scanHierarchical:sim.hierarchicalAliveScanActive,raw:result.archives,oracleGpuBytes:result.audit.oracleGpuBytes});entry.memory.maxOracleGpuBytes=Math.max(entry.memory.maxOracleGpuBytes||0,result.audit.oracleGpuBytes);entry.memory.ownerPlusOracleBytes=entry.memory.actualResidentBytes+entry.memory.maxOracleGpuBytes;}
      else{last={...last,positions:Float32Array.from(result.audit.finalRecords.flatMap(r=>r.pv)),particleIds:Uint32Array.from(result.audit.finalRecords.filter(r=>r.alive),r=>r.id),liveCount:result.audit.total};}
      if(step%50===0)console.log(`M4 ${count} step${step} live${result.audit.total}`);
    }
    check(maxConsecutive>=2,'Two consecutive nontrivial physical gathers not demonstrated');entry.maxConsecutiveNontrivial=maxConsecutive;entry.final=await snapshotSummary(await sim.getMaterialSnapshot());entry.ok=true;return entry;
  }finally{trace.detach();sim.disposePassiveInk();}}
async function reproFirst12000(device){const {sim,initial}=await createSim(device,12000),trace=new StepTrace3D(sim,()=>sim.ink.current),entry={name:'diagnostic-pbf-aniso-12000-first',diagnosticOnly:true,count:12000,steps:1,nominal600Qualified:false,initial:await snapshotSummary(initial)};
  trace.attach();try{entry.injections=await mixedPattern(sim);const before=await sim.getMaterialSnapshot(),budget=quantity(snapshotRecords(before)),knownIds=new Set(before.particleIds);
    const result=await oneStep(sim,trace,{emitter:0,knownIds,archiveName:'repro12000-s1'});check(Math.abs(result.audit.newQ-budget)<=Q_RELATIVE_ERROR*Math.max(1,Math.abs(budget)),'Independent f64 diagnostic step Q failed');
    entry.result={active:result.audit.active,survivors:result.audit.survivors,total:result.audit.total,movedSlots:result.audit.movedSlots,Q:result.audit.newQ,raw:result.archives};entry.ok=true;return entry;
  }finally{trace.detach();sim.disposePassiveInk();}}
async function healthyDiagnosticPriority(device){const {sim}=await createSim(device,600),trace=new StepTrace3D(sim,()=>sim.ink.current),proof={name:'healthy-host-diagnostic-priority-complement',actualPopulation:600,steps:2,nominal600Qualified:false,rawSteps:[]};
  try{await mixedPattern(sim);const before=await sim.getMaterialSnapshot(),knownIds=new Set(before.particleIds);proof.before=await snapshotSummary(before);trace.attach();
    for(let i=0;i<2;i++){const result=await oneStep(sim,trace,{emitter:0,knownIds,archiveName:'healthy-diagnostic-priority-s'+i}),diagnostic=await sim.validateMaterialState();check(result.audit.total===600&&result.audit.born.length===0&&result.audit.dead.length===0,'Healthy complement actual population changed');check(diagnostic.ok&&!sim.materialState.faulted,'Healthy epoch diagnostic not accepted');proof.rawSteps.push({step:i+1,total:result.audit.total,movedSlots:result.audit.movedSlots,Q:result.audit.newQ,diagnostic,raw:result.archives});}
    const after=await sim.getMaterialSnapshot();proof.after=await snapshotSummary(after);const old=liveIndex(snapshotRecords(before)),fresh=liveIndex(snapshotRecords(after));check(old.size===fresh.size&&[...old].every(([id,r])=>fresh.has(id)&&f32Bits(fresh.get(id).c)===f32Bits(r.c)),'Healthy diagnostic/snapshot changed ID concentration');proof.IDConcentrationBitExact=true;proof.ok=true;return proof;
  }finally{trace.detach();sim.disposePassiveInk();}}
export async function runGpuProbe({scope='full'}={}){check(['nominal','gates','full','remaining','repro12000-first','offFullCapBounds','boundsGuardRegression','gatesRemaining','faultsRemaining'].includes(scope),'Unknown explicit M4 scope');
  check(navigator.gpu,'WebGPU unavailable');const populations=(scope==='gates'||scope==='repro12000-first'||scope==='offFullCapBounds'||scope==='boundsGuardRegression'||scope==='gatesRemaining'||scope==='faultsRemaining')?[]:scope==='remaining'?[12000]:[600,12000];
  const report={ok:false,scope,requestedPopulations:populations,completedPopulations:[],deviceEvidence:[],browserEnvironment:{userAgent:navigator.userAgent,platform:navigator.platform},runtimes:[],diagnostics:[],gates:[],coverage:{application:false,growth:false,faults:false,lifecycle:false,journal:false,admission:false,default:false,nominal600:false,completedPopulations:[]},
    qualificationLimits:['browser and device identity actually observed only','PBF3D aniso D0 only','seeded/observed-order physical comparison only','device.destroy distinct from unexpected hardware loss','no M5 appearance or free trajectory parity','remaining scope does not replay or claim nominal600 population locally']};
  if((scope==='gatesRemaining'||scope==='faultsRemaining')){const path='/docs/reviews/2026-10-03-passive-ink-3d/nominal12000-acquired.json',response=await fetch(path);check(response.ok,'Acquired nominal12000 report unavailable');const bytes=await response.arrayBuffer(),prior=JSON.parse(new TextDecoder().decode(bytes)),names=['default-off-and-seeded-c0-physical-replay','unsupported-activation-before-gpu-effects','maxpass-dt-command-admission','commands-snapshot-ownership-empty-and-ledger'];const runtime=prior.runtimes.find(r=>r.count===12000&&r.steps===600&&r.ok);check(runtime&&prior.completedPopulations.includes(12000)&&prior.sourcesUnchanged&&names.every(name=>prior.gates.some(g=>g.name===name&&g.ok)),'Prior acquired runtime/four gates missing');report.previouslyAcquired={path,sha256:await hash(bytes),globalReportOk:prior.ok,scope:prior.scope,SimSourceSha256:prior.sourceHashesBefore['src/sim3d.ts'],runtime:{count:runtime.count,steps:runtime.steps,ok:runtime.ok},gates:names,local600StepsReplayed:false};}
  if(scope==='faultsRemaining'){const path='/docs/reviews/2026-10-03-passive-ink-3d/growth-journal-acquired.json',response=await fetch(path);check(response.ok,'Acquired growth/journal report unavailable');const bytes=await response.arrayBuffer(),prior=JSON.parse(new TextDecoder().decode(bytes)),names=['actual-growth-and-distinct32768-crossing','growth-candidate-rollback-refusal-abandon','actual-journal1024-refusal1025-drain-retry'];check(prior.sourcesUnchanged&&names.every(name=>prior.gates.some(g=>g.name===name&&g.ok)),'Prior growth/regrid/rollback/journal gates missing');report.additionalAcquired={path,sha256:await hash(bytes),globalReportOk:prior.ok,scope:prior.scope,SimSourceSha256:prior.sourceHashesBefore['src/sim3d.ts'],MaterialSourceSha256:prior.sourceHashesBefore['src/fluidMaterialGpu3d.ts'],gates:names,localReplay:false};}
  async function run(name,operation){
    // Dawn/Chrome may consume an adapter after one device. Obtain and identify
    // a fresh adapter per isolated run; no previous device/adapter is reused.
    const adapter=await navigator.gpu.requestAdapter();check(adapter,'WebGPU adapter unavailable for '+name);const descriptor=gpuDeviceDescriptor(adapter);let adapterInfo;
    try{const info=adapter.info||(typeof adapter.requestAdapterInfo==='function'?await adapter.requestAdapterInfo():null);adapterInfo=info?{available:true,vendor:info.vendor,architecture:info.architecture,device:info.device,description:info.description}:{available:false};}catch(e){adapterInfo={available:false,message:e.message};}
    const evidence={name,freshAdapterRequested:true,descriptor,adapterInfo,deviceCreated:false};report.deviceEvidence.push(evidence);
    const device=await adapter.requestDevice(descriptor);evidence.deviceCreated=true;device.addEventListener('uncapturederror',e=>window.recordM4GpuError(e.error.message));
    evidence.limits={maxStorageBuffersPerShaderStage:device.limits.maxStorageBuffersPerShaderStage,maxBufferSize:device.limits.maxBufferSize,maxStorageBufferBindingSize:device.limits.maxStorageBufferBindingSize,minUniformBufferOffsetAlignment:device.limits.minUniformBufferOffsetAlignment};
    if(report.descriptor===undefined){report.descriptor=descriptor;report.adapterInfo=adapterInfo;report.limits=evidence.limits;}
    console.log('M4 begin '+name);try{return await operation(device);}finally{device.destroy();}}
  async function usingSim(device,operation){const {sim}=await createSim(device,600);try{return await operation(sim);}finally{sim.disposePassiveInk();}}
  try{
    if(scope==='faultsRemaining')report.diagnostics.push(await run('healthy-host-diagnostic-priority-complement',healthyDiagnosticPriority));
    if(scope==='boundsGuardRegression'){const {boundsGuardRegression,short600GuardComplement}=await import('./bounds-guard-regression.mjs');report.diagnostics.push(await run('isolated-three-actual-bound-guards',boundsGuardRegression));report.diagnostics.push(await run('nominal600-short-old-current-guards',short600GuardComplement));report.ok=true;return report;}
    if(scope==='offFullCapBounds'){const {offFullCapBounds}=await import('./off-bounds-probe.mjs');for(const seed of [0x3d00cafe,0x12000a11,0x12000b22])report.diagnostics.push(await run('offFullCapBounds-'+seed.toString(16),d=>offFullCapBounds(d,seed)));
      report.ok=report.diagnostics.every(d=>d.physicalInvariant.ok);if(!report.ok)report.failure='Physical OFF fullCAP invariant failed; raw seeded diagnostics preserved, no matter owner';return report;}
    if(scope==='repro12000-first'){report.diagnostics.push(await run('diagnostic12000-first',reproFirst12000));report.ok=true;return report;}    for(const count of populations){report.runtimes.push(await run('actual600steps-'+count,d=>nominalRuntime(d,count)));report.completedPopulations.push(count);report.coverage.completedPopulations.push(count);}report.coverage.nominal600=report.completedPopulations.includes(600)&&report.completedPopulations.includes(12000);
    if(scope!=='nominal'){
      const [{growthAndThreshold,growthRefusals},{admissionGates,journalCapacityGate,mappedSnapshotGate},{gatherFault,journal256Fault},{unsupportedActivation,commandsAndSnapshots,rejectedRealMap},{defaultAndZeroReplay}]=await Promise.all([
        import('./gpu-growth.mjs'),import('./gpu-lifecycle.mjs'),import('./gpu-faults.mjs'),import('./gpu-api.mjs'),import('./gpu-default.mjs')]);
      const gate=async(name,operation)=>{const result=await run(name,operation);report.gates.push({name,ok:true,result});};
      if(scope!=='gatesRemaining'&&scope!=='faultsRemaining'){
      await gate('default-off-and-seeded-c0-physical-replay',defaultAndZeroReplay);report.coverage.default=true;
      await gate('unsupported-activation-before-gpu-effects',unsupportedActivation);
      await gate('maxpass-dt-command-admission',d=>usingSim(d,admissionGates));
      await gate('commands-snapshot-ownership-empty-and-ledger',commandsAndSnapshots);report.coverage.admission=true;
      }
      if(scope!=='faultsRemaining'){
      await gate('actual-growth-and-distinct32768-crossing',growthAndThreshold);
      await gate('growth-candidate-rollback-refusal-abandon',growthRefusals);report.coverage.growth=true;
      await gate('actual-journal1024-refusal1025-drain-retry',d=>usingSim(d,async s=>{await mixedPattern(s);return journalCapacityGate(s);}));report.coverage.journal=true;
      }
      for(const kind of ['skip','lateB','truncate32768'])await gate('deliberate-red-gather-'+kind,d=>gatherFault(d,kind));
      await gate('deliberate-red-journal-old256-blocks',journal256Fault);report.coverage.faults=true;
      await gate('actual-map-then-software-delivery-reject',rejectedRealMap);
      for(const action of ['reset','abort','dispose','device-destroy'])await gate('actual-snapshot-map-held-'+action,d=>usingSim(d,async s=>{await mixedPattern(s);s.step(DT,false,true);return mappedSnapshotGate(s,action);}));report.coverage.lifecycle=true;
    }
    report.ok=true;
  }catch(error){report.failure=error.stack||String(error);if(error.m4Evidence)report.failureEvidence=error.m4Evidence;}
  return report;
}
export {createSim,snapshotRecords,snapshotSummary,mixedPattern,inject,oneStep};
