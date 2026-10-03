// Isolated real WGSL operators. No material owner or expected-field writes.
import {kCompactB,kCompactVelB,kRenderPack} from '/src/shaders/3d/kernels.ts';
import {SIMPARAMS3_SIZE} from '/src/shaders/3d/head.ts';
import {createUniformViews,writeSim3DU32} from '/src/gpuParams.ts';
import {WATER_LEVEL_CELLS_3D} from '/src/waterLevel3d.ts';
import {physicalRun} from './gpu-default.mjs';
const check=(value,message)=>{if(!value)throw Error(message);};
const entries=[
  {name:'compactB',property:'kCompactB',code:kCompactB,guard:'  let capacity = min(CAPC, min(arrayLength(&pv), min(arrayLength(&tmp), arrayLength(&alive))));\n  if (i >= capacity) { return; }',types:['uniform','storage','read-only-storage','storage','storage']},
  {name:'compactVelB',property:'kCompactVelB',code:kCompactVelB,guard:'  let capacity = min(CAPC, min(arrayLength(&velBuf), arrayLength(&tmp)));\n  if (i >= capacity) { return; }',types:['uniform','storage','read-only-storage','storage','storage']},
  {name:'renderPack',property:'kRenderPack',code:kRenderPack,guard:'  let capacity = min(CAPC, min(arrayLength(&outBuf), min(arrayLength(&pv), arrayLength(&alive))));\n  if (i >= capacity) { return; }',types:['uniform','read-only-storage','read-only-storage','storage','storage']}
];
const oldGuard='  if (i >= CAPC) { return; }';
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof value==='string'?new TextEncoder().encode(value):value)),v=>v.toString(16).padStart(2,'0')).join('');
const same=(a,b)=>a.byteLength===b.byteLength&&new Uint32Array(a.buffer||a,a.byteOffset||0,a.byteLength/4).every((v,i)=>v===new Uint32Array(b.buffer||b,b.byteOffset||0,b.byteLength/4)[i]);
function base64(buffer){const bytes=new Uint8Array(buffer);let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);}
async function archiveRaw(name,array){return window.saveM4Raw(name,base64(array.buffer||array));}
let sourceProof;
async function archiveSources(){if(sourceProof)return sourceProof;const raw=(await import('/src/shaders/3d/kernels.ts?raw')).default,head=(await import('/src/shaders/3d/head.ts?raw')).default;let old=raw;
  for(const entry of entries){check(entry.code.split(entry.guard).length===2,entry.name+' final guard anchor must be unique');check(old.split(entry.guard).length===2,'Whole-source guard anchor must be unique');old=old.replace(entry.guard,oldGuard);entry.oldCode=entry.code.replace(entry.guard,oldGuard);}
  const historyPath='/docs/reviews/2026-10-03-passive-ink-3d/gpu-result-history-6.json';const response=await fetch(historyPath);check(response.ok,'Historical pre-fix OFF report unavailable');const historical=await response.json();
  check(historical.scope==='offFullCapBounds'&&historical.sourcesUnchanged,'Historical OFF identity is not the frozen pre-fix run');const oldSha256=await digest(old),currentSha256=await digest(raw),headSha256=await digest(head);
  check(oldSha256===historical.sourceHashesBefore['src/shaders/3d/kernels.ts'],'Reconstructed old source differs from actual historical source SHA');check(headSha256===historical.sourceHashesBefore['src/shaders/3d/head.ts'],'Shared WGSL preamble differs from historical reference');
  const artifacts=[];for(const [name,text,extension]of [['bounds-kernels-old',old,'txt'],['bounds-kernels-current',raw,'txt'],['bounds-shared-head',head,'txt']])artifacts.push(await window.saveM4Source(name,text,extension));
  for(const entry of entries){entry.sourceSha256={old:await digest(entry.oldCode),current:await digest(entry.code)};for(const version of ['old','current'])artifacts.push(await window.saveM4Source('bounds-'+entry.name.toLowerCase()+'-'+version,version==='old'?entry.oldCode:entry.code,'wgsl'));}
  return sourceProof={oldSha256,currentSha256,headSha256,historicalReference:historyPath,historicalSourceUnchanged:true,reconstruction:'Only three exact declaration/guard pairs replaced with original CAPC guard',artifacts};}
