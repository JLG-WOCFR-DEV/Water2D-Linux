import {afterEach,describe,expect,it,vi} from 'vitest';
import {TRACTION_PARTICLE_COUNT_3D} from '../src/traction';
import {MAX_BODIES_3} from '../src/wgsl3d';
import {MAX_ROCKS} from '../src/renderSafety';
import {Sim3D} from '../src/sim3d';
import {materialFixture3D,deferred,profile3D} from './passiveInk3dHelpers';
afterEach(()=>vi.unstubAllGlobals());
function fixture(capacity=8){
  const f=materialFixture3D(capacity),sim=Object.create(Sim3D.prototype) as Sim3D;
  Object.assign(sim,{device:f.device,CAP:capacity,N:1,aliveN:1,maxN:1,ink:f.owner,materialGate:f.gate,materialGeneration:0,materialClosed:false,materialActivating:false,materialIncomplete:false,materialSeconds:0,_gen:0,_pollBusy:false,_pollTick:0,_maxPass:99,
    tap:{on:false,rate:0,acc:0,x:.3,z:.5},pour:null,flex:false,ipbf:false,aniso:true,_aliveScanLevels:[],_gridScanLevels:[],capacityResizeCount:0,renderSelectedN:1,renderSurfaceN:1,
    boxMin:[-220,0,-220],boxMax:[220,300,220],bodies:[],rockN:0,rocks:new Float32Array(MAX_ROCKS*4),renderSelectionActive:false,lastErr:null,measuredWaterLevel:null,adaptiveIterations:false,
    pvBuf:f.source.pv,velBuf:f.source.vel,aliveBuf:f.source.alive,aliveDstBuf:f.source.aliveDst,statsBuf:f.source.counters,sidxBuf:f.source.sidx,_gstart:f.source.gstart,_nc:1,
    _stageB:f.buffer(8192),surfaceColumnsBuf:f.buffer(1024),bStateBuf:f.buffer(8192),obstBuf:f.buffer(MAX_ROCKS*16),
    renderStatsBuf:f.buffer(16),wwBuf:f.buffer(256),_zeroWw:new Float32Array(64),
    _spawnData:new Float32Array(capacity*4),_spawnAlive:new Uint32Array(capacity),_zeroVel:new Float32Array(capacity*4),_zeroStats:new Uint32Array(16),
    _bodyDirty:false,_rockDirty:false,_errStreak:0,iters:3,renderInteriorStride:1});
  for(const name of ['qqBuf','qvBuf','tmpBuf','tmp2Buf','velOldBuf','accBuf','outBuf','curlVBuf','lamBuf','renderIndexBuf','smoothBuf','gBuf','_stageA'])Object.assign(sim,{[name]:f.buffer(capacity*32)});
  new Uint32Array(f.r.state.data)[0]=1;new Uint32Array(f.source.alive.data)[0]=1;new Uint32Array(f.r.current.data)[0]=10;
  return {...f,sim};
}
describe('M4 Sim3D orchestration (software only)',()=>{
  it('leaves the disabled material path without an owner, gate or extra allocation',()=>{
    const {sim,device}=fixture();Object.assign(sim,{ink:undefined,materialGate:undefined});
    const legacy=vi.spyOn(sim as any,'stepUnreserved').mockImplementation(()=>{});sim.step(.01,false,true);
    expect(legacy).toHaveBeenCalledWith(.01,false,true);expect(sim.materialState.residentBytes).toBe(0);expect((sim as any).materialGate).toBeUndefined();expect(device.createBuffer).not.toHaveBeenCalled();expect(device.queue.submit).not.toHaveBeenCalled();
  });
  it('refuses direct advancement while an unpublished activation holds the gate',async()=>{
    const {sim,gate,device}=fixture();Object.assign(sim,{ink:undefined,materialActivating:true});const lease=await gate.acquire('activation'),beforeN=sim.N;
    expect(sim.preflightMaterialSteps(1)).toEqual({ok:false,reason:'busy'});expect(()=>sim.step(.01)).toThrow('busy');
    expect(device.queue.writeBuffer).not.toHaveBeenCalled();expect(device.queue.submit).not.toHaveBeenCalled();expect(sim.N).toBe(beforeN);expect(sim.tap.acc).toBe(0);gate.release(lease);
  });
  it('refuses unsupported D, solver and partial maxPass before allocation or writes',async()=>{
    const {sim,device}=fixture();Object.assign(sim,{ink:undefined});
    expect(await sim.enablePassiveInk({...profile3D,diffusionPerSecond:1})).toEqual({ok:false,reason:'unsupported'});
    expect(await sim.enablePassiveInk({...profile3D,diffusionPerSecond:Number.MIN_VALUE})).toEqual({ok:false,reason:'unsupported'});
    sim.flex=true;expect(await sim.enablePassiveInk(profile3D)).toEqual({ok:false,reason:'unsupported'});
    expect(device.createBuffer).not.toHaveBeenCalled();expect(device.queue.writeBuffer).not.toHaveBeenCalled();
    const active=fixture();expect(active.sim.preflightMaterialSteps(1,98)).toEqual({ok:false,reason:'unsupported'});
    expect(()=>{(active.sim as any)._maxPass=98;active.sim.step(.01);}).toThrow();expect(active.device.queue.submit).not.toHaveBeenCalled();
  });
  it('rejects render scene writes under a held read and refuses invalid reset before invalidation',async()=>{
    const {sim,gate,device}=fixture(),lease=await gate.acquire('snapshot'),generation=(sim as any).materialGeneration;
    Object.assign(sim,{_rockDirty:true});expect(()=>sim.syncSceneForRender()).toThrow('busy');expect(device.queue.writeBuffer).not.toHaveBeenCalled();
    sim.syncSceneForRender(lease);expect(device.queue.writeBuffer).toHaveBeenCalledOnce();
    expect(()=>sim.spawn(NaN,lease)).toThrow('invalid');await expect(sim.resetPassiveInkWater(Infinity,undefined,lease)).rejects.toMatchObject({reason:'invalid'});
    expect((sim as any).materialGeneration).toBe(generation);gate.release(lease);
  });
  it('does not reserve false births when pour is present but the physical tap rate is zero',()=>{
    const {sim,owner}=fixture();sim.pour={x:0,y:100,z:0};sim.tap.acc=3;
    const prepare=vi.spyOn(owner,'prepareStep').mockImplementation(()=>{throw new Error('stop before mechanical writes');});
    expect(()=>sim.step(.1,false)).toThrow('stop before mechanical writes');expect(prepare).toHaveBeenCalledWith(1,0);expect(sim.tap.acc).toBe(3);
    sim.tap.acc=NaN;expect(sim.preflightMaterialSteps(1)).toEqual({ok:false,reason:'invalid'});
  });
  it('admits IDs conservatively for every possible birth across the entire batch',()=>{
    const {sim,owner}=fixture(12000);owner.nextId=0xffffffff-12000;
    expect(sim.preflightMaterialSteps(2)).toEqual({ok:false,reason:'id-exhausted'});
    expect(sim.preflightMaterialSteps(1).ok).toBe(true);expect(owner.nextId).toBe(0xffffffff-12000);
  });
  it('dt zero keeps the dose queue, tap accumulator, GPU writes and simulation time untouched',()=>{
    const {sim,owner,device}=fixture();owner.add({epoch:7,center:[0,0,0],radius:1,dose01:.5});sim.tap.acc=3;
    sim.step(0);expect(owner.commands).toHaveLength(1);expect(sim.tap.acc).toBe(3);expect(device.queue.submit).not.toHaveBeenCalled();expect(device.queue.writeBuffer).not.toHaveBeenCalled();
    expect((sim as any).materialSeconds).toBe(0);
  });
  it('skips a busy background poll rather than queuing a promise behind its frame',async()=>{
    const {sim,gate,device}=fixture(),lease=await gate.acquire('frame');
    sim._poll();expect((sim as any)._pollPromise).toBeUndefined();expect(device.queue.submit).not.toHaveBeenCalled();
    await sim.syncTelemetry(lease);expect(device.queue.submit).toHaveBeenCalledOnce();expect((sim as any)._pollPromise).toBeUndefined();gate.release(lease);
  });
  it('never publishes old telemetry after reset invalidates an actually mapped read',async()=>{
    const {sim,gate}=fixture(),hold=deferred(),stage=(sim as any)._stageB;
    new Uint32Array((sim.statsBuf as any).data)[0]=6;stage.mapAsync.mockReturnValue(hold.promise);
    sim._poll();const pending=(sim as any)._pollPromise;expect(stage.mapAsync).toHaveBeenCalledOnce();
    sim.invalidateMaterialReads();hold.resolve();await pending;
    expect(sim.N).toBe(1);expect(sim.aliveN).toBe(1);expect(stage.getMappedRange).not.toHaveBeenCalled();expect(stage.unmap).toHaveBeenCalledOnce();expect(gate.idle).toBe(true);expect(sim.lastErr).toBeNull();
  });
  it('reports faulted on the first validation despite an unpublished terminal revision',async()=>{
    const {sim,owner,r,gate}=fixture();Object.assign(owner,{revision:5,submittedRevision:5,executedRevision:4});
    new Uint32Array(r.state.data).set([1,4,7,4]);
    expect(await sim.validateMaterialState()).toEqual({ok:false,reason:'faulted'});
    expect(sim.materialState.faulted).toBe(true);expect(owner.executedRevision).toBe(4);expect(gate.idle).toBe(true);
    new Uint32Array(r.state.data)[1]=0;expect(await sim.validateMaterialState()).toEqual({ok:false,reason:'faulted'});
  });
  it('samples simulated time only after a queued snapshot acquires its lease',async()=>{
    const {sim,gate}=fixture(),lease=await gate.acquire('frame');
    const snapshot=sim.getMaterialSnapshot();(sim as any).materialSeconds=.25;gate.release(lease);
    expect((await snapshot).simulatedSeconds).toBe(.25);
  });
  it('reset succeeds under its explicit lease and invalidates the old epoch',async()=>{
    const {sim,owner,gate}=fixture(),lease=await gate.acquire('reset');const old=owner.epoch;
    vi.spyOn(sim as any,'spawnUnreserved').mockImplementation(()=>{});
    await expect(sim.resetPassiveInkWater(1,undefined,lease)).resolves.toBeUndefined();expect(owner.epoch).not.toBe(old);gate.check(lease);gate.release(lease);
  });
  it('preserves full old CAP physical/material and paused render outputs at a common growth commit',async()=>{
    const {sim,owner,copies,source,r}=fixture(12000),oldPV=sim.pvBuf,oldMat=owner.current,oldOut=sim.outBuf,commit=vi.fn();
    sim.N=12000;sim.aliveN=12000;new Uint32Array(r.state.data)[0]=1;
    vi.spyOn(sim as any,'prepareCapacityEntries').mockReturnValue({entries:{},cache:new Map()});
    const result=await sim.growCapacity(36000,undefined,()=>commit);
    expect(result).toEqual({changed:true,previousCapacity:12000,capacity:36096,preservedCount:1});expect(sim.N).toBe(1);expect(owner.capacity).toBe(36096);expect(commit).toHaveBeenCalledOnce();
    for(const [buffer,bytes] of [[oldPV,192000],[source.vel,192000],[source.alive,48000],[oldMat,192000],[oldOut,192000]] as const)expect(copies.some(([a,,,,n])=>a===buffer&&n===bytes)).toBe(true);
    expect((oldPV as any).destroy).toHaveBeenCalledOnce();expect((oldMat as any).destroy).toHaveBeenCalledOnce();
  });
  it('keeps canonical resources and owner when the staged renderer consumer fails',async()=>{
    const {sim,owner,r,made}=fixture(12000),oldPV=sim.pvBuf,oldMat=owner.current,before=made.length,epoch=owner.epoch;
    vi.spyOn(sim as any,'prepareCapacityEntries').mockReturnValue({entries:{},cache:new Map()});
    await expect(sim.growCapacity(36000,undefined,()=>{throw new Error('second consumer bind failed');})).rejects.toThrow('second consumer bind failed');
    expect(sim.CAP).toBe(12000);expect(sim.pvBuf).toBe(oldPV);expect(owner.current).toBe(oldMat);expect(owner.epoch).toBe(epoch);expect(owner.capacity).toBe(12000);
    expect((oldPV as any).destroy).not.toHaveBeenCalled();expect(r.current.destroy).not.toHaveBeenCalled();for(const candidate of made.slice(before))expect(candidate.destroy).toHaveBeenCalledOnce();
  });
});

