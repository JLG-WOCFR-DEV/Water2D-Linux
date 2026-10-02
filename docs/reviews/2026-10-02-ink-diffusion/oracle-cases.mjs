import { NOMINAL, LIMITS, calibration, coefficient, admission, pairedGraph, evolve,
  pairExpected, chainExpected, cliqueExpected, maxError, measures, byId, errorById,
  directedFault, inPlaceFault } from './oracle.mjs';

export const TOLERANCES = LIMITS;
export const PROFILE = Object.freeze({ schema:1, speciesId:1, reference:'artistic-dilute',
  absorptionPerUnitAtReference:[.04,.02,.01], diffusionPerSecond:20 });
export const DT = 1/120, CAPACITY = 12000;
const p = (id,x,y,c,alive=true) => ({ id,x:Math.fround(x),y:Math.fround(y),c:Math.fround(c),alive });
export function permute(raw) {
  const output = raw.map(v => ({...v}));
  let random = 0xaab7831d;
  for (let i = output.length-1; i > 0; i--) { random = (Math.imul(random,1664525)+1013904223)>>>0; const j = random%(i+1); [output[i],output[j]]=[output[j],output[i]]; }
  return output;
}
export function dense(count = 128) {
  return Array.from({length:count},(_,i) => p(100+i,4*((i%16)-7.5)/8,4*(Math.floor(i/16)-3.5)/8,
    i%5 === 0 ? 1 : (i%7)/10));
}
export function clique(count) {
  return Array.from({length:count},(_,i) => p(1+i,200,200,i%3 === 0 ? 1 : i%3 === 1 ? 0 : .25));
}
export function restPatch({ spacing=11,support=26,side=43,steps=8 }={}) {
  if (side%2 !== 1 || (side-1)*spacing/2 <= support*steps) throw Error('Rest patch lacks strict support-distance guard');
  const half = (side-1)/2, raw = [];
  for (let y=-half; y<=half; y++) for (let x=-half; x<=half; x++) raw.push(p(raw.length+1,x*spacing,y*spacing,x===0&&y===0?1:0));
  return { name:`rest-s${spacing}-h${support}`, raw, spacing,support,dt:DT,D:20,steps,
    boundaryDistance:half*spacing, maximumInfluence:support*steps, expectedRadialIncrease:4*20*DT*steps };
}
export function fixedCases() {
  const dense128 = dense(), wall = {kind:'aabb',minX:-.01,maxX:.01,minY:-20,maxY:20};
  return [
    {name:'pair-one',raw:[p(1,0,0,.9),p(2,15,0,.1)],analytic:'pair',steps:1},
    {name:'pair-600',raw:[p(1,0,0,.9),p(2,15,0,.1)],analytic:'pair',steps:600},
    {name:'chain-one',raw:[p(1,0,0,1),p(2,15,0,0),p(3,30,0,0)],analytic:'chain',steps:1},
    {name:'chain-600',raw:[p(1,0,0,1),p(2,15,0,0),p(3,30,0,0)],analytic:'chain',steps:600},
    ...[0,.375,1].map(c=>({name:`uniform-${c}`,raw:dense128.map(v=>({...v,c})),steps:8,uniform:c})),
    {name:'empty',raw:[],steps:1},
    {name:'isolated',raw:[p(1,0,0,1),p(2,26,0,0),p(3,100,100,.3)],steps:8,unchanged:true},
    {name:'dense128',raw:dense128,steps:8,permutation:true,red:true},
    {name:'dense128-permuted',raw:permute(dense128),steps:8},
    {name:'dead-slot-ignored',raw:[...dense128,p(0,NaN,Infinity,NaN,false)],steps:1},
    {name:'thin-wall',raw:[p(8,-5,0,1),p(2,5,0,0)],solids:[wall],steps:8,unchanged:true,redSolid:true},
    {name:'thin-wall-passage',raw:[p(8,-5,21,1),p(2,5,21,0)],solids:[wall],steps:8,mustDiffuse:true},
    {name:'aabb-corner-tangent',raw:[p(8,-5,5,1),p(2,5,-5,0)],solids:[{kind:'aabb',minX:0,minY:0,maxX:1,maxY:1}],steps:1,unchanged:true},
    {name:'disk-tangent',raw:[p(8,-5,1,1),p(2,5,1,0)],solids:[{kind:'disk',x:0,y:0,radius:1}],steps:1,unchanged:true},
    {name:'disk-epsilon-inside',raw:[p(8,-5,1.00005,1),p(2,5,1.00005,0)],solids:[{kind:'disk',x:0,y:0,radius:1}],steps:1,unchanged:true},
    {name:'disk-epsilon-outside',raw:[p(8,-5,1.0003,1),p(2,5,1.0003,0)],solids:[{kind:'disk',x:0,y:0,radius:1}],steps:1,mustDiffuse:true},
    {name:'disk-tangent-permuted',raw:[p(2,5,1,0),p(8,-5,1,1)],solids:[{kind:'disk',x:0,y:0,radius:1}],steps:1,unchanged:true},
    {name:'far-finite-saturated-cells',raw:[p(1,1e12,1e12,.8),p(2,1e12,1e12,.1),p(3,-1e12,-1e12,.3),p(4,-1e12,-1e12,.6)],steps:1},
    {name:'D0-exact',raw:dense128,D:0,steps:600,unchanged:true},
    {name:'dt0-noop',raw:dense128,dt:0,steps:600,unchanged:true},
    {name:'oscillating-pair',raw:[p(1,0,0,1),p(2,0,0,0)],beta:1,dt:.89,steps:1,analytic:'pair',capacity:2,D:NOMINAL.rationalNominal},
  ].map(v=>({D:20,dt:DT,steps:1,solids:[],...v}));
}
export function admissionCases() {
  const betaScale = Math.max(DT,Math.fround(DT))*(CAPACITY-1)/.89/NOMINAL.rationalNominal;
  // Deliberately separated from representational ceil boundaries; exact64/65 cases below publish inputs.
  const threshold = 64/betaScale;
  return [
    ...[1/60,1/120,1/240].map(dt=>({name:`D20-dt${dt}`,D:20,dt,expected:true})),
    {name:'cycles64',D:threshold*(1-1e-6),dt:DT,expected:true,kCap:64},
    {name:'cycles65',D:threshold*(1+1e-6),dt:DT,expected:false,kCap:65},
    {name:'dt0',D:20,dt:0,expected:true,kCap:0},
    {name:'D0',D:0,dt:DT,expected:true,kCap:0},
    {name:'negative-dt',D:20,dt:-DT,expected:false,reason:'invalid'},
    {name:'NaN-dt',D:20,dt:NaN,expected:false,reason:'invalid'},
    {name:'infinite-dt',D:20,dt:Infinity,expected:false,reason:'invalid'},
    {name:'negative-D',D:-1,dt:DT,expected:false,reason:'invalid'},
    {name:'NaN-D',D:NaN,dt:DT,expected:false,reason:'invalid'},
    {name:'infinite-D',D:Infinity,dt:DT,expected:false,reason:'invalid'},
    {name:'underflow-D',D:1e-50,dt:DT,expected:false,reason:'invalid'},
    {name:'subnormal-beta',D:NOMINAL.rationalNominal*2**-130,dt:DT,expected:false,reason:'invalid'},
    {name:'overflow-beta',D:Number.MAX_VALUE,dt:DT,expected:false,reason:'invalid'},
  ];
}
export function reference(fixture, { beta, dt }={}) {
  const graph = pairedGraph(fixture.raw,{...fixture,beta:beta??fixture.beta});
  const result = evolve(graph,{dt:dt??fixture.dt,steps:fixture.steps});
  return { graph,result,byId:byId(graph.particles,result.c) };
}
export function oracleReport({ includeRest=true }={}) {
  const cases=[],reds=[]; let ok=true;
  const record=(name,pass,data)=>{cases.push({name,pass,...data});ok&&=pass;};
  const tensor=NOMINAL.tensor;
  record('calibration',Math.abs(NOMINAL.moment-NOMINAL.rationalNominal)<=1e-12 && Math.abs(tensor[0]-1)<=1e-12 && Math.abs(tensor[1])<=1e-12 && Math.abs(tensor[2]-1)<=1e-12,
    {moment:NOMINAL.moment,rational:NOMINAL.rationalNominal,tensor,units:'u²'});
  for (const f of admissionCases()) {
    const r=admission({...f,capacity:CAPACITY});
    record(`admission-${f.name}`,r.ok===f.expected&&(f.kCap===undefined||r.kCap===f.kCap)&&(!f.reason||r.reason===f.reason),
      {D:String(f.D),dt:String(f.dt),expected:f.expected,...r});
  }
  for (const f of fixedCases()) {
    const {graph,result}=reference(f), old=Float64Array.from(graph.particles,v=>v.c);
    let expected;
    if (f.analytic==='pair') expected=pairExpected(old,graph.edges[0]?.[2]??0,result.delta,result.cycleCount);
    if (f.analytic==='chain') expected=chainExpected(graph.edges[0][2],result.delta,result.cycleCount);
    if (f.unchanged || f.uniform!==undefined) expected=old;
    const analyticalError=expected?maxError(result.c,expected).error:0;
    const tolerance=f.steps===1?LIMITS.oneCycle:LIMITS.manySteps;
    let pass=analyticalError<=tolerance && result.after.min>=-2e-6 && result.after.max<=1+2e-6 &&
      result.largestMassError<=1e-5*Math.max(1,result.before.Q) && result.maxVarianceRise<=2e-6*Math.max(1,result.before.variance);
    if (f.mustDiffuse) pass&&=maxError(result.c,old).error>1e-6;
    if (f.permutation) {
      const g=pairedGraph(permute(f.raw),f), r=evolve(g,{dt:f.dt,steps:f.steps});
      pass&&=errorById(g.particles,r.c,byId(graph.particles,result.c)).error<=1e-12;
      pass&&=result.after.variance<result.before.variance-1e-6;
    }
    record(f.name,pass,{particles:graph.particles.length,edgeCount:result.edgeCount,maxDegree:result.maxDegree,
      kActual:result.kActual,maxRate:result.maxRate,analyticalError,before:result.before,after:result.after,
      largestMassError:result.largestMassError,maxVarianceRise:result.maxVarianceRise});
    if (f.red) {
      const good=evolve(graph,{dt:f.dt,steps:1}), delta=good.delta;
      for (const [name,bad] of [
        ['neighbors40',directedFault(graph,old,delta,{limit:40})],
        ['neighbors64',directedFault(graph,old,delta,{limit:64})],
        ['row-normalized',directedFault(graph,old,delta,{normalize:true})],
        ['in-place',inPlaceFault(graph,old,delta)],
      ]) {
        const operatorError=maxError(bad,good.c).error, massError=Math.abs(measures(bad).Q-good.before.Q);
        const detected=operatorError>2e-6 || massError>1e-5*Math.max(1,good.before.Q);
        reds.push({name,detected,operatorError,massError}); ok&&=detected;
      }
    }
    if (f.redSolid) {
      const noMask=pairedGraph(f.raw,{...f,solids:[]}), wrong=evolve(noMask,{dt:f.dt,steps:f.steps});
      const error=maxError(wrong.c,result.c).error,detected=error>2e-6;
      reds.push({name:'solid-omitted',detected,operatorError:error});ok&&=detected;
    }
  }
  if (includeRest) for (const f of [restPatch(),restPatch({spacing:5.5,support:13})]) {
    const {graph,result}=reference(f), measured=result.after.radial-result.before.radial;
    const relative=Math.abs(measured-f.expectedRadialIncrease)/f.expectedRadialIncrease;
    record(f.name,relative<=.01,{particles:graph.particles.length,steps:f.steps,kActual:result.kActual,
      moment:graph.calibration.moment,tensor:graph.calibration.tensor,boundaryDistance:f.boundaryDistance,
      maximumInfluence:f.maximumInfluence,expected:f.expectedRadialIncrease,measured,relative});
  }
  for (const n of [3200,12000]) {
    // Analytic only here. Actual full population is mandatory in the separately launched GPU fixture.
    const raw=clique(n), beta=coefficient(.1).beta32, r=cliqueExpected(raw.map(v=>v.c),beta,DT,2);
    record(`clique-reference-${n}`,r.kActual===1,{particles:n,beta,kActual:r.kActual,maxRate:r.maxRate,
      pairEvaluationsPerGpuRatePass:n*(n-1),after:measures(r.c),execution:'analytic-reference-only'});
  }
  return {ok,units:{length:'u',time:'simulated s',D:'u²/s'},calibration:NOMINAL,
    tolerances:LIMITS,cases,reds,scope:'Independent references only; no product, GPU or application qualification'};
}
