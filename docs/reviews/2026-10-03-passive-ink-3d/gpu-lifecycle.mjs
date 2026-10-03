// Isolated real Sim3D lifecycle cases; product adapter APIs must be frozen before invocation.
import {decodeRecords} from './gpu-trace.mjs';
import {auditAdvection,quantity} from './oracle.mjs';
const check=(v,m)=>{if(!v)throw Error(m);};
const accepted=r=>{check(r?.ok,'Material refusal '+JSON.stringify(r));return r;};
function metadata(s){return{N:s.N,aliveN:s.aliveN,seconds:s.materialSeconds,tap:{...s.tap},emittedTotal:s.emittedTotal,
  state:s.materialState,nextId:s.ink.nextId,commands:s.ink.commands.map(c=>({...c,center:[...c.center]})),journalCount:s.ink.journalCount,sequence:s.ink.sequence};}
async function rawCanonical(s){const C=s.CAP,entries=[['pv',s.pvBuf,C*16],['vel',s.velBuf,C*16],['material',s.ink.current,C*16],['alive',s.aliveBuf,C*4],['stats',s.statsBuf,64]],bytes=C*52+64;
  const b=s.device.createBuffer({size:bytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});let offset=0;const e=s.device.createCommandEncoder();
  for(const [,source,size]of entries){e.copyBufferToBuffer(source,0,b,offset,size);offset+=size;}s.device.queue.submit([e.finish()]);
  try{await b.mapAsync(GPUMapMode.READ);const raw=b.getMappedRange().slice(0),fields={};offset=0;for(const [name,,size]of entries){fields[name]=new Uint32Array(raw.slice(offset,offset+size));offset+=size;}return{raw,fields,records:decodeRecords(fields)};}
  finally{try{b.unmap();}catch{}b.destroy();}}
function instrumentNoGpuEffects(device){const q=device.queue,write=q.writeBuffer,submit=q.submit,counters={writes:0,submits:0};
  q.writeBuffer=function(...args){counters.writes++;return write.apply(q,args);};q.submit=function(...args){counters.submits++;return submit.apply(q,args);};
  return{counters,restore(){q.writeBuffer=write;q.submit=submit;}};}
