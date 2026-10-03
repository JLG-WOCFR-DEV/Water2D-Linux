/** New independent boundaries reference. No production imports or auto-run.
 * F80 laws/provenance are imported READONLY; no R/native scope is replayed.
 */
import {validateSource,sampleField,M5_F32_PARAMETERS} from './oracle.mjs';
import {ellipsoidRoots,conservativeProxyBounds} from './proxy-oracle.mjs';
import {compareDiagnosticFragment,projectWorld,createSupportContext,supportBox} from './proxy-raster-oracle.mjs';
const check=(ok,message)=>{if(!ok)throw Error('M5 boundaries oracle: '+message);};
const vector=(v,name)=>{check(v?.length===3&&Array.from(v).every(Number.isFinite),name);return Array.from(v);};
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const transform=(m,v)=>[0,1,2].map(i=>dot(m.slice(3*i,3*i+3),v));
const normalize=v=>{const l=Math.hypot(...v);check(l>0&&Number.isFinite(l),'nonzero direction');return v.map(x=>x/l);};
const identityKeys=['sessionGeneration','ownerGeneration','materialEpoch','submittedMaterialRevision','physicalRevision','geometryRevision','renderProducerRevision','capacity'];
const profiles=['wall-15','bulk-15','reach-32','birth-inside-0','birth-near-12','birth-lip-24'];
export const BOUNDARY_OFFSETS=Object.freeze([[0,0],[.35,0],[0,.35],[-.35,-.35]].map(Object.freeze));
function identityOf(v){const id=v?.identity??v?.sourceIdentity??v;check(id&&identityKeys.every(k=>Number.isSafeInteger(id[k])&&id[k]>=0),'complete source identity');return Object.fromEntries(identityKeys.map(k=>[k,id[k]]));}
const sameIdentity=(a,b)=>identityKeys.every(k=>a[k]===b[k]);
function gridOf(plan){const g=plan.grid??plan,origin=vector(g.origin??plan.domain?.min,'field origin'),counts=Array.from(g.counts??[plan.nx??g.nx,plan.ny??g.ny,plan.nz??g.nz]);check((g.spacing??8)===8&&counts.length===3&&counts.every(n=>Number.isInteger(n)&&n>=2),'Δ8 node counts');const max=origin.map((v,i)=>v+8*(counts[i]-1));check(Number.isSafeInteger(counts.reduce((a,b)=>a*b,1))&&origin.every((v,i)=>Object.is(Math.fround(v),v)&&Math.fround(v+8)===v+8&&Math.fround(max[i])===max[i]&&Math.fround(max[i]-8)===max[i]-8),'grid must preserve Δ8 in f32');return{origin,spacing:8,counts,max};}
function admissible(d,source,p){return d&&Number.isInteger(d.instanceIndex)&&Number.isInteger(d.slot)&&d.slot>=0&&d.slot<source.capacity&&source.alive[d.slot]===1&&!d.absent&&(!p.selected||d.surface)&&d.geometryStatus==='regular'&&d.extents?.length===3&&d.extents.every(v=>Number.isFinite(v)&&v>0)&&d.G?.length===9&&d.G.every(Number.isFinite)&&d.sc>0&&Number.isFinite(d.sc);}
const reachOf=d=>Math.max(...d.extents);
const wallFaces=[['xmin',0,0],['xmax',0,1],['ymin',1,0],['zmin',2,0],['zmax',2,1]];
function faceCandidates(d,p){const out=[];for(let order=0;order<wallFaces.length;order++){const[name,axis,high]=wallFaces[order],face=high?p.max[axis]:p.min[axis],signedDistance=high?face-d.center[axis]:d.center[axis]-face;if(Math.abs(face-d.center[axis])<d.extents[axis]&&finiteFaceCut(d,p,axis,face))out.push({instanceIndex:d.instanceIndex,name,axis,high,order,signedDistance,face});}return out;}
function wallDistance(d,p){return Math.min(...wallFaces.map(([,axis,high])=>high?p.max[axis]-d.rawCenter[axis]:d.rawCenter[axis]-p.min[axis]));}
function radialAxes(d){return[0,1,2].map(axis=>{const n=Math.hypot(d.G[axis],d.G[3+axis],d.G[6+axis])*d.sc;return{axis,radius:1/n};}).filter(v=>v.radius>0&&Number.isFinite(v.radius)).sort((a,b)=>b.radius-a.radius||a.axis-b.axis);}
function lipDistance(d,p){return Math.hypot(d.center[0]-p.tapXZ[0],d.center[2]-p.tapXZ[1]);}
function lipVerticalGap(d,p){const top=p.max[1]+(lipDistance(d,p)<22?p.lip:0);return Math.max(0,d.center[1]-d.extents[1]-top,top-d.center[1]-d.extents[1]);}

