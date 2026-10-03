// Independent host composition of observed permutation/compaction. No product imports.
import {sumF64,f32Bits,auditPhysicalGather,liveIndex} from './oracle.mjs';
import {decodeRecords} from './gpu-trace.mjs';
const check=(v,m,details)=>{if(!v){const error=Error('M4 raw audit: '+m);if(details)error.m4Mismatch=details;throw error;}};
const tupleEqual=(a,b)=>a.length===b.length&&a.every((v,i)=>f32Bits(v)===f32Bits(b[i]));
export function auditRawStep(trace,{nCells,emitterConcentration,knownIds=new Set()}){
  const a=trace.beforeB.fields,b=trace.sorted.fields,pre=trace.beforeCompactB.fields,post=trace.final.fields;
  const source=decodeRecords(a),sorted=decodeRecords(b),beforeCompact=decodeRecords(pre),final=decodeRecords(post),active=a.gstart[nCells];
  check(Number.isInteger(active)&&active<=trace.capacity,'Missing exact physical cell sentinel');const selected=new Set();let moved=0;
  for(let i=0;i<active;i++){const slot=a.sidx[i],r=source[slot],out=sorted[i];check(slot<trace.capacity&&r?.alive&&!selected.has(slot),'Raw source permutation invalid');selected.add(slot);if(slot!==i)moved++;
    check(out.alive&&out.id===r.id&&f32Bits(out.c)===f32Bits(r.c)&&tupleEqual(out.pv,r.pv)&&tupleEqual(out.vel,r.vel),'Grid matter/PV/velocity disagrees with raw source slot');}
  check(selected.size===source.filter(r=>r.alive).length,'Raw grid permutation omitted live source');
  const independent=auditPhysicalGather(source,sorted);check(independent.ok,'Independent tuple gather failed: '+JSON.stringify(independent));
  const survivors=post.stats[5],total=post.stats[0],dead=[],born=[],destinations=new Set();
  check(survivors<=total&&total<=trace.capacity,'Invalid final source counters');
  for(let i=0;i<active;i++){const r=beforeCompact[i];check(r.id===sorted[i].id&&f32Bits(r.c)===f32Bits(sorted[i].c),'Mechanical pass changed ID/concentration');
    if(!r.alive){dead.push({id:r.id,c:r.c});continue;}const dest=pre.destination[i],out=final[dest];check(dest<survivors&&!destinations.has(dest),'Invalid compact destination');destinations.add(dest);
    const matches=out.alive&&out.id===r.id&&f32Bits(out.c)===f32Bits(r.c)&&tupleEqual(out.pv,r.pv)&&tupleEqual(out.vel,r.vel);check(matches,'Compact matter/PV/velocity source mismatch',matches?undefined:{i,dest,active,survivors,total,source:r,out,PVbits:{source:r.pv.map(f32Bits),out:out.pv.map(f32Bits)},velBits:{source:r.vel.map(f32Bits),out:out.vel.map(f32Bits)},materialWords:{source:Array.from(pre.material.subarray(i*4,i*4+4)),out:Array.from(post.material.subarray(dest*4,dest*4+4))},channels:{alive:out.alive,id:out.id===r.id,c:f32Bits(out.c)===f32Bits(r.c),pv:tupleEqual(out.pv,r.pv),vel:tupleEqual(out.vel,r.vel)}});}
  check(destinations.size===survivors,'Compaction omitted survivor');const prior=new Set(source.filter(r=>r.alive).map(r=>r.id));
  for(let i=survivors;i<total;i++){const r=final[i];check(r.alive&&r.id>0&&!prior.has(r.id)&&!knownIds.has(r.id),'Reused/invalid actual birth ID');
    check(f32Bits(r.c)===f32Bits(emitterConcentration),'Actual newborn concentration wrong');born.push({id:r.id,c:r.c});}
  for(let i=total;i<trace.capacity;i++)check(!final[i].alive&&post.material.subarray(i*4,i*4+4).every(word=>word===0),'Inactive canonical material tail not zero');
  const indexed=liveIndex(final);check(indexed.size===total,'Full-population final census mismatch');
  for(const r of indexed.values())check(r.materialId===0&&r.reserved===0,'Unexpected material/reserved attribute');
  const oldQ=sumF64(source.filter(r=>r.alive).map(r=>r.c)),newQ=sumF64(Array.from(indexed.values(),r=>r.c)),removedQ=sumF64(dead.map(r=>r.c)),emittedQ=sumF64(born.map(r=>r.c));
  check(Math.abs(newQ-(oldQ-removedQ+emittedQ))<=1e-5*Math.max(1,oldQ+removedQ+emittedQ),'Exact D0 transport event Q mismatch');
  return{capacity:trace.capacity,active,survivors,total,nontrivial:moved>0,movedSlots:moved,independent,oldQ,newQ,removedQ,emittedQ,dead,born,finalRecords:final,
    oracleGpuBytes:trace.diagnosticGpuBytes,scanThreshold:32768};
}
