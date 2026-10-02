import { describe, expect, it } from 'vitest';
import { InkDiffusionCpu2D, INK_DIFFUSION_MOMENT, diffusionCoefficient, diffusionCell,
 inkDiffusionLayout2D, packDiffusionSolids, diffusionTankSolids, validDiffusionSolids, preflightInkDiffusion, diffusionSegmentBlocked,
 type InkDiffusionCpuSource } from '../src/inkDiffusion2d';

function carriers(points:readonly (readonly [number,number])[],initial:readonly number[],ids?:readonly number[]){
 const c=Float32Array.from(initial),published:number[]=[];
 const source:InkDiffusionCpuSource={count:points.length,px:points.map(p=>p[0]),py:points.map(p=>p[1]),
  idAt:i=>ids?.[i]??i+1,concentrationAt:i=>c[i],publishConcentration:(i,value)=>{published.push(i);c[i]=value;}};
 return {c,source,published};
}

describe('unvalidated M3 core draft',()=>{
 it('calibrates the centered rest lattice independently of the physical density stencil',()=>{
  let moment=0;
  for(let m=-2;m<=2;m++)for(let n=-2;n<=2;n++){
   const r2=121*(m*m+n*n);if(r2<676)moment+=r2*(1-r2/676)**3/4;
  }
  expect(INK_DIFFUSION_MOMENT).toBeCloseTo(moment,12);
  expect(diffusionCoefficient(25)).toBe(Math.fround(25/moment));
 });
 it('counts all buffers including indirect dispatches and reserved diagnostic staging',()=>{
  expect(inkDiffusionLayout2D(12000).residentBytes).toBe(326000);
  expect(inkDiffusionLayout2D(12000).buckets).toBe(32768);
  expect(()=>new InkDiffusionCpu2D(12000,0)).toThrow();
 });
 it('admits dt0 without reading or publishing carriers and refuses invalid coefficients',()=>{
  const fixture=carriers([[NaN,0]],[NaN]);
  const owner=new InkDiffusionCpu2D(2,.1);
  expect(owner.execute(fixture.source,0,[],7).state).toBe('ready');
  expect(fixture.published).toEqual([]);
  expect(preflightInkDiffusion(.1,0,12000)).toMatchObject({ok:true,kCap:0});
  for(const D of [-1,NaN,Infinity,Number.MIN_VALUE])expect(preflightInkDiffusion(D,1,12000).ok).toBe(false);
 });
 it('refuses finite profiles whose rate sum or subcycle dt cannot remain normal f32',()=>{
  const dt=1.2e-38;
  expect(preflightInkDiffusion(INK_DIFFUSION_MOMENT*1e35,dt,12000)).toEqual({ok:false,reason:'invalid',detail:'parameter'});
  expect(preflightInkDiffusion(INK_DIFFUSION_MOMENT*1e34,dt,12000)).toEqual({ok:false,reason:'invalid',detail:'parameter'});
 });
 it('refuses a majorant above64 before publishing any concentration',()=>{
  const fixture=carriers([[0,0],[11,0]],[1,0]);
  const owner=new InkDiffusionCpu2D(12000,1);
  expect(preflightInkDiffusion(1,1,12000)).toMatchObject({ok:false,reason:'budget',detail:'cycles'});
  expect(()=>owner.execute(fixture.source,1,[],1)).toThrow();
  expect(fixture.published).toEqual([]);expect([...fixture.c]).toEqual([1,0]);
 });
 it('matches the closed two-particle Euler exchange and conserves its sum',()=>{
  const fixture=carriers([[0,0],[11,0]],[1,0]);
  const owner=new InkDiffusionCpu2D(2,.1);
  const state=owner.execute(fixture.source,1,[],2);
  const transfer=diffusionCoefficient(.1)*(1-121/676)**3;
  expect(state.kActual).toBe(1);
  expect(fixture.c[0]).toBe(Math.fround(1-transfer));
  expect(fixture.c[1]).toBe(Math.fround(transfer));
  expect(fixture.c[0]+fixture.c[1]).toBeCloseTo(1,7);
 });
 it('visits every carrier in a dense128 graph without40/64 truncation',()=>{
  const fixture=carriers(Array.from({length:128},()=>[0,0] as const),Array.from({length:128},(_,i)=>i<64?0:1));
  const owner=new InkDiffusionCpu2D(128,.1);
  owner.execute(fixture.source,1,[],3);
  const transfer=64*diffusionCoefficient(.1);
  for(let i=0;i<128;i++)expect(fixture.c[i]).toBe(Math.fround(i<64?transfer:1-transfer));
  expect([...fixture.c].reduce((a,b)=>a+b,0)).toBeCloseTo(64,5);
 });
 it('blocks a thin opaque divider and keeps canonical-ID reversal reciprocal',()=>{
  const wall={kind:'aabb' as const,minX:5.4,minY:-1,maxX:5.95,maxY:1};
  for(const ids of [[1,2],[2,1]]){
   const fixture=carriers([[0,0],[11,0]],[1,0],ids);
   new InkDiffusionCpu2D(2,.1).execute(fixture.source,1,[wall],4);
   expect([...fixture.c]).toEqual([1,0]);
  }
 });
 it('keeps distant finite carrier coordinates while bounding analytic primitives against overflow',()=>{
  expect(diffusionCell(1e30)).toBe(1048575);expect(diffusionCell(-1e30)).toBe(-1048575);
  const solids=packDiffusionSolids([{kind:'circle',x:0,y:0,radius:1}]);
  expect(diffusionSegmentBlocked(1e30,1e30,1e30,1e30,solids,1)).toBe(false);
  expect(()=>packDiffusionSolids([{kind:'circle',x:1e30,y:0,radius:1}])).toThrow();
  const fixture=carriers([[1e30,1e30],[1e30,1e30]],[1,0]);
  new InkDiffusionCpu2D(2,.1).execute(fixture.source,1,[],5);
  expect(fixture.c[1]).toBeGreaterThan(0);
 });
 it('intersects floor segments with the tank extent without moving an outside or fully open hole',()=>{
  const tank={L:100,R:290,top:20,floor:200};
  const crossing=diffusionTankSolids(tank,119,28);
  expect(validDiffusionSolids(crossing)).toBe(true);expect(crossing).toHaveLength(3);
  expect(crossing[2]).toEqual({kind:'aabb',minX:147,minY:200,maxX:299,maxY:209});
  const outside=diffusionTankSolids(tank,0,20);expect(outside[2]).toEqual({kind:'aabb',minX:91,minY:200,maxX:299,maxY:209});
  expect(diffusionTankSolids(tank,195,200)).toHaveLength(2);
 });
 it('latches invalid sources and publishes no partial candidate',()=>{
  const fixture=carriers([[0,0],[11,0]],[1,0],[1,1]);
  const owner=new InkDiffusionCpu2D(2,.1);
  expect(()=>owner.execute(fixture.source,1,[],6)).toThrow();
  expect(owner.state).toMatchObject({state:'faulted',reason:'source-invalid'});
  expect(fixture.published).toEqual([]);
  expect(()=>owner.execute(carriers([[0,0]],[.5]).source,1,[],7)).toThrow();
 });
});
