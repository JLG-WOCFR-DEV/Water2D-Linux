// Public API/ledger/default-path gates. Product code supplies observations only.
import {Sim3D} from '/src/sim3d.ts';
import {createSim,mixedPattern,snapshotSummary,snapshotRecords} from './browser-probe.mjs';
import {quantity,f32Bits} from './oracle.mjs';
const check=(v,m)=>{if(!v)throw Error(m);};
const PROFILE={schema:1,speciesId:1,reference:'artistic-dilute',absorptionPerUnitAtReference:[.04,.02,.01],diffusionPerSecond:0};
const accepted=r=>{check(r?.ok,'Material refusal '+JSON.stringify(r));return r;};
export function independentLayout(C,A){const U=Math.ceil(96/A)*A;return{capacity:C,alignment:A,stride:U,blocks:Math.ceil(C/64),residentBytes:52*C+16*Math.ceil(C/64)+32896+33*U,maxSnapshotBytes:48*C+32832,hostArraysBytes:48*C};}
export function resourceLedger(sim){const C=sim.CAP,layout=independentLayout(C,sim.device.limits.minUniformBufferOffsetAlignment),r=sim.ink.resources;
  const resources=Object.fromEntries(['current','work','contributions','marks','blocks','journal','uniforms','state','diagnosticStage'].map(name=>[name,r[name].size]));
  const actual=Object.values(resources).reduce((a,b)=>a+b,0);check(actual===layout.residentBytes&&sim.materialState.residentBytes===actual,'Actual owner resource sizes differ from independent ledger');
  check(layout.residentBytes<=8*1024*1024&&layout.residentBytes+layout.maxSnapshotBytes<=16*1024*1024,'Actual material footprint exceeded contractual ledger limit');
  return{...layout,resources,actualResidentBytes:actual,hostLiveAttributesBytes:12*sim.N,physicalBuffersSeparate:true,
    naturalBudgetOverflowWithinAllowedCap:false,limitCase100000:independentLayout(100000,sim.device.limits.minUniformBufferOffsetAlignment)};}
function activity(d){const create=d.createBuffer,write=d.queue.writeBuffer,submit=d.queue.submit,counts={buffers:0,bytes:0,writes:0,submits:0};
  d.createBuffer=function(desc){counts.buffers++;counts.bytes+=desc.size;return create.call(d,desc);};d.queue.writeBuffer=function(...args){counts.writes++;return write.apply(d.queue,args);};d.queue.submit=function(...args){counts.submits++;return submit.apply(d.queue,args);};
  return{counts,restore(){d.createBuffer=create;d.queue.writeBuffer=write;d.queue.submit=submit;}};}
export async function unsupportedActivation(device){const sim=await Sim3D.create(device,{capacity:12000,aniso:true});const proofs=[];
  try{for(const kind of ['diffusion','flex','ipbf','invalid-profile']){sim.flex=kind==='flex';sim.ipbf=kind==='ipbf';const profile=kind==='diffusion'?{...PROFILE,diffusionPerSecond:1}:kind==='invalid-profile'?{...PROFILE,absorptionPerUnitAtReference:[NaN,.02,.01]}:PROFILE;
      const probe=activity(device);let result;try{result=await sim.enablePassiveInk(profile);}finally{probe.restore();}
      check(!result.ok&&result.reason===(kind==='invalid-profile'?'invalid':'unsupported'),'Unsupported activation gate changed');check(!sim.ink&&!sim.materialEnabled&&Object.values(probe.counts).every(v=>v===0),'Unsupported activation allocated/wrote GPU');proofs.push({kind,result,activity:probe.counts,ownerAbsent:true});}
    sim.flex=false;sim.ipbf=false;sim._maxPass=6;sim.step(1/120,false,true);sim._maxPass=99;
    const probe=activity(device);let result;try{result=await sim.enablePassiveInk(PROFILE);}finally{probe.restore();}
    check(!result.ok&&result.reason==='unsupported'&&!sim.ink&&Object.values(probe.counts).every(v=>v===0),'OFF half-reorder activation admitted without physical reset');
    proofs.push({kind:'actual-off-half-reorder-A-without-B',actualMaxPass:6,restoredMaxPass:99,result,activity:probe.counts});sim.spawn(1);accepted(await sim.enablePassiveInk(PROFILE));
    const fresh=await sim.getMaterialSnapshot();check(fresh.QLive===0,'Physical reset then activation not pure');proofs.push({kind:'physical-reset-required',accepted:true,epoch:fresh.epoch,Q:fresh.QLive});return proofs;
  }finally{sim.disposePassiveInk();}}
