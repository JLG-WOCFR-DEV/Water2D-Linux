/** New independent f64 raster/support reference. No product imports or runtime.
 * Native fp16 cells, diagnostic f32 points, and native provenance are distinct.
 */
import {evaluateNodal,sampleField,validateSource,M5_F32_PARAMETERS} from './oracle.mjs';
import {producerFragment,compareFragment} from './proxy-oracle.mjs';
const demand=(ok,message)=>{if(!ok)throw Error('M5 raster oracle: '+message);};
const vec=(v,name)=>{demand(v?.length===3&&Array.from(v).every(Number.isFinite),name);return Array.from(v);};
const raw64=new DataView(new ArrayBuffer(8));
export function nextUp(x){if(Number.isNaN(x)||x===Infinity)return x;if(x===0)return Number.MIN_VALUE;raw64.setFloat64(0,x,true);let b=raw64.getBigUint64(0,true);b+=x>0?1n:-1n;raw64.setBigUint64(0,b,true);return raw64.getFloat64(0,true);}
export const nextDown=x=>-nextUp(-x);
const outward=(a,b)=>[nextDown(a),nextUp(b)];
const add=(a,b)=>a[0]===0&&a[1]===0?b:b[0]===0&&b[1]===0?a:outward(a[0]+b[0],a[1]+b[1]);
const sub=(a,b)=>outward(a[0]-b[1],a[1]-b[0]);
const mul=(a,b)=>{const p=[a[0]*b[0],a[0]*b[1],a[1]*b[0],a[1]*b[1]];return (a[0]===0&&a[1]===0||b[0]===0&&b[1]===0)?[0,0]:outward(Math.min(...p),Math.max(...p));};
const div=(a,b)=>{demand(b[0]>0,'positive interval denominator');return mul(a,outward(1/b[1],1/b[0]));};
const square=a=>{const high=Math.max(a[0]*a[0],a[1]*a[1]),low=a[0]<=0&&a[1]>=0?0:Math.min(a[0]*a[0],a[1]*a[1]);return [Math.max(0,nextDown(low)),nextUp(high)];};
const unit=a=>[Math.max(0,a[0]),Math.min(1,a[1])];

const raw32=new DataView(new ArrayBuffer(4)),MIN_NORMAL=2**-126;
function bits32(x){raw32.setFloat32(0,x,true);return raw32.getUint32(0,true);}
function up32(x){if(x===Infinity)return x;if(x===0)return 2**-149;let b=bits32(x);b+=x>0?1:-1;raw32.setUint32(0,b,true);return raw32.getFloat32(0,true);}
const down32=x=>-up32(-x);
function exact32(x){demand(Number.isFinite(x)&&Object.is(Math.fround(x),x),'finite binary32 operand');const b=bits32(x),e=(b>>>23)&255,m=BigInt(e?(b&0x7fffff)+0x800000:b&0x7fffff);return{n:(b>>>31)?-m:m,e:e?e-150:-149};}
const exactSum=(a,b)=>{const e=Math.min(a.e,b.e);return{n:(a.n<<BigInt(a.e-e))+(b.n<<BigInt(b.e-e)),e};};
const exactProduct=(a,b)=>({n:a.n*b.n,e:a.e+b.e});
function exactCompare(a,b){const e=Math.min(a.e,b.e),d=(a.n<<BigInt(a.e-e))-(b.n<<BigInt(b.e-e));return d<0n?-1:d>0n?1:0;}
/** Both adjacent IEEE values are permitted by WGSL; no ties-even assumption. */
function adjacentExact(a){if(a.n===0n)return[0,-0];let f=Math.fround(Number(a.n)*2**a.e);if(!Number.isFinite(f))return[];const c=exactCompare(exact32(f),a);let lo=f,hi=f;if(c<0)hi=up32(f);else if(c>0)lo=down32(f);if(!Number.isFinite(lo)||!Number.isFinite(hi))return[];while(exactCompare(exact32(lo),a)>0)lo=down32(lo);while(exactCompare(exact32(hi),a)<0)hi=up32(hi);const out=[lo,hi];if(out.some(v=>v!==0&&Math.abs(v)<MIN_NORMAL))out.push(0,-0);return out;}
const inputVariants=x=>x!==0&&Math.abs(x)<MIN_NORMAL?[x,0,-0]:[x];
export function pointF32Candidates(origin,direction,t){demand(Number.isFinite(t)&&Object.is(Math.fround(t),t),'binary32 t');return vec(origin,'origin').map((o,i)=>{const output=[];for(const ov of inputVariants(o))for(const dv of inputVariants(direction[i]))for(const tv of inputVariants(t)){const O=exact32(ov),product=exactProduct(exact32(dv),exact32(tv));output.push(...adjacentExact(exactSum(O,product)));for(const p of adjacentExact(product))output.push(...adjacentExact(exactSum(O,exact32(p))));}return output.filter((v,j)=>output.findIndex(x=>Object.is(x,v))===j);});}
/** Float operations enclosures contain unrounded values too, covering fusion. */
function f32Range(a){demand(a.every(Number.isFinite)&&a[0]<=a[1],'finite arithmetic interval');const lo=Math.fround(a[0]),hi=Math.fround(a[1]);if(!Number.isFinite(lo)||!Number.isFinite(hi))return null;let lower=lo>a[0]?down32(lo):lo,upper=hi<a[1]?up32(hi):hi;if(lower<MIN_NORMAL&&upper>-MIN_NORMAL){lower=Math.min(lower,0);upper=Math.max(upper,0);}return[lower,upper];}
function accuracyRange(a,ulps){let magnitude=Math.max(Math.abs(a[0]),Math.abs(a[1]));for(let i=0;i<12;i++){const u=magnitude===0?2**-149:Math.max(2**-149,2**(Math.floor(Math.log2(magnitude))-23)),range=f32Range(outward(a[0]-ulps*u,a[1]+ulps*u));if(!range)return null;const expanded=Math.max(Math.abs(range[0]),Math.abs(range[1])),nextU=expanded===0?2**-149:Math.max(2**-149,2**(Math.floor(Math.log2(expanded))-23));if(nextU<=u)return range;magnitude=expanded;}return null;}
/** WGSL normalize inherits x/length(x), length sqrt(dot), sqrt 1/inverseSqrt.
 * inverseSqrt 2 ULP and divisions 2.5 ULP, restricted to their stated domain.
 * Each rounded interval includes exact products/sums, hence FMA contractions;
 * all three positive-square associations are enclosed without choosing order.
 */
