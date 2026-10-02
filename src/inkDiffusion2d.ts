/** M3 particle graph, independent of PBF and of the M2 liquid mask. */
export const INK_DIFFUSION_H = 26;
export const INK_DIFFUSION_S = 11;
export const INK_DIFFUSION_MAX_CYCLES = 64;
export const INK_DIFFUSION_SOLID_LIMIT = 32;
export const INK_DIFFUSION_CELL_LIMIT = 1048575;
export const INK_DIFFUSION_EPSILON = 1e-4;
/** Declared primitive domain keeps squared distances finite in f32. Carrier positions remain unrestricted finite values. */
export const INK_DIFFUSION_SOLID_COORDINATE_LIMIT = 1e12;
export const INK_DIFFUSION_MOMENT = 121*(555/676)**3+242*(434/676)**3+484*(192/676)**3+1210*(71/676)**3;
export type InkDiffusionSolid2D={kind:'circle';x:number;y:number;radius:number}
 |{kind:'aabb';minX:number;minY:number;maxX:number;maxY:number};
export type InkDiffusionBudgetContext={externalResidentBytes?:number;externalTransitionBytes?:number};
export type InkDiffusionPreflight={ok:true;dt:number;kCap:number;configurationRevision:number}
 |{ok:false;reason:'invalid'|'unsupported'|'budget'|'busy'|'faulted';detail:'parameter'|'geometry'|'cycles'|'resources'|'journal'|'terminal';kCap?:number;limit?:64};
export type InkDiffusionStatus={requestedD:number;effectiveCoefficient:number;moment:number;effectiveDt?:number;
 state:'off'|'ready'|'submitted'|'validated'|'refused'|'faulted';epoch:number;configurationRevision:number;
 submittedRevision:number;validatedRevision:number;kCap:number;kActual?:number;maxRate?:number;
 reason?:'invalid'|'unsupported'|'budget'|'allocation'|'aborted'|'stale'|'source-invalid'|'invariant'|'device';residentBytes:number;hostBytes:number};
export type InkDiffusionCpuSource={count:number;px:ArrayLike<number>;py:ArrayLike<number>;idAt:(i:number)=>number;
 concentrationAt:(i:number)=>number;publishConcentration:(i:number,c:number)=>void};
