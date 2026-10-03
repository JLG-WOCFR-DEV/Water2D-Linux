// Read-only diagnosis of an already archived GPU boundary. No product imports.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const report=JSON.parse(await readFile(new URL('gpu-result.json',import.meta.url),'utf8'));
const e=report.failureEvidence;
if(!e?.archives?.beforeB||!e.metadata?.layout?.beforeB)throw Error('Archived failing beforeB boundary required');
const raw=await readFile(root+e.archives.beforeB.file);
const sha256=createHash('sha256').update(raw).digest('hex');
if(sha256!==e.archives.beforeB.sha256)throw Error('Raw artifact hash differs');
const f=Object.fromEntries(e.metadata.layout.beforeB.entries.map(v=>[v.key,new Uint32Array(raw.buffer,raw.byteOffset+v.offset,v.bytes/4)]));
const asFloats=words=>Array.from(new Float32Array(Uint32Array.from(words).buffer));
const groups=new Map();
for(let i=0;i<e.metadata.capacity;i++)if(f.alive[i]){
  const words=[...f.pv.subarray(4*i,4*i+4),...f.vel.subarray(4*i,4*i+4)],key=words.join(':');
  const slots=groups.get(key)||[];slots.push({slot:i,id:f.material[4*i],c:asFloats([f.material[4*i+2]])[0]});groups.set(key,slots);
}
const count=32,third=Math.ceil(count/3),controlledSlots=[...Array.from({length:third},(_,i)=>i),...Array.from({length:third},(_,i)=>6000+i),...Array.from({length:count-2*third},(_,i)=>11999-i)];
const duplicates=Array.from(groups,([key,carriers])=>({words:key.split(':').map(Number),carriers})).filter(v=>v.carriers.length>1)
 .map(v=>({...v,pv:asFloats(v.words.slice(0,4)),vel:asFloats(v.words.slice(4)),allInControlledFixture:v.carriers.every(c=>controlledSlots.includes(c.slot))}));
const result={reportGeneratedAt:report.generatedAt,boundary:e.name,rawFile:e.archives.beforeB.file,sha256,sourceCapacity:e.metadata.capacity,
  duplicateGroupCount:duplicates.length,duplicateCarrierCount:duplicates.reduce((n,g)=>n+g.carriers.length,0),controlledSlots,
  allDuplicateGroupsInsideControlledFixture:duplicates.length>0&&duplicates.every(g=>g.allInControlledFixture),duplicates,
  scope:'Read-only bit-exact physical PV/velocity grouping of archived source. No matter ID used to construct the tuple key.'};
await writeFile(new URL('ambiguous-source-analysis.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
