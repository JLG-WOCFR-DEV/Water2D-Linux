import { afterEach, describe, expect, it, vi } from 'vitest';
import { BillboardRenderer3D } from '../src/billboardRender3d';
import { Renderer } from '../src/renderer';
import { HeightfieldRenderer3D } from '../src/heightfieldRender3d';
import { Render3D } from '../src/render3d';
import { GpuExclusive3D } from '../src/gpuExclusive3d';
import { createUniformViews } from '../src/gpuParams';
import {
  RenderAllocationError3D, checkRenderTargetBudget3D, configureCanvasSwapchain, ssfrRenderTargetBytes3D,
} from '../src/renderTargetAllocation3d';
import { SSFR_DEFAULTS, SSFR_SIZE } from '../src/ssfr';
import { Sim3D } from '../src/sim3d';

vi.stubGlobal('GPUTextureUsage', { RENDER_ATTACHMENT: 1, TEXTURE_BINDING: 2, COPY_SRC: 4, COPY_DST: 8 });
vi.stubGlobal('GPUBufferUsage', { UNIFORM: 16, STORAGE: 32, COPY_DST: 8, COPY_SRC: 4 });
vi.stubGlobal('GPUShaderStage', { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 });
afterEach(() => vi.restoreAllMocks());

function gpu() {
  const textures: Array<{ destroy: ReturnType<typeof vi.fn>; createView: ReturnType<typeof vi.fn> }> = [];
  const buffers: Array<{ destroy: ReturnType<typeof vi.fn> }> = [];
  const device = {
    limits: { maxTextureDimension2D: 4096 },
    pushErrorScope: vi.fn(),
    popErrorScope: vi.fn().mockResolvedValue(null),
    createTexture: vi.fn(() => {
      const texture = { destroy: vi.fn(), createView: vi.fn(() => ({})) };
      textures.push(texture);
      return texture;
    }),
    createBuffer: vi.fn(() => {
      const buffer = { destroy: vi.fn() };
      buffers.push(buffer);
      return buffer;
    }),
    createBindGroupLayout: vi.fn(() => ({})),
    createPipelineLayout: vi.fn(() => ({})),
    createRenderPipeline: vi.fn(() => ({})),
    createBindGroup: vi.fn(() => ({})),
    queue: { writeBuffer: vi.fn(), writeTexture: vi.fn() },
  };
  const canvas = { width: 0, height: 0 };
  return { device, canvas, textures, buffers };
}

function renderer<T>(prototype: object, f: ReturnType<typeof gpu>): T {
  return Object.assign(Object.create(prototype), {
    device: f.device, canvas: f.canvas, format: 'bgra8unorm',
    bw: 0, bh: 0, cssW: 0, cssH: 0, resolutionLimited: false, offscreen: false, headlessSet: false,
  }) as T;
}

function ssfrFixture(f: ReturnType<typeof gpu>) {
  const r = renderer<Render3D>(Render3D.prototype, f);
  Object.assign(r, {
    ssfrFullResolutionPixelBudget: 500_000, L_blur: {}, sampler: {},
    dirBufH: {}, dirBufV: {}, dirBufCf: {},
    _rebuildShadeBg: vi.fn(), _rebuildWwBg: vi.fn(), _writeNrDir: vi.fn(),
  });
  return r;
}

