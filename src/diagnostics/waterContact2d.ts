/** W0 diagnostic entry point only; never imported by the application. */
import { Renderer } from '../renderer';
import { SimGPU, S, TUNE } from '../simGpu';
import { kFinalize } from '../wgslComp';
import { interiorDensityReport, occupiedVolumeFromInteriorDensity } from '../fluidDiagnostics';

const W = 640, H = 420, ISO = 1.05;
const radius = Number(new URLSearchParams(location.search).get('radius') ?? 18);
if (![18,27,36].includes(radius)) throw new Error('Rayon diagnostique non pris en charge');
const status = document.querySelector('#status')!;
const report = document.querySelector('#report')!;
const canvas = document.querySelector<HTMLCanvasElement>('#live')!;
const fx = new Float32Array([1, .6, 16, 140, .85, 0, 0, 1, 0, 0, 0, 0, 0, 0, 240, 46, 1, 0, 0, 0, 0, 6, 6, 0, 32, 0, 0, 1, 0, 1, 1, 0, .014, 0, 0, 0]);

async function readBuffer(device: GPUDevice, source: GPUBuffer, size: number): Promise<Float32Array<ArrayBuffer>> {
  const stage = device.createBuffer({size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ});
  const enc = device.createCommandEncoder();
  enc.copyBufferToBuffer(source, 0, stage, 0, size);
  device.queue.submit([enc.finish()]);
  await stage.mapAsync(GPUMapMode.READ);
  const data = new Float32Array(stage.getMappedRange().slice(0));
  stage.unmap(); stage.destroy();
  return data;
}
function half(u: number): number {
  const s = u & 0x8000 ? -1 : 1, e = (u >> 10) & 31, m = u & 1023;
  return e === 0 ? s * 2 ** -14 * m / 1024 : e === 31 ? s * Infinity : s * (1 + m / 1024) * 2 ** (e - 15);
}
async function field(r: Renderer): Promise<Float32Array<ArrayBuffer>> {
  const pitch = Math.ceil(r.bw * 8 / 256) * 256;
  const stage = r.device.createBuffer({size:pitch*r.bh, usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  const enc = r.device.createCommandEncoder();
  enc.copyTextureToBuffer({texture:r.fieldA},{buffer:stage,bytesPerRow:pitch},[r.bw,r.bh]);
  r.device.queue.submit([enc.finish()]); await stage.mapAsync(GPUMapMode.READ);
  const view = new DataView(stage.getMappedRange());
  const result = new Float32Array(W*H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)result[y*W+x]=half(view.getUint16((H-1-y)*pitch+x*8,true));
  stage.unmap();stage.destroy();return result;
}
function image(parent:HTMLElement,title:string,data:Float32Array<ArrayBuffer>,particles=false,bodies?:Float32Array<ArrayBuffer>):void {
  const fig=document.createElement('figure'),label=document.createElement('figcaption'),c=document.createElement('canvas');
  label.textContent=title;c.width=W;c.height=H;
  const ctx=c.getContext('2d')!;ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);
  if(particles){ctx.fillStyle='#08748e';for(let i=0;i<data.length;i+=4){ctx.beginPath();ctx.arc(data[i],data[i+1],2,0,Math.PI*2);ctx.fill();}}
  else{const pixels=ctx.createImageData(W,H);for(let i=0;i<data.length;i++){const wet=data[i]>=ISO;pixels.data.set(wet?[0,145,190,255]:[240,240,240,255],i*4);}ctx.putImageData(pixels,0,0);}
  if(bodies){ctx.strokeStyle='#c64321';ctx.lineWidth=2;for(let i=0;i<bodies.length;i+=8){if(bodies[i+2]<=0)continue;ctx.beginPath();ctx.arc(bodies[i],bodies[i+1],bodies[i+2],0,Math.PI*2);ctx.stroke();}}
  const img=document.createElement('img');img.alt=title;img.src=c.toDataURL('image/png');fig.append(label,img);parent.append(fig);
}
function metrics(data:Float32Array<ArrayBuffer>,pv:Float32Array<ArrayBuffer>,bd:Float32Array<ArrayBuffer>,iso=ISO){
  const levels:number[]=[];
  for(let x=70;x<170;x++){for(let y=0;y<H;y++){if(data[y*W+x]>=iso){levels.push(y);break;}}}
  levels.sort((a,b)=>a-b);const farLevel=levels[Math.floor(levels.length/2)]??H;
  let wetArea=0,crownWet=0,crownParticles=0,maxPenetration=0,crownMaxNearestParticle=0;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    if(data[y*W+x]<iso)continue;wetArea++;
    for(let b=0;b<bd.length;b+=8){const radius=bd[b+2];if(radius<=0)continue;
      // Upper dry crown: above the far surface by two particle spacings, outside the solid.
      if(y<farLevel-2*S&&y<bd[b+1]&&Math.abs(x-bd[b])<radius+S&&Math.hypot(x-bd[b],y-bd[b+1])>radius+2){crownWet++;
        let nearest=Infinity;for(let i=0;i<pv.length;i+=4)nearest=Math.min(nearest,Math.hypot(x-pv[i],y-pv[i+1]));
        crownMaxNearestParticle=Math.max(crownMaxNearestParticle,nearest);break;}
    }
  }
  for(let i=0;i<pv.length;i+=4){let inCrown=false;for(let b=0;b<bd.length;b+=8){const radius=bd[b+2];if(radius<=0)continue;
    const dist=Math.hypot(pv[i]-bd[b],pv[i+1]-bd[b+1]);maxPenetration=Math.max(maxPenetration,radius-dist);
    if(pv[i+1]<farLevel-2*S&&pv[i+1]<bd[b+1]&&Math.abs(pv[i]-bd[b])<radius+S)inCrown=true;
  }if(inCrown)crownParticles++;}
  return{farLevel,wetArea,crownWet,crownParticles,maxPenetration,crownMaxNearestParticle};
}
function density(pv:Float32Array<ArrayBuffer>){
  const h=26,h2=h*h,k=315/(64*Math.PI*h**9);
  const poly=(r2:number)=>r2<h2?k*(h2-r2)**3:0;
  let rest=0,restNeighbors=0;
  for(let y=-h;y<=h;y+=S)for(let x=-h;x<=h;x+=S)if(x*x+y*y<h2){rest+=poly(x*x+y*y);if(x!==0||y!==0)restNeighbors++;}
  const n=pv.length/4,counts=new Uint32Array(n),rhos:number[]=[],cells=new Map<string,number>();
  let ke=0;
  for(let i=0;i<n;i++){
    let rho=0;for(let j=0;j<n;j++){const dx=pv[i*4]-pv[j*4],dy=pv[i*4+1]-pv[j*4+1],r2=dx*dx+dy*dy;rho+=poly(r2);if(j!==i&&r2<h2)counts[i]++;}rhos.push(rho);
    ke+=.5*(pv[i*4+2]**2+pv[i*4+3]**2);
    const key=`${Math.floor(pv[i*4]/h)},${Math.floor(pv[i*4+1]/h)}`;cells.set(key,(cells.get(key)??0)+1);
  }
  const interior=interiorDensityReport(rhos,counts,rest,Math.max(8,Math.floor(restNeighbors*.75)));
  return{...interior,occupiedVolume:occupiedVolumeFromInteriorDensity(n*S*S,rest,interior.interiorMeanDensity),kineticEnergy:ke,finite:pv.every(Number.isFinite),maxCellOccupancy:Math.max(...cells.values()),maxNeighbors:Math.max(...counts)};
}
async function run(){
  const r=await Renderer.create(canvas,{headless:true});await r.resize(W,H,1);r.ptR=radius;
  const adapterInfo=(await navigator.gpu.requestAdapter())?.info;
  const adapter={vendor:adapterInfo?.vendor,architecture:adapterInfo?.architecture,device:adapterInfo?.device,description:adapterInfo?.description};
  const sim=await SimGPU.create(W,H,r.device);sim.maxN=900;sim.spawn();
  const contained=new URLSearchParams(location.search).has('contained');
  // Conservation fixture: extend side walls above any ballistic apex at MAXSPD.
  // The ordinary open-rim fixture remains unchanged and may eject splash droplets.
  if(contained)sim.tank.top=-2000;
  // Exact lattice replaces spawn jitter. No RNG, tap, pointer, or wall-clock stepping.
  const n=sim.N,cols=Math.floor((sim.tank.R-sim.tank.L-30)/S);
  const initial=new Float32Array(n*4);
  for(let i=0;i<n;i++){initial[i*4]=sim.tank.L+20+(i%cols)*S;initial[i*4+1]=sim.tank.floor-10-Math.floor(i/cols)*S;}
  r.device.queue.writeBuffer(sim.pvBuf,0,initial);
  async function ticks(count:number){for(let i=0;i<count;i++){sim.step(1/120,false,false);if(i%20===19)await r.device.queue.onSubmittedWorkDone();}}
  status.textContent='Sédimentation du bac témoin : 360 ticks';await ticks(360);
  const baseline=await readBuffer(r.device,sim.pvBuf,n*16);
  const probe=new URLSearchParams(location.search).get('probe')||'baseline';
  if(!['baseline','no-cohesion'].includes(probe))throw new Error('Cette variante W0 ne correspond plus au solveur W1. Consulter les captures et le manifeste W0.');
  const insertion=new URLSearchParams(location.search).get('insertion')||'instant';
  // Observe the existing outflow branch without altering its condition or result.
  const escapeTrace=new URLSearchParams(location.search).has('trace-escape')
    ?r.device.createBuffer({size:n*16,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST}):null;
  if(escapeTrace){
    const code=kFinalize.replace('@compute @workgroup_size(64)', '@group(0) @binding(5) var<storage, read_write> escapes : array<vec4f>;\n@compute @workgroup_size(64)')
      .replace('alive[i] = 0u;', 'escapes[i] = vec4f(pos, vel); alive[i] = 0u;');
    const types:GPUBufferBindingType[]=['uniform','storage','read-only-storage','storage','read-only-storage','storage'];
    const layout=r.device.createBindGroupLayout({entries:types.map((type,binding)=>({binding,visibility:GPUShaderStage.COMPUTE,buffer:{type}}))});
    sim.kFinalize={layout,pipe:r.device.createComputePipeline({layout:r.device.createPipelineLayout({bindGroupLayouts:[layout]}),compute:{module:r.device.createShaderModule({code}),entryPoint:'main'}})};
    sim._entries.finalize.push(escapeTrace);sim._entries.finalizeAlt.push(escapeTrace);sim._bgCache.clear();
  }
  if(probe==='no-cohesion')TUNE.cohK=0;
  const top=Math.min(...Array.from({length:n},(_,i)=>baseline[i*4+1]).filter((_,i)=>baseline[i*4]>200&&baseline[i*4]<500));
  const specs=[{name:'repos',positions:[]},{name:'balle sèche',positions:[[350,top-65,0]]},{name:'demi-immergée',positions:[[350,top,0]]},{name:'immergée',positions:[[350,top+60,0]]},{name:'deux balles',positions:[[330,top,0],[392,top,0]]},{name:'canard',positions:[[350,top,1]]},{name:'retrait immédiat',positions:[[350,top+60,0]],lift:true,wait:0},{name:'retrait après 2 s',positions:[[350,top+60,0]],lift:true,wait:240},{name:'deux balles retirées',positions:[[330,top+60,0],[392,top+60,0]],lift:true,wait:240}];
  // The historical pair has 62 px between centers: inflated collision radii
  // (30 + 2 each) overlap and form a cup. Add an open 26 px drainage gap.
  if(new URLSearchParams(location.search).has('drain'))specs.push(
    {name:'deux balles écartées retirées',positions:[[315,top+60,0],[405,top+60,0]],lift:true,wait:240},
    {name:'poche libérée par écartement',positions:[[330,top+60,0],[392,top+60,0]],lift:true,wait:240});
  const results=[];
  for(const spec of specs){
    if(probe!=='baseline'&&!new URLSearchParams(location.search).has('all')&&spec.name!=='retrait après 2 s')continue;
    status.textContent=`${spec.name} : 240 ticks, puis captures du même état`;
    sim.bodies=[];sim._bodyDirty=true;sim._solid2Dirty=true;sim.clearWhitewater();sim.N=n;
    r.device.queue.writeBuffer(sim.pvBuf,0,baseline);
    r.device.queue.writeBuffer(sim.aliveBuf,0,new Uint32Array(n).fill(1));
    if(escapeTrace)r.device.queue.writeBuffer(escapeTrace,0,new Float32Array(n*4));
    for(const [x,y,type] of spec.positions){const b=sim.dropBody(type,x,insertion==='progressive'?top-65:y,30);b.tx=x;b.ty=b.y;}
    if(insertion==='progressive')for(let tick=0;tick<120;tick++){
      sim.bodies.forEach((b,i)=>{b.ty=top-65+(spec.positions[i][1]-(top-65))*(tick+1)/120;});await ticks(1);
    }
    await ticks(240);
    if(spec.lift){
      for(let tick=0;tick<120;tick++){for(const b of sim.bodies)b.ty=top+60-125*(tick+1)/120;await ticks(1);}
      await ticks(spec.wait??0);
      if(spec.name==='poche libérée par écartement'){
        for(let tick=0;tick<120;tick++){
          sim.bodies[0].tx=330-15*(tick+1)/120;sim.bodies[1].tx=392+13*(tick+1)/120;await ticks(1);
        }
        await ticks(240);
      }
    }
    const pvAll=await readBuffer(r.device,sim.pvBuf,n*16),bd=await readBuffer(r.device,sim.bodyBuf,sim.bodyBuf.size);
    const aliveData=await readBuffer(r.device,sim.aliveBuf,n*4),alive=new Uint32Array(aliveData.buffer);
    const aliveCount=alive.reduce((a,b)=>a+(b!==0?1:0),0),pv=new Float32Array(aliveCount*4);
    let at=0;for(let i=0;i<n;i++)if(alive[i]){pv.set(pvAll.subarray(i*4,i*4+4),at);at+=4;}
    const packed=new Float32Array(pv.length);for(let i=0;i<pv.length;i+=4){packed[i]=pv[i];packed[i+1]=pv[i+1];packed[i+2]=Math.hypot(pv[i+2],pv[i+3]);packed[i+3]=Math.atan2(pv[i+3],pv[i+2]);}
    const section=document.createElement('section'),title=document.createElement('h2');title.textContent=spec.name;section.append(title);document.querySelector('#cases')!.append(section);
    image(section,'Particules physiques',pv,true,bd);
    r.frame(packed,aliveCount,0,ISO,null,1,null,0,fx,sim.geoPack(),bd,spec.positions.length);
    const raw=await field(r);image(section,'Densité brute ≥ iso',raw,false,bd);
    r.frame(packed,aliveCount,0,ISO,null,99,null,0,fx,sim.geoPack(),bd,spec.positions.length);
    const filtered=await field(r);image(section,'Densité filtrée ≥ iso',filtered,false,bd);
    const img=document.createElement('img');img.alt='Rendu final — '+spec.name;img.src=await r.snapshotDataUrl(1);section.append(img);
    const exportLink=document.createElement('a');exportLink.textContent='État physique — '+spec.name;exportLink.download=spec.name+'.json';exportLink.href='data:application/json,'+encodeURIComponent(JSON.stringify({particles:Array.from(pv),bodies:Array.from(bd),baseline:Array.from(baseline)}));section.append(exportLink);
    const variants=[];
    if(spec.name==='retrait après 2 s'||spec.name==='deux balles retirées'){
      for(const setting of [{radius:18,blur:2,iso:ISO},{radius:36,blur:2,iso:ISO},{radius:27,blur:0,iso:ISO},{radius:27,blur:4,iso:ISO},{radius:27,blur:2,iso:.85},{radius:27,blur:2,iso:1.25}]){
        r.ptR=setting.radius;r.blurIterations=setting.blur;r.frame(packed,aliveCount,0,setting.iso,null,99,null,0,fx,sim.geoPack(),bd,spec.positions.length);
        const fieldData=await field(r);variants.push({...setting,metrics:metrics(fieldData,pv,bd,setting.iso)});
        if(spec.name==='deux balles retirées'&&setting.radius!==27){
          image(section,`Contour rayon ${setting.radius}`,fieldData,false,bd);
          const variantImage=document.createElement('img');variantImage.alt=`Rendu rayon ${setting.radius}`;variantImage.src=await r.snapshotDataUrl(1);section.append(variantImage);
        }
      }
      r.ptR=radius;r.blurIterations=2;
    }
    const escaped=escapeTrace?await readBuffer(r.device,escapeTrace,n*16):null;
    const escapeRecords=escaped?Array.from({length:n},(_,i)=>Array.from(escaped.subarray(i*4,i*4+4))).filter(p=>p.some(v=>v!==0)):[];
    results.push({name:spec.name,particleCount:n,aliveCount,referenceVolume:aliveCount*S*S,density:density(pv),raw:metrics(raw,pv,bd),filtered:metrics(filtered,pv,bd),variants,escapeRecords,gpuError:sim.lastErr||r.lastErr});
    report.textContent=JSON.stringify({configuration:{probe,insertion,contained,tank:sim.tank,adapter,W,H,n,step:1/120,settle:360,contact:240,radius:r.ptR,blur:r.blurIterations,iso:ISO,top},results},null,2);
  }
  const failures=results.filter(x=>x.name!=='retrait immédiat'&&x.filtered.crownWet>0);
  status.textContent=failures.length?`ROUGE — eau dans la couronne sèche : ${failures.map(x=>x.name).join(', ')}`:'VERT — aucune eau mesurée dans la couronne sèche';
  r.device.destroy();
}
run().catch(e=>{status.textContent='ERREUR — '+String(e);report.textContent=String(e?.stack||e);});
