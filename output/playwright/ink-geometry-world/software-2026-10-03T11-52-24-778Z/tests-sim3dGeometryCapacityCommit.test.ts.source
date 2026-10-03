import {afterEach,describe,expect,it,vi} from 'vitest';
import {Sim3D,type ParticleCapacityCommit3D} from '../src/sim3d';
import {materialFixture3D} from './passiveInk3dHelpers';

afterEach(()=>vi.unstubAllGlobals());
/** Real capacity staging/copy control flow; compute is not evaluated. */
function fixture(){
  const f=materialFixture3D(),sim=Object.create(Sim3D.prototype) as Sim3D;
  Object.assign(sim,{device:f.device,CAP:8,N:1,aliveN:1,maxN:1,aniso:false,ink:undefined,materialGate:f.gate,materialClosed:false,materialActivating:false,
    _aliveScanLevels:[],renderSelectedN:1,renderSurfaceN:1,capacityResizeCount:0});
  for(const name of ['pvBuf','velBuf','qqBuf','qvBuf','tmpBuf','tmp2Buf','velOldBuf','accBuf','outBuf','curlVBuf','lamBuf','aliveBuf','aliveDstBuf','sidxBuf','renderIndexBuf','_stageA'])Object.assign(sim,{[name]:f.buffer(128)});
  return {...f,sim};
}
describe('common geometry capacity commit validation (software)',()=>{
  it('keeps old resources when validation refuses after actual candidate copies',async()=>{
    const f=fixture(),lease=await f.gate.acquire('growth'),old=f.sim.pvBuf,before=f.made.length,commit=vi.fn() as ParticleCapacityCommit3D;
    commit.validate=()=>{throw new Error('candidate invalidated');};
    await expect(f.sim.growCapacity(8192,undefined,()=>commit,lease)).rejects.toThrow('candidate invalidated');
    expect(f.device.queue.submit).toHaveBeenCalledOnce();expect(f.copies.some(([src])=>src===old)).toBe(true);
    expect(f.sim.CAP).toBe(8);expect(f.sim.pvBuf).toBe(old);expect(commit).not.toHaveBeenCalled();expect((old as any).destroy).not.toHaveBeenCalled();
    for(const b of f.made.slice(before))expect(b.destroy).toHaveBeenCalledOnce();f.gate.release(lease);
  });
  it('rejects a thenable validation before any publication or consumer commit',async()=>{
    const f=fixture(),lease=await f.gate.acquire('growth'),old=f.sim.pvBuf,commit=vi.fn() as ParticleCapacityCommit3D;
    commit.validate=()=>Promise.resolve();
    await expect(f.sim.growCapacity(8192,undefined,()=>commit,lease)).rejects.toThrow('invalid');
    expect(f.sim.CAP).toBe(8);expect(f.sim.pvBuf).toBe(old);expect(f.sim.capacityResizeCount).toBe(0);expect(commit).not.toHaveBeenCalled();f.gate.release(lease);
  });
  it('rechecks the lease after a synchronous validation closes the shared gate',async()=>{
    const f=fixture(),lease=await f.gate.acquire('growth'),old=f.sim.pvBuf,commit=vi.fn() as ParticleCapacityCommit3D;
    commit.validate=()=>f.gate.close();
    await expect(f.sim.growCapacity(8192,undefined,()=>commit,lease)).rejects.toMatchObject({name:'AbortError'});
    expect(f.sim.CAP).toBe(8);expect(f.sim.pvBuf).toBe(old);expect(commit).not.toHaveBeenCalled();expect((old as any).destroy).not.toHaveBeenCalled();
  });
});