describe('3D render-target allocation', () => {
  it('charges the complete old plus candidate footprint before attempting allocation', () => {
    expect(ssfrRenderTargetBytes3D(800, 600, 400, 300, 200, 150, false))
      .toBe(60 * 400 * 300 + 24 * 800 * 600 + 16 * 200 * 150);
    expect(() => checkRenderTargetBudget3D(80, 50, { candidateBytes: 60, transitionBytes: 100 }))
      .toThrow(RenderAllocationError3D);
    expect(() => checkRenderTargetBudget3D(80, 50, { candidateBytes: 60, transitionBytes: 140 }))
      .not.toThrow();
  });

  it('keeps billboard targets and canvas until the late validation result succeeds', async () => {
    const f = gpu();
    const r = renderer<BillboardRenderer3D>(BillboardRenderer3D.prototype, f);
    await r.resize(320, 180, 1);
    const old = f.textures[0];
    let finish!: (error: GPUError | null) => void;
    f.device.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = r.resize(640, 360, 1);
    expect(r.bw).toBe(320);
    expect(f.canvas.width).toBe(320);
    expect(old.destroy).not.toHaveBeenCalled();
    finish(null);
    await pending;
    expect(r.bw).toBe(640);
    expect(f.canvas.width).toBe(640);
    expect(old.destroy).toHaveBeenCalledOnce();
    const count = f.device.createTexture.mock.calls.length;
    await r.resize(640, 360, 1);
    expect(f.device.createTexture).toHaveBeenCalledTimes(count);
  });

  it('rolls back a late OOM and an abort while scopes settle', async () => {
    const f = gpu();
    const r = renderer<BillboardRenderer3D>(BillboardRenderer3D.prototype, f);
    await r.resize(320, 180, 1);
    const old = f.textures[0];
    f.device.popErrorScope.mockResolvedValueOnce(null).mockResolvedValueOnce({ message: 'exhausted' });
    await expect(r.resize(640, 360, 1)).rejects.toMatchObject({ reason: 'out-of-memory' });
    expect(r.bw).toBe(320);
    expect(old.destroy).not.toHaveBeenCalled();
    expect(f.textures.at(-1)?.destroy).toHaveBeenCalledOnce();

    const ac = new AbortController();
    let finish!: (value: null) => void;
    f.device.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = r.resize(640, 360, 1, ac.signal);
    ac.abort();
    finish(null);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(r.bw).toBe(320);
    expect(f.textures.at(-1)?.destroy).toHaveBeenCalledOnce();
  });

  it('cleans validation errors and waits for both scopes even if one rejects', async () => {
    const f = gpu();
    const r = renderer<BillboardRenderer3D>(BillboardRenderer3D.prototype, f);
    await r.resize(320, 180, 1);
    f.device.popErrorScope.mockResolvedValueOnce({ message: 'invalid target' }).mockResolvedValueOnce(null);
    await expect(r.resize(640, 360, 1)).rejects.toMatchObject({ reason: 'validation' });
    expect(f.textures.at(-1)?.destroy).toHaveBeenCalledOnce();
    expect(r.bw).toBe(320);

    let finish!: (value: null) => void;
    f.device.popErrorScope.mockRejectedValueOnce(new Error('device lost'))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = r.resize(640, 360, 1);
    const candidate = f.textures.at(-1)!;
    await Promise.resolve();
    expect(candidate.destroy).not.toHaveBeenCalled();
    finish(null);
    await expect(pending).rejects.toThrow('device lost');
    expect(candidate.destroy).toHaveBeenCalledOnce();
    expect(r.bw).toBe(320);
  });

  it('holds capture behind the resize owner until GPU scopes settle', async () => {
    const f = gpu();
    const r = renderer<BillboardRenderer3D>(BillboardRenderer3D.prototype, f);
    const gate = new GpuExclusive3D();
    const lease = await gate.acquire('resize');
    let finish!: (value: null) => void;
    f.device.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const resizing = r.resize(320, 180, 1).finally(() => gate.release(lease));
    let captureStarted = false;
    const capture = gate.acquire('capture').then(owner => {
      captureStarted = true;
      gate.release(owner);
    });
    await Promise.resolve();
    expect(captureStarted).toBe(false);
    finish(null);
    await resizing;
    await capture;
    expect(captureStarted).toBe(true);
    expect(r.bw).toBe(320);
  });

  it('cleans partial heightfield candidates on a texture exception', async () => {
    const f = gpu();
    const r = renderer<HeightfieldRenderer3D>(HeightfieldRenderer3D.prototype, f);
    await r.resize(320, 180, 1);
    const old = f.textures.slice(0, 3);
    const original = f.device.createTexture.getMockImplementation()!;
    let calls = 0;
    f.device.createTexture.mockImplementation((...args: Parameters<typeof original>) => {
      if (++calls === 2) throw new Error('createTexture failed');
      return original(...args);
    });
    await expect(r.resize(640, 360, 1)).rejects.toThrow('createTexture failed');
    expect(r.bw).toBe(320);
    expect(f.canvas.width).toBe(320);
    for (const texture of old) expect(texture.destroy).not.toHaveBeenCalled();
    expect(f.textures.at(-1)?.destroy).toHaveBeenCalledOnce();
    expect(f.device.popErrorScope).toHaveBeenCalledTimes(4);
  });

  it('keeps SSFR history on bindgroup failure and publishes only after all scopes settle', async () => {
    const f = gpu();
    const r = ssfrFixture(f);
    await r.resize(320, 180, 1);
    const old = f.textures.slice();
    const oldHistory = r.historyColor;
    r.temporalValid = true;
    r.temporalFrame = 17;
    f.device.createBindGroup.mockImplementationOnce(() => { throw new Error('bindgroup'); });
    await expect(r.resize(640, 360, 1)).rejects.toThrow('bindgroup');
    expect(r.bw).toBe(320);
    expect(r.historyColor).toBe(oldHistory);
    expect(r.temporalValid).toBe(true);
    expect(r.temporalFrame).toBe(17);
    for (const texture of old) expect(texture.destroy).not.toHaveBeenCalled();
    for (const texture of f.textures.slice(old.length)) expect(texture.destroy).toHaveBeenCalledOnce();
    await r.resize(640, 360, 1);
    expect(r.bw).toBe(640);
    for (const texture of old) expect(texture.destroy).toHaveBeenCalledOnce();
  });

  it('refuses an oversized full-resolution SSFR set before creating any target', async () => {
    const f = gpu();
    const r = ssfrFixture(f);
    await r.resize(320, 180, 1);
    const prior = f.device.createTexture.mock.calls.length;
    r.ssfrFullResolutionPixelBudget = Infinity;
    await expect(r.resize(3200, 2500, 1)).rejects.toMatchObject({ reason: 'budget' });
    expect(f.device.createTexture).toHaveBeenCalledTimes(prior);
    expect(r.bw).toBe(320);
    expect(f.canvas.width).toBe(320);
  });

  it('publishes a headless billboard target only after the scopes settle', async () => {
    const f = gpu();
    const r = renderer<BillboardRenderer3D>(BillboardRenderer3D.prototype, f);
    await r.resize(320, 180, 1);
    const depth = f.textures[0];
    let finish!: (error: GPUError | null) => void;
    f.device.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = r.setHeadless();
    expect(r.headlessSet).toBe(false);
    expect(depth.destroy).not.toHaveBeenCalled();
    finish(null);
    await pending;
    expect(r.headlessSet).toBe(true);
    expect(depth.destroy).not.toHaveBeenCalled();
    const count = f.device.createTexture.mock.calls.length;
    await r.setHeadless();
    expect(f.device.createTexture).toHaveBeenCalledTimes(count);

    const again = gpu();
    const failed = renderer<BillboardRenderer3D>(BillboardRenderer3D.prototype, again);
    await failed.resize(320, 180, 1);
    const kept = again.textures[0];
    again.device.popErrorScope.mockResolvedValueOnce(null).mockResolvedValueOnce({ message: 'exhausted' });
    await expect(failed.setHeadless()).rejects.toMatchObject({ reason: 'out-of-memory' });
    expect(failed.headlessSet).toBe(false);
    expect(kept.destroy).not.toHaveBeenCalled();
    expect(again.textures.at(-1)?.destroy).toHaveBeenCalledOnce();
  });

  it('keeps the heightfield target when headless validation fails or the caller aborts', async () => {
    const f = gpu();
    const r = renderer<HeightfieldRenderer3D>(HeightfieldRenderer3D.prototype, f);
    await r.resize(320, 180, 1);
    const published = f.textures.slice();
    f.device.popErrorScope.mockResolvedValueOnce({ message: 'invalid target' }).mockResolvedValueOnce(null);
    await expect(r.setHeadless()).rejects.toMatchObject({ reason: 'validation' });
    expect(r.headlessSet).toBe(false);
    for (const texture of published) expect(texture.destroy).not.toHaveBeenCalled();
    expect(f.textures.at(-1)?.destroy).toHaveBeenCalledOnce();

    const ac = new AbortController();
    let finish!: (value: null) => void;
    f.device.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = r.setHeadless(ac.signal);
    ac.abort();
    finish(null);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(r.headlessSet).toBe(false);
    for (const texture of published) expect(texture.destroy).not.toHaveBeenCalled();
  });

  it('refuses an SSFR headless target before creating it when the same-renderer budget is exceeded', async () => {
    const f = gpu();
    const r = ssfrFixture(f);
    r.ssfrFullResolutionPixelBudget = Infinity;
    await r.resize(2200, 2100, 1);
    const prior = f.device.createTexture.mock.calls.length;
    await expect(r.setHeadless()).rejects.toMatchObject({ reason: 'budget' });
    expect(f.device.createTexture).toHaveBeenCalledTimes(prior);
    expect(r.headlessSet).toBe(false);
    expect(r.offscreen).toBe(false);
  });

  it('publishes SSFR IBL textures only after both scopes settle', async () => {
    const f = gpu();
    const r = ssfrFixture(f);
    let finish!: (error: GPUError | null) => void;
    f.device.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = r.allocateFixedTextures();
    expect(r.iblSpecTex).toBeUndefined();
    finish(null);
    await pending;
    expect(r.iblSpecTex).toBe(f.textures[0]);
    expect(r.iblIrrTex).toBe(f.textures[1]);
    const count = f.device.createTexture.mock.calls.length;
    await r.allocateFixedTextures();
    expect(f.device.createTexture).toHaveBeenCalledTimes(count);

    const again = gpu();
    const failed = ssfrFixture(again);
    const original = again.device.createTexture.getMockImplementation()!;
    let calls = 0;
    again.device.createTexture.mockImplementation((...args: Parameters<typeof original>) => {
      if (++calls === 2) throw new Error('ibl failed');
      return original(...args);
    });
    await expect(failed.allocateFixedTextures()).rejects.toThrow('ibl failed');
    expect(failed.iblSpecTex).toBeUndefined();
    expect(failed.iblIrrTex).toBeUndefined();
    expect(again.textures[0]?.destroy).toHaveBeenCalledOnce();
  });

  it('drops every fixed heightfield texture when validation fails late', async () => {
    const f = gpu();
    const r = renderer<HeightfieldRenderer3D>(HeightfieldRenderer3D.prototype, f);
    f.device.popErrorScope.mockResolvedValueOnce({ message: 'invalid ibl' }).mockResolvedValueOnce(null);
    await expect(r.allocateFixedTextures()).rejects.toMatchObject({ reason: 'validation' });
    const published = r as unknown as { causticTexture?: GPUTexture; iblSpecTex?: GPUTexture };
    expect(published.causticTexture).toBeUndefined();
    expect(published.iblSpecTex).toBeUndefined();
    expect(f.textures).toHaveLength(5);
    for (const texture of f.textures) expect(texture.destroy).toHaveBeenCalledOnce();
  });

  it('publishes billboard buffers only after the scopes settle', async () => {
    const f = gpu();
    const r = renderer<BillboardRenderer3D>(BillboardRenderer3D.prototype, f);
    let finish!: (error: GPUError | null) => void;
    f.device.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = r.allocateOwnedBuffers();
    const view = r as unknown as { cameraBuffer?: GPUBuffer };
    expect(view.cameraBuffer).toBeUndefined();
    finish(null);
    await pending;
    expect(view.cameraBuffer).toBe(f.buffers[0]);
    const count = f.device.createBuffer.mock.calls.length;
    await r.allocateOwnedBuffers();
    expect(f.device.createBuffer).toHaveBeenCalledTimes(count);

    const again = gpu();
    const failed = renderer<BillboardRenderer3D>(BillboardRenderer3D.prototype, again);
    again.device.popErrorScope.mockResolvedValueOnce(null).mockResolvedValueOnce({ message: 'exhausted' });
    await expect(failed.allocateOwnedBuffers()).rejects.toMatchObject({ reason: 'out-of-memory' });
    expect((failed as unknown as { cameraBuffer?: GPUBuffer }).cameraBuffer).toBeUndefined();
    for (const buffer of again.buffers) expect(buffer.destroy).toHaveBeenCalledOnce();
  });

  it('drops SSFR owned buffers when a later creation throws', async () => {
    const f = gpu();
    const r = ssfrFixture(f);
    r.ssfr = { ...SSFR_DEFAULTS };
    r.ptR = 15;
    r.wallAdhesion = 1;
    r._ssfrViews = createUniformViews(SSFR_SIZE);
    const original = f.device.createBuffer.getMockImplementation()!;
    let calls = 0;
    f.device.createBuffer.mockImplementation((...args: Parameters<typeof original>) => {
      if (++calls === 4) throw new Error('buffer failed');
      return original(...args);
    });
    await expect(r.allocateOwnedBuffers()).rejects.toThrow('buffer failed');
    expect(r.r3pBuf).toBeUndefined();
    expect(r.sphBufBody).toBeUndefined();
    expect(f.buffers).toHaveLength(3);
    for (const buffer of f.buffers) expect(buffer.destroy).toHaveBeenCalledOnce();
  });

  it('keeps the first working swapchain configuration and drops a rejected one', async () => {
    const f = gpu();
    const context = { configure: vi.fn(), unconfigure: vi.fn() };
    const config = { device: f.device, format: 'bgra8unorm', alphaMode: 'opaque' } as unknown as GPUCanvasConfiguration;
    await expect(configureCanvasSwapchain(f.device as unknown as GPUDevice, context as unknown as GPUCanvasContext, [config])).resolves.toBe(0);
    expect(context.configure).toHaveBeenCalledOnce();
    expect(context.unconfigure).not.toHaveBeenCalled();

    const again = gpu();
    const fallback = { configure: vi.fn(), unconfigure: vi.fn() };
    again.device.popErrorScope.mockResolvedValueOnce({ message: 'usage' }).mockResolvedValueOnce(null);
    await expect(configureCanvasSwapchain(
      again.device as unknown as GPUDevice,
      fallback as unknown as GPUCanvasContext,
      [config, config],
    )).resolves.toBe(1);
    expect(fallback.configure).toHaveBeenCalledTimes(2);
    expect(fallback.unconfigure).toHaveBeenCalledOnce();

    const refused = gpu();
    const dead = { configure: vi.fn(), unconfigure: vi.fn() };
    let scope = 0;
    refused.device.popErrorScope.mockImplementation(() => Promise.resolve(scope++ % 2 === 0 ? { message: 'usage' } : null));
    await expect(configureCanvasSwapchain(
      refused.device as unknown as GPUDevice,
      dead as unknown as GPUCanvasContext,
      [config],
    )).rejects.toMatchObject({ reason: 'validation' });
    expect(dead.unconfigure).toHaveBeenCalledOnce();
  });

  it('configures the 2D swapchain before compiling pipelines', async () => {
    const refused = gpu();
    const context = { configure: vi.fn(), unconfigure: vi.fn() };
    const renderer = Object.assign(Object.create(Renderer.prototype), {
      device: refused.device, ctx: context, format: 'bgra8unorm',
      _gpuProfiler: { allocate: async () => {} },
      mkModule: vi.fn(() => { throw new Error('compile'); }),
    }) as Renderer;
    let scope = 0;
    refused.device.popErrorScope.mockImplementation(() => Promise.resolve(scope++ % 2 === 0 ? { message: 'usage' } : null));
    await expect(renderer.initPipelines()).rejects.toMatchObject({ reason: 'validation' });
    expect(context.unconfigure).toHaveBeenCalledOnce();
    expect(renderer.mkModule).not.toHaveBeenCalled();
    expect(refused.device.createBuffer).not.toHaveBeenCalled();
    expect(refused.device.createTexture).not.toHaveBeenCalled();

    const ready = gpu();
    const live = { configure: vi.fn(), unconfigure: vi.fn() };
    const next = Object.assign(Object.create(Renderer.prototype), {
      device: ready.device, ctx: live, format: 'bgra8unorm',
      _gpuProfiler: { allocate: async () => {} },
      mkModule: vi.fn(() => { throw new Error('compile'); }),
    }) as Renderer;
    await expect(next.initPipelines()).rejects.toThrow('compile');
    expect(live.configure).toHaveBeenCalledOnce();
    expect(live.unconfigure).not.toHaveBeenCalled();
    expect(ready.device.createBuffer).not.toHaveBeenCalled();
    expect(ready.device.createTexture).not.toHaveBeenCalled();
  });

  it('keeps a billboard pipeline unpublished when validation fails', async () => {
    const f = gpu();
    const r = renderer<BillboardRenderer3D>(BillboardRenderer3D.prototype, f);
    f.device.popErrorScope.mockResolvedValueOnce({ message: 'bad pipeline' }).mockResolvedValueOnce(null);
    await expect(r.allocatePipelines({} as GPUShaderModule)).rejects.toMatchObject({ reason: 'validation' });
    expect((r as unknown as { pipeline?: GPURenderPipeline }).pipeline).toBeUndefined();
    expect(f.device.createRenderPipeline).toHaveBeenCalledOnce();

    f.device.popErrorScope.mockResolvedValue(null);
    await r.allocatePipelines({} as GPUShaderModule);
    const count = f.device.createRenderPipeline.mock.calls.length;
    await r.allocatePipelines({} as GPUShaderModule);
    expect(f.device.createRenderPipeline).toHaveBeenCalledTimes(count);
  });

  it('cleans the entire SSFR candidate if a texture view fails', async () => {
    const f = gpu();
    const r = ssfrFixture(f);
    await r.resize(320, 180, 1);
    const old = f.textures.slice();
    f.device.createTexture.mockImplementationOnce(() => {
      const texture = { destroy: vi.fn(), createView: vi.fn(() => { throw new Error('view'); }) };
      f.textures.push(texture);
      return texture;
    });
    await expect(r.resize(640, 360, 1)).rejects.toThrow('view');
    expect(r.bw).toBe(320);
    for (const texture of old) expect(texture.destroy).not.toHaveBeenCalled();
    for (const texture of f.textures.slice(old.length)) expect(texture.destroy).toHaveBeenCalledOnce();
  });

  it('publishes Sim3D buffers only after the scopes settle', async () => {
    const f = gpu();
    const sim = Object.assign(Object.create(Sim3D.prototype), {
      device: f.device, CAP: 256, aniso: false, flex: false,
    }) as Sim3D;
    let finish!: (error: GPUError | null) => void;
    f.device.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = sim.allocateSimulationBuffers();
    expect(sim.pvBuf).toBeUndefined();
    expect(sim.paramsBuf).toBeUndefined();
    finish(null);
    await pending;
    expect(sim.pvBuf).toBe(f.buffers[0]);
    expect(sim._stageB).toBe(f.buffers.at(-1));
    const count = f.device.createBuffer.mock.calls.length;
    await sim.allocateSimulationBuffers();
    expect(f.device.createBuffer).toHaveBeenCalledTimes(count);

    const again = gpu();
    const failed = Object.assign(Object.create(Sim3D.prototype), {
      device: again.device, CAP: 256, aniso: false, flex: false,
    }) as Sim3D;
    again.device.popErrorScope.mockResolvedValueOnce(null).mockResolvedValueOnce({ message: 'exhausted' });
    await expect(failed.allocateSimulationBuffers()).rejects.toMatchObject({ reason: 'out-of-memory' });
    expect(failed.pvBuf).toBeUndefined();
    expect(failed._stageB).toBeUndefined();
    for (const buffer of again.buffers) expect(buffer.destroy).toHaveBeenCalledOnce();
  });

  it('publishes the 3D grid only after the scopes settle and keeps the previous grid', async () => {
    const box = { boxMin: [-28, 0, -28] as [number, number, number], boxMax: [28, 28, 28] as [number, number, number] };
    const f = gpu();
    const old = { destroy: vi.fn() };
    const sim = Object.assign(Object.create(Sim3D.prototype), {
      device: f.device, ...box, _nc: 1, gw: 1, gh: 1, gz: 1,
      _gcount: old, _gstart: old, _gcur: old, _gridScanLevels: [],
      _buildEntries: vi.fn(),
    }) as Sim3D;
    let finish!: (error: GPUError | null) => void;
    f.device.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = sim.regrid();
    expect(sim._nc).toBe(1);
    expect(sim._gcount).toBe(old);
    finish(null);
    await pending;
    expect(sim._nc).toBe(18);
    expect(sim._gcount).toBe(f.buffers[0]);
    expect(old.destroy).toHaveBeenCalledOnce();
    const count = f.device.createBuffer.mock.calls.length;
    await sim.regrid();
    expect(f.device.createBuffer).toHaveBeenCalledTimes(count);
    expect(sim._buildEntries).toHaveBeenCalledOnce();

    const again = gpu();
    const kept = { destroy: vi.fn() };
    const failed = Object.assign(Object.create(Sim3D.prototype), {
      device: again.device, ...box, _nc: 1, gw: 1, gh: 1, gz: 1,
      _gcount: kept, _gstart: kept, _gcur: kept, _gridScanLevels: [],
      _buildEntries: vi.fn(),
    }) as Sim3D;
    again.device.popErrorScope.mockResolvedValueOnce(null).mockResolvedValueOnce({ message: 'exhausted' });
    await failed.regrid();
    expect(failed._nc).toBe(1);
    expect(failed._gcount).toBe(kept);
    expect(kept.destroy).not.toHaveBeenCalled();
    expect(failed.lastErr).toContain('exhausted');
    expect(failed._buildEntries).not.toHaveBeenCalled();
    for (const buffer of again.buffers) expect(buffer.destroy).toHaveBeenCalledOnce();
  });
});
