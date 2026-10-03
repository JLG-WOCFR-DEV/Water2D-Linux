import {afterEach,describe,expect,it,vi} from 'vitest';
import {Sim3D} from '../src/sim3d';
import {inkDomainForSource3D,inkFieldResourcePlan3D,checkInkFieldBudget3D,validateInkSolids3D} from '../src/inkField3d';
import {InkFieldGpu3D} from '../src/inkFieldGpu3d';
import type {InkRenderSource3D} from '../src/inkRenderSource3d';
import {materialFixture3D,deferred} from './passiveInk3dHelpers';
afterEach(()=>vi.unstubAllGlobals());
const budget=()=>({materialResidentBytes:668352,materialSimultaneousBytes:668352,otherResidentBytes:0,otherSimultaneousBytes:0});
function simFixture(){
  const f=materialFixture3D(),sim=Object.assign(Object.create(Sim3D.prototype),{
    device:f.device,CAP:8,N:1,aliveN:1,ink:f.owner,materialGate:f.gate,materialGeneration:0,materialClosed:false,materialActivating:false,materialIncomplete:false,materialSeconds:0,
    inkPhysicalRevision:4,inkGeometryRevision:9,inkRenderProducerRevision:3,inkProducerPhysicalRevision:4,renderProducerCurrent:true,
    _maxPass:99,_gen:0,flex:false,ipbf:false,aniso:true,tap:{on:false,rate:0,acc:0,x:.3},pour:null,
    boxMin:[-220,0,-220],boxMax:[220,300,220],bodies:[],rockN:0,renderSelectionActive:false,spawnRenderDirty:false,_bodyDirty:false,_rockDirty:false,
    pvBuf:f.source.pv,aliveBuf:f.source.alive,statsBuf:f.source.counters,obstBuf:f.buffer(64),bOutBuf:f.buffer(64),
    outBuf:f.buffer(128),smoothBuf:f.buffer(128),gBuf:f.buffer(256),renderIndexBuf:f.buffer(32),renderIndirectBuf:f.buffer(16),indirectBuf:f.buffer(16),_spawnData:new Float32Array(32),
  }) as Sim3D;
  return {...f,sim};
}
async function fieldFixture(){
  const f=simFixture();vi.stubGlobal('GPUTextureUsage',{STORAGE_BINDING:1,TEXTURE_BINDING:2,COPY_SRC:4});
  const loss=deferred(),textures:any[]=[];
  f.device.lost=loss.promise;
  f.device.limits.maxTextureDimension3D=2048;f.device.limits.maxStorageTexturesPerShaderStage=4;
  f.device.createTexture=vi.fn(()=>{const t={createView:vi.fn(()=>({})),destroy:vi.fn()};textures.push(t);return t;});
  f.device.createShaderModule=vi.fn(()=>({}));f.device.createComputePipeline=vi.fn(()=>({getBindGroupLayout:()=>({})}));
  const encoder=f.device.createCommandEncoder.getMockImplementation();
  f.device.createCommandEncoder.mockImplementation(()=>({...encoder!(),copyTextureToBuffer:vi.fn()}));
  const lease=await f.gate.acquire('field'),plan=inkFieldResourcePlan3D(8,{min:[-32,-32,-32],max:[64,64,64]});
  const owner=await InkFieldGpu3D.create(f.device,f.gate,lease,plan,budget);
  let source!:InkRenderSource3D;
  f.sim.withInkRenderSource(lease,s=>{source=s;owner.encode(f.device.createCommandEncoder(),s);});
  const stage=(owner as any).diagnosticStage;
  // Metadata-only GPU simulation. No shader or field numeric values are evaluated.
  new Uint32Array((owner as any).data.data).set([0,0,7,1,0,0,0,plan.nodes]);
  return {...f,owner,lease,plan,source,stage,loss,textures};
}
describe('M5 field-only plans and source boundary (software)',()=>{
  it('covers the real outlet plus h on a world-aligned lattice',()=>{
    const d=inkDomainForSource3D({min:[-220,0,-220],max:[220,300,220]},[0,390.64,144]);
    expect(d.min).toEqual([-248,-32,-248]);expect(d.max).toEqual([248,424,248]);
    const p=inkFieldResourcePlan3D(12000,d);expect([p.nx,p.ny,p.nz]).toEqual([63,58,63]);
    expect(p.domain.max[1]).toBeGreaterThanOrEqual(390.64+28);
    expect(p.residentBytes).toBe(p.resources.reduce((n,r)=>n+r.bytes,0));
  });
  it('rejects worlds whose f32 positions collapse the fixed node spacing',()=>{
    expect(()=>inkFieldResourcePlan3D(12000,{min:[1e9,0,0],max:[1e9+64,64,64]})).toThrow('invalid');
  });
  it('rejects geometry that disappears during its f32 upload',()=>{
    expect(()=>validateInkSolids3D([{kind:'aabb',min:[1e6,0,0],max:[1e6+.01,8,8]}])).toThrow('invalid');
    expect(()=>validateInkSolids3D([{kind:'sphere',center:[0,0,0],radius:1e-50}])).toThrow('invalid');
  });
  it('counts retained M5 owners and M4 snapshots in the simultaneous budget',()=>{
    const p=inkFieldResourcePlan3D(36096,{min:[-512,-32,-512],max:[512,792,512]});
    const retained=32*1024*1024-p.residentBytes-budget().materialResidentBytes+1;
    expect(()=>checkInkFieldBudget3D(p,{...budget(),otherResidentBytes:retained,otherSimultaneousBytes:retained})).toThrow('budget');
    expect(()=>checkInkFieldBudget3D(p,{...budget(),otherSimultaneousBytes:64*1024*1024-p.residentBytes-budget().materialSimultaneousBytes+1})).toThrow('budget');
    expect(()=>checkInkFieldBudget3D(p,{...budget(),materialResidentBytes:8*1024*1024+1,materialSimultaneousBytes:8*1024*1024+1})).toThrow('budget');
  });
  it('borrows the canonical buffers without trusting a stale host count or flushing doses',async()=>{
    const f=simFixture(),lease=await f.gate.acquire('source');f.sim.N=0;f.sim.aliveN=0;
    f.owner.add({epoch:7,center:[0,0,0],radius:4,dose01:.5});
    f.sim.withInkRenderSource(lease,s=>{expect(s.pv).toBe(f.source.pv);expect(s.material).toBe(f.owner.current);expect(s.identity.capacity).toBe(8);expect(s.proxies.positions).toBe(f.sim.smoothBuf);});
    expect(f.owner.commands).toHaveLength(1);expect(f.device.queue.submit).not.toHaveBeenCalled();expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();f.gate.release(lease);
  });
  it('refuses a foreign lease before delivering any source',()=>{
    const f=simFixture(),use=vi.fn();expect(()=>f.sim.withInkRenderSource({token:Symbol(),kind:'foreign'},use)).toThrow();expect(use).not.toHaveBeenCalled();
  });
  it('refuses nested step/reset/flush/read before their effects and releases the borrow guard',async()=>{
    const f=simFixture(),lease=await f.gate.acquire('source');let reset!:Promise<void>,flush!:ReturnType<Sim3D['flushMaterialCommands']>,snapshot!:ReturnType<Sim3D['getMaterialSnapshot']>;
    const epoch=f.owner.epoch,identity=f.sim.withInkRenderSource(lease,s=>{
      expect(()=>f.sim.step(.01,false,true,lease)).toThrow('busy');expect(()=>f.sim.spawn(1,lease)).toThrow('busy');
      reset=f.sim.resetPassiveInkWater(1,undefined,lease);flush=f.sim.flushMaterialCommands(undefined,lease);snapshot=f.sim.getMaterialSnapshot(undefined,lease);
      return s.identity;
    });
    await expect(reset).rejects.toThrow('busy');expect(await flush).toEqual({ok:false,reason:'busy'});await expect(snapshot).rejects.toThrow('busy');
    expect(f.owner.epoch).toBe(epoch);expect(f.device.queue.submit).not.toHaveBeenCalled();expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();
    expect(f.sim.withInkRenderSource(lease,s=>s.identity)).toEqual(identity);f.gate.release(lease);
  });
  it('still rejects a changed publication after the synchronous callback',async()=>{
    const f=simFixture(),lease=await f.gate.acquire('source');
    expect(()=>f.sim.withInkRenderSource(lease,()=>{(f.sim as any).inkPhysicalRevision++;})).toThrow('stale');
    expect(f.owner.renderBorrowed).toBe(false);f.gate.release(lease);
  });
  it('never certifies stale smooth centers when paused scene sync writes only outBuf',async()=>{
    const f=simFixture(),lease=await f.gate.acquire('source');Object.assign(f.sim,{spawnRenderDirty:true,renderProducerCurrent:false});
    f.sim.syncSceneForRender(lease);expect(f.sim.withInkRenderSource(lease,s=>s.proxies.ready)).toBe(false);
    expect(f.device.queue.writeBuffer).toHaveBeenCalled();f.gate.release(lease);
  });
});
describe('M5 optional owner allocation and map ownership (software, no kernels evaluated)',()=>{
  it('requires a current explicit lease before any allocation',async()=>{
    const f=materialFixture3D(),plan=inkFieldResourcePlan3D(8,{min:[-32,-32,-32],max:[64,64,64]});
    await expect(InkFieldGpu3D.create(f.device,f.gate,{token:Symbol(),kind:'foreign'},plan,budget)).rejects.toThrow();expect(f.device.createBuffer).not.toHaveBeenCalled();
  });
  it('allocates exactly the declared buffers and destroys only its own resources',async()=>{
    const f=await fieldFixture();const sizes=f.device.createBuffer.mock.calls.map(([d]:any[])=>d.size);
    expect(sizes).toEqual([f.plan.packageBytes,f.plan.uniformBytes,64]);f.owner.destroy();
    expect(f.textures[0].destroy).toHaveBeenCalledOnce();expect((f.source.pv as any).destroy).not.toHaveBeenCalled();f.gate.release(f.lease);
  });
  it('serializes the entire field read including scopes and map under an explicit lease',async()=>{
    const f=await fieldFixture(),hold=deferred();f.stage.mapAsync.mockReturnValue(hold.promise);
    const read=f.owner.readField(f.lease,budget);await expect(f.owner.readField(f.lease,budget)).rejects.toThrow('busy');
    await expect(f.owner.readDiagnostics(f.lease)).rejects.toThrow('busy');expect(f.owner.diagnosticBusy).toBe(true);
    hold.resolve();await read;expect(f.owner.diagnosticBusy).toBe(false);expect(f.owner.simultaneousBytes).toBe(f.plan.residentBytes);f.owner.destroy();f.gate.release(f.lease);
  });
  it('rejects field encode/read reentry inside a borrowed field before submission',async()=>{
    const f=await fieldFixture();let read!:ReturnType<InkFieldGpu3D['readField']>;
    f.owner.withField(f.lease,()=>{expect(()=>f.owner.encode(f.device.createCommandEncoder(),f.source)).toThrow('busy');read=f.owner.readField(f.lease,budget);});
    await expect(read).rejects.toThrow('busy');expect(f.device.queue.submit).not.toHaveBeenCalled();expect(f.owner.fieldRevision).toBe(1);f.owner.destroy();f.gate.release(f.lease);
  });
  it('returns faulted metadata explicitly and never lets a later zero erase its fault',async()=>{
    const f=await fieldFixture();new Uint32Array((f.owner as any).data.data)[1]=4;
    expect((await f.owner.readDiagnostics(f.lease)).status).toBe('faulted');expect(f.owner.faulted).toBe(true);
    new Uint32Array((f.owner as any).data.data)[1]=0;
    expect((await f.owner.readDiagnostics(f.lease)).status).toBe('faulted');
    expect(()=>f.owner.encode(f.device.createCommandEncoder(),f.source)).toThrow('faulted');f.owner.destroy();f.gate.release(f.lease);
  });
  it('invalidates an in-flight source map before reset obtains the gate',async()=>{
    const f=await fieldFixture(),hold=deferred();f.stage.mapAsync.mockReturnValue(hold.promise);
    const read=f.owner.readDiagnostics(f.lease);f.owner.invalidateSource();hold.resolve();
    await expect(read).rejects.toThrow('stale');expect(f.stage.getMappedRange).not.toHaveBeenCalled();
    expect(()=>f.owner.withField(f.lease,()=>{})).toThrow('busy');f.owner.destroy();f.gate.release(f.lease);
  });
  it('rejects a retained map after device loss even when the isolated gate stays open',async()=>{
    const f=await fieldFixture(),hold=deferred();f.stage.mapAsync.mockReturnValue(hold.promise);const read=f.owner.readDiagnostics(f.lease);
    f.loss.resolve();await Promise.resolve();hold.resolve();await expect(read).rejects.toThrow('aborted');
    expect(f.stage.getMappedRange).not.toHaveBeenCalled();f.gate.check(f.lease);f.gate.release(f.lease);
  });
});