function eligibleRadial(d,profile){return radialAxes(d).find(a=>profile==='birth-inside-0'?.9*a.radius>5:a.radius+.001>5);}
/** Six first-admissible quotas then dedup, NEVER fill with a second choice. */
export function declareBoundaryCandidates(inputs,policy={}){
  const{source,expected,params:p}=inputs,profile=policy.profile??inputs.profile;check(profiles.includes(profile),'fixed scenario profile');validateSource(source);check(Array.isArray(expected)&&expected.every((d,i)=>d.instanceIndex===i),'independent descriptor order');
  const regular=expected.filter(d=>admissible(d,source,p)),newborns=new Set(inputs.newbornIds??[]),birth=regular.filter(d=>source.ids&&newborns.has(source.ids[d.slot]));
  const wall=regular.flatMap(d=>faceCandidates(d,p)).sort((a,b)=>a.signedDistance-b.signedDistance||a.order-b.order||a.instanceIndex-b.instanceIndex),byPi=(a,b)=>a.instanceIndex-b.instanceIndex;
  const reach=regular.slice().sort((a,b)=>reachOf(b)-reachOf(a)||byPi(a,b)),isomin=regular.slice().sort((a,b)=>a.isolation-b.isolation||byPi(a,b)),isomax=regular.slice().sort((a,b)=>b.isolation-a.isolation||byPi(a,b));
  const bulk=regular.filter(d=>d.bulkWall).sort((a,b)=>wallDistance(a,p)-wallDistance(b,p)||byPi(a,b));
  const lipInside=regular.filter(d=>lipDistance(d,p)<22).sort((a,b)=>Math.abs(lipDistance(a,p)-22)-Math.abs(lipDistance(b,p)-22)||byPi(a,b)),lipOutside=regular.filter(d=>lipDistance(d,p)>=22).sort((a,b)=>Math.abs(lipDistance(a,p)-22)-Math.abs(lipDistance(b,p)-22)||byPi(a,b));
  let primary;if(profile==='wall-15')primary=wall.map(v=>expected[v.instanceIndex]);else if(profile==='bulk-15')primary=bulk;else if(profile==='reach-32')primary=reach;else if(profile==='birth-inside-0'||profile==='birth-near-12')primary=birth.filter(d=>eligibleRadial(d,profile)).sort(byPi);else primary=birth.filter(d=>p.lip>0&&lipDistance(d,p)<22&&d.center[1]+d.extents[1]>p.max[1]&&d.center[1]-d.extents[1]<p.max[1]+p.lip).sort((a,b)=>lipDistance(a,p)-lipDistance(b,p)||lipVerticalGap(a,p)-lipVerticalGap(b,p)||byPi(a,b));
  const arrays=[primary,reach,isomin,isomax,lipInside,lipOutside],names=['primary','reach','isolationMin','isolationMax','lipInside','lipOutside'],seen=new Set(),selected=[],quotas=[];
  arrays.forEach((list,i)=>{const first=list[0],pi=first?.instanceIndex,duplicate=first&&seen.has(pi);quotas.push({name:names[i],list:list.map(d=>d.instanceIndex),first:pi??null,status:!first?'absent':duplicate?'duplicate-not-refilled':'selected'});if(first&&!duplicate){seen.add(pi);selected.push(first);}});
  const d=primary[0];let pose=null,poseStatus='no-primary-admissible';
  if(d){const reach=reachOf(d),distance=Math.max(120,2*reach+32);let direction=normalize([1,2,1]),eye,target=d.center.slice(),axis=null;
    if(profile==='wall-15'){const f=wall.find(v=>v.instanceIndex===d.instanceIndex);direction=[0,0,0];direction[f.axis]=f.high?1:-1;eye=d.center.map((v,i)=>v+distance*direction[i]);}
    else if(profile==='birth-inside-0'||profile==='birth-near-12'){const a=eligibleRadial(d,profile);axis=a.axis;direction=[0,0,0];direction[axis]=1;const travel=profile==='birth-inside-0'?.9*a.radius:a.radius+.001;eye=d.center.map((v,i)=>v-travel*direction[i]);poseStatus='radial-input-admissible';}
    else eye=d.center.map((v,i)=>v+distance*direction[i]);
    pose={eye,target,lookDirection:normalize(target.map((v,i)=>v-eye[i])),instanceIndex:d.instanceIndex,axis,near:5,far:6000,profile};if(poseStatus==='no-primary-admissible')poseStatus='input-selected';
  }
  return{profile,lists:{wall,bulk:bulk.map(d=>d.instanceIndex),reach:reach.map(d=>d.instanceIndex),isolationMin:isomin.map(d=>d.instanceIndex),isolationMax:isomax.map(d=>d.instanceIndex),lipInside:lipInside.map(d=>d.instanceIndex),lipOutside:lipOutside.map(d=>d.instanceIndex)},quotas,selectedIndices:selected.map(d=>d.instanceIndex),selected,pose,poseStatus,expected,params:p,candidateCount:expected.length,admissibleCount:regular.length,newbornCandidateCount:birth.length,selectedBeforeFragmentAndFieldResults:true,colorSelection:false,coverageClaim:false};
}
/** One unique real publication; only F queries, no global/native placeholders. */
export function declareBoundaryQueries({candidates,expected,params,width,height}){
  check(Number.isInteger(width)&&Number.isInteger(height)&&width>0&&height>0,'actual fw/fh');check(candidates.selectedIndices.length<=6,'six quotas');
  const queries=[];for(const pi of candidates.selectedIndices){const d=expected[pi];check(d&&d.instanceIndex===pi,'candidate missing in current reference');const pad=Math.max(d.extents[0],d.extents[1],1)*1.2;
    for(let offsetIndex=0;offsetIndex<4;offsetIndex++){const offset=BOUNDARY_OFFSETS[offsetIndex],target=d.center.map((v,i)=>v+pad*(offset[0]*params.right[i]+offset[1]*params.up[i])),projection=projectWorld(target,params,width,height),pixel=projection.status==='behind-camera'?[-1,-1]:projection.pixel.map(Math.floor),inViewport=projection.status!=='behind-camera'&&pixel[0]>=0&&pixel[1]>=0&&pixel[0]<width&&pixel[1]<height;
      for(const phase of ['front','back'])queries.push({index:queries.length,kind:'diagnostic-fragment',phase,side:phase,pixel,instanceIndex:pi,offset:[...offset],offsetIndex,target,inViewport,projectionStatus:projection.status,label:'boundary-fixed-camera-offsets',profile:candidates.profile});
    }
  }
  check(queries.length<=48,'48 F absolute96');return{queries,width,height,maxQueries:48,absoluteMaxQueries:96,profile:candidates.profile,quotas:candidates.quotas,selectedIndices:[...candidates.selectedIndices],selection:'inputs and independent descriptors before F outputs, no A/B/c selection',nativeQueries:false};
}
/** F80 cannot expose an exact GPU discard reason or a portable threshold sign. */
export function classifyBoundaryFragment({query,record,inputs,reference}){
  const d=reference??inputs.expected[query.instanceIndex];check(query.kind==='diagnostic-fragment'&&record.variant==='diagnostic-f32-fragment'&&record.queryIndex===query.index&&record.instanceIndex===query.instanceIndex&&record.phase===query.phase&&record.pixel?.length===2&&record.pixel.every((v,i)=>v===query.pixel[i]),'query/record attribution');check(d?.instanceIndex===query.instanceIndex,'independent instance reference');
  const fragment=compareDiagnosticFragment(record,d,inputs.params),qualified=record.status==='accepted'&&fragment.ok===true&&fragment.supportPointQualified===true,referenceCategories=[],evidence=[];
  if(fragment.reference){const r=fragment.reference,ro=record.origin,rd=fragment.ray.direction,insideCamera=dot(transform(d.G,ro.map((v,i)=>(v-d.center[i])*d.sc)),transform(d.G,ro.map((v,i)=>(v-d.center[i])*d.sc)))<1;
    const roots=ellipsoidRoots(d,ro,rd),box=conservativeProxyBounds(d,inputs.params);let clipExercised=null;
    if(roots.status==='two-roots'&&box.status!=='unresolved'){const near=ro.map((v,i)=>v+rd[i]*roots.roots[0]);clipExercised=query.phase==='front'?!near.every((v,i)=>v>=box.clipMin[i]&&v<=box.clipMax[i]):r.status==='accepted'&&r.t<roots.roots[1];}
    if(qualified&&query.phase==='front'&&r.owner===1){referenceCategories.push('solid-owner1');evidence.push({category:'solid-owner1',owner:1,clipExercised,referenceOnly:true});}
    if(qualified&&query.phase==='front'&&r.owner===2&&d.bulkWall){referenceCategories.push('bulk-owner2');evidence.push({category:'bulk-owner2',owner:2,solidPriorityAbsent:true,referenceOnly:true});}
    if(fragment.ok===true&&insideCamera){referenceCategories.push(query.phase==='front'&&record.status==='discarded'&&r.status==='near-discard'?'inside-front-reference-discard':query.phase==='back'&&qualified?'inside-back-reference-accepted':'inside-reference-other');}
    if(qualified&&query.offsetIndex!==0)referenceCategories.push('peripheral-reach');
    if(fragment.ok===true&&query.phase==='front')referenceCategories.push(d.neighbors<=4?'isolation-low':d.neighbors>=16?'isolation-high':'isolation-intermediate');
    evidence.push({category:'near-lip-clip-residual',referenceStatus:r.status,q:r.q??null,clipExercised,lipInput:lipDistance(d,inputs.params)<22,status:'not-acquired-f32-boundary',reason:'F80 no branch trace; no complete VS/sc/interpolation sign enclosure',gpuBranchObserved:false});
  }
  return{query,record,fragment,supportPointQualified:qualified,referenceCategories,evidence,referenceOnly:true,f32BoundarySignsCertified:false,gpuDiscardReasonObserved:false,nativeWitness:false};
}
/** Select ALL accepted law/provenance-qualified F geometrically, before A/B. */
export function declareSupportNodes({queries,records,fieldPlan,sourceIdentity,fieldRevision}){
  const list=queries.queries??queries,g=gridOf(fieldPlan),identity=identityOf(sourceIdentity);check(Number.isSafeInteger(fieldRevision)&&fieldRevision>=0,'field revision');check(list.length<=48&&new Set(list.map(q=>q.index)).size===list.length,'query declaration');
  const byIndex=new Map();for(const c of records){const q=list.find(q=>q.index===c.query.index);check(q&&q.kind===c.query.kind&&q.phase===c.query.phase&&q.instanceIndex===c.query.instanceIndex&&q.pixel.every((v,i)=>v===c.query.pixel[i])&&!byIndex.has(c.query.index),'missing/crossed/duplicate classified query');byIndex.set(c.query.index,c);}check(byIndex.size===list.length,'every declared F must retain classified result');
  const nodes=[],points=[],map=new Map();let exhausted=false;
  for(const q of list){const c=byIndex.get(q.index);if(!c.supportPointQualified)continue;check(c.record.status==='accepted'&&c.fragment.ok===true&&c.fragment.supportPointQualified===true,'unqualified point');const point=vector(c.record.point,'F point');check(point.every(v=>Object.is(Math.fround(v),v)),'F point binary32');
    const entry={queryIndex:q.index,phase:q.phase,instanceIndex:q.instanceIndex,point,cell:null,corners:[],status:'selected'};points.push(entry);
    if(point.some((v,i)=>v<g.origin[i]||v>g.max[i])){entry.status='outside-domain';continue;}
    const cell=point.map((v,i)=>Math.min(g.counts[i]-2,Math.floor((v-g.origin[i])/8)));entry.cell=cell;
    const xyz=[];for(let z=0;z<2;z++)for(let y=0;y<2;y++)for(let x=0;x<2;x++)xyz.push([cell[0]+x,cell[1]+y,cell[2]+z]);
    const additions=xyz.filter(v=>!map.has(v.join(',')));if(nodes.length+additions.length>512){exhausted=true;entry.status='unresolved-node-budget';continue;}
    for(const p of xyz){const key=p.join(',');if(!map.has(key)){map.set(key,nodes.length);nodes.push({xyz:p,offset:256*nodes.length,world:p.map((v,i)=>g.origin[i]+8*v)});}entry.corners.push(map.get(key));}
  }
  return{status:exhausted?'unresolved-node-budget':points.length?'selected':'no-qualified-points',nodes,points,grid:g,sourceIdentity:identity,fieldRevision,maxNodes:512,stagingReservationBytes:131072,allQualifiedPointsIncluded:true,selectedBeforeAB:true,colorFilter:false,sourceFullCAP:true,partialObservationQualified:false};
}
// Exact dyadic arithmetic on finite IEEE64 values; f32 texels are exact inputs.
const bits64=new DataView(new ArrayBuffer(8));
function dyad(x){check(Number.isFinite(x),'finite dyadic input');bits64.setFloat64(0,x,true);const b=bits64.getBigUint64(0,true),e=Number((b>>52n)&2047n),m=(b&((1n<<52n)-1n))+(e?1n<<52n:0n);return reduce({n:(b>>63n)?-m:m,e:e?e-1075:-1074});}
function reduce(d){if(d.n===0n)return{n:0n,e:0};while((d.n&1n)===0n){d.n>>=1n;d.e++;}return d;}
function dadd(a,b){const e=Math.min(a.e,b.e);return reduce({n:(a.n<<BigInt(a.e-e))+(b.n<<BigInt(b.e-e)),e});}
const dneg=a=>({n:-a.n,e:a.e});
const dsub=(a,b)=>dadd(a,dneg(b));
const dmul=(a,b)=>reduce({n:a.n*b.n,e:a.e+b.e});
function dcmp(a,b){const d=dsub(a,b);return d.n<0n?-1:d.n>0n?1:0;}
const dtoNumber=a=>Number(a.n)*2**a.e;
const encodeDyad=a=>({mantissa:a.n.toString(),exponent:a.e});
function storedInterpolation(point,cell,g,AB){const u=point.map((v,i)=>{const d=dsub(dyad(v),dyad(g.origin[i]+8*cell[i]));return reduce({n:d.n,e:d.e-3});}),one=dyad(1),weights=[];let A=dyad(0),B=dyad(0),sum=dyad(0);
  for(let z=0;z<2;z++)for(let y=0;y<2;y++)for(let x=0;x<2;x++){let w=one;for(const[i,b]of[x,y,z].entries())w=dmul(w,b?u[i]:dsub(one,u[i]));check(w.n>=0n,'positive dyadic barycentric');const k=x+2*(y+2*z);weights.push(w);sum=dadd(sum,w);A=dadd(A,dmul(w,dyad(AB[2*k])));B=dadd(B,dmul(w,dyad(AB[2*k+1])));}
  check(dcmp(sum,one)===0,'exact barycentric partition');const threshold=dyad(M5_F32_PARAMETERS.supportThreshold),supported=dcmp(B,threshold)>=0;return{A,B,weights,status:supported?'support-certified-point':'witnessed-missing',supported};
}
function supportStatus(r){return r.status==='support-certified-box'?'supported':r.status==='witnessed-missing'?'missing':'unresolved';}
/** New audit never imports an index/partial population from production. */
export function auditBoundarySupport({selection,nodeWords,source,fieldIdentity,records}){
  const observed=identityOf(fieldIdentity),expected=identityOf(selection.sourceIdentity);check(sameIdentity(observed,expected)&&sameIdentity(identityOf(source.identity),expected),'stale source identity');check(fieldIdentity.fieldRevision===selection.fieldRevision,'stale field revision');check(source.capacity===expected.capacity,'source CAP identity');verifyFieldGrid(fieldIdentity,selection.grid);verifyQualifiedCensus(selection,records);
  check(selection.nodes.length<=512&&selection.maxNodes===512&&selection.selectedBeforeAB===true&&selection.colorFilter===false,'geometric shared budget');check(nodeWords instanceof Uint32Array&&nodeWords.length>=64*selection.nodes.length,'sparse staging raw u32');
  const context=createSupportContext(source,selection.grid,{maxNodes:512,solids:[]}),floats=new Float32Array(nodeWords.buffer,nodeWords.byteOffset,nodeWords.length),nodes=[],failures=[];let maximumNodeError=0,maximumNodeErrorOverLimit=0;
  const exactBCache=new Map();let exactConstantCarrierVisits=0;const seen=new Set();selection.nodes.forEach((n,i)=>{check(n.offset===256*i&&n.xyz?.length===3&&!seen.has(n.xyz.join(',')),'coordinate/offset bijection');check(n.xyz.every((v,j)=>Number.isInteger(v)&&v>=0&&v<selection.grid.counts[j])&&n.world?.every((v,j)=>Object.is(v,selection.grid.origin[j]+8*n.xyz[j])),'node world coordinate authority');seen.add(n.xyz.join(','));const reference=context.node(n.xyz),A=floats[64*i],B=floats[64*i+1],errors=[];
    for(const[channel,actual,ref]of[['A',A,reference.A],['B',B,reference.B]]){const error=Math.abs(actual-ref),limit=2e-5*Math.max(1,Math.abs(ref)),ok=Number.isFinite(actual)&&error<=limit;errors.push({channel,actual,reference:ref,error,limit,ok});if(Number.isFinite(error)){maximumNodeError=Math.max(maximumNodeError,error);maximumNodeErrorOverLimit=Math.max(maximumNodeErrorOverLimit,error/limit);}if(!ok)failures.push({node:i,xyz:n.xyz,...errors.at(-1)});}
    nodes.push({xyz:[...n.xyz],offset:n.offset,rawWords:Array.from(nodeWords.subarray(64*i,64*i+2)),A,B,reference,errors,ok:errors.every(v=>v.ok)});
  });
  const points=[];let maximumConcentrationError=0;
  for(const p of selection.points){
    if(p.status!=='selected'){points.push({...p,mathematicalSupport:{status:p.status},storedTextureSupport:{status:p.status},confirmedDiagnosticMissing:false,nativeSupport:'unresolved'});continue;}
    verifyPointCell(p,selection.grid);check(p.corners.length===8&&new Set(p.corners).size===8,'complete eight corners');const AB=new Float64Array(16),mathAB=new Float64Array(16);let complete=true;
    for(let z=0;z<2;z++)for(let y=0;y<2;y++)for(let x=0;x<2;x++){const k=x+2*(y+2*z),n=nodes[p.corners[k]];check(n&&n.xyz.every((v,i)=>v===p.cell[i]+[x,y,z][i]),'point/corner coordinate correspondence');AB[2*k]=n.A;AB[2*k+1]=n.B;mathAB[2*k]=n.reference.A;mathAB[2*k+1]=n.reference.B;complete&&=n.ok;}
    if(!AB.every(Number.isFinite)){points.push({...p,status:'invalid-node-values',confirmedDiagnosticMissing:false,nativeSupport:'unresolved'});continue;}
    const stored=storedInterpolation(p.point,p.cell,selection.grid,AB);let math=supportBox(context,{min:p.point,max:p.point},{attribution:'diagnostic-f32-fragment'});if(math.status==='unresolved-support-threshold'){const exact=p.corners.map(i=>{if(!exactBCache.has(i)){exactBCache.set(i,exactNodalB(source,selection.nodes[i].world));exactConstantCarrierVisits+=context.liveCount;}return exactBCache.get(i);});const constant=exactConstantSupport(exact);if(constant)math={...math,...constant};}const origin=p.cell.map((v,i)=>selection.grid.origin[i]+8*v),reference=sampleField({grid:{origin,spacing:8,counts:[2,2,2]},AB:mathAB,solids:[]},p.point),mathStatus=supportStatus(math),storedStatus=stored.supported?'supported':'missing';
    const bothSupported=mathStatus==='supported'&&storedStatus==='supported',A=dtoNumber(stored.A),B=dtoNumber(stored.B),c=stored.supported?A/B:null,cError=bothSupported?Math.abs(c-reference.c):null,cOk=cError===null||Number.isFinite(cError)&&cError<=2e-6;
    if(cError!==null)maximumConcentrationError=Math.max(maximumConcentrationError,cError);if(!cOk)failures.push({queryIndex:p.queryIndex,channel:'c',actual:c,reference:reference.c,error:cError,limit:2e-6});
    const modelsAgree=mathStatus===storedStatus,status=!complete?'node-comparison-failed':!modelsAgree?'unresolved-model-disagreement':mathStatus==='unresolved'?'unresolved-support-threshold':storedStatus==='missing'?'confirmed-diagnostic-missing':'supported-both-models';
    points.push({...p,status,mathematicalSupport:{...math,reference},storedTextureSupport:{status:stored.status,comparison:storedStatus,A,B,c,exactA:encodeDyad(stored.A),exactB:encodeDyad(stored.B),exactWeights:stored.weights.map(encodeDyad),threshold:M5_F32_PARAMETERS.supportThreshold,scope:'exact dyadic interpolation of stored binary32 texture; no shader interpolation certificate'},cComparison:{compared:bothSupported,error:cError,limit:2e-6,ok:cOk},confirmedDiagnosticMissing:complete&&mathStatus==='missing'&&storedStatus==='missing',coloredNumeratorCompared:complete&&reference.A>0&&dcmp(stored.A,dyad(0))>0,nativeSupport:'unresolved'});
  }
  return{ok:failures.length===0&&selection.status!=='unresolved-node-budget',status:selection.status,nodes,points,failures,maximumNodeError,maximumNodeErrorOverLimit,maximumConcentrationError,nodeBudget:{...context.summary(),exactConstantNodes:exactBCache.size,exactConstantCarrierVisits},usefulNodalAcquisition:points.some(p=>p.status==='supported-both-models'||p.confirmedDiagnosticMissing),allQualifiedPointsComplete:selection.points.length>0&&points.every(p=>p.status==='supported-both-models'||p.confirmedDiagnosticMissing),counts:{nodesCompared:nodes.length,pointsDeclared:points.length,completePointComparisons:points.filter(p=>p.status==='supported-both-models'||p.confirmedDiagnosticMissing).length,confirmedMissing:points.filter(p=>p.confirmedDiagnosticMissing).length,modelDisagreements:points.filter(p=>p.status==='unresolved-model-disagreement').length,coloredNumeratorsCompared:points.filter(p=>p.coloredNumeratorCompared).length},sourceIdentity:expected,fieldRevision:selection.fieldRevision,fullAliveAtEveryNode:true,visibilityModel:'solids=[]; no real-scene visibility proof',nativeCoverageQualified:false,G:false,O:false,application:false};
}