async function pipeline(device,entry,code){device.pushErrorScope('validation');let pipe,error;try{const module=device.createShaderModule({label:'m4-oracle-bounds-'+entry.name,code}),info=await module.getCompilationInfo();check(!info.messages.some(m=>m.type==='error'),'Actual WGSL compilation failed: '+entry.name);
  const layout=device.createBindGroupLayout({entries:entry.types.map((type,binding)=>({binding,visibility:GPUShaderStage.COMPUTE,buffer:{type}}))});pipe={layout,pipe:await device.createComputePipelineAsync({label:'m4-oracle-bounds-'+entry.name,layout:device.createPipelineLayout({bindGroupLayouts:[layout]}),compute:{module,entryPoint:'main'}})};
  }finally{error=await device.popErrorScope();}check(!error,'Actual operator pipeline scope failed: '+error?.message);return pipe;}
function fixture(capacity,tail){const live=tail?capacity-3:capacity,pv=new Float32Array(4*capacity),vel=new Float32Array(4*capacity),alive=new Uint32Array(capacity),counters=new Uint32Array(16),uniform=createUniformViews(SIMPARAMS3_SIZE);
  for(let i=0;i<live;i++){pv.set([i%37+.125,i%53+1.5,i%19-9.25,.75],4*i);vel.set([.5+.125*(i%31),-.75-.25*(i%17),.0625*((i%29)+1),.25],4*i);alive[i]=1;}
  counters[0]=live;counters[5]=live;writeSim3DU32(uniform.u32,live,0,0,1,1,1,0,0,3);uniform.f32.set([-220,220,0,300,-220,220],13);
  return{capacity,live,pv,vel,alive,counters,uniform,tail};}