export function normalizationF32Bounds(endpoint,origin){
  endpoint=vec(endpoint,'endpoint');origin=vec(origin,'origin');
  if(![...endpoint,...origin].every(v=>Object.is(Math.fround(v),v)))return{status:'unresolved-direction-provenance',reason:'non-binary32 ray input'};
  if([...endpoint,...origin].some(v=>v!==0&&Math.abs(v)<MIN_NORMAL))return{status:'unresolved-direction-provenance',reason:'subnormal input may flush before subtraction'};
  const components=endpoint.map((v,i)=>f32Range(sub([v,v],[origin[i],origin[i]])));
  if(components.some(v=>!v))return{status:'unresolved-direction-provenance',reason:'difference overflow'};
  const terms=components.map(v=>f32Range(square(v)));
  if(terms.some(v=>!v))return{status:'unresolved-direction-provenance',reason:'dot overflow'};
  const sums=[];for(const [a,b,c] of [[0,1,2],[0,2,1],[1,2,0]]){const partial=f32Range(add(terms[a],terms[b]));if(!partial)return{status:'unresolved-direction-provenance',reason:'dot partial overflow'};const total=f32Range(add(partial,terms[c]));if(!total)return{status:'unresolved-direction-provenance',reason:'dot total overflow'};sums.push(total);}
  const dot=[Math.min(...sums.map(v=>v[0])),Math.max(...sums.map(v=>v[1]))];
  if(dot[0]<MIN_NORMAL||dot[1]>2**126)return{status:'unresolved-direction-provenance',reason:'dot outside inverse/division normal-domain enclosure',dot};
  const inv=accuracyRange(outward(1/Math.sqrt(dot[1]),1/Math.sqrt(dot[0])),2);
  if(!inv||inv[0]<MIN_NORMAL||inv[1]>2**126)return{status:'unresolved-direction-provenance',reason:'inverseSqrt domain',dot,inv};
  const length=accuracyRange(div([1,1],inv),2.5);
  if(!length||length[0]<MIN_NORMAL||length[1]>2**126)return{status:'unresolved-direction-provenance',reason:'length division domain',dot,inv,length};
  const direction=components.map(v=>accuracyRange(div(v,length),2.5));
  if(direction.some(v=>!v))return{status:'unresolved-direction-provenance',reason:'component division overflow'};
  return{status:'bounded-wgsl-normalize',direction,components,dot,inv,length,accuracy:{inverseSqrtULP:2,divisionULP:2.5},scope:'diagnostic interpolated endpoint only; not native raster interpolation'};
}
export function checkFragmentProvenance(actual,descriptor,parameters){
  const failures=[];let originZeroSignAmbiguous=false;
  if(actual.actualInstance!==descriptor.instanceIndex||actual.instanceIndex!==descriptor.instanceIndex)failures.push('instance');
  if(actual.sourceSlot!==descriptor.slot)failures.push('sourceSlot');
  if(!actual.origin?.every((v,i)=>Object.is(v,parameters.camera[i]))){if(actual.origin?.every((v,i)=>v===parameters.camera[i]))originZeroSignAmbiguous=true;else failures.push('origin-camera-bits');}
  if(failures.length)return{ok:false,status:'fragment-provenance-mismatch',failures};
  if(originZeroSignAmbiguous)return{ok:null,status:'unresolved-origin-signed-zero',reason:'WGSL signed-zero difference cannot prove byte-identical origin'};
  if(actual.status!=='accepted')return{ok:true,status:'discard-input-provenance'};
  const direction=vec(actual.direction,'observed direction'),point=vec(actual.point,'observed hit');
  if(![...direction,...point,actual.t].every(v=>Number.isFinite(v)&&Object.is(Math.fround(v),v)))return{ok:false,status:'fragment-provenance-mismatch',failures:['non-binary32-tuple']};
  const normalization=normalizationF32Bounds(actual.endpoint,actual.origin);
  if(normalization.status!=='bounded-wgsl-normalize')return{ok:null,status:'unresolved-direction-provenance',normalization};
  if(direction.some((v,i)=>v<normalization.direction[i][0]||v>normalization.direction[i][1]))failures.push('direction');
  const candidates=pointF32Candidates(actual.origin,direction,actual.t);
  if(point.some((v,i)=>!candidates[i].some(c=>Object.is(c,v))))failures.push('point-origin-rd-t');
  return{ok:failures.length===0,status:failures.length?'fragment-provenance-mismatch':'diagnostic-point-provenance',failures,normalization,pointCandidates:candidates,scope:'observed materialized operand BigInt, adjacent f32 rounding, local multiply/add or fused FMA, permitted FTZ; no certificate of contractions through normalize or tHit, no distance tolerance change'};
}
export function decodeBinary16(bits){demand(Number.isInteger(bits)&&bits>=0&&bits<=65535,'binary16 word');const sign=bits&32768?-1:1,e=(bits>>>10)&31,f=bits&1023;return e===31?(f?NaN:sign*Infinity):sign*(e===0?f*2**-24:(1+f/1024)*2**(e-15));}
/** Conservative adjacent-half enclosure by default; nearest mode is explicit only. */
export function binary16DistanceCell(bits,{roundingMode='unspecified-adjacent'}={}){const value=decodeBinary16(bits);if(!Number.isFinite(value)||(bits&32768)!==0)return{status:'unresolved-nonfinite-or-negative-half',bits,value};demand(['unspecified-adjacent','nearest-ties-even'].includes(roundingMode),'explicit half rounding convention');if(roundingMode==='unspecified-adjacent'){if(bits===0||bits<0x400||bits===0x7bff)return{status:'unresolved-half-zero-subnormal-or-overflow',bits,value,roundingMode};return{status:'finite-half-cell',bits,value,min:decodeBinary16(bits-1),max:decodeBinary16(bits+1),minInclusive:true,maxInclusive:true,roundingMode,scope:'conservative adjacent-value enclosure; no nearest rounding premise'};}const even=(bits&1)===0;if(bits===0)return{status:'finite-half-cell',bits,value,min:-(2**-25),max:2**-25,minInclusive:true,maxInclusive:true,roundingMode};const before=decodeBinary16(bits-1),after=bits===0x7bff?65536:decodeBinary16(bits+1);return{status:'finite-half-cell',bits,value,min:(before+value)/2,max:(value+after)/2,minInclusive:even,maxInclusive:even,roundingMode};}
export function insideHalfCell(cell,value){return cell.status==='finite-half-cell'&&Number.isFinite(value)&&(value>cell.min||value===cell.min&&cell.minInclusive)&&(value<cell.max||value===cell.max&&cell.maxInclusive);}
export function compareNativeHalf(bits,referenceDistance,{f32DistanceAllowance=0,roundingMode='unspecified-adjacent'}={}){demand(Number.isFinite(f32DistanceAllowance)&&f32DistanceAllowance>=0,'explicit f32 allowance');const cell=binary16DistanceCell(bits,{roundingMode});return{cell,ok:insideHalfCell(cell,referenceDistance)||f32DistanceAllowance>0&&cell.status==='finite-half-cell'&&referenceDistance+f32DistanceAllowance>=cell.min&&referenceDistance-f32DistanceAllowance<=cell.max,referenceDistance,f32DistanceAllowance,scope:'fp16 storage consistency only; does not qualify f32 fragment or world point'};}