export async function commandsAndSnapshots(device){const {sim}=await createSim(device,600);const proofs={};
  try{await mixedPattern(sim);const before=await sim.getMaterialSnapshot(),summary=await snapshotSummary(before),epoch=before.epoch;
    const invalid=[{center:[0,0],radius:32,dose01:.5},{center:[NaN,0,0],radius:32,dose01:.5},{center:[1e12+1,0,0],radius:32,dose01:.5},{center:[0,0,0],radius:0,dose01:.5},{center:[0,0,0],radius:2**-127,dose01:.5},{center:[0,0,0],radius:1e12+1,dose01:.5},{center:[0,0,0],radius:32,dose01:1.01}];
    const probe=activity(device);try{proofs.invalid=invalid.map(command=>{const result=sim.addInk({...command,epoch});check(!result.ok&&result.reason==='invalid','Invalid sphere admitted');return{command,result};});
      const stale=sim.addInk({epoch:epoch-1,center:[0,0,0],radius:32,dose01:0});check(!stale.ok&&stale.reason==='stale','Stale epoch command admitted');proofs.stale=stale;
    }finally{probe.restore();}check(Object.values(probe.counts).every(v=>v===0),'Invalid command touched GPU');proofs.invalidActivity=probe.counts;
    for(let i=0;i<32;i++)accepted(sim.addInk({epoch,center:[0,0,0],radius:32,dose01:0}));const pending=sim.materialState;
    const overflow=sim.addInk({epoch,center:[0,0,0],radius:32,dose01:0});check(!overflow.ok&&overflow.reason==='budget'&&sim.ink.commands.length===32,'Command33 did not preserve queued32');
    const growProbe=activity(device);let growthError;try{await sim.growCapacity(36000);}catch(e){growthError={reason:e.reason,message:e.message};}finally{growProbe.restore();}
    check(growthError?.reason==='busy'&&!growProbe.counts.buffers&&!growProbe.counts.writes&&!growProbe.counts.submits&&sim.ink.commands.length===32,'Growth consumed queued commands or allocated before busy refusal');
    proofs.commands={accepted:32,overflow,pending,submittedUnchanged:pending.submittedRevision===before.revision,growthError,growthActivity:growProbe.counts};accepted(await sim.flushMaterialCommands());
    const after=await sim.getMaterialSnapshot();check(quantity(snapshotRecords(after))===summary.Q,'Zero-dose commands changed Q');
    const canonicalWords=after.material.slice(),pvWords=new Uint32Array(after.positions.buffer.slice(0)),velWords=new Uint32Array(after.velocities.buffer.slice(0));after.material.fill(0);after.positions.fill(123);after.velocities.fill(456);after.particleIds.fill(0);after.concentrations.fill(0);
    const second=await sim.getMaterialSnapshot();check(second.material.every((v,i)=>v===canonicalWords[i])&&new Uint32Array(second.positions.buffer).every((v,i)=>v===pvWords[i])&&new Uint32Array(second.velocities.buffer).every((v,i)=>v===velWords[i]),'Snapshot arrays alias product canonical source');
    proofs.ownedCopies={fullCapPositionsAndVelocities:true,materialAndAttributes:true,mutatedHostFirstSnapshotOnly:true,second:await snapshotSummary(second)};
    proofs.memory=resourceLedger(sim);sim.maxN=0;await sim.resetPassiveInkWater(1);const empty=await sim.getMaterialSnapshot();check(empty.liveCount===0&&empty.QLive===0&&empty.material.every(v=>v===0),'Actual empty reset snapshot invalid');
    proofs.empty={epoch:empty.epoch,liveCount:empty.liveCount,capacity:empty.capacity,Q:empty.QLive,fullCapLayout:empty.positions.length===empty.capacity*4};return proofs;
  }finally{sim.disposePassiveInk();}}
export async function rejectedRealMap(device){const {sim}=await createSim(device,600);const create=device.createBuffer;let selected=false,actualMapped=false;
  try{sim.step(1/120,false,true);const count=sim.ink.journalCount;
    device.createBuffer=function(desc){const b=create.call(device,desc);if(!selected&&(desc.usage&GPUBufferUsage.MAP_READ)&&desc.size>=sim.CAP*48+64){selected=true;const map=b.mapAsync.bind(b);b.mapAsync=async(...args)=>{await map(...args);actualMapped=true;throw new DOMException('Injected delivery failure after real map','OperationError');};}return b;};
    let error;try{await sim.getMaterialSnapshot();}catch(e){error={name:e.name,reason:e.reason,message:e.message};}finally{device.createBuffer=create;}
    check(actualMapped&&error&&sim.ink.journalCount===count,'Failed mapped delivery acknowledged journal');const retry=await sim.getMaterialSnapshot();check(retry.ledger.lastConsumedSequence===sim.ink.sequence&&sim.ink.journalCount===0,'Retry failed exact-once journal delivery');
    return{actualMapped,error,injectedDeliveryFailureNotDeviceLoss:true,retainedEventCount:count,retry:await snapshotSummary(retry)};
  }finally{device.createBuffer=create;sim.disposePassiveInk();}}
