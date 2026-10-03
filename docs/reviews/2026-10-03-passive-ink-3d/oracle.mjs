// Independent CPU oracle: no product/WGSL imports, no runtime adapter or tolerance.
// A record is {id,c,pv:[x,y,z,w],vel:[vx,vy,vz,w],alive?}; inactive records are excluded.
const fail=message=>{throw Error('M4 oracle: '+message);};
export function f32Bits(value){const a=new Float32Array([value]);return new Uint32Array(a.buffer)[0];}
export function sumF64(values){let sum=0,correction=0;for(const value of values){if(!Number.isFinite(value))fail('nonfinite sum input');const next=sum+value;correction+=Math.abs(sum)>=Math.abs(value)?(sum-next)+value:(value-next)+sum;sum=next;}return sum+correction;}
function physicalKey(record){if(record.pv?.length!==4||record.vel?.length!==4)fail('PV/velocity must each contain four components');
  const tuple=[...record.pv,...record.vel];if(tuple.some(v=>!Number.isFinite(v)))fail('nonfinite physical tuple');return tuple.map(f32Bits).join(':');}
export function liveIndex(records){const out=new Map();for(const r of records){if(r.alive===false||r.alive===0)continue;
  if(!Number.isInteger(r.id)||r.id<=0||r.id>0xffffffff)fail('invalid stable ID');if(!Number.isFinite(r.c)||r.c<0||r.c>1)fail('invalid concentration');
  if(out.has(r.id))fail('duplicate live ID '+r.id);physicalKey(r);out.set(r.id,r);}return out;}
export function quantity(records){return sumF64(Array.from(liveIndex(records).values(),r=>r.c));}
export function auditAdvection(before,after){const old=liveIndex(before),next=liveIndex(after),changed=[],born=[],removed=[];
  for(const [id,r]of old){const n=next.get(id);if(!n)removed.push({id,c:r.c});else if(f32Bits(r.c)!==f32Bits(n.c))changed.push({id,before:r.c,after:n.c,beforeBits:f32Bits(r.c),afterBits:f32Bits(n.c)});}
  for(const [id,r]of next)if(!old.has(id))born.push({id,c:r.c});
  const oldQ=quantity(before),newQ=quantity(after),emittedQ=sumF64(born.map(r=>r.c)),removedQ=sumF64(removed.map(r=>r.c));
  return{oldCount:old.size,newCount:next.size,oldQ,newQ,emittedQ,removedQ,residual:newQ-(oldQ+emittedQ-removedQ),changedCount:changed.length,
    firstChanged:changed.slice(0,16),born,removed,exactSurvivorConcentration:changed.length===0};}
// At a frozen gather boundary the physical tuple, not sidx/material, identifies the source carrier.
// Ambiguous tuples are inadmissible, rather than silently resolved by slot or stable ID.
export function auditPhysicalGather(before,after){const index=new Map(),source=liveIndex(before),target=liveIndex(after),errors=[],sourceSlots=new Map();
  before.forEach((r,slot)=>{if(r.alive===false||r.alive===0||!source.has(r.id))return;const key=physicalKey(r);if(index.has(key))fail('ambiguous source physical tuple');index.set(key,r);sourceSlots.set(r.id,slot);});
  let moved=0;const expectedIds=[];after.forEach((r,slot)=>{if(r.alive===false||r.alive===0||!target.has(r.id))return;const expected=index.get(physicalKey(r));
    if(!expected){errors.push({slot,id:r.id,reason:'physical tuple not from frozen source'});return;}expectedIds.push(expected.id);if(sourceSlots.get(expected.id)!==slot)moved++;
    if(r.id!==expected.id||f32Bits(r.c)!==f32Bits(expected.c))errors.push({slot,id:r.id,expectedId:expected.id,c:r.c,expectedC:expected.c,reason:'matter disagrees with independent physical tuple'});});
  if(source.size!==target.size)errors.push({reason:'frozen gather live count changed',oldCount:source.size,newCount:target.size});
  if(new Set(expectedIds).size!==expectedIds.length)errors.push({reason:'physical source duplicated by gather'});
  return{oldCount:source.size,newCount:target.size,movedSlots:moved,nontrivial:moved>0,errorCount:errors.length,firstErrors:errors.slice(0,16),ok:errors.length===0};}
export function doseF64(records,{center,radius,dose01}){if(center?.length!==3||center.some(v=>!Number.isFinite(v))||!Number.isFinite(radius)||radius<=0||!Number.isFinite(dose01)||dose01<0||dose01>1)fail('invalid injection');
  const changes=[];for(const r of liveIndex(records).values()){const r2=sumF64(center.map((v,k)=>(r.pv[k]-v)**2)),w=Math.max(0,1-r2/(radius*radius))**3;
    const requested=dose01*w,accepted=Math.min(requested,1-r.c);changes.push({id:r.id,before:r.c,weight:w,requested,accepted,afterF64:r.c+accepted,afterF32:Math.fround(r.c+accepted),clipped:requested-accepted});}
  return{acceptedQ:sumF64(changes.map(r=>r.accepted)),clippedQ:sumF64(changes.map(r=>r.clipped)),changes};}
export function auditGrowth(before,after){const old=liveIndex(before),next=liveIndex(after),errors=[];
  for(const [id,r]of old){const n=next.get(id);if(!n||physicalKey(r)!==physicalKey(n)||f32Bits(r.c)!==f32Bits(n.c))errors.push({id,reason:'growth changed or lost existing carrier'});}
  if(old.size!==next.size)errors.push({reason:'growth changed live count',old:old.size,next:next.size});
  return{ok:errors.length===0,errorCount:errors.length,firstErrors:errors.slice(0,16),oldQ:quantity(before),newQ:quantity(after)};}
export function auditLedger({initialQ,injected,emitted,removed,finalRecords}){const injectedQ=sumF64(injected),emittedQ=sumF64(emitted),removedQ=sumF64(removed),expectedQ=initialQ+injectedQ+emittedQ-removedQ,actualQ=quantity(finalRecords);
  return{initialQ,injectedQ,emittedQ,removedQ,expectedQ,actualQ,residual:actualQ-expectedQ,absoluteEventBudget:Math.abs(initialQ)+sumF64([...injected,...emitted,...removed].map(Math.abs))};}
export const M4_LIMITS=Object.freeze({injectionAbsolute:2e-6,balanceRelative:1e-5,nominalSteps:600,nominalCounts:Object.freeze([600,12000]),requestedGrowth:36000,effectiveGrowth:36096,scanBoundary:32768});