function matrix4(m){demand(m?.length===16&&Array.from(m).every(Number.isFinite),'column-major matrix4');return Array.from(m);}
export function transform4(m,v){m=matrix4(m);demand(v.length===4&&v.every(Number.isFinite),'homogeneous vector');return[0,1,2,3].map(r=>v.reduce((sum,x,c)=>sum+m[4*c+r]*x,0));}
export function inverse4(m){m=matrix4(m);const rows=[0,1,2,3].map(r=>[...[0,1,2,3].map(c=>m[4*c+r]),...[0,1,2,3].map(c=>r===c?1:0)]);for(let c=0;c<4;c++){let p=c;for(let r=c+1;r<4;r++)if(Math.abs(rows[r][c])>Math.abs(rows[p][c]))p=r;demand(rows[p][c]!==0,'singular projection');[rows[p],rows[c]]=[rows[c],rows[p]];const pivot=rows[c][c];rows[c]=rows[c].map(v=>v/pivot);for(let r=0;r<4;r++)if(r!==c){const q=rows[r][c];rows[r]=rows[r].map((v,j)=>v-q*rows[c][j]);}}return[0,1,2,3].flatMap(c=>[0,1,2,3].map(r=>rows[r][4+c]));}
export function projectWorld(point,parameters,width,height){demand(width>0&&height>0,'raster dimensions');const clip=transform4(parameters.vp,[...vec(point,'world'),1]);if(clip[3]<=0)return{status:'behind-camera',clip};const ndc=clip.slice(0,3).map(v=>v/clip[3]);return{status:'f64-projection-estimate',clip,ndc,pixel:[(ndc[0]+1)*width/2,(1-ndc[1])*height/2],nativeRasterCertified:false};}
export function referencePixelRay(pixel,parameters,width,height){demand(pixel.length===2&&pixel.every(Number.isInteger)&&pixel[0]>=0&&pixel[0]<width&&pixel[1]>=0&&pixel[1]<height,'pixel centre');const ndc=[2*(pixel[0]+.5)/width-1,1-2*(pixel[1]+.5)/height,1,1],q=transform4(inverse4(parameters.vp),ndc);demand(q[3]!==0,'unprojection at infinity');const origin=vec(parameters.camera,'camera'),world=q.slice(0,3).map(v=>v/q[3]),d=world.map((v,i)=>v-origin[i]),length=Math.hypot(...d);demand(length>0,'zero pixel ray');return{origin,direction:d.map(v=>v/length),pixel:[...pixel],status:'f64-ray-estimate',nativeRayCertified:false,reason:'does not enclose f32 vertex projection/perspective interpolation'};}
/** Only input-reference descriptors are admitted; never select from GPU pixels/B. */
export function declareRasterQueries({expected,params,capacity,kind,width,height},{maxQueries=96}={}){
  demand(Number.isInteger(width)&&Number.isInteger(height)&&width>=6&&height>=4&&maxQueries===96,'frozen96 query policy');
  demand(Number.isInteger(capacity)&&capacity>=expected.length,'fullCAP input declaration');
  const queries=[],append=q=>{queries.push({index:queries.length,...q});};
  for(let y=0;y<4;y++)for(let x=0;x<6;x++){
    const pixel=[Math.floor((x+.5)*width/6),Math.floor((y+.5)*height/4)];
    for(const phase of ['front','back'])append({kind:'native-pixel',phase,side:phase,pixel,instanceIndex:null,label:'fixed-lattice6x4'});
  }
  const instances=[...new Set([0,1,Math.floor(expected.length/4),Math.floor(expected.length/2),Math.max(0,expected.length-2),Math.max(0,expected.length-1)])];
  for(const pi of instances){if(pi>=expected.length)continue;const d=expected[pi];if(!d.extents)continue;
    const pad=Math.max(d.extents[0],d.extents[1],1)*1.2;
    for(const offset of [[0,0],[.35,0],[0,.35],[-.35,-.35]]){
      const target=d.center.map((v,i)=>v+pad*(offset[0]*params.right[i]+offset[1]*params.up[i])),projection=projectWorld(target,params,width,height);
      if(projection.status==='behind-camera')continue;
      const pixel=projection.pixel.map(Math.floor),inViewport=pixel[0]>=0&&pixel[0]<width&&pixel[1]>=0&&pixel[1]<height;
      for(const phase of ['front','back'])append({kind:'diagnostic-fragment',phase,side:phase,pixel,instanceIndex:pi,label:'input-reference-centre-and-camera-offsets',target,offset,inViewport});
    }
  }
  demand(queries.length<=maxQueries,'query budget');
  return{queries,maxQueries,capacity,rendererKind:kind,width,height,selectedFrom:'frozen inputs and independent proxy reference only',selectedBeforeRasterOutputsAndSupport:true,independentOfPreviouslyArchivedGpuDescriptors:true,coverageClaim:false};
}
/** Actual in.world is an observed ray input; GPU t/owner never make expected t. */
export function compareDiagnosticFragment(actual,descriptor,parameters){
  demand(actual.variant==='diagnostic-f32-fragment','separate F attribution');
  if(actual.invocationCount===0||actual.status==='not-invoked')return{ok:null,status:'unresolved-raster-absence',scope:'no endpoint or native coverage inferred'};
  if(actual.invocationCount!==1||actual.status==='ambiguous')return{ok:null,status:'unresolved-diagnostic-record',scope:'no arbitrary endpoint winner'};
  const provenance=checkFragmentProvenance(actual,descriptor,parameters);if(provenance.ok===false)return provenance;if(provenance.status==='unresolved-origin-signed-zero')return{ok:null,status:provenance.status,provenance,supportPointQualified:false};
  const endpoint=vec(actual.endpoint,'observed interpolated endpoint'),origin=vec(actual.origin,'observed ray origin'),d=endpoint.map((v,i)=>v-origin[i]),length=Math.hypot(...d);
  demand(length>0,'zero diagnostic ray');const ray={origin,direction:d.map(v=>v/length),side:actual.side??actual.phase},reference=producerFragment(descriptor,parameters,ray);
  if(reference.status.startsWith('unresolved'))return{ok:null,status:'unresolved-reference',reference,ray};
  const admitted=actual.status==='accepted';
  if(admitted!==(reference.status==='accepted'))return{ok:false,status:'admission-mismatch',reference,ray,actualAdmission:admitted};
  const comparison=admitted?compareFragment(actual,reference):{ok:true,kind:'matched-discard',referenceDiscardReason:reference.status,gpuDiscardReasonObserved:false};
  return{...comparison,reference,ray,provenance,supportPointQualified:comparison.ok&&provenance.ok===true,scope:'historical-body diagnostic fragment only; not native winning pixel'};
}
/** A proposed native box is retained even when its provenance is insufficient. */
export function spatialBoxForHalf(cell,originIntervals,directionIntervals,{nativeRayCertified=false,provenance}={}){demand(originIntervals?.length===3&&directionIntervals?.length===3,'three coordinate intervals');if(cell.status!=='finite-half-cell')return{status:'unresolved-half-cell',cell};const coords=originIntervals.map((o,i)=>add(o,mul(directionIntervals[i],[cell.min,cell.max])));demand(coords.every(q=>q.every(Number.isFinite)&&q[0]<=q[1]),'finite spatial interval');return{status:nativeRayCertified?'certified-native-spatial-box':'unresolved-native-provenance',min:coords.map(v=>v[0]),max:coords.map(v=>v[1]),cell,provenance,nativeRayCertified,scope:'complete depth cell times supplied ray enclosure; certification of that enclosure is external and explicit'};}