// Authority of the sparse texture is separate from nodal numerical agreement.
function verifyFieldGrid(fieldIdentity,grid){
  const observed=fieldIdentity.grid?gridOf({grid:fieldIdentity.grid}):fieldIdentity.domain?gridOf({domain:fieldIdentity.domain,nx:fieldIdentity.nx??1+(fieldIdentity.domain.max[0]-fieldIdentity.domain.min[0])/8,ny:fieldIdentity.ny??1+(fieldIdentity.domain.max[1]-fieldIdentity.domain.min[1])/8,nz:fieldIdentity.nz??1+(fieldIdentity.domain.max[2]-fieldIdentity.domain.min[2])/8}):null;
  check(observed&&observed.origin.every((v,i)=>Object.is(v,grid.origin[i]))&&observed.counts.every((v,i)=>v===grid.counts[i])&&observed.spacing===grid.spacing,'field grid authority');
  if(fieldIdentity.domain)check(fieldIdentity.domain.min?.every((v,i)=>Object.is(v,grid.origin[i]))&&fieldIdentity.domain.max?.every((v,i)=>Object.is(v,grid.max[i])),'field domain authority');
}
function verifyPointCell(p,g){const point=vector(p.point,'selected point');check(point.every(v=>Object.is(Math.fround(v),v))&&point.every((v,i)=>v>=g.origin[i]&&v<=g.max[i]),'selected point inside exact grid');const cell=point.map((v,i)=>Math.min(g.counts[i]-2,Math.floor((v-g.origin[i])/8)));check(p.cell?.every((v,i)=>v===cell[i]),'point/cell authority');}
// Exact rational B is a rare threshold fallback, not a replacement for the
// acquired outward f64 reference. It uses ALL live carriers at existing nodes.
function gcd(a,b){a=a<0n?-a:a;while(b){const r=a%b;a=b;b=r;}return a;}
function rat(n,d=1n){check(d>0n,'positive rational denominator');const g=gcd(n,d);return{n:n/g,d:d/g};}
function ratDyad(v){return v.e>=0?rat(v.n<<BigInt(v.e)):rat(v.n,1n<<BigInt(-v.e));}
function radd(a,b){const g=gcd(a.d,b.d);return rat(a.n*(b.d/g)+b.n*(a.d/g),a.d*(b.d/g));}
const rmul=(a,b)=>rat(a.n*b.n,a.d*b.d);
const rcmp=(a,b)=>{const v=a.n*b.d-b.n*a.d;return v<0n?-1:v>0n?1:0;};
function exactNodalB(source,world){let B=rat(0n);for(const p of validateSource(source)){let r2=dyad(0);for(let i=0;i<3;i++){const delta=dsub(dyad(world[i]),dyad(p.position[i]));r2=dadd(r2,dmul(delta,delta));}const r=ratDyad(r2),q=rat(784n*r.d-r.n,784n*r.d);if(q.n<=0n)continue;B=radd(B,rmul(rmul(rmul(q,q),q),rat(117649n,392235n)));}return B;}
function exactConstantSupport(values){if(!values.length||!values.every(v=>rcmp(v,values[0])===0))return null;const comparison=rcmp(values[0],ratDyad(dyad(M5_F32_PARAMETERS.supportThreshold)));return{status:comparison>=0?'support-certified-box':'witnessed-missing',constantExact:true,constantB:{numerator:values[0].n.toString(),denominator:values[0].d.toString()},threshold:M5_F32_PARAMETERS.supportThreshold,comparison,fieldAttribution:'independent exact rational fullalive mathematical nodal B',gpuSupportQualified:false};}

