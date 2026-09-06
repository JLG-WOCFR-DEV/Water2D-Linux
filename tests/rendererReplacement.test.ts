import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeightfieldRenderer3D } from '../src/heightfieldRender3d';
import { replaceFluidRenderer3D, type FluidRenderer3D } from '../src/fluidRenderer3d';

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
});