// RT3 tests run actual seed/poll APIs; the mock only stores writes and copies.
// Compute kernels are not evaluated, so these are host publication proofs.
function rt3Fixture(material=true,capacity=8){
  const f=fixture(capacity),raw=f.sim as any;
  if(!material)Object.assign(raw,{ink:undefined,materialGate:undefined});
  Object.assign(raw,{maxN:capacity,N:capacity,aliveN:capacity,renderSelectedN:capacity,renderSurfaceN:capacity,renderSelectionActive:true,renderInteriorStride:4,densityErr:.75,densityMeanError:.5,_errStreak:40,measuredWaterLevel:99});
  new Uint32Array(f.source.counters.data).fill(0xffffffff);new Uint32Array(f.source.counters.data)[0]=capacity;
  new Uint32Array(raw.surfaceColumnsBuf.data).fill(99*256+1);
  new Uint32Array(raw.renderStatsBuf.data).set([capacity,capacity,4,0]);new Float32Array(raw.wwBuf.data).fill(19);
  return f;
}
function physicalBytes(sim:Sim3D){return [sim.pvBuf,sim.velBuf,sim.aliveBuf].map(b=>Array.from(new Uint8Array((b as any).data)));}
function expectSeed(sim:Sim3D,count:number){
  const raw=sim as any,expected=new Uint32Array(16);expected[0]=expected[5]=count;
  expect(new Uint32Array(raw.statsBuf.data)).toEqual(expected);expect(new Uint32Array(raw.surfaceColumnsBuf.data)).toEqual(new Uint32Array(256));
  expect(sim.N).toBe(count);expect(sim.aliveN).toBe(count);expect(sim.measuredWaterLevel).toBeNull();expect(sim.densityErr).toBe(0);expect(sim.densityMeanError).toBe(0);expect(raw._errStreak).toBe(0);
  expect(sim.renderSelectionActive).toBe(false);expect(sim.renderSelectedN).toBe(count);expect(sim.renderSurfaceN).toBe(count);expect(sim.renderInteriorStride).toBe(1);
  expect(new Uint32Array(raw.aliveBuf.data).reduce((a:number,b:number)=>a+b,0)).toBe(count);expect(new Float32Array(raw.wwBuf.data)).toEqual(new Float32Array(64));expect(raw._zeroStats).toEqual(new Uint32Array(16));
}
describe('RT3 seed telemetry publication through actual Sim3D APIs (software only)',()=>{
  it.each([false,true])('reset then fresh poll preserves the smaller actual seed, material=%s',async material=>{
    const {sim,device,gate,owner}=rt3Fixture(material),lease=material?await gate.acquire('rt3-reset'):undefined,epoch=owner.epoch;
    await sim.resetPassiveInkWater(.75,undefined,lease);const before=physicalBytes(sim);
    await sim.syncTelemetry(lease);expect(sim.N).toBe(6);expect(sim.aliveN).toBe(6);expect(physicalBytes(sim)).toEqual(before);expectSeed(sim,6);
    expect(device.createBuffer).not.toHaveBeenCalled();expect(sim.lastErr).toBeNull();expect((sim as any).iters).toBe(3);
    if(material){expect(owner.epoch).not.toBe(epoch);gate.release(lease!);}else expect((sim as any).ink).toBeUndefined();
  });
  it.each([{material:false,scene:'rotation' as const},{material:true,scene:'rotation' as const},{material:false,scene:'impact' as const},{material:true,scene:'impact' as const}])('canonical $scene publishes final telemetry, material=$material',async({material,scene})=>{
    const {sim,device,gate}=rt3Fixture(material),lease=material?await gate.acquire('rt3-canonical'):undefined;
    sim.maxN=6;sim.configureCanonicalScene(scene,lease);const before=physicalBytes(sim),body=scene==='impact'?{...sim.bodies[0]}:null;
    if(body){expect(body.vy).toBe(-720);expect((sim as any)._bodyDirty).toBe(true);}else expect(new Float32Array((sim.velBuf as any).data).some(v=>v!==0)).toBe(true);
    await sim.syncTelemetry(lease);expectSeed(sim,6);expect(physicalBytes(sim)).toEqual(before);if(body)expect(sim.bodies[0]).toEqual(body);
    expect(device.createBuffer).not.toHaveBeenCalled();if(lease)gate.release(lease);
  });
  it.each([false,true])('traction publishes its direct lattice census, material=%s',async material=>{
    const {sim,device,gate}=rt3Fixture(material,TRACTION_PARTICLE_COUNT_3D+8),lease=material?await gate.acquire('rt3-traction'):undefined;
    const lattice=sim.configureTractionScene(lease),before=physicalBytes(sim);
    expect(lattice.particleCount).toBe(TRACTION_PARTICLE_COUNT_3D);expect(new Float32Array((sim.pvBuf as any).data).slice(0,lattice.positions.length)).toEqual(lattice.positions);
    await sim.syncTelemetry(lease);expectSeed(sim,TRACTION_PARTICLE_COUNT_3D);expect(physicalBytes(sim)).toEqual(before);expect(device.createBuffer).not.toHaveBeenCalled();if(lease)gate.release(lease);
  });
  it('does not adapt iterations after41 paused polls without density samples',async()=>{
    const {sim}=rt3Fixture(false);sim.adaptiveIterations=true;sim.spawn(.75);for(let i=0;i<41;i++)await sim.syncTelemetry();
    expect((sim as any).iters).toBe(3);expect((sim as any)._errStreak).toBe(0);expectSeed(sim,6);
  });
  it('keeps historical adaptation when real density samples are present',async()=>{
    const {sim}=rt3Fixture(false);sim.spawn(.75);const u=new Uint32Array((sim.statsBuf as any).data),f=new Float32Array(u.buffer);f[4]=.01;u[6]=41;u[7]=1;
    sim.adaptiveIterations=true;(sim as any)._errStreak=40;await sim.syncTelemetry();expect((sim as any).iters).toBe(2);expect((sim as any)._errStreak).toBe(0);expect(sim.densityMeanError).toBe(41/4096);
  });
  for(const part of ['body','rock'] as const){
    it(`does not copy or publish a ${part} dirty before poll`,async()=>{
      const {sim,copies}=rt3Fixture(false);new Uint32Array((sim.statsBuf as any).data)[0]=3;const body=sim.dropBody(1,10,100,20);sim.rockN=1;sim.rocks.set([11,12,13,14]);(sim as any)._bodyDirty=part==='body';(sim as any)._rockDirty=part==='rock';
      new Float32Array((sim.bStateBuf as any).data).fill(901);new Float32Array((sim.obstBuf as any).data).fill(902);const before=part==='body'?{...body}:Array.from(sim.rocks);
      await sim.syncTelemetry();expect(sim.N).toBe(3);expect(part==='body'?sim.bodies[0]:Array.from(sim.rocks)).toEqual(before);
      expect(copies.some(([b])=>b===(part==='body'?sim.bStateBuf:sim.obstBuf))).toBe(false);expect((sim as any)[part==='body'?'_bodyDirty':'_rockDirty']).toBe(true);
    });
    it(`does not publish a ${part} that becomes dirty while map is held`,async()=>{
      const {sim,copies}=rt3Fixture(false),hold=deferred(),stage=(sim as any)._stageB;const body=sim.dropBody(1,10,100,20);sim.rockN=1;sim.rocks.set([11,12,13,14]);(sim as any)._bodyDirty=false;(sim as any)._rockDirty=false;
      new Float32Array((sim.bStateBuf as any).data).fill(901);new Float32Array((sim.obstBuf as any).data).fill(902);stage.mapAsync.mockReturnValueOnce(hold.promise);sim._poll();const pending=(sim as any)._pollPromise;
      expect(copies.some(([b])=>b===(part==='body'?sim.bStateBuf:sim.obstBuf))).toBe(true);if(part==='body'){body.x=71;(sim as any)._bodyDirty=true;}else{sim.rocks[0]=72;(sim as any)._rockDirty=true;}
      const before=part==='body'?{...body}:Array.from(sim.rocks);hold.resolve();await pending;expect(part==='body'?sim.bodies[0]:Array.from(sim.rocks)).toEqual(before);expect((sim as any)[part==='body'?'_bodyDirty':'_rockDirty']).toBe(true);
    });
  }
  it('publishes unchanged clean body and rock domains normally',async()=>{
    const {sim}=rt3Fixture(false);const body=sim.dropBody(1,10,100,20);sim.rockN=1;(sim as any)._bodyDirty=false;(sim as any)._rockDirty=false;
    const b=new Float32Array((sim.bStateBuf as any).data);b.set([31,32,33,0,34,35,36,0,37,38,39,40,0,0,0,1]);new Float32Array((sim.obstBuf as any).data).set([41,42,43,44]);await sim.syncTelemetry();
    expect([body.x,body.y,body.z,body.vx,body.vy,body.vz,body.yaw]).toEqual([31,32,33,34,35,36,40]);expect(Array.from(sim.rocks.slice(0,4))).toEqual([41,42,43,44]);
  });
  it('old OFF poll held across real reset never accesses or publishes its old range',async()=>{
    const {sim}=rt3Fixture(false),hold=deferred(),stage=(sim as any)._stageB;stage.mapAsync.mockReturnValueOnce(hold.promise);sim._poll();const old=(sim as any)._pollPromise;
    await sim.resetPassiveInkWater(.75);expect((sim as any)._pollBusy).toBe(true);expect((sim as any)._pollPromise).toBe(old);hold.resolve();await old;
    expect(stage.getMappedRange).not.toHaveBeenCalled();expect(stage.unmap).toHaveBeenCalledOnce();expect((sim as any)._pollBusy).toBe(false);await sim.syncTelemetry();expectSeed(sim,6);
  });
  it('actual ON snapshot held across reset rejects before range access and releases the gate',async()=>{
    const f=rt3Fixture(true),{sim,device,gate,owner}=f,hold=deferred(),epoch=owner.epoch;let stage:any;
    device.createBuffer.mockImplementationOnce(({size}:{size:number})=>{stage=f.buffer(size);stage.mapAsync.mockReturnValueOnce(hold.promise);return stage;});
    const snapshot=sim.getMaterialSnapshot().then(()=>({ok:true,error:null as any}),error=>({ok:false,error}));for(let i=0;i<30&&!stage?.mapAsync.mock.calls.length;i++)await Promise.resolve();expect(stage.mapAsync).toHaveBeenCalledOnce();
    const reset=sim.resetPassiveInkWater(.75);hold.resolve();const rejected=await snapshot;expect(rejected.ok).toBe(false);expect(rejected.error.reason).toBe('stale');await reset;
    expect(stage.getMappedRange).not.toHaveBeenCalled();expect(stage.unmap).toHaveBeenCalled();expect(owner.epoch).not.toBe(epoch);expect(gate.idle).toBe(true);await sim.syncTelemetry();expectSeed(sim,6);
  });
  it('post-reset poll preserves admission for two real host-planned births',async()=>{
    const {sim,owner,gate}=rt3Fixture(true),lease=await gate.acquire('rt3-admission');await sim.resetPassiveInkWater(.75,undefined,lease);await sim.syncTelemetry(lease);sim.tap.on=true;sim.tap.rate=240;sim.tap.acc=0;
    // Stop before compute; expected birth admission is independently 240/120=2.
    const prepare=vi.spyOn(owner,'prepareStep').mockImplementation(()=>{throw Error('RT3 stop before kernels');});expect(()=>sim.step(1/120,false,true,lease)).toThrow('RT3 stop before kernels');expect(prepare).toHaveBeenCalledWith(8,2);gate.release(lease);
  });
  it('seed stats never contaminate the zero scratch consumed by a subsequent physical step',()=>{
    const {sim,device,buffer}=rt3Fixture(false),raw=sim as any;sim.spawn(.75);
    Object.assign(raw,{_bodyDirty:false,_rockDirty:false,bCtlBuf:buffer(MAX_BODIES_3*16),_ctlArr:new Float32Array(MAX_BODIES_3*4),mouse:{on:false,force:0,ro:[0,0,0],rd:[0,0,1],mv:[0,0,0],rad:1},_mouseArr:new Float32Array(12),mouseBuf:buffer(64),paramsBuf:buffer(512),bAccBuf:buffer(MAX_BODIES_3*32),_wwZero:new Uint32Array(1),_gcount:buffer(4),_gpuProfiler:{beginFrame:()=>{}},floorOn:1,densityTargetScale:1,gw:1,gh:1,gz:1});
    const pass=vi.spyOn(sim,'_pass').mockImplementation(()=>{throw Error('RT3 stop before first physics dispatch');});expect(()=>sim.step(1/120,false)).toThrow('RT3 stop before first physics dispatch');expect(pass).toHaveBeenCalled();
    expect(raw._zeroStats).toEqual(new Uint32Array(16));const writes=device.queue.writeBuffer.mock.calls.filter(([b]:any[])=>b===sim.statsBuf);expect(Array.from(writes.at(-4)![2])).toEqual(Array(8).fill(0));expect(new Uint32Array(raw.statsBuf.data).slice(0,8)).toEqual(new Uint32Array(8));
  });
});
