import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeightfieldRenderer3D } from '../src/heightfieldRender3d';
import { replaceFluidRenderer3D, type FluidRenderer3D } from '../src/fluidRenderer3d';
import { GpuExclusive3D } from '../src/gpuExclusive3d';
import { Render3D } from '../src/render3d';

afterEach(() => vi.restoreAllMocks());
const viewport = { cssWidth: 800, cssHeight: 600, dpr: 1, headless: false };
function fixture() {
  const device = { queue: { onSubmittedWorkDone: vi.fn().mockResolvedValue(undefined) } };
  const config = { device, format: 'bgra8unorm' };
  const ctx = { getConfiguration: () => config, configure: vi.fn() };
  const current = { kind: 'ssfr', canvas: { getContext: () => ctx }, device,
    target: [1, 2, 3], flyEye: null, ssfr: {}, destroy: vi.fn() } as unknown as FluidRenderer3D;
  const next = { ...current, kind: 'heightfield', resize: vi.fn(), attachParticles: vi.fn(), destroy: vi.fn() } as unknown as FluidRenderer3D;
  return { current, next, ctx, config };
}
describe('renderer replacement transaction', () => {
  it('keeps the active renderer and restores the canvas when asset loading fails', async () => {
    const f = fixture();
    vi.spyOn(HeightfieldRenderer3D, 'create').mockRejectedValue(new Error('asset 404'));
    await expect(replaceFluidRenderer3D(f.current, 'heightfield', { particles: {} as GPUBuffer }, viewport)).rejects.toThrow('404');
    expect(f.current.destroy).not.toHaveBeenCalled();
    expect(f.ctx.configure).toHaveBeenCalledWith(f.config);
  });
  it('cleans up the candidate if binding or viewport setup fails', async () => {
    const f = fixture();
    vi.spyOn(HeightfieldRenderer3D, 'create').mockResolvedValue(f.next as HeightfieldRenderer3D);
    vi.mocked(f.next.resize).mockImplementation(() => { throw new Error('resize'); });
    await expect(replaceFluidRenderer3D(f.current, 'heightfield', { particles: {} as GPUBuffer }, viewport)).rejects.toThrow('resize');
    expect(f.next.destroy).toHaveBeenCalledOnce();
    expect(f.current.destroy).not.toHaveBeenCalled();
    expect(f.ctx.configure).toHaveBeenCalledWith(f.config);
  });
  it('destroys a late candidate without restoring an abandoned canvas', async () => {
    const f = fixture(), ac = new AbortController();
    vi.spyOn(HeightfieldRenderer3D, 'create').mockImplementation(async () => {
      ac.abort(); return f.next as HeightfieldRenderer3D;
    });
    await expect(replaceFluidRenderer3D(f.current, 'heightfield', { particles: {} as GPUBuffer }, viewport, ac.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(f.next.destroy).toHaveBeenCalledOnce();
    expect(f.ctx.configure).not.toHaveBeenCalled();
  });
  it('does not touch the canvas when abort happens during queue drain', async () => {
    const f = fixture(), ac = new AbortController();
    let finish!: () => void;
    const queue = new Promise<undefined>(resolve => { finish = () => resolve(undefined); });
    vi.mocked(f.current.device.queue.onSubmittedWorkDone).mockReturnValueOnce(queue);
    const create = vi.spyOn(HeightfieldRenderer3D, 'create');
    const replacement = replaceFluidRenderer3D(f.current, 'heightfield', { particles: {} as GPUBuffer }, viewport, ac.signal);
    ac.abort();
    finish();
    await expect(replacement).rejects.toMatchObject({ name: 'AbortError' });
    expect(create).not.toHaveBeenCalled();
    expect(f.ctx.configure).not.toHaveBeenCalled();
    expect(f.current.destroy).not.toHaveBeenCalled();
  });
  it('refuses the overlap of two resizable target sets before creating the incoming renderer', async () => {
    const f = fixture();
    f.current.ssfrFullResolutionPixelBudget = Number.POSITIVE_INFINITY;
    const create = vi.spyOn(Render3D, 'create');
    await expect(replaceFluidRenderer3D(f.current, 'hybrid', { particles: {} as GPUBuffer }, {
      cssWidth: 2800, cssHeight: 2800, dpr: 1, headless: false,
    })).rejects.toMatchObject({ reason: 'budget' });
    expect(create).not.toHaveBeenCalled();
    expect(f.current.destroy).not.toHaveBeenCalled();
    expect(f.ctx.configure).not.toHaveBeenCalled();
    expect(f.current.device.queue.onSubmittedWorkDone).not.toHaveBeenCalled();
  });
  it('publishes the replacement before a queued capture can observe the renderer', async () => {
    const f = fixture();
    const gate = new GpuExclusive3D();
    let finishCandidate!: (renderer: HeightfieldRenderer3D) => void;
    const candidate = new Promise<HeightfieldRenderer3D>(resolve => { finishCandidate = resolve; });
    vi.spyOn(HeightfieldRenderer3D, 'create').mockReturnValue(candidate);
    let active = f.current;
    const switchWork = (async () => {
      const lease = await gate.acquire('switch');
      try { active = await replaceFluidRenderer3D(active, 'heightfield', { particles: {} as GPUBuffer }, viewport); }
      finally { gate.release(lease); }
    })();
    let captureStarted = false;
    const capture = gate.acquire('capture').then(lease => {
      captureStarted = true;
      const kind = active.kind;
      gate.release(lease);
      return kind;
    });
    await Promise.resolve();
    expect(captureStarted).toBe(false);
    finishCandidate(f.next as HeightfieldRenderer3D);
    await switchWork;
    await expect(capture).resolves.toBe('heightfield');
  });
});
