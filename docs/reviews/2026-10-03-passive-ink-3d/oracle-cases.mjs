// Pure CPU mirror fixtures. These are not substitutes for full true Sim3D campaigns.
export function mirrorCarriers(count=128){return Array.from({length:count},(_,i)=>({id:i+1,c:Math.fround(((i*37)%1024)/1024),alive:true,
  pv:[Math.fround(((i*11)%16)*13+.125),Math.fround((Math.floor(i/16)%8)*12+.25),Math.fround((i%7)*14+.375),1],
  vel:[Math.fround((i+1)/128),Math.fround(-(i+1)/256),Math.fround((i%17)/32),0]}));}
export function frozenMirrorCases(){const source=mirrorCarriers(),permutation=Array.from({length:128},(_,i)=>(i*37+13)%128),gathered=permutation.map(slot=>({...source[slot],pv:[...source[slot].pv],vel:[...source[slot].vel]}));
  const lateGather=gathered.map((r,i)=>({...r,id:source[i].id,c:source[i].c}));
  const omittedVelocity=gathered.map((r,i)=>({...r,vel:[...source[i].vel]}));
  const surviving=gathered.filter(r=>r.id%11!==0),births=Array.from({length:8},(_,i)=>({id:129+i,c:i%2,alive:true,pv:[800+i,50+i,60+i,1],vel:[0,0,0,0]}));
  return[
    {name:'multi-cell-nonidentity-128',kind:'gather',before:source,after:gathered,expectedOk:true},
    {name:'red-gather-after-B-identity-material',kind:'gather',before:source,after:lateGather,expectedOk:false,quantityUnchanged:true},
    {name:'red-velocity-not-gathered',kind:'gather',before:source,after:omittedVelocity,expectedOk:false},
    {name:'death-birth-clear-colored',kind:'advection',before:gathered,after:[...surviving,...births],expectedOk:true},
    {name:'growth-preserved-carriers',kind:'growth',before:gathered,after:gathered.map(r=>({...r,pv:[...r.pv],vel:[...r.vel]})),expectedOk:true},
    {name:'red-growth-tail-live-lost',kind:'growth',before:gathered,after:gathered.slice(0,96),expectedOk:false},
    {name:'injection-linear-dose-and-clipping',kind:'injection',before:source,command:{center:[52.125,24.25,42.375],radius:80,dose01:.9}},
    {name:'empty-snapshot',kind:'advection',before:[],after:[],expectedOk:true},
  ];}
// Analytic individual carriers: centre, half-radius, saturation and z-outside.
// Values derive by hand: w(0)=1, w(R/2)=(3/4)^3=27/64, w(|z|>R)=0.
export function analyticDoseCases(){return[
  {name:'centre',record:{id:1,c:0,alive:true,pv:[0,0,0,1],vel:[0,0,0,0]},expectedAfter:.5,expectedAccepted:.5},
  {name:'half-radius',record:{id:2,c:0,alive:true,pv:[1,0,0,1],vel:[0,0,0,0]},expectedAfter:27/128,expectedAccepted:27/128},
  {name:'clipped',record:{id:3,c:.9,alive:true,pv:[0,0,0,1],vel:[0,0,0,0]},expectedAfter:1,expectedAccepted:1-.9},
  {name:'z-outside',record:{id:4,c:.25,alive:true,pv:[0,0,3,1],vel:[0,0,0,0]},expectedAfter:.25,expectedAccepted:0},
].map(c=>({...c,command:{center:[0,0,0],radius:2,dose01:.5}}));}
