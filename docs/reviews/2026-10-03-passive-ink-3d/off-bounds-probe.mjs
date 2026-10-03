// Isolated physical OFF diagnostic. No material owner, expected matter write,
// kernel change or trajectory qualification. All boundaries use the step encoder.
import {Sim3D} from '/src/sim3d.ts';
const check=(v,m)=>{if(!v)throw Error(m);};
function randomSeed(seed){let state=seed>>>0;return()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};}
async function save(name,raw){let text='';const a=new Uint8Array(raw);for(let i=0;i<a.length;i+=16384)text+=String.fromCharCode(...a.subarray(i,i+16384));return window.saveM4Raw(name,btoa(text));}
function canonical(s){return[['pv',s.pvBuf,16*s.CAP],['vel',s.velBuf,16*s.CAP],['alive',s.aliveBuf,4*s.CAP],['stats',s.statsBuf,64]];}
function capture(s,e,name,entries,groups){let bytes=0;const layout=entries.map(([key,buffer,size])=>{check(buffer&&(buffer.usage&GPUBufferUsage.COPY_SRC)&&size<=buffer.size&&size%4===0,'OFF source copy not admissible '+key);const item={key,size,offset:bytes};bytes+=size;return item;});
  const staging=s.device.createBuffer({label:'m4-oracle-off-bounds-'+name,size:bytes,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});entries.forEach(([,buffer,size],i)=>e.copyBufferToBuffer(buffer,0,staging,layout[i].offset,size));groups.push({name,staging,layout,bytes});}
async function read(groups,tag){const out={},metadata={};for(const g of groups){await g.staging.mapAsync(GPUMapMode.READ);const raw=g.staging.getMappedRange().slice(0);g.staging.unmap();const fields={};for(const part of g.layout)fields[part.key]=new Uint32Array(raw.slice(part.offset,part.offset+part.size));
  out[g.name]={fields,raw};metadata[g.name]={file:await save(tag+'-'+g.name.toLowerCase(),raw),bytes:g.bytes,layout:g.layout};}return{out,metadata};}
function record(fields,i){const p=fields.pv.subarray(i*4,i*4+4),v=fields.vel.subarray(i*4,i*4+4);return{slot:i,alive:fields.alive[i]!==0,aliveWord:fields.alive[i],PVbits:Array.from(p),velBits:Array.from(v),pv:Array.from(new Float32Array(p.buffer,p.byteOffset,p.length)),vel:Array.from(new Float32Array(v.buffer,v.byteOffset,v.length))};}
const bitsEqual=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
export async function offFullCapBounds(device,seed){const random=Math.random;let sim;const groups=[];let pass,create;
  try{Math.random=randomSeed(seed);sim=await Sim3D.create(device,{capacity:12000,aniso:true});sim.maxN=12000;await sim.fitBoxForParticleCount(12000);sim.spawn(1);}
  finally{Math.random=random;}
  try{check(sim.CAP===12000&&sim.N===12000&&!sim.ink&&!sim.materialEnabled,'OFF actual fullCAP fixture not admitted');sim._maxPass=99;
    const initialEncoder=device.createCommandEncoder();capture(sim,initialEncoder,'initial',canonical(sim),groups);device.queue.submit([initialEncoder.finish()]);const initial=await read(groups,'offbounds-'+seed.toString(16));for(const g of groups)g.staging.destroy();groups.length=0;
    const actualInitialLive=initial.out.initial.fields.alive.reduce((n,w)=>n+(w!==0),0);check(actualInitialLive===12000,'GPU live fullCAP population not actually12000');
    pass=sim._pass;create=device.createCommandEncoder;const dispatch=[];
    sim._pass=function(e,name,pipeline,n,...args){if(name==='compactB')capture(sim,e,'beforeCompactB',[...canonical(sim),['destination',sim.aliveDstBuf,4*sim.CAP],['survivorPV',sim.tmpBuf,16*sim.CAP],['survivorVel',sim.tmp2Buf,16*sim.CAP]],groups);
      const result=pass.call(this,e,name,pipeline,n,...args);if(name==='compactB'||name==='compactVelB'){const lanes=Math.ceil(Math.min(n,sim.CAP)/64)*64;dispatch.push({name,requestedThreads:n,groups:Math.ceil(Math.min(n,sim.CAP)/64),workgroupSize:64,invokedLanes:lanes,actualCapacity:sim.CAP,extraLanes:Math.max(0,lanes-sim.CAP),firstOutOfCapacityLanes:Array.from({length:Math.min(8,Math.max(0,lanes-sim.CAP))},(_,i)=>sim.CAP+i)});capture(sim,e,name==='compactB'?'afterCompactB':'afterCompactVelB',canonical(sim),groups);}return result;};
    device.createCommandEncoder=function(...args){const e=create.apply(device,args),finish=e.finish.bind(e);e.finish=(...rest)=>{capture(sim,e,'final',canonical(sim),groups);return finish(...rest);};return e;};
    try{sim.step(1/120,false,true);}finally{sim._pass=pass;device.createCommandEncoder=create;}
    const raw=await read(groups,'offbounds-'+seed.toString(16)),pre=raw.out.beforeCompactB.fields,post=raw.out.final.fields,survivors=post.stats[5],total=post.stats[0];
    let firstMismatch;for(let i=0;i<sim.CAP;i++){if(pre.alive[i]===0)continue;const dest=pre.destination[i],source=record(pre,i),out=record(post,dest),channels={alive:out.alive,pv:bitsEqual(source.PVbits,out.PVbits),vel:bitsEqual(source.velBits,out.velBits)};
      if(dest>=survivors||!channels.alive||!channels.pv||!channels.vel){firstMismatch={i,dest,survivors,total,source,out,channels};break;}}
    const indices=[0,Math.max(0,sim.CAP-33),Math.max(0,sim.CAP-2),sim.CAP-1];
    return{name:'off-fullcap-physical-bounds',seed,diagnosticOnly:true,steps:1,actualCapacity:sim.CAP,hostN:sim.N,actualInitialLive,materialOwnerAbsent:!sim.ink,materialResidentBytes:sim.materialState.residentBytes,
      actualDispatch:dispatch,survivors,total,actualFinalLive:post.alive.reduce((n,w)=>n+(w!==0),0),physicalInvariant:{ok:!firstMismatch,firstMismatch},
      finalSlots:Object.fromEntries(['beforeCompactB','afterCompactB','afterCompactVelB','final'].map(name=>[name,indices.map(i=>record(raw.out[name].fields,i))])),
      raw:{initial:initial.metadata.initial,...raw.metadata},sameStepEncoder:true,diagnosticGpuBytes:groups.reduce((n,g)=>n+g.bytes,0),nominal600Qualified:false};
  }finally{if(pass)sim._pass=pass;if(create)device.createCommandEncoder=create;for(const g of groups)g.staging.destroy();sim.disposePassiveInk();}}