function gridOf(grid){const origin=vec(grid.origin,'grid origin'),spacing=grid.spacing,counts=Array.from(grid.counts||[]);demand(spacing===8&&counts.length===3&&counts.every(v=>Number.isInteger(v)&&v>=2),'frozen Δ8 grid');return{origin,spacing,counts,max:origin.map((v,i)=>v+spacing*(counts[i]-1))};}
/** Fullalive interval B. Exact normalizer rational is the frozen h28/S16 shell. */
function nodalBInterval(live,world){const Z=outward(392235/117649,392235/117649);let total=[0,0];for(const p of live){let r2=[0,0];for(let i=0;i<3;i++)r2=add(r2,square(sub([world[i],world[i]],[p.position[i],p.position[i]])));if(r2[0]>=784)continue;let q=sub([1,1],div(r2,[784,784]));q=[Math.max(0,q[0]),Math.max(0,q[1])];const w=div(mul(mul(q,q),q),Z);total=add(total,w);}return[Math.max(0,total[0]),Math.max(0,total[1])];}
export function createSupportContext(source,grid,{maxNodes=512,solids=[],requireFullSupportDomain=true}={}){demand(Number.isInteger(maxNodes)&&maxNodes>0&&maxNodes<=512,'shared512 node budget');const live=validateSource(source),g=gridOf(grid),cache=new Map();if(requireFullSupportDomain)for(const p of live)demand(p.position.every((v,i)=>v-28>=g.origin[i]&&v+28<=g.max[i]),'full kernel outside declared domain');const context={source,grid:g,liveCount:live.length,maxNodes,solids,cache,exhausted:false};context.node=xyz=>{const key=xyz.join(',');if(cache.has(key))return cache.get(key);if(cache.size>=maxNodes){context.exhausted=true;throw Error('M5 raster node budget');}demand(xyz.every((v,i)=>Number.isInteger(v)&&v>=0&&v<g.counts[i]),'node range');const world=xyz.map((v,i)=>g.origin[i]+8*v),reference=evaluateNodal(source,world,{solids}),Binterval=solids.length?null:nodalBInterval(live,world);if(Binterval)demand(reference.B>=Binterval[0]&&reference.B<=Binterval[1],'reference value outside nodal interval');const node={xyz:[...xyz],world,...reference,Binterval};cache.set(key,node);return node;};context.summary=()=>({nodesEvaluated:cache.size,maxNodes,budgetExhausted:context.exhausted,sourceCapacity:source.capacity,sourceLiveCount:live.length,sourceIdentity:source.identity,fullAliveAtEveryNode:true,maximumReferenceCarrierVisits:cache.size*live.length,intervalCarrierVisits:cache.size*live.length,solidsVisibilityCertified:false});return context;}
function cellNodes(context,cell){const nodes=[];for(let z=0;z<2;z++)for(let y=0;y<2;y++)for(let x=0;x<2;x++)nodes.push(context.node([cell[0]+x,cell[1]+y,cell[2]+z]));return nodes;}
function trilinearInterval(nodes,cell,point,grid){const u=point.map((v,i)=>unit(div(sub([v,v],[grid.origin[i]+8*cell[i],grid.origin[i]+8*cell[i]]),[8,8])));let result=[0,0];for(let z=0;z<2;z++)for(let y=0;y<2;y++)for(let x=0;x<2;x++){let w=[1,1];for(const [i,b] of [x,y,z].entries())w=mul(w,b?u[i]:unit(sub([1,1],u[i])));result=add(result,mul(w,nodes[x+2*(y+2*z)].Binterval));}return[Math.max(0,result[0]),Math.max(0,result[1])];}
export function supportBox(context,box,{attribution='native'}={}){const min=vec(box.min,'box min'),max=vec(box.max,'box max');demand(min.every((v,i)=>v<=max[i]),'ordered spatial box');if(attribution==='native'&&box.status!=='certified-native-spatial-box')return{status:'unresolved-native-provenance',box,nodeQueries:context.cache.size};if(context.solids.length)return{status:'unresolved-solid-visibility',box,nodeQueries:context.cache.size};const g=context.grid,threshold=M5_F32_PARAMETERS.supportThreshold;if(min.some((v,i)=>v>g.max[i]||max[i]<g.origin[i]))return{status:'witnessed-missing',cause:'whole admitted spatial box outside field domain',attribution,box,nodeQueries:context.cache.size};if(min.some((v,i)=>v<g.origin[i]||max[i]>g.max[i]))return{status:'unresolved-domain-straddle',box,nodeQueries:context.cache.size};const lo=min.map((v,i)=>Math.min(g.counts[i]-2,Math.floor((v-g.origin[i])/8))),hi=max.map((v,i)=>Math.min(g.counts[i]-2,Math.floor((v-g.origin[i])/8)));let lower=Infinity,upper=-Infinity,cells=0;const used=new Set();try{for(let z=lo[2];z<=hi[2];z++)for(let y=lo[1];y<=hi[1];y++)for(let x=lo[0];x<=hi[0];x++){const cell=[x,y,z],nodes=cellNodes(context,cell);nodes.forEach(n=>used.add(n.xyz.join(',')));const a=min.map((v,i)=>Math.max(v,g.origin[i]+8*cell[i])),b=max.map((v,i)=>Math.min(v,g.origin[i]+8*(cell[i]+1)));for(let dz=0;dz<2;dz++)for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){const point=[dx,dy,dz].map((v,i)=>v?b[i]:a[i]),range=trilinearInterval(nodes,cell,point,g);lower=Math.min(lower,range[0]);upper=Math.max(upper,range[1]);}cells++;}}catch(error){if(error.message!=='M5 raster node budget')throw error;return{status:'unresolved-budget',attribution,box,visitedCells:cells,nodeQueries:context.cache.size,maxNodes:context.maxNodes};}const status=upper<threshold?'witnessed-missing':lower>=threshold?'support-certified-box':'unresolved-support-threshold';return{status,attribution,box,lowerB:lower,upperB:upper,threshold,visitedCells:cells,nodeQueries:context.cache.size,cornerNodes:[...used].map(key=>context.cache.get(key)),fieldAttribution:'independent mathematical f64 nodal field; no GPU nodal error enclosure supplied',gpuSupportQualified:false,scope:'multiaffine extrema of each clipped cell sub-box, all nodal B outward/fullalive; no image coverage claim'};}
export function supportDiagnosticPoint(context,actual){demand(actual.variant==='diagnostic-f32-fragment'&&actual.status==='accepted','accepted diagnostic F fragment');const point=vec(actual.point,'observed point');demand(point.every(v=>Object.is(Math.fround(v),v)),'observed point must preserve actual f32 coordinates');const bounded=supportBox(context,{min:point,max:point},{attribution:'diagnostic-f32-fragment'});if(['unresolved-budget','unresolved-solid-visibility','witnessed-missing'].includes(bounded.status)&&bounded.upperB===undefined)return{...bounded,point};const g=context.grid,cell=point.map((v,i)=>Math.min(g.counts[i]-2,Math.floor((v-g.origin[i])/8)));if(cell.some(v=>v<0))return{...bounded,point};const nodes=cellNodes(context,cell),AB=new Float64Array(16);nodes.forEach((n,i)=>{AB[2*i]=n.A;AB[2*i+1]=n.B;});const local={origin:cell.map((v,i)=>g.origin[i]+8*v),spacing:8,counts:[2,2,2]},reference=sampleField({grid:local,AB,solids:[]},point);return{...bounded,point,reference,producerAcceptanceObserved:true,variant:'diagnostic-f32-fragment',nativeWitness:false};}
/** Adapter-facing audit. Records must already be archived before this call. */
export function auditProxyRaster({queries,records,observation,nodeBudget=512,provenance}){
  const declaration=queries.queries?queries:{queries},q=declaration.queries;
  demand(q.length<=96&&new Set(q.map(v=>v.index)).size===q.length,'predeclared query indices');
  const context=createSupportContext(observation.source,observation.grid,{maxNodes:nodeBudget,solids:observation.solids||[]}),results=[],seen=new Set();
  for(const record of records){
    const query=q.find(v=>v.index===record.queryIndex);demand(query,'record outside declaration');
    demand(record.phase===query.phase&&record.pixel?.length===2&&record.pixel.every((v,i)=>v===query.pixel[i]),'record query pixel/phase changed');
    const key=query.index+':'+record.variant;demand(!seen.has(key),'duplicate query/variant record');seen.add(key);
    const entry={queryIndex:query.index,phase:query.phase,variant:record.variant,record,provenance};
    if(record.variant==='diagnostic-f32-fragment'){
      demand(query.kind==='diagnostic-fragment'&&record.instanceIndex===query.instanceIndex,'diagnostic actual instance differs');
      const descriptor=observation.expected[record.instanceIndex];demand(descriptor,'actual instance outside input reference');
      entry.fragment=compareDiagnosticFragment(record,descriptor,observation.params);
      if(entry.fragment.ok&&entry.fragment.supportPointQualified&&record.status==='accepted')entry.support=supportDiagnosticPoint(context,record);
      else entry.support={status:entry.fragment.status?.startsWith('unresolved')?entry.fragment.status:record.status==='accepted'?(entry.fragment.provenance?.status==='unresolved-direction-provenance'?'unresolved-direction-provenance':'unresolved-fragment-law'):'not-admitted',attribution:'diagnostic-f32-fragment'};
    }else{
      demand(['native-global','native-isolated','native-replay'].includes(record.variant),'explicit R/F variant');
      if(record.variant==='native-isolated')demand(query.kind==='diagnostic-fragment'&&record.instanceIndex===query.instanceIndex,'isolated native instance differs');
      if(record.variant==='native-global')demand(query.kind==='native-pixel'&&record.instanceIndex===null,'global native query kind or attribution differs');
      if(record.variant==='native-replay')demand(record.instanceIndex===query.instanceIndex,'replay attribution instance differs');
      if(record.variant==='native-replay')entry.support={status:'unresolved-native-provenance',attribution:'native-replay',reason:'replay is not proof of original winning fragment'};
      else if(record.admitted!==true)entry.support={status:'not-admitted',attribution:record.variant};
      else{
        entry.halfCell=binary16DistanceCell(record.halfBits);
        if(entry.halfCell.status!=='finite-half-cell'||record.storageAmbiguous)entry.support={status:'unresolved-native-storage',attribution:record.variant};
        else if(record.worldBox?.status==='certified-native-spatial-box')entry.support=supportBox(context,record.worldBox,{attribution:'native'});
        else entry.support={status:'unresolved-native-provenance',halfCell:entry.halfCell,attribution:record.variant,reason:'half centre and diagnostic half-match are not a complete native spatial enclosure'};
      }
    }
    results.push(entry);
  }
  for(const query of q){const required=query.kind==='native-pixel'?['native-global','native-replay']:['native-isolated','native-replay','diagnostic-f32-fragment'];for(const variant of required)demand(seen.has(query.index+':'+variant),'missing declared query/variant result');}
  return{results,nodeBudget:context.summary(),diagnosticMissing:results.filter(r=>r.variant==='diagnostic-f32-fragment'&&r.support?.status==='witnessed-missing'),nativeMissing:results.filter(r=>r.variant!=='diagnostic-f32-fragment'&&r.support?.status==='witnessed-missing'),fragmentFailures:results.filter(r=>r.fragment?.ok===false),nativeCoverageQualified:false,G:false,O:false,scope:'new per-record raster/support observations only; no replay of acquired campaigns'};
}

