import {afterEach,describe,expect,it,vi} from 'vitest';
import {checkedMaterialAllocation3D,materialLayout3D,validInkCommand3D} from '../src/fluidMaterialGpu3d';
import {materialFixture3D,deferred} from './passiveInk3dHelpers';
afterEach(()=>vi.unstubAllGlobals());
describe('M4 owner admission, journal and leases (software only)',()=>{
  it('accounts full-CAP material, certification and snapshot staging',()=>{
    expect(materialLayout3D(12000)).toMatchObject({residentBytes:668352,snapshotBytes:608832});
    expect(materialLayout3D(36096)).toMatchObject({residentBytes:1927360,snapshotBytes:1765440});
    expect(materialLayout3D(100000)).toMatchObject({residentBytes:5266352,snapshotBytes:4832832});
    expect(()=>materialLayout3D(100001)).toThrow();
    expect(validInkCommand3D({epoch:7,center:[0,0],radius:1,dose01:1})).toBe(false);
  });
  it('rejects invalidated queued reads before their operation can apply doses',async()=>{
    const {owner,gate}=materialFixture3D(),held=await gate.acquire('frame'),op=vi.fn().mockResolvedValue(1);
    const pending=owner.owned('read',op);owner.invalidateReads();gate.release(held);
    await expect(pending).rejects.toMatchObject({reason:'stale'});expect(op).not.toHaveBeenCalled();expect(gate.idle).toBe(true);
  });
  it('permits an explicit reset commit to change its read generation',async()=>{
    const {owner,gate}=materialFixture3D();
    await expect(owner.owned('reset',async()=>{owner.invalidateReads();return 9;},undefined,undefined,true,true)).resolves.toBe(9);
    expect(gate.idle).toBe(true);
  });
  it('rejects a mapped read after invalidation without reading its old range',async()=>{
    const {owner,r}=materialFixture3D(),held=deferred();r.diagnosticStage.mapAsync.mockReturnValue(held.promise);
    const read=owner.owned('diagnostic',()=>owner.readDiagnostics());
    for(let i=0;i<20&&!r.diagnosticStage.mapAsync.mock.calls.length;i++)await Promise.resolve();
    expect(r.diagnosticStage.mapAsync).toHaveBeenCalledOnce();owner.invalidateReads();held.resolve();
    await expect(read).rejects.toMatchObject({reason:'stale'});expect(r.diagnosticStage.getMappedRange).not.toHaveBeenCalled();expect(r.diagnosticStage.unmap).toHaveBeenCalled();
  });
  it('rejects teardown after the real map resolves without exposing a destroyed buffer',async()=>{
    const {owner,r}=materialFixture3D(),held=deferred();r.diagnosticStage.mapAsync.mockReturnValue(held.promise);
    const read=owner.owned('diagnostic',()=>owner.readDiagnostics());
    for(let i=0;i<20&&!r.diagnosticStage.mapAsync.mock.calls.length;i++)await Promise.resolve();
    owner.destroy();held.resolve();await expect(read).rejects.toMatchObject({reason:'aborted'});
    expect(r.diagnosticStage.getMappedRange).not.toHaveBeenCalled();for(const b of r.buffers)expect(b.destroy).toHaveBeenCalledOnce();
  });
  it('latches a terminal diagnostic and never accepts a later old green',async()=>{
    const {owner,r}=materialFixture3D();new Uint32Array(r.state.data)[1]=16;
    await owner.readDiagnostics();expect(owner.terminalFaulted).toBe(true);
    new Uint32Array(r.state.data)[1]=0;await owner.readDiagnostics();
    expect(owner.result()).toEqual({ok:false,reason:'faulted'});
    await expect(owner.owned('flush',async()=>{})).rejects.toMatchObject({reason:'faulted'});
  });
  it('preserves epoch and healthy-revision guards before accepting a diagnostic',async()=>{
    const healthy=materialFixture3D();healthy.owner.submittedRevision=5;new Uint32Array(healthy.r.state.data)[3]=4;
    await expect(healthy.owner.readDiagnostics()).rejects.toMatchObject({reason:'stale'});expect(healthy.owner.terminalFaulted).toBe(false);
    const oldEpoch=materialFixture3D();new Uint32Array(oldEpoch.r.state.data).set([1,4,6,4]);
    await expect(oldEpoch.owner.readDiagnostics()).rejects.toMatchObject({reason:'stale'});expect(oldEpoch.owner.terminalFaulted).toBe(false);expect(oldEpoch.owner.executedRevision).toBe(0);
  });
  it('refuses enqueue at a full journal, drains existing events, then applies a dose once',async()=>{
    const {owner,r}=materialFixture3D();Object.assign(owner,{journalCount:1024,sequence:1024,submittedRevision:1024,revision:1024});
    new Uint32Array(r.state.data)[3]=1024;
    for(let i=0;i<1024;i++)new Uint32Array(r.journal.data,i*32,4).set([7,i+1,i+1,2]);
    const command={epoch:7,center:[0,0,0],radius:2,dose01:.5};
    expect(owner.add(command)).toEqual({ok:false,reason:'budget'});expect(owner.revision).toBe(1024);expect(owner.commands).toHaveLength(0);
    await owner.drainJournal();expect(owner.journalNeedsDrain).toBe(false);expect(owner.ledger().lastConsumedSequence).toBe(1024);
    expect(owner.add(command).ok).toBe(true);const encode=vi.spyOn(owner,'encodeInjections');
    // No kernel result is asserted here: only command consumption and exactly-once encoding.
    const diag=vi.spyOn(owner,'readDiagnostics').mockResolvedValue(new Uint32Array(16));
    (owner as any).stage=vi.fn().mockResolvedValue(undefined);
    await owner.flush();expect(encode).toHaveBeenCalledOnce();expect(owner.commands).toHaveLength(0);diag.mockRestore();
  });
  it('drains a budget journal without applying or removing pending doses',async()=>{
    const {owner,r,device}=materialFixture3D();Object.assign(owner,{journalCount:1,sequence:1,submittedRevision:1,revision:1});
    new Uint32Array(r.state.data)[3]=1;new Uint32Array(r.journal.data,0,4).set([7,1,1,2]);
    owner.add({epoch:7,center:[0,0,0],radius:1,dose01:.25});const before=owner.commands[0],encode=vi.spyOn(owner,'encodeInjections');
    await owner.drainJournal();expect(encode).not.toHaveBeenCalled();expect(owner.commands).toEqual([before]);expect(owner.revision).toBe(2);expect(owner.journalNeedsDrain).toBe(false);
    expect(device.createBuffer).toHaveBeenCalledWith({size:32,usage:18});
  });
  it('orders injection journal metadata before transport with monotone revisions',()=>{
    const {owner,device,writes,r}=materialFixture3D();owner.add({epoch:7,center:[0,0,0],radius:2,dose01:.5});owner.prepareStep(1,0);
    owner.encodeInjections(device.createCommandEncoder());owner.encodeBeginStep();
    const events=writes.filter(([b,,bytes])=>b===r.uniforms&&new Uint32Array(bytes.buffer)[7]>0).map(([,offset,bytes])=>({offset,words:Array.from(new Uint32Array(bytes.buffer).slice(0,8))}));
    expect(events.map(e=>[e.words[3],e.words[5],e.words[6],e.words[7]])).toEqual([[0,1,1,1],[1,2,2,2]]);
  });
  it('does not double reserve the last available transport revision at encoding',()=>{
    const {owner,device}=materialFixture3D();owner.revision=0xfffffffe;
    owner.prepareStep(1,0);expect(owner.revision).toBe(0xffffffff);
    expect(()=>{owner.encodeInjections(device.createCommandEncoder());owner.encodeBeginStep();owner.encodePublish(device.createCommandEncoder());}).not.toThrow();
    expect(owner.submittedRevision).toBe(0xffffffff);expect(owner.preflight(1,0)).toEqual({ok:false,reason:'budget'});
  });
  it('cleans candidates when any of the three allocation scopes fails',async()=>{
    const {device}=materialFixture3D(),dispose=vi.fn(),candidate={};device.popErrorScope.mockResolvedValueOnce(null).mockResolvedValueOnce({message:'invalid candidate'}).mockResolvedValueOnce(null);
    await expect(checkedMaterialAllocation3D(device,()=>candidate,dispose)).rejects.toThrow('invalid candidate');
    expect(device.pushErrorScope.mock.calls.map((c:any[])=>c[0])).toEqual(['out-of-memory','validation','internal']);expect(device.popErrorScope).toHaveBeenCalledTimes(3);expect(dispose).toHaveBeenCalledWith(candidate);
  });
});
