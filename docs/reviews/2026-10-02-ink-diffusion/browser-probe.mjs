/** Explicit product adapter. Oracle imports remain strictly product-free. */
import { Sim } from '/src/sim.ts';
import { SimGPU } from '/src/simGpu.ts';
import { gpuDeviceDescriptor } from '/src/renderSafety.ts';
import { InkDiffusionCpu2D,preflightInkDiffusion } from '/src/inkDiffusion2d.ts';
import { InkDiffusionGpu2D } from '/src/inkDiffusionGpu2d.ts';
import { LIMITS,NOMINAL,coefficient,measures,maxError,cliqueExpected } from './oracle.mjs';
import { fixedCases,admissionCases,reference,clique,restPatch,PROFILE,DT,CAPACITY } from './oracle-cases.mjs';
const check=(value,message)=>{if(!value)throw Error(message);};
const accepted=result=>{check(result?.ok,'Material refused: '+JSON.stringify(result));return result;};
const productSolids=solids=>solids.map(s=>s.kind==='disk'?{...s,kind:'circle'}:{...s});
const actualCases=()=>[
  {...restPatch(),restGate:true,solids:[]},
  ...fixedCases().filter(f=>f.D>0&&f.dt>0&&f.name!=='oscillating-pair'),
  {name:'hash-collision-eight-buckets',capacity:4,D:20,dt:DT,steps:3,solids:[],raw:[
    {id:1,x:25,y:25,c:1},{id:2,x:26,y:25,c:0},{id:3,x:25,y:26,c:.2},{id:4,x:26,y:26,c:.7}]},
  ...[3200,12000].map(n=>({name:`actual-clique-${n}`,raw:clique(n),D:.1,dt:DT,steps:2,solids:[],analytic:'clique'})),
];
function vectors(raw){return raw.filter(p=>p.alive!==false&&p.alive!==0);}
function benchmark(f,state,concentrations,rates){
  const raw=vectors(f.raw),dt=state.effectiveDt??Math.fround(f.dt),beta=state.effectiveCoefficient;
  check(beta===coefficient(f.D).beta32,"Effective coefficient differs from declared f32 D/M2");
  check(state.requestedD===f.D,"Requested D was silently changed");
  check(Math.abs(state.moment-NOMINAL.rationalNominal)<=1e-12,"Product calibration differs from contract");
  check(dt===Math.fround(f.dt),"Effective dt was silently changed");
  check(Number.isFinite(beta)&&beta>0,'Missing effective coefficient');
  let expected,graph,referenceResult;
  if(f.analytic==='clique')expected=cliqueExpected(raw.map(p=>p.c),beta,dt,f.steps);
  else {({graph,result:referenceResult}=reference(f,{beta,dt}));expected=referenceResult;}
  const error=maxError(concentrations,expected.c),before=measures(raw.map(p=>p.c),raw),after=measures(concentrations,raw);
  check(error.error<=(f.steps===1?LIMITS.oneCycle:LIMITS.manySteps),`${f.name}: c error ${error.error}`);
  check(state.kActual===expected.kActual,`${f.name}: wrong actual K`);
  check(state.kActual<=state.kCap&&state.kCap<=64,`${f.name}: majorant invariant`);
  check(after.min>=0&&after.max<=1,'Invalid canonical concentrations');
  check(Math.abs(after.Q-before.Q)<=1e-5*Math.max(1,before.Q),'Fixed graph mass drift');
  check(after.variance-before.variance<=2e-6*Math.max(1,before.variance),'Fixed graph variance rose');
  if(f.uniform!==undefined)check(error.error===0,'Uniform changed');
  if(f.unchanged)check(maxError(concentrations,raw.map(p=>p.c)).error===0,'Blocked/isolated graph changed');
  if(f.mustDiffuse)check(maxError(concentrations,raw.map(p=>p.c)).error>1e-6,'Visible passage did not diffuse');
  if(f.name==='dense128')check(after.variance<before.variance-1e-6,'Nonuniform connected motif did not mix');
  if(rates){let maximum=0;for(const rate of rates)maximum=Math.max(maximum,rate);check(state.maxRate===maximum,"Diagnostic maximum differs from raw rate census");}
  let radialGate;
  if(f.restGate){
    check(state.kActual===1,"Rest window requires exactly eight one-cycle substeps");
    check(f.boundaryDistance>f.support*f.steps*state.kActual,"Rest boundary guard failed");
    const measured=after.radial-before.radial,expectedMoment=4*f.D*dt*f.steps,relative=Math.abs(measured-expectedMoment)/expectedMoment;
    check(relative<=LIMITS.radialRelative,"Nominal product4Dt exceeds1% tolerance");
    radialGate={pass:true,scope:"product-nominal-S11-h26",expected:expectedMoment,measured,relative,
      boundaryDistance:f.boundaryDistance,maximumInfluence:f.support*f.steps*state.kActual,
      steps:f.steps,totalCycles:f.steps*state.kActual,requestedD:f.D,effectiveDt:dt};
  }
  const rateError=graph&&rates?maxError(rates,graph.rates).error:null;
  if(rateError!==null)check(rateError<=1e-4*Math.max(1,graph.maxRate),'Rate census mismatch');
  return {name:f.name,pass:true,particles:raw.length,capacity:f.capacity??CAPACITY,steps:f.steps,D:f.D,
    requestedDt:f.dt,effectiveDt:dt,beta,referenceMoment:NOMINAL.rationalNominal,productMoment:state.moment,
    error,rateError,radialGate,maxDegree:graph?.maxDegree??raw.length-1,before,after,status:state,
    comparisons:f.analytic==='clique'?'analytic-Euler-clique':'independent-f64-unordered-pairs'};
}
async function signature(...views){
  const bytes=views.reduce((n,v)=>n+v.byteLength,0),combined=new Uint8Array(bytes);let offset=0;
  for(const v of views){combined.set(new Uint8Array(v.buffer,v.byteOffset,v.byteLength),offset);offset+=v.byteLength;}
  const hash=await crypto.subtle.digest('SHA-256',combined);
  return {bytes,sha256:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')};
}
async function readBuffer(device,buffer,bytes){
  const staging=device.createBuffer({size:bytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  try{const encoder=device.createCommandEncoder();encoder.copyBufferToBuffer(buffer,0,staging,0,bytes);device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);return staging.getMappedRange().slice(0);}
  finally{try{staging.unmap();}catch{}staging.destroy();}
}
function sourceArrays(f){
  const capacity=f.capacity??CAPACITY,pv=new Float32Array(capacity*4),alive=new Uint32Array(capacity),material=new Uint32Array(capacity*4);
  const c=new Float32Array(material.buffer);
  f.raw.forEach((p,i)=>{check(i<capacity,'Fixture exceeds capacity');pv[i*4]=p.x;pv[i*4+1]=p.y;
    if(p.alive!==false&&p.alive!==0){alive[i]=1;material[i*4]=p.id;c[i*4+2]=p.c;}});
  return {capacity,pv,alive,material};
}
export async function runCpuFixed(){
  const results=[];
  for(const f of actualCases()){
    const raw=vectors(f.raw),c=Float32Array.from(raw,p=>p.c),px=Float32Array.from(raw,p=>p.x),py=Float32Array.from(raw,p=>p.y);
    const owner=new InkDiffusionCpu2D(f.capacity??CAPACITY,f.D,11,1),source={count:raw.length,px,py,idAt:i=>raw[i].id,
      concentrationAt:i=>c[i],publishConcentration:(i,value)=>{c[i]=value;}};
    const start=measures(c),varianceLimit=2e-6*Math.max(1,start.variance);let prior=start.variance,maxRise=0;
    for(let step=1;step<=f.steps;step++){
      owner.execute(source,f.dt,productSolids(f.solids),step);const v=measures(c).variance;
      maxRise=Math.max(maxRise,v-prior);prior=v;
    }
    check(maxRise<=varianceLimit,'CPU fixed graph variance rose');
    const result=benchmark(f,owner.state,c);result.maxVarianceRise=maxRise;result.hostBytes=owner.hostBytes;
    result.rawSignature=await signature(px,py,c);result.vector=await storeVector(f.name,"cpu",c);results.push(result);
    console.log('M3 cpu fixed '+f.name);
  }
  for(const f of admissionCases()){
    const actual=preflightInkDiffusion(f.D,f.dt,CAPACITY,1);
    check(actual.ok===f.expected,`Admission mismatch ${f.name}`);
    if(f.kCap!==undefined)check(actual.kCap===f.kCap,`Kcap mismatch ${f.name}`);
    results.push({name:'product-admission-'+f.name,pass:true,requestedD:String(f.D),requestedDt:String(f.dt),actual});
  }
  // Product h26 is deliberately unchanged. The two-scale moment proof remains independent oracle-only.
  return results;
}
async function gpuSource(device,f){
  const raw=sourceArrays(f),buffers=[];
  const make=data=>{const buffer=device.createBuffer({size:data.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC});
    device.queue.writeBuffer(buffer,0,data);buffers.push(buffer);return buffer;};
  return {raw,source:{pv:make(raw.pv),alive:make(raw.alive),material:make(raw.material)},buffers};
}
export async function runGpuFixed(device){
  const results=[];
  for(const f of actualCases()){
    const fixture=await gpuSource(device,f);let owner;
    try{
      owner=await InkDiffusionGpu2D.create(device,{capacity:fixture.raw.capacity,D:f.D,epoch:11,configurationRevision:1,source:fixture.source});
      let prior=measures(vectors(f.raw).map(p=>p.c)).variance,maxRise=0;
      for(let step=1;step<=f.steps;step++){
        const encoder=device.createCommandEncoder();owner.encode(encoder,fixture.source,f.dt,productSolids(f.solids),step);device.queue.submit([encoder.finish()]);
        // Closed fixed graphs measure at checkpoints. Every-subcycle gate is a separate one-cycle fixture.
        if(f.steps<=8||step%50===0){await owner.validateSubmission();
          const words=new Float32Array(await readBuffer(device,fixture.source.material,fixture.raw.capacity*16));
          const c=vectors(f.raw).map((_p,i)=>words[i*4+2]),v=measures(c).variance;maxRise=Math.max(maxRise,v-prior);prior=v;}
      }
      await owner.validateSubmission();const diagnostic=await owner.readDiagnostics();
      const material=await readBuffer(device,fixture.source.material,fixture.raw.capacity*16),words=new Uint32Array(material),floats=new Float32Array(material);
      const c=vectors(f.raw).map((_p,i)=>floats[i*4+2]);
      for(let i=0;i<fixture.raw.capacity;i++){
        check(words[i*4]===fixture.raw.material[i*4]&&words[i*4+1]===0&&words[i*4+3]===0,'GPU altered identity/reserved');
        if(!fixture.raw.alive[i])check(floats[i*4+2]===0,'GPU altered dead tail');
      }
      const ratesData=new Float32Array(await readBuffer(device,owner.rate,fixture.raw.capacity*4));
      const result=benchmark(f,owner.state,c,Array.from(ratesData.subarray(0,c.length)));
      check(diagnostic[7]===c.length,'GPU live census differs');
      check(diagnostic[0]===0,'GPU diagnostic fault');
      result.diagnostic=Array.from(diagnostic);result.maxCheckpointVarianceRise=maxRise;
      result.rawSignature=await signature(fixture.raw.pv,new Float32Array(c),words);
      result.vector=await storeVector(f.name,"gpu",c);
      result.residentBytes=owner.residentBytes;result.layout=owner.layout;
      results.push(result);console.log('M3 gpu fixed '+f.name);
    }finally{owner?.destroy();fixture.buffers.forEach(b=>b.destroy());}
  }
  return results;
}

/** Terminal faults are deliberately isolated from expected, preflight-atomic refusals. */
export async function runGpuFaults(device){
  const results=[];
  for(const fault of ['source-nan','majorant-zero','linked-cycle']){
    const f={capacity:8,D:20,raw:[{id:1,x:0,y:0,c:1},{id:2,x:1,y:0,c:0}]};
    const fixture=await gpuSource(device,f);let owner,corrupt;
    try{
      owner=await InkDiffusionGpu2D.create(device,{capacity:8,D:20,epoch:12,configurationRevision:1,source:fixture.source});
      if(fault==='source-nan')device.queue.writeBuffer(fixture.source.pv,0,new Float32Array([NaN]));
      const encoder=device.createCommandEncoder();
      if(fault==='linked-cycle'){
        corrupt=device.createBuffer({size:4,usage:GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST});
        device.queue.writeBuffer(corrupt,0,new Uint32Array([0]));
        const begin=encoder.beginComputePass.bind(encoder);
        encoder.beginComputePass=descriptor=>{
          if(descriptor?.label==='ink-diffusion.rates')encoder.copyBufferToBuffer(corrupt,0,owner.index,owner.layout.buckets*4,4);
          return begin(descriptor);
        };
      }
      owner.encode(encoder,fixture.source,DT,[],1);
      if(fault==='majorant-zero')device.queue.writeBuffer(owner.uniforms,7*4,new Uint32Array([0]));
      device.queue.submit([encoder.finish()]);const diagnostic=await owner.readDiagnostics();
      check(diagnostic[0]!==0&&owner.state.state==='faulted','Injected fault was not terminal');
      const actual=new Uint32Array(await readBuffer(device,fixture.source.material,8*16));
      check(actual.every((value,i)=>value===fixture.raw.material[i]),'Fault partially published canonical c');
      let rejected=false;try{await owner.validateSubmission();}catch{rejected=true;}
      check(rejected,'Fault accepted validation');
      if(fault==='source-nan')device.queue.writeBuffer(fixture.source.pv,0,fixture.raw.pv);
      rejected=false;try{owner.encode(device.createCommandEncoder(),fixture.source,DT,[],2);}catch{rejected=true;}
      check(rejected&&owner.state.state==='faulted','Fault was cleared by a later step');
      results.push({name:'terminal-'+fault,pass:true,diagnostic:Array.from(diagnostic),status:owner.state,
        canonicalUnchanged:true,rollbackMechanicalClaim:false,rawSignature:await signature(actual)});
    }finally{owner?.destroy();corrupt?.destroy();fixture.buffers.forEach(b=>b.destroy());}
  }
  return results;
}
function random(){let s=0x6d325a71;return()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/2**32;};}
async function freshDevice(referenceInfo){
  const adapter=await navigator.gpu.requestAdapter();check(adapter,'No WebGPU adapter');
  const info=Object.fromEntries(['vendor','architecture','device','description'].map(k=>[k,adapter.info[k]]));
  if(referenceInfo)check(JSON.stringify(info)===JSON.stringify(referenceInfo),'Device family changed between sequential fixtures');
  const device=await adapter.requestDevice(gpuDeviceDescriptor(adapter));
  device.addEventListener('uncapturederror',event=>globalThis.recordM3GpuError?.(event.error.message));
  return {device,info};
}
function canonical(snapshot){
  check(snapshot.liveCount===snapshot.particleIds.length&&snapshot.liveCount===snapshot.concentrations.length,'Snapshot count mismatch');
  check(new Set(snapshot.particleIds).size===snapshot.liveCount&&snapshot.particleIds.every(id=>id>0),'Snapshot IDs invalid');
  check(snapshot.concentrations.every(c=>Number.isFinite(c)&&c>=0&&c<=1),'Snapshot canonical c invalid');
  check(snapshot.material.subarray(snapshot.liveCount*4).every(v=>v===0),'Snapshot tail invalid');
}
async function checkpoint(snapshot,state,step,budget,budgetAbs){
  canonical(snapshot);const m=measures(snapshot.concentrations);
  check(Math.abs(m.Q-budget)<=1e-5*Math.max(1,budgetAbs),'Independent source/sink Q budget mismatch');
  const ledger=snapshot.ledger,ledgerQ=ledger.initialQ+ledger.injectedQ+ledger.emittedQ-ledger.removedQ;
  check(Math.abs(m.Q-ledgerQ)<=1e-5*Math.max(1,ledger.initialQ+ledger.injectedQ+ledger.emittedQ+ledger.removedQ),'Ledger Q mismatch');
  return {step,liveCount:snapshot.liveCount,epoch:snapshot.epoch,revision:snapshot.revision,
    simulatedSeconds:snapshot.simulatedSeconds,profile:snapshot.profile,state:state?{...state}:null,
    physicalSignature:await signature(snapshot.physical),materialSignature:await signature(snapshot.material),
    measures:m,Qbudget:budget,QbudgetAbs:budgetAbs,ledger:{...ledger}};
}
function cpuEvents(sim){
  const ink=sim.ink;check(ink,'CPU material owner absent');let emitted=0,removed=0,births=0,deaths=0;
  const remove=ink.remove.bind(ink),birth=ink.birth.bind(ink);
  ink.remove=(index,last)=>{const c=ink.concentrationAt(index),value=remove(index,last);check(value===c,'CPU remove c mismatch');removed+=c;deaths++;return value;};
  ink.birth=(index,id)=>{birth(index,id);emitted+=ink.concentrationAt(index);births++;};
  return {read(){return{emitted,removed,births,deaths};},destroy(){ink.remove=remove;ink.birth=birth;}};
}
/** Raw transport proof reads post-diffusion canonical values before mechanical compaction. */
function gpuEvents(sim,device){
  const bytes=CAPACITY*88+128,stage=device.createBuffer({size:bytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  const pass=sim._pass.bind(sim),ink=sim.ink;check(ink,'GPU material owner absent');
  sim._pass=(encoder,name,k,n,binding)=>{
    if(name==='compactA'){
      encoder.copyBufferToBuffer(sim.pvBuf,0,stage,0,CAPACITY*16);
      encoder.copyBufferToBuffer(sim.aliveBuf,0,stage,CAPACITY*16,CAPACITY*4);
      encoder.copyBufferToBuffer(sim.aliveDstBuf,0,stage,CAPACITY*20,CAPACITY*4);
      encoder.copyBufferToBuffer(ink.current,0,stage,CAPACITY*24,CAPACITY*16);
      encoder.copyBufferToBuffer(sim.statsBuf,0,stage,CAPACITY*40,64);
    }
    if(name==='renderPack'){
      encoder.copyBufferToBuffer(ink.contributions,0,stage,CAPACITY*40+64,CAPACITY*16);
      encoder.copyBufferToBuffer(sim.pvBuf,0,stage,CAPACITY*56+64,CAPACITY*16);
      encoder.copyBufferToBuffer(ink.current,0,stage,CAPACITY*72+64,CAPACITY*16);
      encoder.copyBufferToBuffer(sim.statsBuf,0,stage,CAPACITY*88+64,64);
    }
    pass(encoder,name,k,n,binding);
  };
  let emitted=0,removed=0,births=0,deaths=0;
  return {bytes,async audit(){
    await stage.mapAsync(GPUMapMode.READ);const data=stage.getMappedRange().slice(0);stage.unmap();
    const pv=new Uint32Array(data,0,CAPACITY*4),alive=new Uint32Array(data,CAPACITY*16,CAPACITY),dst=new Uint32Array(data,CAPACITY*20,CAPACITY);
    const old=new Uint32Array(data,CAPACITY*24,CAPACITY*4),oldF=new Float32Array(data,CAPACITY*24,CAPACITY*4);
    const stats=new Uint32Array(data,CAPACITY*40,16),contributions=new Float32Array(data,CAPACITY*40+64,CAPACITY*4);
    const finalPV=new Uint32Array(data,CAPACITY*56+64,CAPACITY*4),final=new Uint32Array(data,CAPACITY*72+64,CAPACITY*4),finalF=new Float32Array(data,CAPACITY*72+64,CAPACITY*4);
    const total=stats[0],survivors=stats[5];check(total<=CAPACITY&&survivors<=total,'Raw census invalid');
    let e=0,r=0,rawE=0,rawR=0,newBirths=0,newDeaths=0;
    for(let i=0;i<CAPACITY;i++){
      rawE+=contributions[i*4+1];rawR+=contributions[i*4+2];
      if(old[i*4]===0)continue;
      if(!alive[i]){r+=oldF[i*4+2];newDeaths++;continue;}
      const target=dst[i];check(target<survivors,'Raw gather destination invalid');
      for(let word=0;word<4;word++)check(pv[i*4+word]===finalPV[target*4+word]&&old[i*4+word]===final[target*4+word],'Post-diffusion c/ID not transported with physical carrier');
    }
    for(let i=survivors;i<total;i++){e+=finalF[i*4+2];newBirths++;}
    check(Math.abs(e-rawE)<=1e-6*Math.max(1,e)&&Math.abs(r-rawR)<=1e-6*Math.max(1,r),'Raw event reduction mismatch');
    emitted+=e;removed+=r;births+=newBirths;deaths+=newDeaths;
    return{emitted,removed,births,deaths,total,survivors};
  },destroy(){sim._pass=pass;stage.destroy();}};
}
async function cullPhysicalOnly(sim,snapshot,device){
  const count=Math.min(32,snapshot.liveCount),data=snapshot.physical.slice();
  for(let i=0;i<count;i++){data[i*4]=sim.W+320+i*32;data[i*4+1]=-240;data[i*4+2]=0;data[i*4+3]=0;}
  if(device)device.queue.writeBuffer(sim.pvBuf,0,data);
  else for(let i=0;i<count;i++){sim.px[i]=data[i*4];sim.py[i]=data[i*4+1];sim.vx[i]=0;sim.vy[i]=0;}
  return count;
}
/** API gate is mandatory: future Sim hooks cannot be mistaken for an implemented runtime. */
export async function runRuntime({phase,count,referenceInfo}){
  let sim,device,events;const initialRandom=Math.random;let info;
  try{
    Math.random=random();
    if(phase==='gpu'){({device,info}=await freshDevice(referenceInfo));sim=await SimGPU.create(3200,1800,device);}
    else sim=new Sim(3200,1800);
    sim.maxN=count;sim.spawn();check(sim.N===count,'Actual spawn population differs');sim.wwScale=0;
    check(typeof sim.configureInkDiffusion==='function'&&typeof sim.preflightMaterialBatch==='function'&&
      typeof sim.refreshInkDiffusionDiagnostics==='function'&&sim.inkDiffusionState,'M3 Sim APIs not implemented: runtime600 gate blocked, never qualified');
    Math.random=initialRandom;
    accepted(await sim.enablePassiveInk({...PROFILE,diffusionPerSecond:0}));
    let snapshot=await sim.readMaterialSnapshot();canonical(snapshot);check(snapshot.liveCount===count,'Actual live census differs');
    accepted(sim.addInk({epoch:snapshot.epoch,center:[snapshot.physical[0],snapshot.physical[1]],radius:2,dose01:.7}));
    snapshot=await sim.readMaterialSnapshot();const seed=snapshot;
    const initialById=new Map(Array.from(snapshot.particleIds,(id,i)=>[id,new Uint32Array(snapshot.concentrations.buffer,snapshot.concentrations.byteOffset,snapshot.liveCount)[i]]));
    for(let i=0;i<4;i++)sim.step(DT,false,false);
    snapshot=await sim.readMaterialSnapshot();
    const bits=new Uint32Array(snapshot.concentrations.buffer,snapshot.concentrations.byteOffset,snapshot.liveCount);
    for(let i=0;i<snapshot.liveCount;i++)check(bits[i]===initialById.get(snapshot.particleIds[i]),'D0 changed c(id) bits');
    check(sim.inkDiffusionState.residentBytes===0&&sim.inkDiffusionState.hostBytes===0&&sim.inkDiffusionState.state==='off','D0 has diffusion resources');
    const beforeConfiguration=snapshot;accepted(await sim.configureInkDiffusion(20,{externalResidentBytes:0,externalTransitionBytes:0}));
    snapshot=await sim.readMaterialSnapshot();check(snapshot.epoch===beforeConfiguration.epoch,'D configuration changed epoch');
    check((await signature(snapshot.physical,snapshot.material)).sha256===(await signature(beforeConfiguration.physical,beforeConfiguration.material)).sha256,'D configuration changed carriers');
    let budget=snapshot.QLive,budgetAbs=budget,emitted=0,removed=0;
    const checkpoints=[await checkpoint(snapshot,sim.inkDiffusionState,0,budget,budgetAbs)];
    events=device?gpuEvents(sim,device):cpuEvents(sim);
    sim.tap.on=true;sim.tap.rate=240;sim.tap.acc=0;accepted(sim.setEmitterConcentration(0));
    for(let step=1;step<=600;step++){
      if([1,301].includes(step))await cullPhysicalOnly(sim,snapshot,device);
      if(step===301)accepted(sim.setEmitterConcentration(1));
      const preflight=sim.preflightMaterialBatch(1,DT);accepted(preflight);
      sim.mouse.active=step>=30&&step<=450;sim.mouse.x=sim.W*.5;sim.mouse.y=sim.tank.floor-65;
      sim.mouse.vx=Math.sin(step*.03)*190;sim.mouse.vy=Math.cos(step*.02)*95;
      sim.step(DT,false,false);const event=device?await events.audit():events.read();
      budget+=event.emitted-emitted-(event.removed-removed);budgetAbs+=event.emitted-emitted+event.removed-removed;
      emitted=event.emitted;removed=event.removed;
      if(step%50===0||[1,301].includes(step)){
        if(device){sim._poll();await sim.pollPromise;}
        snapshot=await sim.readMaterialSnapshot();await sim.refreshInkDiffusionDiagnostics();
        check(sim.inkDiffusionState.state==='validated','Runtime diffusion unvalidated');
        checkpoints.push(await checkpoint(snapshot,sim.inkDiffusionState,step,budget,budgetAbs));
        console.log(`M3 ${phase} ${count} step${step} live${snapshot.liveCount}`);
      }
    }
    events.destroy();events=undefined;
    const lifecycle=await runNumericLifecycle(sim,device,{heldMaps:phase==="gpu"&&count===3200});
    const final=checkpoints.at(-1);check(emitted>0&&removed>0,'Runtime did not exercise colored births and deaths');
    check(!sim.lastErr,'Physical solver reported error');
    return{pass:true,phase,population:count,capacity:CAPACITY,diffusionSteps:600,d0Steps:4,dt:DT,D:20,device:info,
      initialLive:seed.liveCount,lifecycle,emittedQ:emitted,removedQ:removed,finalLive:final.liveCount,checkpoints,
      oracleStagingBytes:device?CAPACITY*88+128:0,physicalFixture:'32 lateral carriers PV-only at steps1/301; no natural-drainage claim',
      trajectoryParityClaim:false,fullPopulationRuntime:true};
  }finally{Math.random=initialRandom;events?.destroy();sim?.destroyPassiveInk();device?.destroy();}
}
export async function runProbe({phase='cpu',scope='full'}={}){
  check(['cpu','gpu'].includes(phase)&&['full','isolated'].includes(scope),'Explicit M3 phase/scope invalid');
  const cases=[],runtimes=[],coverage={isolatedOperator:false,fullPopulationClique:false,terminalSourceFault:false,
    productRuntime600:false,application:false,twoScaleProduct:false,qualification:false};
  let fixtureDevice,info;
  try{
    if(phase==='cpu')cases.push(...await runCpuFixed());
    else{({device:fixtureDevice,info}=await freshDevice());cases.push(...await runGpuFixed(fixtureDevice));
      cases.push(...await runGpuFaults(fixtureDevice));coverage.terminalSourceFault=true;fixtureDevice.destroy();fixtureDevice=undefined;}
    coverage.isolatedOperator=true;coverage.fullPopulationClique=true;coverage.productNominal4Dt=true;
    if(scope==='full'){
      for(const count of [3200,12000])runtimes.push(await runRuntime({phase,count,referenceInfo:info}));
      coverage.productRuntime600=true;
    }
    return{ok:true,phase,scope,cases,runtimes,device:info,coverage,
      limits:LIMITS,independentTwoScale:'software oracle only; product remains h26',
      interpretation:'Checks selected in this numeric harness only. M3 qualification also requires source review, application and memory/lifecycle gates.'};
  }catch(error){return{ok:false,phase,scope,cases,runtimes,device:info,coverage,failure:error.stack||String(error)};}
  finally{fixtureDevice?.destroy();}
}

async function rawSimSignature(sim,device){
  const ink=sim.ink;check(ink,'Raw material source absent');let physical,material;
  if(device){physical=new Uint32Array(await readBuffer(device,sim.pvBuf,CAPACITY*16));material=new Uint32Array(await readBuffer(device,ink.current,CAPACITY*16));}
  else{physical=new Float32Array(CAPACITY*4);for(let i=0;i<sim.N;i++)physical.set([sim.px[i],sim.py[i],sim.vx[i],sim.vy[i]],i*4);material=ink.copyWords();}
  return{data:await signature(physical,material),metadata:JSON.stringify({N:sim.N,time:sim.simulatedSeconds,tap:{...sim.tap},mouse:{...sim.mouse},
    hole:{...sim.hole},epoch:ink.epoch,revision:ink.revision,executedRevision:ink.executedRevision,submittedRevision:ink.submittedRevision,
    nextId:ink.nextId,commands:ink.commands,journalCount:ink.journalCount,ledger:ink.ledger(),D:ink.profile.diffusionPerSecond})};
}
function countedSubmission(device){
  if(!device)return{counts:{write:0,submit:0},restore(){}};
  const write=device.queue.writeBuffer.bind(device.queue),submit=device.queue.submit.bind(device.queue),counts={write:0,submit:0};
  device.queue.writeBuffer=(...args)=>{counts.write++;return write(...args);};
  device.queue.submit=(...args)=>{counts.submit++;return submit(...args);};
  return{counts,restore(){device.queue.writeBuffer=write;device.queue.submit=submit;}};
}
async function retainedRead(sim,device,{name,action,expectedReasons=['aborted','stale']}){
  const create=device.createBuffer.bind(device);let release,mark;
  const held=new Promise(resolve=>{release=resolve;}),mapped=new Promise(resolve=>{mark=resolve;});let intercepted=false;
  device.createBuffer=descriptor=>{
    const buffer=create(descriptor);
    if(!intercepted&&(descriptor.usage&GPUBufferUsage.MAP_READ)&&descriptor.size>=CAPACITY*32){
      intercepted=true;const map=buffer.mapAsync.bind(buffer);
      buffer.mapAsync=async(...args)=>{await map(...args);mark();await held;};
    }
    return buffer;
  };
  const read=sim.readMaterialSnapshot().then(value=>({success:true,value}),error=>({success:false,name:error.name,reason:error.reason,message:error.message}));
  try{
    await Promise.race([mapped,read.then(()=>{throw Error("Read ended before target real map");})]);const pending=Promise.resolve(action()).then(()=>({ok:true}),error=>({ok:false,error}));
    await new Promise(resolve=>{let frames=0;const frame=()=>{if(++frames===3)resolve();else requestAnimationFrame(frame);};requestAnimationFrame(frame);});
    release();const outcome=await read;const actionResult=await pending;check(actionResult.ok,name+" action failed: "+String(actionResult.error));
    check(!outcome.success&&(expectedReasons.includes(outcome.reason)||outcome.name==='AbortError'),name+' delivered stale success or wrong rejection');
    return{name,pass:true,mappedBeforeAction:true,delayAfterRealMap:'3 requestAnimationFrame',outcome,oldSuccess:false};
  }finally{release();device.createBuffer=create;}
}
/** Numeric API lifecycle; root separately proves frame clock, actual renderer budgets and UI mode/capture. */
export async function runNumericLifecycle(sim,device,{heldMaps=false}={}){
  const results=[];let snapshot=await sim.readMaterialSnapshot();canonical(snapshot);
  const baseline=await signature(snapshot.physical,snapshot.material),oldEpoch=snapshot.epoch;
  const abort=new AbortController();abort.abort();
  const refused=await sim.configureInkDiffusion(1,{externalResidentBytes:0,externalTransitionBytes:0},abort.signal);
  check(!refused.ok&&(refused.reason==='aborted'||refused.reason==='stale'),'Preaborted configure admitted');
  snapshot=await sim.readMaterialSnapshot();check((await signature(snapshot.physical,snapshot.material)).sha256===baseline.sha256,'Aborted configure changed state');
  results.push({name:'preaborted-configuration',pass:true,result:refused});
  // Accepted command deliberately remains pending across dt0 and invalid direct-step checks.
  accepted(sim.addInk({epoch:snapshot.epoch,center:[snapshot.physical[0],snapshot.physical[1]],radius:2,dose01:.05}));
  for(const dt of [0,-DT,NaN,Infinity]){
    const before=await rawSimSignature(sim,device),counter=countedSubmission(device);let error;
    try{sim.step(dt,false,false);}catch(caught){error={name:caught.name,reason:caught.reason,message:caught.message};}
    finally{counter.restore();}
    const after=await rawSimSignature(sim,device);
    check(before.data.sha256===after.data.sha256&&before.metadata===after.metadata,'dt0/invalid step consumed a command or mutated state');
    check(counter.counts.write===0&&counter.counts.submit===0,'dt0/invalid step wrote or submitted GPU');
    if(dt!==0)check(error?.reason==='invalid','Invalid dt lacks explicit refusal');
    results.push({name:'direct-step-'+String(dt),pass:true,error,submissionCounts:counter.counts,unchanged:before.data});
  }
  // Independent explicit flush is allowed to consume that command while paused.
  accepted(await sim.flushMaterialCommands());snapshot=await sim.readMaterialSnapshot();const configured=await signature(snapshot.physical,snapshot.material);
  accepted(await sim.configureInkDiffusion(0,{externalResidentBytes:0,externalTransitionBytes:0}));
  const off=await sim.readMaterialSnapshot();check(off.epoch===oldEpoch&&(await signature(off.physical,off.material)).sha256===configured.sha256,'D>0 to0 changed carriers');
  check(sim.inkDiffusionState.state==='off'&&sim.inkDiffusionState.residentBytes===0&&sim.inkDiffusionState.hostBytes===0,'Retired M3 owner not freed');
  accepted(await sim.configureInkDiffusion(20,{externalResidentBytes:0,externalTransitionBytes:0}));
  const on=await sim.readMaterialSnapshot();check(on.epoch===oldEpoch&&(await signature(on.physical,on.material)).sha256===configured.sha256,'D0 to20 changed carriers');
  results.push({name:'D20-off-on',pass:true,carriersUnchanged:configured,status:{...sim.inkDiffusionState}});
  if(device&&heldMaps){
    check(typeof sim.resetPassiveInkWater==='function','Real GPU reset API absent');
    results.push(await retainedRead(sim,device,{name:'reset-after-real-map',action:()=>sim.resetPassiveInkWater(1)}));
    const fresh=await sim.readMaterialSnapshot();canonical(fresh);
    check(fresh.epoch!==oldEpoch&&fresh.QLive===0,'Reset did not create pure fresh epoch');
    check(sim.inkDiffusionState.epoch===fresh.epoch,'M3 reset epoch stale');
    results.push(await retainedRead(sim,device,{name:'destroy-owner-after-real-map',action:()=>sim.destroyPassiveInk()}));
    let rejected=false;try{await sim.readMaterialSnapshot();}catch{rejected=true;}
    check(rejected,'Destroyed owner delivered new success');
  }
  return results;
}

async function storeVector(name,phase,c){
  const floats=Float32Array.from(c),bytes=new Uint8Array(floats.buffer);let binary='';
  for(const byte of bytes)binary+=String.fromCharCode(byte);
  const rawSignature=await signature(floats);
  check(typeof globalThis.saveM3Vector==='function','Raw-vector archive unavailable; CPU/GPU parity proof cannot be retained');
  const file=await globalThis.saveM3Vector(phase+'-'+name.replace(/[^a-z0-9-]/g,'-'),btoa(binary));
  return{file,...rawSignature,concentrations:floats.length};
}