// Minimum of the positive quadratic on a FINITE rectangular tank face.
// Enumerate its interior stationary point and four one-dimensional edges.
function finiteFaceCut(d,p,axis,face){
  const M=d.G.map(v=>v*d.sc),Q=[0,1,2].map(i=>[0,1,2].map(j=>[0,1,2].reduce((s,k)=>s+M[3*k+i]*M[3*k+j],0))),free=[0,1,2].filter(i=>i!==axis),[a,b]=free,delta=face-d.center[axis],lo=free.map(i=>p.min[i]-d.center[i]),hi=free.map(i=>p.max[i]-d.center[i]),q=v=>v.reduce((s,x,i)=>s+x*dot(Q[i],v),0),values=[];
  const test=(x,y)=>{if(x<lo[0]||x>hi[0]||y<lo[1]||y>hi[1])return;const v=[0,0,0];v[axis]=delta;v[a]=x;v[b]=y;values.push(q(v));};
  const det=Q[a][a]*Q[b][b]-Q[a][b]**2;if(!(det>0))return false;test(delta*(Q[a][b]*Q[b][axis]-Q[b][b]*Q[a][axis])/det,delta*(Q[a][b]*Q[a][axis]-Q[a][a]*Q[b][axis])/det);
  for(const x of [lo[0],hi[0]])test(x,Math.max(lo[1],Math.min(hi[1],-(Q[b][axis]*delta+Q[b][a]*x)/Q[b][b])));
  for(const y of [lo[1],hi[1]])test(Math.max(lo[0],Math.min(hi[0],-(Q[a][axis]*delta+Q[a][b]*y)/Q[a][a])),y);
  return Math.min(...values)<1;
}