export class InkDiffusionError extends Error {
 constructor(readonly reason:NonNullable<InkDiffusionStatus['reason']>,message:string){super(message);this.name='InkDiffusionError';}
}
export function diffusionCoefficient(D:number):number {
 if(!Number.isFinite(D)||D<0)throw new InkDiffusionError('invalid','D must be finite and nonnegative');
 if(D===0)return 0;
 const beta=Math.fround(D/INK_DIFFUSION_MOMENT);
 if(!Number.isFinite(beta)||beta<2**-126)throw new InkDiffusionError('invalid','D/M2 is not a normal positive f32');
 return beta;
}
function nextUpPositive(value:number):number {
 if(value===0)return Number.MIN_VALUE;
 const data=new DataView(new ArrayBuffer(8));data.setFloat64(0,value,false);
 data.setBigUint64(0,data.getBigUint64(0,false)+1n,false);return data.getFloat64(0,false);
}
export function preflightInkDiffusion(D:number,dt:number,capacity:number,configurationRevision=0):InkDiffusionPreflight {
 if(!Number.isSafeInteger(capacity)||capacity<1||capacity>16384||!Number.isFinite(dt)||dt<0)
  return {ok:false,reason:'invalid',detail:'parameter'};
 let beta:number;try{beta=diffusionCoefficient(D);}catch{return {ok:false,reason:'invalid',detail:'parameter'};}
 if(dt===0||D===0)return {ok:true,dt,kCap:0,configurationRevision};
 const effectiveDt=Math.fround(dt);
 if(!Number.isFinite(effectiveDt)||effectiveDt<2**-126)return {ok:false,reason:'invalid',detail:'parameter'};
 const betaAdmission=nextUpPositive(Math.max(beta,D/INK_DIFFUSION_MOMENT));
 // One percent covers sequential f32 positive-sum rounding at the declared CAP≤16384.
 const rateMajorant=nextUpPositive(betaAdmission*(capacity-1)/.99);
 if(!Number.isFinite(Math.fround(rateMajorant)))return {ok:false,reason:'invalid',detail:'parameter'};
 const bound=nextUpPositive(Math.max(dt,effectiveDt)*betaAdmission*(capacity-1)/.89);
 const kCap=Math.max(1,Math.ceil(bound));
 if(!Number.isSafeInteger(kCap)||kCap>64)return {ok:false,reason:'budget',detail:'cycles',kCap,limit:64};
 if(effectiveDt/kCap<2*2**-126)return {ok:false,reason:'invalid',detail:'parameter'};
 return {ok:true,dt:effectiveDt,kCap,configurationRevision};
}
export function diffusionBuckets(capacity:number):number {
 if(!Number.isSafeInteger(capacity)||capacity<1||capacity>16384)throw new InkDiffusionError('invalid','Invalid capacity');
 let value=1;while(value<2*capacity)value*=2;return value;
}
export function inkDiffusionLayout2D(capacity:number){
 const buckets=diffusionBuckets(capacity),groups=Math.ceil(capacity/64);
 const sizes={index:4*(buckets+capacity),cA:capacity*4,cB:capacity*4,rate:capacity*4,max:groups*4,
  indirect:64*12,uniform:256,solids:32*32,diagnostics:64,staging:64};
 return {capacity,buckets,groups,sizes,residentBytes:Object.values(sizes).reduce((a,b)=>a+b,0)};
}
export function offInkDiffusionStatus(epoch=0,configurationRevision=0):InkDiffusionStatus {
 return {requestedD:0,effectiveCoefficient:0,moment:INK_DIFFUSION_MOMENT,state:'off',epoch,configurationRevision,
  submittedRevision:0,validatedRevision:0,kCap:0,residentBytes:0,hostBytes:0};
}
export function diffusionCell(value:number):number {
 return Math.trunc(Math.max(-INK_DIFFUSION_CELL_LIMIT,Math.min(INK_DIFFUSION_CELL_LIMIT,Math.floor(value/26))));
}
export function diffusionHash(x:number,y:number,buckets:number):number {
 return ((Math.imul(x,0x8da6b343)^Math.imul(y,0xd8163841))>>>0)&(buckets-1);
}
export function validDiffusionSolids(solids:readonly InkDiffusionSolid2D[]):boolean {
 return solids.length<=32&&solids.every(s=>s.kind==='circle'
  ?[s.x,s.y,s.radius].every(v=>Number.isFinite(v)&&Math.abs(v)<=INK_DIFFUSION_SOLID_COORDINATE_LIMIT)&&s.radius>0
  :s.kind==='aabb'&&[s.minX,s.minY,s.maxX,s.maxY].every(v=>Number.isFinite(v)&&Math.abs(v)<=INK_DIFFUSION_SOLID_COORDINATE_LIMIT)&&s.minX<=s.maxX&&s.minY<=s.maxY);
}
export function packDiffusionSolids(solids:readonly InkDiffusionSolid2D[],data=new Float32Array(256)):Float32Array<ArrayBuffer> {
 if(!validDiffusionSolids(solids))throw new InkDiffusionError('unsupported','Unsupported solid set');
 data.fill(0);
 solids.forEach((s,i)=>data.set(s.kind==='circle'?[1,s.x,s.y,s.radius,0,0,0,0]:[2,s.minX,s.minY,s.maxX,s.maxY,0,0,0],i*8));
 if(data.some(v=>!Number.isFinite(v)))throw new InkDiffusionError('invalid','Solid is not representable as f32');
 return data as Float32Array<ArrayBuffer>;
}
/** Opaque endpoints/tangencies, with the same world epsilon as M2. */
export function diffusionSegmentBlocked(ax:number,ay:number,bx:number,by:number,data:ArrayLike<number>,count:number):boolean {
 const dx=bx-ax,dy=by-ay;
 for(let i=0;i<count;i++){
  const o=i*8;
  if(data[o]===1){
   const qx=ax-data[o+1],qy=ay-data[o+2],r=data[o+3]+1e-4;
   if(Math.max(ax,bx)<data[o+1]-r||Math.min(ax,bx)>data[o+1]+r
    ||Math.max(ay,by)<data[o+2]-r||Math.min(ay,by)>data[o+2]+r)continue;
   const length=dx*dx+dy*dy;
   const t=length===0?0:Math.max(0,Math.min(1,-(qx*dx+qy*dy)/length));
   const x=qx+t*dx,y=qy+t*dy;if(x*x+y*y<=r*r)return true;
  }else if(data[o]===2){
   const xmin=data[o+1]-1e-4,ymin=data[o+2]-1e-4,xmax=data[o+3]+1e-4,ymax=data[o+4]+1e-4;
   if(Math.max(ax,bx)<xmin||Math.min(ax,bx)>xmax||Math.max(ay,by)<ymin||Math.min(ay,by)>ymax)continue;
   let lo=0,hi=1,hit=true;
   for(const [a,b,d,min,max] of [[ax,bx,dx,xmin,xmax],[ay,by,dy,ymin,ymax]]){
    if(a>=min&&a<=max&&b>=min&&b<=max)continue;
    if(d>0){if(a<min)lo=Math.max(lo,(min-a)/d);if(b>max)hi=Math.min(hi,(max-a)/d);}
    else if(d<0){if(a>max)lo=Math.max(lo,(max-a)/d);if(b<min)hi=Math.min(hi,(min-a)/d);}
    else hit=false;
   }
   if(hit&&lo<=hi)return true;
  }
 }
 return false;
}
export function diffusionTankSolids(tank:{L:number;R:number;top:number;floor:number},holeCenter:number,holeHalf:number):InkDiffusionSolid2D[]{
 const {L,R,top,floor}=tank,w=9;
 const out:InkDiffusionSolid2D[]=[{kind:'aabb',minX:L-w,minY:top,maxX:L,maxY:floor},
  {kind:'aabb',minX:R,minY:top,maxX:R+w,maxY:floor}];
 if(!Number.isFinite(holeCenter)||!Number.isFinite(holeHalf))return [...out,{kind:'aabb',minX:NaN,minY:floor,maxX:NaN,maxY:floor+w}];
 if(holeHalf>0){
  const leftMax=Math.min(R+w,holeCenter-holeHalf),rightMin=Math.max(L-w,holeCenter+holeHalf);
  if(leftMax>L-w)out.push({kind:'aabb',minX:L-w,minY:floor,maxX:leftMax,maxY:floor+w});
  if(rightMin<R+w)out.push({kind:'aabb',minX:rightMin,minY:floor,maxX:R+w,maxY:floor+w});
 }else out.push({kind:'aabb',minX:L-w,minY:floor,maxX:R+w,maxY:floor+w});
 return out;
}
export class InkDiffusionCpu2D {
 readonly buckets:number;readonly hostBytes:number;
 private readonly index:Int32Array<ArrayBuffer>;private readonly cA:Float32Array<ArrayBuffer>;
 private readonly cB:Float32Array<ArrayBuffer>;private readonly rates:Float64Array<ArrayBuffer>;
 private readonly solidData=new Float32Array(256);private solidCount=0;
 private status:InkDiffusionStatus;
 constructor(readonly capacity:number,readonly D:number,epoch=0,configurationRevision=0){
  const beta=diffusionCoefficient(D);if(D===0)throw new InkDiffusionError('invalid','D=0 needs no diffusion owner');
  this.buckets=diffusionBuckets(capacity);this.index=new Int32Array(this.buckets+capacity);
  this.cA=new Float32Array(capacity);this.cB=new Float32Array(capacity);this.rates=new Float64Array(capacity);
  this.hostBytes=this.index.byteLength+this.cA.byteLength+this.cB.byteLength+this.rates.byteLength+this.solidData.byteLength;
  this.status={...offInkDiffusionStatus(epoch,configurationRevision),requestedD:D,effectiveCoefficient:beta,state:'ready',hostBytes:this.hostBytes};
 }
 get state():Readonly<InkDiffusionStatus>{return {...this.status};}
 markFault(reason:'source-invalid'|'invariant'):void{this.status={...this.status,state:'faulted',reason};}
 reset(epoch:number):void{this.status={...this.status,epoch,state:'ready',reason:undefined,submittedRevision:0,validatedRevision:0,kCap:0,kActual:undefined,maxRate:undefined};}
 validateSource(source:InkDiffusionCpuSource):boolean {
  if(!Number.isSafeInteger(source.count)||source.count<0||source.count>this.capacity)return false;
  const ids=new Set<number>();
  for(let i=0;i<source.count;i++){
   const id=source.idAt(i),c=source.concentrationAt(i);
   if(!Number.isFinite(source.px[i])||!Number.isFinite(source.py[i])||!Number.isSafeInteger(id)||id<=0||id>0xffffffff
    ||ids.has(id)||!Number.isFinite(c)||c<0||c>1)return false;
   ids.add(id);
  }
  return true;
 }
 private eachNeighbor(source:InkDiffusionCpuSource,i:number,visit:(j:number,a:number)=>void):void {
  const x=source.px[i],y=source.py[i],cx=diffusionCell(x),cy=diffusionCell(y),keys:number[]=[];
  for(let oy=-1;oy<=1;oy++)for(let ox=-1;ox<=1;ox++){
   const bucket=diffusionHash(cx+ox,cy+oy,this.buckets);if(keys.includes(bucket))continue;keys.push(bucket);
   let j=this.index[bucket],visits=0;
   while(j!==-1){
    if(j<0||j>=source.count||++visits>this.capacity){this.markFault('invariant');throw new InkDiffusionError('invariant','Corrupt private linked index');}
    if(j!==i){
     const jx=source.px[j],jy=source.py[j];
     const separated=(x<0)!==(jx<0)&&Math.max(Math.abs(x),Math.abs(jx))>=26
      ||(y<0)!==(jy<0)&&Math.max(Math.abs(y),Math.abs(jy))>=26;
     const dx=separated?Infinity:x-jx,dy=separated?Infinity:y-jy;
     if(Math.abs(dx)<26&&Math.abs(dy)<26){const r2=(dx*dx+dy*dy)/676;
      if(r2<1){const reverse=source.idAt(i)>source.idAt(j);
       const ax=reverse?source.px[j]:x,ay=reverse?source.py[j]:y,bx=reverse?x:source.px[j],by=reverse?y:source.py[j];
       if(!diffusionSegmentBlocked(ax,ay,bx,by,this.solidData,this.solidCount))visit(j,this.status.effectiveCoefficient*(1-r2)**3);
      }
     }
    }
    j=this.index[this.buckets+j];
   }
  }
 }
 execute(source:InkDiffusionCpuSource,dt:number,solids:readonly InkDiffusionSolid2D[],revision:number):Readonly<InkDiffusionStatus>{
  if(this.status.state==='faulted')throw new InkDiffusionError(this.status.reason??'invariant','Terminal diffusion fault');
  const admission=preflightInkDiffusion(this.D,dt,this.capacity,this.status.configurationRevision);
  if(!admission.ok)throw new InkDiffusionError(admission.reason==='budget'?'budget':'invalid','Diffusion step not admitted');
  if(dt===0)return this.state;
  if(!this.validateSource(source)){this.status={...this.status,state:'faulted',reason:'source-invalid'};throw new InkDiffusionError('source-invalid','Invalid diffusion source');}
  packDiffusionSolids(solids,this.solidData);this.solidCount=solids.length;this.index.fill(-1);
  for(let i=0;i<source.count;i++){
   const bucket=diffusionHash(diffusionCell(source.px[i]),diffusionCell(source.py[i]),this.buckets);
   this.index[this.buckets+i]=this.index[bucket];this.index[bucket]=i;this.cA[i]=source.concentrationAt(i);
  }
  let maxRate=0;
  for(let i=0;i<source.count;i++){let rate=0;this.eachNeighbor(source,i,(_j,a)=>{rate+=a;});this.rates[i]=rate;maxRate=Math.max(maxRate,rate);}
  const kActual=Math.max(1,Math.ceil(admission.dt*maxRate/.9));
  if(!Number.isFinite(maxRate)||kActual>admission.kCap){this.status={...this.status,state:'faulted',reason:'invariant'};throw new InkDiffusionError('invariant','Actual K exceeds admitted majorant');}
  const delta=admission.dt/kActual;
  for(let k=0;k<kActual;k++){
   const before=k%2===0?this.cA:this.cB,after=k%2===0?this.cB:this.cA;
   for(let i=0;i<source.count;i++){
    let sum=0;this.eachNeighbor(source,i,(j,a)=>{sum+=a*(before[j]-before[i]);});
    const value=Math.fround(before[i]+delta*sum);
    if(!Number.isFinite(value)||value<0||value>1){this.status={...this.status,state:'faulted',reason:'invariant'};throw new InkDiffusionError('invariant','Candidate concentration outside canonical bounds');}
    after[i]=value;
   }
  }
  const result=kActual%2===0?this.cA:this.cB;
  for(let i=0;i<source.count;i++)source.publishConcentration(i,result[i]);
  this.status={...this.status,state:'validated',reason:undefined,effectiveDt:admission.dt,kCap:admission.kCap,kActual,maxRate,
   submittedRevision:revision,validatedRevision:revision};return this.state;
 }
 noteRevision(revision:number):void{if(this.status.state!=='faulted')this.status={...this.status,submittedRevision:revision,validatedRevision:revision};}
}

/** GPU bytes; CPU host arrays are separately reported by their owner. */
export function checkInkDiffusionBudget(base:number,previous:number,candidate:number,capacity:number,context:InkDiffusionBudgetContext={}):void {
 const external=context.externalResidentBytes??0,transition=context.externalTransitionBytes??external;
 const snapshot=capacity*32+32832;
 if([base,previous,candidate,external,transition].some(v=>!Number.isSafeInteger(v)||v<0)||transition<external
  ||base+candidate>2*1024*1024||base+previous+candidate+snapshot>4*1024*1024
  ||base+candidate+external>16*1024*1024||base+previous+candidate+snapshot+transition>32*1024*1024)
  throw new InkDiffusionError('budget','Combined M1/M2/M3 resources exceed admission');
}
