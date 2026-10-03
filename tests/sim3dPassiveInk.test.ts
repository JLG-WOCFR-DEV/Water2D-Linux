import {afterEach,describe,expect,it,vi} from 'vitest';
import {Sim3D} from '../src/sim3d';
import {materialFixture3D,deferred,profile3D} from './passiveInk3dHelpers';
afterEach(()=>vi.unstubAllGlobals());
function fixture(capacity=8){
  const f=materialFixture3D(capacity),sim=Object.create(Sim3D.prototype) as Sim3D;
  Object.assign(sim,{device:f.device,CAP:capacity,N:1,aliveN:1,maxN:1,ink:f.owner,materialGate:f.gate,materialGeneration:0,materialClosed:false,materialActivating:false,materialIncomplete:false,materialSeconds:0,_gen:0,_pollBusy:false,_pollTick:0,_maxPass:99,
    tap:{on:false,rate:0,acc:0},pour:null,flex:false,ipbf:false,aniso:true,_aliveScanLevels:[],_gridScanLevels:[],capacityResizeCount:0,renderSelectedN:1,renderSurfaceN:1,
    boxMin:[-220,0,-220],boxMax:[220,300,220],bodies:[],rockN:0,rocks:new Float32Array(96),renderSelectionActive:false,lastErr:null,measuredWaterLevel:null,adaptiveIterations:false,
    pvBuf:f.source.pv,velBuf:f.source.vel,aliveBuf:f.source.alive,aliveDstBuf:f.source.aliveDst,statsBuf:f.source.counters,sidxBuf:f.source.sidx,_gstart:f.source.gstart,_nc:1,
    _stageB:f.buffer(8192),surfaceColumnsBuf:f.buffer(1024),bStateBuf:f.buffer(8192),obstBuf:f.buffer(384)});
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
