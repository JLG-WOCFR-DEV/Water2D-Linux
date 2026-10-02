import { describe, expect, it, vi } from 'vitest';
import { Renderer } from '../src/renderer';
import { GpuExclusive3D } from '../src/gpuExclusive3d';
import { checkRenderTargetBudget3D } from '../src/renderTargetAllocation3d';
import type { InkGpuSource2D, InkAppearanceState } from '../src/inkField2d';
import { Sim } from '../src/sim';
import type { PassiveInkCpu, MaterialResult } from '../src/fluidMaterial';

const MiB = 1024 * 1024;
function fixture(appearance = true) {
  const source: InkGpuSource2D = {
    kind: 'gpu', capacity: 12000, width: 100, height: 100, epoch: 7, revision: 3,
    residentBytes: 620288, pv: {} as GPUBuffer, alive: {} as GPUBuffer, material: {} as GPUBuffer,
    profile: { schema: 1, speciesId: 1, reference: 'artistic-dilute',
      absorptionPerUnitAtReference: [.04, .02, .01], diffusionPerSecond: 0 },
  };
  const sim = { get inkMaterialResidentBytes(){return source.residentBytes;},
    withInkRenderSource: <T>(read: (value: InkGpuSource2D) => T): T => read(source) };
  const current = { residentBytes: 9 * MiB, diagnosticBusy: false, destroy: vi.fn() };
  const retired = { residentBytes: 6 * MiB, diagnosticBusy: false, destroy: vi.fn() };
  const state: InkAppearanceState = { requested: appearance, effective: appearance, pending: false,
    epoch: 7, revision: 3, fieldRevision: 1, physicalRevision: 1, geometryRevision: 1, ownerGeneration: 1,
    slabDepthUnits: 22, nodeSpacingUnits: 5.5, residentBytes: appearance ? source.residentBytes + current.residentBytes : 0,
    transitionBytes: 0 };
  const ren = Object.assign(Object.create(Renderer.prototype), {
    _inkState: state, _inkSim: sim, _inkField: appearance ? current : undefined,
    _inkRetired: appearance ? [retired] : [], _inkLock: new GpuExclusive3D(),
    _inkGeneration: 1, _inkClosed: false, _inkLegacyRequired: false, bw: 100, bh: 100,
    _inkMaterialBudgeted:true,
  }) as Renderer;
  return { ren, sim, source, current, retired };
}