async function execute(device,entry,p,f,extraGroups,version,attempt=0){const buffers=[],make=(label,data,uniform=false)=>{const b=device.createBuffer({label:'m4-oracle-bounds-'+label,size:data.byteLength,usage:uniform?GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC});device.queue.writeBuffer(b,0,data);buffers.push(b);return b;};let stage;
  try{const u=make('uniform',f.uniform.u32,true),pv=make('pv',f.pv),vel=make('vel',f.vel),alive=make('alive',f.alive),counters=make('counters',f.counters),out=make('out',new Uint32Array(4*f.capacity)),columns=make('columns',new Uint32Array(WATER_LEVEL_CELLS_3D));
    let bindings,observed,expected;if(entry.name==='compactB'){bindings=[u,out,pv,alive,counters];observed=[out,alive];expected=new Uint32Array(5*f.capacity);expected.set(new Uint32Array(f.pv.buffer));expected.set(f.alive,4*f.capacity);}
    else if(entry.name==='compactVelB'){bindings=[u,out,vel,alive,counters];observed=[out];expected=new Uint32Array(f.vel.buffer);}
    else{bindings=[u,pv,alive,out,columns];observed=[out];expected=new Uint32Array(f.pv.buffer);}
    const group=device.createBindGroup({layout:p.layout,entries:bindings.map((buffer,binding)=>({binding,resource:{buffer}}))}),bytes=expected.byteLength;
    stage=device.createBuffer({label:'m4-oracle-bounds-map',size:bytes,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();pass.setPipeline(p.pipe);pass.setBindGroup(0,group);const groups=Math.ceil(f.capacity/64)+extraGroups;pass.dispatchWorkgroups(groups);pass.end();let offset=0;for(const b of observed){encoder.copyBufferToBuffer(b,0,stage,offset,b.size);offset+=b.size;}device.queue.submit([encoder.finish()]);await stage.mapAsync(GPUMapMode.READ);const actual=new Uint32Array(stage.getMappedRange().slice(0));stage.unmap();
    const name='bounds-'+entry.name.toLowerCase()+'-'+version+'-c'+f.capacity+'-'+(f.tail?'tail':'full')+'-g'+extraGroups+'-a'+attempt;
    const raw=await archiveRaw(name,actual),ok=same(actual,expected);let firstMismatch;for(let word=0;word<expected.length;word++)if(expected[word]!==actual[word]){firstMismatch={word,slot:word<4*f.capacity?Math.floor(word/4):word-4*f.capacity,channel:word<4*f.capacity?word%4:'alive',expected:expected[word],actual:actual[word]};break;}
    return{kernel:entry.name,version,capacity:f.capacity,live:f.live,tailZeros:f.capacity-f.live,groups,extraDiagnosticGroups:extraGroups,extraInvocations:groups*64-f.capacity,attempt,ok,firstMismatch,lastLiveExpected:Array.from(expected.slice(4*(f.live-1),4*f.live)),lastLiveActual:Array.from(actual.slice(4*(f.live-1),4*f.live)),expectedSha256:await digest(expected),actualSha256:await digest(actual),raw,diagnosticGpuBytes:buffers.reduce((sum,b)=>sum+b.size,stage.size),materialSourceWrites:0};
  }finally{stage?.destroy();for(const b of buffers)b.destroy();}}
export async function boundsGuardRegression(device){const report={name:'three-actual-bound-guards',ok:false,scope:'isolated real kernels; frozen in-range tags with nonzero last live PV/velocity and zero tail; no material source',source:await archiveSources(),cases:[],redCoverage:{},capacities:[65,127,129,12000],qualificationLimits:['Extra 512 invocations are a labelled diagnostic dispatch, separate from actual rounded Sim dispatch','No 600-step population replay or free trajectory comparison']};
  try{for(const entry of entries){const old=await pipeline(device,entry,entry.oldCode),current=await pipeline(device,entry,entry.code);let red=false;
    for(const capacity of report.capacities)for(const tail of [false,true])for(const extra of [0,8]){const f=fixture(capacity,tail);const oldResult=await execute(device,entry,old,f,extra,'old');report.cases.push(oldResult);red ||= !tail&&!oldResult.ok;
      const result=await execute(device,entry,current,f,extra,'current');report.cases.push(result);check(result.ok,'Current operator raw bit comparison failed: '+entry.name+' CAP '+capacity);}
    // Race outcomes are observed, never fabricated. A small fixed repeat budget
    // may discriminate the historical out-of-range operator on this device.
    for(let attempt=1;!red&&attempt<=4;attempt++){const result=await execute(device,entry,old,fixture(12000,false),8,'old',attempt);report.cases.push(result);red ||= !result.ok;}
    report.redCoverage[entry.name]={oldGuardFailureObserved:red,currentAllBitExact:true};}
    check(Object.values(report.redCoverage).some(v=>v.oldGuardFailureObserved),'No discriminating isolated old-guard red observed; retain historical OFF red separately');
    report.ok=true;return report;
  }catch(error){error.m4Evidence={boundsRegression:report};throw error;}}
export async function short600GuardComplement(device){await archiveSources();const legacy=Object.fromEntries(entries.map(e=>[e.property,e.oldCode])),current=Object.fromEntries(entries.map(e=>[e.property,e.code]));const old=await physicalRun(device,false,undefined,legacy),fresh=await physicalRun(device,false,old,current),comparisons=[];
  check(old.actualInitialN===600&&fresh.actualInitialN===600,'Short complement requires 600 actual live carriers in both real Sim runs');
  check(same(old.initial,fresh.initial),'600 short complement initial seed state differs');for(let i=0;i<old.steps;i++){check(same(old.states[i],fresh.states[i]),'600 short old/current guards changed observed-order physics at step '+(i+1));comparisons.push({step:i+1,PVVelocityAliveBitExact:true,sourceOrderReplayed:true,stateSha256:await digest(old.states[i]),orderSha256:await digest(old.orders[i])});}
  return{name:'nominal600-short-three-guard-complement',ok:true,actualLiveInitial:old.actualInitialN,capacity:12000,steps:20,seed:old.seed,sourceScope:'only three operator pipeline replacements, real observed OFF order replay before A',historical600StepsReplayed:false,initialSha256:await digest(old.initial),diagnosticStorageBridgeBytesPerStep:old.storageReadBridgeBytes[0],observedOrderUploadBytesPerStep:old.orders[0].byteLength,defaultOwnerAbsent:old.defaultOwnerAbsent&&fresh.defaultOwnerAbsent,comparisons};}
