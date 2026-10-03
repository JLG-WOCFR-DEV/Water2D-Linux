import { MaterialError } from './fluidMaterial';
import { MATERIAL_3D_PEAK_LIMIT, MATERIAL_3D_RESIDENT_LIMIT } from './fluidMaterialGpu3d';
import type { InkVec3D } from './inkRenderSource3d';

export const INK_FIELD_WORLD_COORDINATE_LIMIT_3D = 2 ** 20;
export const INK_FIELD_SPACING_3D = 8;
export const INK_FIELD_SUPPORT_3D = 28;
export const INK_FIELD_REST_SPACING_3D = 16;
export const INK_FIELD_SUPPORT_THRESHOLD_3D = 1e-4;
export const INK_FIELD_LIQUID_THRESHOLD_3D = 0.5;
export const INK_COMMON_RESIDENT_LIMIT_3D = 32 * 1024 * 1024;
export const INK_COMMON_SIMULTANEOUS_LIMIT_3D = 64 * 1024 * 1024;
export type InkSolid3D = Readonly<{kind:'sphere';center:InkVec3D;radius:number}>
  | Readonly<{kind:'aabb';min:InkVec3D;max:InkVec3D}>;
export interface InkDomain3D {readonly min:InkVec3D;readonly max:InkVec3D;}
export interface InkFieldBudget3D {
  /** Existing M4 owners including any retired owner still alive. */
  readonly materialResidentBytes:number;
  readonly materialSimultaneousBytes:number;
  /** All other M5 owners/resources, including the old field and retirees. */
  readonly otherResidentBytes:number;
  /** Also includes live staging and candidate resources of other transactions. */
  readonly otherSimultaneousBytes:number;
}
export interface InkResource3D {readonly name:string;readonly bytes:number;readonly kind:'texture'|'storage'|'uniform'|'staging';}
export interface InkFieldPlan3D {
  readonly capacity:number;readonly domain:InkDomain3D;
  readonly nx:number;readonly ny:number;readonly nz:number;readonly nodes:number;
  readonly cx:number;readonly cy:number;readonly cz:number;readonly cells:number;
  readonly solidCount:number;readonly solids:readonly InkSolid3D[];readonly uniformBytes:number;
  readonly headsOffset:number;readonly linksOffset:number;readonly solidsOffset:number;
  readonly packageBytes:number;readonly residentBytes:number;readonly resources:readonly InkResource3D[];
}
function coordinate(p:InkVec3D):boolean{return Array.isArray(p)&&p.length===3&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<=INK_FIELD_WORLD_COORDINATE_LIMIT_3D);}
function bytes(v:number):void{if(!Number.isSafeInteger(v)||v<0)throw new MaterialError('invalid');}
export function inkKernelNormalizer3D():number{
  let z=0;const n=Math.ceil(INK_FIELD_SUPPORT_3D/INK_FIELD_REST_SPACING_3D);
  for(let k=-n;k<=n;k++)for(let j=-n;j<=n;j++)for(let i=-n;i<=n;i++){
    const q=Math.max(0,1-(i*i+j*j+k*k)*INK_FIELD_REST_SPACING_3D**2/INK_FIELD_SUPPORT_3D**2);
    z+=q*q*q;
  }
  return z;
}
export const INK_KERNEL_NORMALIZER_F64_3D=inkKernelNormalizer3D();
export const INK_KERNEL_INVERSE_NORMALIZER_F32_3D=Math.fround(1/INK_KERNEL_NORMALIZER_F64_3D);
/** A declared finite world including the real outlet, not the tank alone. */
export function inkDomainForSource3D(box:InkDomain3D,emitter:InkVec3D,extra:readonly InkDomain3D[]=[]):InkDomain3D{
  if(!coordinate(emitter)||![box,...extra].every(b=>coordinate(b.min)&&coordinate(b.max)&&b.min.every((v,i)=>v<b.max[i])))throw new MaterialError('invalid');
  const min=[0,0,0],max=[0,0,0];
  for(let a=0;a<3;a++){
    min[a]=Math.floor((Math.min(emitter[a],...([box,...extra].map(b=>b.min[a])))-28)/8)*8;
    max[a]=Math.ceil((Math.max(emitter[a],...([box,...extra].map(b=>b.max[a])))+28)/8)*8;
  }
  return {min:min as [number,number,number],max:max as [number,number,number]};
}
export function validateInkSolids3D(solids:readonly InkSolid3D[]):void{
  if(solids.length>256)throw new MaterialError('budget');
  for(const s of solids){
    if(s.kind==='sphere'){
      if(!coordinate(s.center)||!Number.isFinite(s.radius)||Math.fround(s.radius)<2**-126||s.radius>INK_FIELD_WORLD_COORDINATE_LIMIT_3D)throw new MaterialError('invalid');
    }else if(s.kind!=='aabb'||!coordinate(s.min)||!coordinate(s.max)||s.min.some((v,i)=>Math.fround(v)>=Math.fround(s.max[i])))throw new MaterialError('invalid');
  }
}
/** Field-only phase: no image/color/proxy resource is allocated or claimed here. */
export function inkFieldResourcePlan3D(capacity:number,domain:InkDomain3D,solids:readonly InkSolid3D[]=[],alignment=256):InkFieldPlan3D{
  if(!Number.isSafeInteger(capacity)||capacity<1||capacity>100000||!Number.isSafeInteger(alignment)||alignment<1
    ||!coordinate(domain.min)||!coordinate(domain.max)||domain.min.some((v,i)=>v>=domain.max[i]||v%8!==0||domain.max[i]%8!==0))throw new MaterialError('invalid');
  validateInkSolids3D(solids);
  const n=domain.min.map((v,i)=>(domain.max[i]-v)/8+1),c=domain.min.map((v,i)=>Math.floor((domain.max[i]-v)/28)+1);
  const [nx,ny,nz]=n,[cx,cy,cz]=c,nodes=nx*ny*nz,cells=cx*cy*cz;
  bytes(nodes);bytes(cells);if(nodes>0xffffffff||cells>0xffffffff)throw new MaterialError('budget');
  const headsOffset=64,linksOffset=headsOffset+cells,solidsOffset=linksOffset+capacity;
  const packageBytes=solidsOffset*4+solids.length*32,uniformBytes=Math.ceil(128/alignment)*alignment;
  const resources:InkResource3D[]=[{name:'AB',bytes:8*nodes,kind:'texture'},
    {name:'index-census-solids-diagnostic',bytes:packageBytes,kind:'storage'},
    {name:'params',bytes:uniformBytes,kind:'uniform'},
    {name:'diagnostic-stage',bytes:64,kind:'staging'}];
  const residentBytes=resources.reduce((sum,r)=>sum+r.bytes,0);bytes(residentBytes);
  const canonicalSolids:readonly InkSolid3D[]=Object.freeze(solids.map(s=>s.kind==='sphere'
    ?Object.freeze({kind:s.kind,center:Object.freeze(s.center.map(Math.fround)) as InkVec3D,radius:Math.fround(s.radius)})
    :Object.freeze({kind:s.kind,min:Object.freeze(s.min.map(Math.fround)) as InkVec3D,max:Object.freeze(s.max.map(Math.fround)) as InkVec3D})));
  return Object.freeze({capacity,domain:Object.freeze({min:Object.freeze([...domain.min]) as InkVec3D,max:Object.freeze([...domain.max]) as InkVec3D}),nx,ny,nz,nodes,cx,cy,cz,cells,
    solidCount:solids.length,solids:canonicalSolids,uniformBytes,headsOffset,linksOffset,solidsOffset,packageBytes,residentBytes,resources:Object.freeze(resources.map(r=>Object.freeze(r)))});

}
export function checkInkFieldBudget3D(plan:InkFieldPlan3D,budget:InkFieldBudget3D):void{
  for(const v of [budget.materialResidentBytes,budget.materialSimultaneousBytes,budget.otherResidentBytes,budget.otherSimultaneousBytes])bytes(v);
  if(budget.materialResidentBytes>MATERIAL_3D_RESIDENT_LIMIT||budget.materialSimultaneousBytes>MATERIAL_3D_PEAK_LIMIT
    ||budget.materialSimultaneousBytes<budget.materialResidentBytes||budget.otherSimultaneousBytes<budget.otherResidentBytes
    ||budget.materialResidentBytes+budget.otherResidentBytes+plan.residentBytes>INK_COMMON_RESIDENT_LIMIT_3D
    ||budget.materialSimultaneousBytes+budget.otherSimultaneousBytes+plan.residentBytes>INK_COMMON_SIMULTANEOUS_LIMIT_3D)throw new MaterialError('budget');
}