/** Meaningful pure references for parent-only invocation. Import does not run. */
export function rasterOracleSelfReport(){
  const cases=[],run=(name,use)=>{try{use();cases.push({name,ok:true});}catch(error){cases.push({name,ok:false,message:error.message});}},check=(v,m)=>demand(v,m);
  run('binary16-positive-normal',()=>check(decodeBinary16(0x3c00)===1&&decodeBinary16(0x4000)===2,'half normal decode'));
  run('binary16-subnormal-signed-zero',()=>check(decodeBinary16(1)===2**-24&&Object.is(decodeBinary16(0x8000),-0),'half bits preserved'));
  run('half-cell-even-tie',()=>{const c=binary16DistanceCell(0x3c00,{roundingMode:"nearest-ties-even"});check(c.min===1-2**-12&&c.max===1+2**-11&&insideHalfCell(c,c.min)&&insideHalfCell(c,c.max),'even complete cell');});
  run('half-cell-odd-tie-red',()=>{const c=binary16DistanceCell(0x3c01,{roundingMode:'nearest-ties-even'});check(!insideHalfCell(c,c.min)&&!insideHalfCell(c,c.max)&&!compareNativeHalf(0x3c01,c.min,{roundingMode:'nearest-ties-even'}).ok,'no equality relaxation');});
  run('half-cell-not-point-red',()=>{const c=binary16DistanceCell(0x6400);check(c.max>c.min&&c.value!==c.min,'distance cell has extent');});
  run('native-ray-unqualified',()=>{const c=binary16DistanceCell(0x3c00),b=spatialBoxForHalf(c,[[0,0],[0,0],[0,0]],[[1,1],[0,0],[0,0]]);check(b.status==='unresolved-native-provenance'&&b.min[0]<=c.min&&b.max[0]>=c.max,'ray provenance not inferred');});
  const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
  run('independent-project-inverse',()=>{const inv=inverse4(identity),p=projectWorld([0,0,.5],{vp:identity},8,8);check(inv.every((v,i)=>v===identity[i])&&p.pixel[0]===4&&p.pixel[1]===4,'project/inverse identity');});
  const source=positions=>({capacity:positions.length,positions:new Float64Array(positions.flat()),concentrations:new Float64Array(positions.length).fill(.4),alive:new Uint32Array(positions.length).fill(1)});
  const lattice=[];for(let z=-1;z<=1;z++)for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++)lattice.push([16*x,16*y,16*z]);
  run('rest-normalizer-fullalive',()=>{const c=createSupportContext(source(lattice),{origin:[-48,-48,-48],spacing:8,counts:[13,13,13]}),n=c.node([6,6,6]);check(Math.abs(n.B-1)<1e-14&&n.Binterval[0]<=1&&n.Binterval[1]>=1,'exact shell normalizer enclosed');});
  run('dense129-no-neighbor-cap',()=>{const c=createSupportContext(source(Array.from({length:129},()=>[0,0,0])),{origin:[-32,-32,-32],spacing:8,counts:[9,9,9]}),n=c.node([4,4,4]);check(n.contributors===129&&c.summary().sourceLiveCount===129,'dense source was truncated');});
  run('trilinear-fringe-not-continuous',()=>{const c=createSupportContext(source([[0,0,0]]),{origin:[24,0,0],spacing:8,counts:[2,2,2]},{requireFullSupportDomain:false}),r=supportBox(c,{min:[29,0,0],max:[29,0,0]},{attribution:'diagnostic-f32-fragment'});check(r.status==='support-certified-box','nodal fringe lost beyond continuous h28');});
  run('whole-box-empty-support',()=>{const c=createSupportContext(source([[0,0,0]]),{origin:[-64,-64,-64],spacing:8,counts:[17,17,17]}),r=supportBox(c,{min:[40,40,40],max:[41,41,41]},{attribution:'diagnostic-f32-fragment'});check(r.status==='witnessed-missing'&&r.upperB<M5_F32_PARAMETERS.supportThreshold,'whole box not certified missing');});
  run('support-budget-stops-both-box-and-nodes',()=>{const c=createSupportContext(source([[0,0,0]]),{origin:[-64,-64,-64],spacing:8,counts:[17,17,17]},{maxNodes:7}),r=supportBox(c,{min:[40,40,40],max:[41,41,41]},{attribution:'diagnostic-f32-fragment'});check(r.status==='unresolved-budget'&&c.cache.size===7&&c.exhausted,'node budget exceeded');});
  run('native-half-match-not-witness',()=>{const c=createSupportContext(source([[0,0,0]]),{origin:[-64,-64,-64],spacing:8,counts:[17,17,17]}),r=supportBox(c,{status:'unresolved-native-provenance',min:[40,40,40],max:[41,41,41]});check(r.status==='unresolved-native-provenance'&&c.cache.size===0,'native half match falsely certified');});
  run('half-cell-unspecified-adjacent',()=>{const c=binary16DistanceCell(0x3c00);check(c.min===decodeBinary16(0x3bff)&&c.max===decodeBinary16(0x3c01)&&c.roundingMode==='unspecified-adjacent','nearest rounding inferred');});
  run('exact-hit-separated-FMA-distinct',()=>{const c=pointF32Candidates([-1,0,0],[1+2**-23,0,0],1-2**-23);check(c[0].some(v=>v===-(2**-46))&&c[0].some(v=>v===0),'fused or separated value lost');});
  run('exact-hit-FTZ-permitted',()=>{const c=pointF32Candidates([0,0,0],[2**-126,0,0],.5);check(c[0].some(v=>v===2**-127)&&c[0].some(v=>v===0),'FTZ choice lost');});
  run('normalize-derived-domain',()=>{const b=normalizationF32Bounds([3,4,0],[0,0,0]);check(b.status==='bounded-wgsl-normalize'&&[.6,.8,0].every((v,i)=>Math.fround(v)>=b.direction[i][0]&&Math.fround(v)<=b.direction[i][1]),'analytic 3-4-5 normalization excluded');});
  run('normalize-zero-unresolved',()=>check(normalizationF32Bounds([0,0,0],[0,0,0]).status==='unresolved-direction-provenance','zero direction fabricated'));
  const descriptor={instanceIndex:0,slot:0,center:[0,0,0],G:[1,0,0,0,1,0,0,0,1],sc:1,extents:[1,1,1],absent:false,surface:true,bulkWall:false,isolation:0};
  const params={camera:[0,0,-2],min:[-10,-10,-10],max:[10,10,10],tapXZ:[100,100],lip:0,selected:false};
  const accepted={variant:'diagnostic-f32-fragment',instanceIndex:0,actualInstance:0,sourceSlot:0,invocationCount:1,status:'accepted',phase:'front',endpoint:[0,0,0],origin:[0,0,-2],direction:[0,0,1],point:[0,0,-1],t:1,owner:0};
  run('diagnostic-calculable-hit',()=>{const r=compareDiagnosticFragment(accepted,descriptor,params);check(r.ok&&r.supportPointQualified&&r.reference.t===1,'calculable sphere fragment failed');});
  run('point-wrong-despite-correct-t-red',()=>{const r=compareDiagnosticFragment({...accepted,point:[0,0,-.5]},descriptor,params);check(r.ok===false&&r.failures.includes('point-origin-rd-t'),'wrong point accepted with valid t');});
  run('direction-incoherent-red',()=>{const r=compareDiagnosticFragment({...accepted,direction:[.5,0,1],point:[.5,0,-1]},descriptor,params);check(r.ok===false&&r.failures.includes('direction'),'wrong normalized direction accepted');});
  run('instance-and-slot-independent-red',()=>{for(const wrong of [{actualInstance:1},{sourceSlot:1},{instanceIndex:1}]){const r=compareDiagnosticFragment({...accepted,...wrong},descriptor,params);check(r.ok===false&&r.status==='fragment-provenance-mismatch','wrong identity accepted');}});
  run('category-tangent-not-auto-match',()=>{const r=compareDiagnosticFragment({...accepted,origin:[1,0,-2],endpoint:[1,0,0],point:[1,0,0],t:2},descriptor,{...params,camera:[1,0,-2]});check(r.ok===false&&r.status==='admission-mismatch'&&r.reference.status==='tangent-discard','tangent auto matched');});
  run('category-near-threshold-no-epsilon',()=>{const below=producerFragment(descriptor,params,{origin:[0,0,-1-(.002-2**-20)],direction:[0,0,1]}),above=producerFragment(descriptor,params,{origin:[0,0,-1-(.002+2**-20)],direction:[0,0,1]});check(below.status==='near-discard'&&above.status==='accepted','near threshold relaxed');});
  run('category-residual-1.08-no-epsilon',()=>{const p={...params,min:[.5,-10,-10]};const pass=producerFragment(descriptor,p,{origin:[-2,.9,0],direction:[1,0,0]}),fail=producerFragment(descriptor,p,{origin:[-2,.95,0],direction:[1,0,0]});check(pass.status==='accepted'&&fail.status==='clip-residual-discard','residual threshold relaxed');});
  run('query-variant-crossed-red',()=>{const q={queries:[{index:0,kind:'native-pixel',phase:'front',pixel:[0,0],instanceIndex:null}]},o={source:source([[0,0,0]]),grid:{origin:[-32,-32,-32],spacing:8,counts:[9,9,9]},expected:[descriptor],params};let red=false;try{auditProxyRaster({queries:q,records:[{...accepted,queryIndex:0,pixel:[0,0]}],observation:o});}catch(error){red=error.message.includes('diagnostic actual instance differs');}check(red,'F crossed into global native query');});
  run('replay-instance-crossed-red',()=>{const q={queries:[{index:0,kind:'diagnostic-fragment',phase:'front',pixel:[0,0],instanceIndex:0}]},o={source:source([[0,0,0]]),grid:{origin:[-32,-32,-32],spacing:8,counts:[9,9,9]},expected:[descriptor],params};let red=false;try{auditProxyRaster({queries:q,records:[{queryIndex:0,phase:'front',pixel:[0,0],instanceIndex:1,variant:'native-replay'}],observation:o});}catch(error){red=error.message.includes('replay attribution instance differs');}check(red,'replay isolated attribution crossed');});
  run('camera-origin-incoherent-red',()=>{const r=compareDiagnosticFragment({...accepted,origin:[0,0,-3]},descriptor,params);check(r.ok===false&&r.failures.includes('origin-camera-bits'),'wrong camera origin accepted');});
  run('camera-zero-sign-unresolved',()=>{const r=compareDiagnosticFragment({...accepted,origin:[-0,0,-2]},descriptor,params);check(r.ok===null&&r.status==='unresolved-origin-signed-zero','legal zero sign falsely red or certified');});
  run('normalize-subnormal-and-overflow-unresolved',()=>{for(const endpoint of [[2**-140,0,0],[2**80,0,0]])check(normalizationF32Bounds(endpoint,[0,0,0]).status==='unresolved-direction-provenance','unsupported normalize domain certified');});
  run('wrong-slot-priority-over-zero-sign-red',()=>{const r=compareDiagnosticFragment({...accepted,sourceSlot:1,origin:[-0,0,-2]},descriptor,params);check(r.ok===false&&r.failures.includes('sourceSlot'),'zero sign masked bad source identity');});
  return{ok:cases.every(v=>v.ok),cases,pureReferencesOnly:true,productExecuted:false,nativeCoverageQualified:false,G:false,O:false};
}