describe('M3 material configuration reserves the M2 memory owners', () => {
  it('counts current and retired owners until candidate admission and preserves the field', async () => {
    const { ren, sim, source, current, retired } = fixture();
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const configure = vi.fn(async (budget):Promise<MaterialResult> => {
      expect(budget).toEqual({ externalResidentBytes: 9 * MiB, externalTransitionBytes: 15 * MiB });
      await waiting;
      source.residentBytes += 326000;
      source.revision++;
      return {ok:true,epoch:source.epoch,revision:source.revision};
    });
    const configuring = ren.withInkMaterialConfiguration(sim, configure);
    await Promise.resolve();
    expect(current.destroy).not.toHaveBeenCalled();
    expect(retired.destroy).not.toHaveBeenCalled();
    release();
    await expect(configuring).resolves.toMatchObject({ok:true,revision:4});
    expect(ren.inkField).toBe(current);
    expect(ren.inkAppearance.residentBytes).toBe(9 * MiB + 946288);
    expect(ren.inkAppearance.ownerGeneration).toBe(1);
    expect(retired.destroy).toHaveBeenCalledOnce();
  });

  it('blocks configuration until an actual capture reservation finishes', async () => {
    const { ren, sim } = fixture();
    let release!: () => void;
    const waiting = new Promise<number>(resolve => { release = () => resolve(1); });
    const captured = vi.fn(() => waiting);
    const capture = ren.withInkCapture(captured);
    await Promise.resolve();
    const configure = vi.fn(async ():Promise<MaterialResult> => ({ok:true,epoch:7,revision:3}));
    const configuring = ren.withInkMaterialConfiguration(sim, configure);
    await Promise.resolve();
    expect(captured).toHaveBeenCalledOnce();
    expect(configure).not.toHaveBeenCalled();
    release();
    await expect(capture).resolves.toBe(1);
    await expect(configuring).resolves.toMatchObject({ok:true});
    expect(configure).toHaveBeenCalledOnce();
  });

  it('lets combined budget refusal occur before any candidate allocation', async () => {
    const { ren, sim, current, source } = fixture();
    current.residentBytes = 16 * MiB - source.residentBytes - 100;
    const allocate = vi.fn();
    const before = ren.inkAppearance;
    await expect(ren.withInkMaterialConfiguration(sim, async budget => {
      checkRenderTargetBudget3D(0, budget.externalResidentBytes + source.residentBytes + 326000,
        { candidateBytes: 16 * MiB, transitionBytes: 32 * MiB });
      allocate();
      return {ok:true,epoch:7,revision:3};
    })).rejects.toMatchObject({ reason: 'budget' });
    expect(allocate).not.toHaveBeenCalled();
    expect(ren.inkAppearance).toEqual(before);
    expect(ren.inkField).toBe(current);
  });

  it('accounts for material and capture staging after the ink appearance is off', async () => {
    const { ren, sim, source } = fixture(false);
    await ren.withInkMaterialConfiguration(sim, async () => {
      source.residentBytes = 946288;return {ok:true,epoch:7,revision:3};
    });
    Object.assign(ren, { bw: 2048, bh: 4096 });
    const captured = vi.fn(async () => 1);
    await expect(ren.withInkCapture(captured)).rejects.toMatchObject({ reason: 'budget' });
    expect(captured).not.toHaveBeenCalled();
  });

  it('rejects a capture whose material changed while it waited for the lease', async () => {
    const { ren, source } = fixture();
    const lock = Reflect.get(ren, '_inkLock') as GpuExclusive3D;
    const held = await lock.acquire('material-candidate');
    const captured = vi.fn(async () => 1);
    const capture = ren.withInkCapture(captured);
    source.residentBytes += 326000;
    source.revision++;
    lock.release(held);
    await expect(capture).rejects.toMatchObject({ name: 'AbortError' });
    expect(captured).not.toHaveBeenCalled();
  });

  it('does not call configuration after cancellation while queued', async () => {
    const { ren, sim } = fixture();
    const lock = Reflect.get(ren, '_inkLock') as GpuExclusive3D;
    const held = await lock.acquire('capture-readback');
    const controller = new AbortController();
    const configure = vi.fn(async ():Promise<MaterialResult> => ({ok:true,epoch:7,revision:3}));
    const configuring = ren.withInkMaterialConfiguration(sim, configure, controller.signal);
    controller.abort();
    await expect(configuring).rejects.toMatchObject({ name: 'AbortError' });
    lock.release(held);
    expect(configure).not.toHaveBeenCalled();
  });

  it('keeps a real CPU injection queued when configuration refuses busy', async () => {
    const {ren,source}=fixture();
    const sim=new Sim(600,400);sim.maxN=2;sim.spawn();sim.bodies=[];sim.tap.on=false;
    const enabled=await sim.enablePassiveInk(source.profile);
    if(!enabled.ok)throw new Error(enabled.reason);
    Object.assign(ren,{_inkSim:sim});
    const ink=Reflect.get(sim,'ink') as PassiveInkCpu;
    sim.addInk({epoch:enabled.epoch,center:[sim.px[0],sim.py[0]],radius:1,dose01:.75});
    const before={commands:structuredClone(ink.commands),revision:ink.revision,
      executedRevision:ink.executedRevision,c:ink.concentrationAt(0),profile:structuredClone(ink.profile)};
    const borrow=vi.spyOn(sim,'withInkRenderSource');
    await expect(ren.withInkMaterialConfiguration(sim,budget=>sim.configureInkDiffusion(20,budget)))
      .resolves.toEqual({ok:false,reason:'busy'});
    expect(borrow).not.toHaveBeenCalled();
    expect({commands:ink.commands,revision:ink.revision,executedRevision:ink.executedRevision,
      c:ink.concentrationAt(0),profile:ink.profile}).toEqual(before);
  });

  it('refreshes successful memory metadata without reserving the material source', async () => {
    const {ren,sim,source}=fixture();
    const borrow=vi.spyOn(sim,'withInkRenderSource').mockImplementation(()=>{throw Error('material snapshot owns the lease');});
    await expect(ren.withInkMaterialConfiguration(sim,async()=>{
      source.residentBytes+=326000;return {ok:true,epoch:7,revision:4};
    })).resolves.toMatchObject({ok:true});
    expect(borrow).not.toHaveBeenCalled();
    expect(ren.inkAppearance.residentBytes).toBe(9*MiB+946288);
  });
});