export async function admissionGates(s){const proofs=[];for(const maxPass of [0,5,6,7,98]){s._maxPass=maxPass;const before=metadata(s),rawBefore=await rawCanonical(s),probe=instrumentNoGpuEffects(s.device);let error;
  try{s.step(1/120,false,true);}catch(e){error={name:e.name,reason:e.reason,message:e.message};}finally{probe.restore();}
  const after=metadata(s),rawAfter=await rawCanonical(s);check(error?.reason==='unsupported','maxPass not refused before effects');check(JSON.stringify(before)===JSON.stringify(after),'maxPass refusal changed controls/material');check(new Uint8Array(rawBefore.raw).every((b,i)=>b===new Uint8Array(rawAfter.raw)[i]),'maxPass refusal changed canonical source');check(!probe.counters.writes&&!probe.counters.submits,'maxPass refusal wrote/submitted GPU');proofs.push({maxPass,error,counters:probe.counters,before,after});}
  s._maxPass=99;const epoch=s.materialState.epoch;accepted(s.addInk({epoch,center:[0,0,0],radius:32,dose01:0}));
  for(const dt of [0,-1,NaN,Infinity]){const before=metadata(s),probe=instrumentNoGpuEffects(s.device);let error;try{s.step(dt,false,true);}catch(e){error={reason:e.reason,message:e.message};}finally{probe.restore();}
    check(dt===0?!error:error?.reason==='invalid','dt0/invalid admission mismatch');check(JSON.stringify(before)===JSON.stringify(metadata(s)),'dt0/invalid consumed command/control');check(!probe.counters.writes&&!probe.counters.submits,'dt0/invalid wrote GPU');proofs.push({dt:String(dt),error,counters:probe.counters,queuedCommandRetained:s.ink.commands.length===before.commands.length});}
  accepted(await s.flushMaterialCommands());return proofs;
}
export async function journalCapacityGate(s){const baseline=await s.getMaterialSnapshot(),oldIds=new Map(Array.from(baseline.particleIds,(id,i)=>[id,baseline.concentrations[i]]));check(s.ink.journalCount===0,'Journal capacity fixture not initially empty');
  for(let i=0;i<1024;i++)s.step(1/120,false,false);check(s.ink.journalCount===1024,'1024 actual events were not retained');
  const before=metadata(s),rawBefore=await rawCanonical(s),probe=instrumentNoGpuEffects(s.device);let error,addRefusal;
  try{try{s.step(1/120,false,false);}catch(e){error={name:e.name,reason:e.reason,message:e.message};}
    addRefusal=s.addInk({epoch:s.materialState.epoch,center:[0,0,0],radius:32,dose01:0});
  }finally{probe.restore();}
  const after=metadata(s),rawAfter=await rawCanonical(s);check(error?.reason==='budget'&&!addRefusal.ok&&addRefusal.reason==='budget','Event1025/add at journal capacity not refused');check(JSON.stringify(before)===JSON.stringify(after),'Journal refusal changed clocks/commands/IDs');
  check(new Uint8Array(rawBefore.raw).every((b,i)=>b===new Uint8Array(rawAfter.raw)[i])&&!probe.counters.writes&&!probe.counters.submits,'Journal-full refusal changed source or submitted');
  const rawMap=new Map(rawAfter.records.filter(r=>r.alive).map(r=>[r.id,r.c]));for(const [id,c]of oldIds)check(rawMap.get(id)===c,'Journal duration changed advected c(id)');
  accepted(await s.drainMaterialJournal());const consumed=s.ink.consumedSequence;check(consumed===before.sequence&&s.ink.journalCount===0,'Drain-only did not consume its exact sequence');
  s.step(1/120,false,false);const result=await s.getMaterialSnapshot();check(result.ledger.lastConsumedSequence===consumed+1,'Journal retry consumed a sequence twice or skipped');
  // Separate pending-command gate: a drain must read one submitted event, while
  // preserving a real admitted dose until an explicit later flush.
  s.step(1/120,false,false);accepted(s.addInk({epoch:s.materialState.epoch,center:[0,0,0],radius:1e12,dose01:.01}));
  const pendingBefore=metadata(s),doseBefore=await rawCanonical(s);check(s.ink.journalCount===1&&s.ink.commands.length===1,'Drain fixture missing submitted event and pending dose');
  accepted(await s.drainMaterialJournal());const pendingAfter=metadata(s),doseAfter=await rawCanonical(s);
  check(JSON.stringify(pendingBefore.commands)===JSON.stringify(pendingAfter.commands)&&pendingBefore.state.revision===pendingAfter.state.revision&&pendingBefore.state.submittedRevision===pendingAfter.state.submittedRevision&&pendingBefore.seconds===pendingAfter.seconds,'Drain consumed/changed admitted command or clock');
  check(new Uint8Array(doseBefore.raw).every((b,i)=>b===new Uint8Array(doseAfter.raw)[i])&&s.ink.journalCount===0,'Drain encoded the pending dose or changed canonical source');
  const drainedSequence=s.ink.consumedSequence;accepted(await s.flushMaterialCommands());const applied=await s.getMaterialSnapshot();check(s.ink.commands.length===0&&applied.ledger.lastConsumedSequence===drainedSequence+1,'Pending dose was not delivered exactly once after drain');
  const repeated=await s.getMaterialSnapshot();check(repeated.ledger.injectedQ===applied.ledger.injectedQ&&repeated.ledger.lastConsumedSequence===applied.ledger.lastConsumedSequence,'Second read double counted pending dose');
  return{events:1024,refusedEvent:1025,error,addRefusal,counters:probe.counters,before,after,consumedSequence:consumed,retryConsumedSequence:result.ledger.lastConsumedSequence,Q:result.QLive,
    drainPreservesPendingCommand:{pendingBefore,pendingAfter,drainedSequence,appliedSequence:applied.ledger.lastConsumedSequence,appliedInjectedQ:applied.ledger.injectedQ,repeatInjectedQ:repeated.ledger.injectedQ}};
}
export async function mappedSnapshotGate(s,action){const d=s.device,create=d.createBuffer,controller=new AbortController();let mapped,release,selected=false,timer;
  const entered=new Promise(r=>{mapped=r;}),hold=new Promise(r=>{release=r;});
  d.createBuffer=function(desc){const b=create.call(d,desc);if(!selected&&(desc.usage&GPUBufferUsage.MAP_READ)&&desc.size>=s.CAP*48+64){selected=true;const map=b.mapAsync.bind(b);b.mapAsync=async(...args)=>{await map(...args);mapped();await hold;};}return b;};
  const oldEpoch=s.materialState.epoch,oldJournalCount=s.ink.journalCount,pending=s.getMaterialSnapshot(controller.signal).then(snapshot=>({ok:true,epoch:snapshot.epoch}),e=>({ok:false,name:e.name,reason:e.reason,message:e.message}));let operation,loss;
  try{await Promise.race([entered,pending.then(()=>{throw Error('Snapshot did not enter actual fullCAP map');}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Snapshot actual map timeout')),30000);})]);clearTimeout(timer);d.createBuffer=create;const journalCountAtMap=s.ink.journalCount;
    if(action==='reset')operation=s.resetPassiveInkWater();else if(action==='dispose')s.disposePassiveInk();else if(action==='abort')controller.abort();else if(action==='device-destroy'){d.destroy();loss=await d.lost;}else throw Error('Unknown mapped action');
    for(let i=0;i<3;i++)await new Promise(requestAnimationFrame);release();const outcome=await pending;if(operation)await operation;
    check(!outcome.ok&&(outcome.name==='AbortError'||['aborted','stale'].includes(outcome.reason)),'Mapped old snapshot delivered success after invalidation');
    let fresh;if(action==='reset'){const next=await s.getMaterialSnapshot();check(next.epoch!==oldEpoch&&next.QLive===0,'Reset did not publish fresh pure epoch');fresh={epoch:next.epoch,Q:next.QLive,liveCount:next.liveCount};}
    if(action==='abort')check(s.ink.journalCount===journalCountAtMap,'Aborted read acknowledged journal');
    if(action==='device-destroy')check(loss?.reason==='destroyed'&&s.materialState.closed,'Actual device destruction or closed owner not observed');
    return{action,actualFullCapMapCompletedBeforeHold:true,observedAnimationFrames:3,oldEpoch,oldJournalCount,journalCountAtMap,outcome,fresh,loss:loss?{reason:loss.reason,message:loss.message}:undefined};
  }finally{clearTimeout(timer);d.createBuffer=create;release?.();await pending;}
}