/** Explicit pure references only. Caller/root must invoke this; no import work. */
export function boundaryOracleSelfReport(){
  const cases=[],run=(name,use)=>{try{use();cases.push({name,ok:true});}catch(error){cases.push({name,ok:false,error:String(error?.message??error)});}},red=(use,part)=>{let error;try{use();}catch(e){error=e;}check(error&&(!part||String(error.message).includes(part)),'expected discriminating refusal '+(part??''));};
  const source=(items,C=items.length)=>{const positions=new Float64Array(3*C),concentrations=new Float64Array(C),alive=new Uint32Array(C),ids=new Uint32Array(C);for(let i=0;i<items.length;i++){const a=items[i],slot=a.slot??i;positions.set(a.position,3*slot);concentrations[slot]=a.c??.5;alive[slot]=1;ids[slot]=a.id??slot+1;}return{capacity:C,positions,concentrations,alive,ids,identity:Object.fromEntries(identityKeys.map((k,i)=>[k,k==='capacity'?C:i+1]))};};
  const grid={origin:[-64,-64,-64],spacing:8,counts:[17,17,17]},s=source([{position:[-8,0,0],c:0},{position:[8,0,0],c:1}]);
  const descriptor=(pi,extra={})=>({instanceIndex:pi,slot:pi,center:[0,0,0],rawCenter:[0,0,0],G:[1,0,0,0,1,0,0,0,1],sc:.05,extents:[20,20,20],geometryStatus:'regular',absent:false,surface:true,bulkWall:false,isolation:0,neighbors:24,...extra});
  const params={camera:[0,0,-2],min:[-10,-10,-10],max:[10,10,10],tapXZ:[100,100],lip:12,selected:false,right:[1,0,0],up:[0,1,0],vp:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]};
  const candidates=(expected,profile='reach-32',extra={})=>declareBoundaryCandidates({source:source(expected.map(()=>({position:[0,0,0]}))),expected,params,profile,...extra});
  const q=(index=0,point=[2,1,3])=>({index,kind:'diagnostic-fragment',phase:'front',pixel:[index,0],instanceIndex:0,point});
  const classified=(query,point=query.point)=>({query,record:{status:'accepted',point,queryIndex:query.index,phase:query.phase,instanceIndex:query.instanceIndex,pixel:query.pixel,variant:'diagnostic-f32-fragment'},fragment:{ok:true,supportPointQualified:true},supportPointQualified:true});
  const select=(points=[q()],src=s,g=grid)=>declareSupportNodes({queries:points,records:points.map(v=>classified(v)),fieldPlan:{grid:g},sourceIdentity:src.identity,fieldRevision:9});
  const fieldIdentity=(selection)=>({sourceIdentity:selection.sourceIdentity,fieldRevision:selection.fieldRevision,grid:selection.grid,domain:{min:selection.grid.origin,max:selection.grid.max}});
  const rawFor=(selection,src=s)=>{const words=new Uint32Array(32768),f=new Float32Array(words.buffer),ctx=createSupportContext(src,selection.grid);selection.nodes.forEach((n,i)=>{const r=ctx.node(n.xyz);f[64*i]=r.A;f[64*i+1]=r.B;});return words;};
  const audit=(selection,words,src=s,id=fieldIdentity(selection),records=selection.points.map(p=>classified({...q(p.queryIndex,p.point),phase:p.phase,instanceIndex:p.instanceIndex})))=>auditBoundarySupport({selection,nodeWords:words,source:src,fieldIdentity:id,records});
  const tiny=descriptor(0,{sc:1,extents:[1,1,1]}),query={index:0,kind:'diagnostic-fragment',phase:'front',pixel:[10,10],instanceIndex:0,offsetIndex:0},accepted={variant:'diagnostic-f32-fragment',queryIndex:0,pixel:[10,10],instanceIndex:0,actualInstance:0,sourceSlot:0,invocationCount:1,status:'accepted',phase:'front',endpoint:[0,0,0],origin:[0,0,-2],direction:[0,0,1],point:[0,0,-1],t:1,owner:0};
  const classify=(record=accepted,queryValue=query)=>classifyBoundaryFragment({query:queryValue,record,inputs:{expected:[tiny],params,source:s}});
  run('six-first-quotas-deduplicate-without-refill',()=>{const r=candidates([descriptor(0),descriptor(1)]);check(r.selectedIndices.join(',')==='0'&&r.quotas[1].status==='duplicate-not-refilled'&&r.quotas[1].list[1]===1,'second quota silently refilled');});
  run('isolation-ranks-independent-of-colour',()=>{const ds=[descriptor(0,{neighbors:4,isolation:1}),descriptor(1,{neighbors:40,isolation:0})],src=source([{position:[0,0,0],c:0},{position:[0,0,0],c:1}]);const a=declareBoundaryCandidates({source:src,expected:ds,params,profile:'reach-32'});src.concentrations.reverse();const b=declareBoundaryCandidates({source:src,expected:ds,params,profile:'reach-32'});check(a.selectedIndices.join(',')===b.selectedIndices.join(',')&&a.quotas[2].first===1&&a.quotas[3].first===0,'concentration changed ranks');const plateau=candidates([descriptor(0,{neighbors:40,isolation:0}),descriptor(1,{neighbors:100,isolation:0})]);check(plateau.quotas[2].first===0,'isolation plateau tie did not use pi');});
  run('wall-finite-face-not-infinite-plane',()=>{const d=descriptor(0,{center:[0,100,0],rawCenter:[0,100,0]}),r=candidates([d],'wall-15');check(r.pose===null&&r.lists.wall.length===0,'remote plane overlap called finite face cut');});
  run('wall-face-cut-and-order',()=>{const r=candidates([descriptor(0)],'wall-15');check(r.pose.eye[0]<0&&r.lists.wall[0].name==='xmin','face tie-break changed');});
  run('bulk-primary-requires-real-input-predicate',()=>{const r=candidates([descriptor(0)],'bulk-15');check(r.pose===null&&r.quotas[0].status==='absent','neighbors alone admitted bulk');});
  run('newborn-no-old-particle-substitution',()=>{const r=candidates([descriptor(0)],'birth-inside-0',{newbornIds:[999]});check(r.pose===null&&r.newbornCandidateCount===0,'old carrier replaced missing birth');});
  run('newborn-primary-effective-pi-order',()=>{const r=candidates([descriptor(0),descriptor(1,{extents:[40,40,40],sc:.025})],'birth-inside-0',{newbornIds:[1,2]});check(r.pose.instanceIndex===0,'newborn chosen by reach instead of first pi');});
  run('inside-radial-radius-not-envelope-row',()=>{const d=descriptor(0,{G:[1,1,0,1,2,0,0,0,2],extents:[50,30,10],sc:.05}),r=candidates([d],'birth-inside-0',{newbornIds:[1]}),travel=Math.hypot(...r.pose.eye);check(r.pose.axis===0&&Math.abs(travel-.9/(.05*Math.sqrt(2)))<1e-12&&travel!==45,'row extent used as radial radius');});
  run('inside-near5-no-pose-fallback',()=>{const r=candidates([descriptor(0,{sc:1,extents:[1,1,1]})],'birth-inside-0',{newbornIds:[1]});check(r.pose===null,'inadmissible near-plane replaced');});
  run('near-delta-is-input-not-law-tolerance',()=>{const r=candidates([descriptor(0)],'birth-near-12',{newbornIds:[1]});check(Math.abs(r.pose.eye[0]+20.001)<1e-12&&r.pose.near===5,'camera delta or near changed');});
  run('fixed-offsets-front-back-and-actual-resolution',()=>{const ds=[descriptor(0)],c=candidates(ds),r=declareBoundaryQueries({candidates:c,expected:ds,params,width:640,height:480});check(r.queries.length===8&&r.queries.every((v,i)=>v.offset.join(',')===BOUNDARY_OFFSETS[Math.floor(i/2)].join(',')&&v.phase===(i%2?'back':'front')),'offset or phase order changed');check(r.queries[0].pixel.join(',')==='320,240','actual dimensions ignored');});
  run('projected-outside-retained-not-clamped',()=>{const ds=[descriptor(0,{center:[2,0,0]})],r=declareBoundaryQueries({candidates:candidates(ds),expected:ds,params,width:640,height:480});check(r.queries[0].pixel[0]>=640&&!r.queries[0].inViewport,'outside pixel clamped');});
  run('f80-calculable-law-and-provenance',()=>{const r=classify();check(r.fragment.ok===true&&r.supportPointQualified&&!r.gpuDiscardReasonObserved&&!r.f32BoundarySignsCertified,'F law or attribution changed');});
  run('old-t-mismatch-stays-red',()=>{const r=classify({...accepted,t:1.5,point:[0,0,-.5]});check(r.fragment.ok===false&&!r.supportPointQualified,'old law mismatch masked');});
  run('old-owner-mismatch-stays-red',()=>check(classify({...accepted,owner:2}).fragment.ok===false,'owner exact check erased'));
  run('crossed-variant-refused',()=>red(()=>classify({...accepted,variant:'native-replay'}),'query/record'));
  run('qualified-point-omission-refused',()=>{const queries=[q(0),q(1,[3,2,4])],r=select(queries),words=rawFor(r),records=queries.map(v=>classified(v));r.points.pop();red(()=>audit(r,words,s,fieldIdentity(r),records),'qualified point census');});
  run('not-invoked-cannot-be-qualified',()=>{const r=classify({...accepted,invocationCount:0,status:'not-invoked'});check(r.fragment.ok===null&&!r.supportPointQualified&&r.referenceCategories.length===0,'missing invocation called law discard');});
  run('all-qualified-points-eight-corners-dedup',()=>{const r=select([q(0),q(1,[3,2,4])]);check(r.points.length===2&&r.nodes.length===8&&r.points.every(v=>v.corners.length===8)&&r.selectedBeforeAB&&!r.colorFilter,'qualified points omitted or duplicate nodes');});
  run('top-grid-boundary-last-cell-inclusive',()=>{const r=select([q(0,[64,64,64])]);check(r.points[0].cell.join(',')==='15,15,15'&&r.nodes.at(-1).xyz.join(',')==='16,16,16','upper boundary lost');});
  run('outside-domain-no-clamp-no-missing-claim',()=>{const r=select([q(0,[65,0,0])]),a=audit(r,new Uint32Array(32768));check(r.nodes.length===0&&r.points[0].status==='outside-domain'&&!a.points[0].confirmedDiagnosticMissing&&!a.usefulNodalAcquisition,'outside point treated as missing or clamped');});
  run('classified-query-crossing-refused',()=>{const a=q(),b=classified({...a,instanceIndex:1});red(()=>declareSupportNodes({queries:[a],records:[b],fieldPlan:{grid},sourceIdentity:s.identity,fieldRevision:9}),'crossed');});
  run('sparse-real-layout-reference-comparison',()=>{const r=select(),a=audit(r,rawFor(r));check(a.ok&&a.usefulNodalAcquisition&&a.counts.nodesCompared===8&&a.counts.coloredNumeratorsCompared===1&&a.nodeBudget.nodesEvaluated===8,'paired support comparison failed');});
  run('node-ab-corruption-discriminates',()=>{const r=select(),words=rawFor(r),f=new Float32Array(words.buffer);f[0]+=1;const a=audit(r,words);check(!a.ok&&a.failures.some(v=>v.channel==='A'),'A corrupted while B preserved accepted');});
  run('node-word-permutation-discriminates',()=>{const r=select(),words=rawFor(r);[words[0],words[64]]=[words[64],words[0]];const a=audit(r,words);check(!a.ok,'asymmetric nodal A swap not detected');});
  run('wrong-field-source-identity-refused',()=>{const r=select(),id=fieldIdentity(r);id.sourceIdentity={...id.sourceIdentity,physicalRevision:id.sourceIdentity.physicalRevision+1};red(()=>audit(r,rawFor(r),s,id),'stale source');});
  run('wrong-field-revision-refused',()=>{const r=select(),id={...fieldIdentity(r),fieldRevision:10};red(()=>audit(r,rawFor(r),s,id),'stale field');});
  run('wrong-field-domain-refused',()=>{const r=select(),id=fieldIdentity(r);id.domain={min:[-56,-64,-64],max:[64,64,64]};red(()=>audit(r,rawFor(r),s,id),'domain authority');});
  run('wrong-point-cell-refused',()=>{const r=select();r.points[0].cell=[9,8,8];red(()=>audit(r,rawFor(r)),'point/cell');});
  run('wrong-corner-order-refused',()=>{const r=select();r.points[0].corners.reverse();red(()=>audit(r,rawFor(r)),'corner coordinate');});
  run('shared-budget-511-not-empty-qualification',()=>{const empty=source([],0),nodes=Array.from({length:511},(_,i)=>{const xyz=[i%17,Math.floor(i/17)%17,Math.floor(i/289)];return{xyz,offset:256*i,world:xyz.map((v,j)=>grid.origin[j]+8*v)};}),r={status:'selected',nodes,points:[],grid:gridOf({grid}),sourceIdentity:empty.identity,fieldRevision:9,maxNodes:512,selectedBeforeAB:true,colorFilter:false};const a=audit(r,new Uint32Array(32768),empty);check(a.ok&&a.nodeBudget.nodesEvaluated===511&&!a.usefulNodalAcquisition&&!a.allQualifiedPointsComplete,'empty points earned useful qualification');});
  run('shared-budget-513-refused-before-nodes',()=>{const r=select();r.nodes=Array.from({length:513},()=>r.nodes[0]);red(()=>audit(r,new Uint32Array(32768)),'geometric shared budget');});
  const constantAB=B=>Float64Array.from({length:16},(_,i)=>i%2?B:0),cellGrid={origin:[0,0,0],spacing:8,counts:[2,2,2],max:[8,8,8]},threshold=M5_F32_PARAMETERS.supportThreshold;
  run('stored-constant-threshold-equal-inclusive',()=>{const r=storedInterpolation([3,5,7],[0,0,0],cellGrid,constantAB(threshold));check(r.supported&&dcmp(r.B,dyad(threshold))===0,'constant equality unresolved or excluded');});
  run('stored-constant-threshold-below-above-no-epsilon',()=>{const d=new DataView(new ArrayBuffer(4));d.setFloat32(0,threshold,true);const b=d.getUint32(0,true);d.setUint32(0,b-1,true);const below=d.getFloat32(0,true);d.setUint32(0,b+1,true);const above=d.getFloat32(0,true);check(!storedInterpolation([3,5,7],[0,0,0],cellGrid,constantAB(below)).supported&&storedInterpolation([3,5,7],[0,0,0],cellGrid,constantAB(above)).supported,'epsilon altered adjacent threshold');});
  run('stored-sums-before-ratio-discriminant',()=>{const AB=Float64Array.from({length:16},(_,i)=>i%2?((i>>1)%2?3:1):((i>>1)%2?3:0)),r=storedInterpolation([4,4,4],[0,0,0],cellGrid,AB);check(dtoNumber(r.A)/dtoNumber(r.B)===.75&&dtoNumber(r.A)/dtoNumber(r.B)!==.5,'ratio interpolated instead of A/B sums');});
  run('math-constant-exact-equality-and-nonconstant-unresolved',()=>{const t=ratDyad(dyad(threshold)),r=exactConstantSupport(Array(8).fill(t));check(r.status==='support-certified-box'&&r.comparison===0&&exactConstantSupport([t,radd(t,rat(1n,1n<<80n))])===null,'rounded constant used as exact identity');});
  run('math-exact-normalizer-and-compact-radius',()=>{const one=source([{position:[0,0,0]}]);check(rcmp(exactNodalB(one,[0,0,0]),rat(117649n,392235n))===0&&exactNodalB(one,[28,0,0]).n===0n,'exact Z or compact radius changed');});
  run('fullalive-dense129-no-neighbour-limit',()=>{const dense=source(Array.from({length:129},()=>({position:[0,0,0],c:.5}))),r=select([q(0,[0,0,0])],dense),a=audit(r,rawFor(r,dense),dense);check(a.ok&&a.nodeBudget.sourceLiveCount===129&&a.nodes.every(n=>n.reference.contributors===129),'dense fullalive reference truncated');});
  run('fullcap-tail32769-not-hostN',()=>{const tail=source([{position:[0,0,0],slot:32769,c:1}],32770),r=select([q(0,[0,0,0])],tail),a=audit(r,rawFor(r,tail),tail);check(a.ok&&a.nodes[0].reference.contributors===1&&a.counts.coloredNumeratorsCompared===1,'live tail outside hostN skipped');});
  run('source-permutation-invariant-separate-stored-model',()=>{const reversed=source([{position:[8,0,0],c:1},{position:[-8,0,0],c:0}]),r=select(),a=audit(r,rawFor(r)),r2=select([q()],reversed),b=audit(r2,rawFor(r2,reversed),reversed);check(a.ok&&b.ok&&a.nodes.every((n,i)=>n.reference.A===b.nodes[i].reference.A&&n.reference.B===b.nodes[i].reference.B)&&a.points[0].storedTextureSupport.exactB.mantissa===b.points[0].storedTextureSupport.exactB.mantissa,'slot order altered independent field');});
  return{ok:cases.every(c=>c.ok),cases,pureReferencesOnly:true,productExecuted:false,nativeCoverageQualified:false,G:false,O:false,oldOraclesModified:false};
}

function verifyQualifiedCensus(selection,records){
  check(Array.isArray(records),'classified records required');const seen=new Set(),qualified=new Map();
  for(const c of records){check(c.query&&c.record&&!seen.has(c.query.index),'classified record census');seen.add(c.query.index);if(!c.supportPointQualified)continue;
    check(c.record.status==='accepted'&&c.fragment.ok===true&&c.fragment.supportPointQualified===true&&c.record.queryIndex===c.query.index&&c.record.phase===c.query.phase&&c.record.instanceIndex===c.query.instanceIndex,'qualified record attribution');qualified.set(c.query.index,c);
  }
  check(qualified.size===selection.points.length,'qualified point census');const points=new Set();for(const p of selection.points){const c=qualified.get(p.queryIndex);check(c&&!points.has(p.queryIndex)&&p.phase===c.query.phase&&p.instanceIndex===c.query.instanceIndex&&p.point.length===3&&p.point.every((v,i)=>Object.is(v,c.record.point[i])),'qualified point census coordinates/phase/pi');points.add(p.queryIndex);}
}
