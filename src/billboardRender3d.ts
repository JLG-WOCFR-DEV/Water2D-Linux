import { GpuPassProfiler, type GpuPassTiming } from './gpuProfiler';
import { billboardRenderTargetBytes3D, checkedRenderTargetAllocation3D, checkRenderTargetBudget3D, configureCanvasSwapchain } from './renderTargetAllocation3d';
import { fitRenderSize } from './renderSafety';
import { camBasis, ssfrParticleLod, writeR3P, type SsfrParticleLod } from './render3d';
import { SSFR_DEFAULTS, type SsfrTerms } from './ssfr';
import type { FluidRenderer3D } from './fluidRenderer3d';
import { perspectiveViewProjection3D } from './camera3d';
import { WhitewaterOverlay3D } from './whitewaterOverlay3d';

export const billboardFluidProgram = /* wgsl */`
struct R3P {
  vp: mat4x4f,
  eyeTan: vec4f,
  rightAspect: vec4f,
  upCanvasW: vec4f,
  fwdCanvasH: vec4f,
}
struct BillboardParams { values: vec4f }
@group(0) @binding(0) var<uniform> camera: R3P;
@group(0) @binding(1) var<uniform> params: BillboardParams;
@group(0) @binding(2) var<storage, read> particles: array<vec4f>;
@group(0) @binding(3) var<storage, read> selectedIndices: array<u32>;

struct VertexOut {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) world: vec3f,
}

@vertex fn vs(@builtin(vertex_index) vertexIndex: u32,
              @builtin(instance_index) instanceIndex: u32) -> VertexOut {
  let corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0)
  );
  let stride = max(1u, u32(params.values.y));
  let useSelection = params.values.w > 0.5;
  var sourceIndex = instanceIndex * stride;
  if (useSelection) { sourceIndex = selectedIndices[instanceIndex] & 0x3fffffffu; }
  let center = particles[sourceIndex].xyz;
  let uv = corners[vertexIndex];
  let radius = params.values.x;
  let world = center + (camera.rightAspect.xyz * uv.x + camera.upCanvasW.xyz * uv.y) * radius;
  var out: VertexOut;
  out.position = camera.vp * vec4f(world, 1.0);
  out.uv = uv;
  out.world = world;
  return out;
}

@fragment fn fs(in: VertexOut) -> @location(0) vec4f {
  let rr = dot(in.uv, in.uv);
  if (rr > 1.0) { discard; }
  let sphereZ = sqrt(max(0.0, 1.0 - rr));
  let normal = normalize(
    camera.rightAspect.xyz * in.uv.x + camera.upCanvasW.xyz * in.uv.y - camera.fwdCanvasH.xyz * sphereZ
  );
  let view = normalize(camera.eyeTan.xyz - in.world);
  let light = normalize(vec3f(-0.45, 0.82, 0.35));
  let halfVector = normalize(light + view);
  let fresnel = pow(1.0 - max(dot(normal, view), 0.0), 5.0);
  let diffuse = 0.18 + 0.48 * max(dot(normal, light), 0.0);
  let specular = pow(max(dot(normal, halfVector), 0.0), 72.0);
  let deep = vec3f(0.015, 0.18, 0.31);
  let shallow = vec3f(0.05, 0.52, 0.74);
  let water = mix(deep, shallow, diffuse) + vec3f(0.75, 0.92, 1.0) * (0.5 * fresnel + 0.8 * specular);
  return vec4f(water, 1.0);
}`;

/** Renderer direct de particules, analogue au mode Particles de Jean Timex. */
export class BillboardRenderer3D implements FluidRenderer3D {
  readonly kind = 'billboard' as const;
  readonly canvas: HTMLCanvasElement;
  readonly device: GPUDevice;
  readonly ctx: GPUCanvasContext;
  readonly format: GPUTextureFormat;
  lastErr: string | null = null;
  ptR = 15;
  wallAdhesion = 0.45;
  blurIterations = 2;
  cfIterations = 3;
  ssfr: SsfrTerms = { ...SSFR_DEFAULTS };
  yaw = 0.7;
  pitch = -0.45;
  dist = 900;
  target: [number, number, number] = [0, 110, 0];
  flyEye: [number, number, number] | null = null;
  cssW = 0;
  cssH = 0;
  bw = 0;
  bh = 0;
  resolutionLimited = false;
  ssfrFullResolutionPixelBudget = 500_000;
  particleLodStrideOverride = 0;
  lastParticleLod: SsfrParticleLod = ssfrParticleLod(0);
  bloomAmt = 0.6;
  bloomOk = false;
  indirectBuf: GPUBuffer | null = null;
  headlessSet = false;
  frameColorTex: GPUTexture | null = null;
  _renderPassCount = 0;

  private readonly profiler: GpuPassProfiler;
  private cameraBuffer!: GPUBuffer;
  private paramsBuffer!: GPUBuffer;
  private dummyIndexBuffer!: GPUBuffer;
  private particleBuffer?: GPUBuffer;
  private surfaceIndexBuffer?: GPUBuffer;
  private surfaceSelectedCount = 0;
  private surfaceParticleCount = 0;
  private surfaceInteriorStride = 1;
  private layout!: GPUBindGroupLayout;
  private pipeline!: GPURenderPipeline;
  private bindGroup?: GPUBindGroup;
  private whitewaterBuffer?: GPUBuffer;
  private whitewater?: WhitewaterOverlay3D;
  private depthTexture?: GPUTexture;
  private offscreenTexture?: GPUTexture;
  private offscreen = false;
  private readonly cameraData = new Float32Array(32);
  private readonly paramsData = new Float32Array(4);
  private readonly view = new Float32Array(16);
  private readonly projection = new Float32Array(16);
  private readonly vp = new Float32Array(16);
  private readonly deviceErrorHandler: (event: GPUUncapturedErrorEvent) => void;

  static async create(canvas: HTMLCanvasElement, device: GPUDevice): Promise<BillboardRenderer3D> {
    const renderer = new BillboardRenderer3D(canvas, device);
    try { await renderer.init(); } catch (error) { renderer.destroy(); throw error; }
    return renderer;
  }

  constructor(canvas: HTMLCanvasElement, device: GPUDevice) {
    this.canvas = canvas;
    this.device = device;
    this.profiler = new GpuPassProfiler(device, 8);
    this.ctx = canvas.getContext('webgpu') as GPUCanvasContext;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.deviceErrorHandler = event => {
      this.lastErr = (event.error && event.error.message) || String(event.error || event);
    };
    device.addEventListener?.('uncapturederror', this.deviceErrorHandler);
  }

  private async init(): Promise<void> {
    await this.profiler.allocate();
    await configureCanvasSwapchain(this.device, this.ctx, [{
      device: this.device, format: this.format, alphaMode: 'opaque',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    }]);
    const shader = this.device.createShaderModule({ label: 'billboard.fluid', code: billboardFluidProgram });
    const info = await shader.getCompilationInfo();
    const error = info.messages.find(message => message.type === 'error');
    if (error) throw new Error(`billboard ${error.lineNum}:${error.linePos} ${error.message}`);
    await this.allocateOwnedBuffers();
    await this.allocatePipelines(shader);
  }

  /** Pipeline du billboard. Pas de plafond en octets. */
  async allocatePipelines(shader: GPUShaderModule, signal?: AbortSignal): Promise<void> {
    if (this.pipeline) return;
    signal?.throwIfAborted();
    const pipelines = await checkedRenderTargetAllocation3D(this.device, () => {
      const layout = this.device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
        { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ] });
      const pipeline = this.device.createRenderPipeline({
        label: 'billboard.fluid',
        layout: this.device.createPipelineLayout({ bindGroupLayouts: [layout] }),
        vertex: { module: shader, entryPoint: 'vs' },
        fragment: { module: shader, entryPoint: 'fs', targets: [{ format: this.format }] },
        primitive: { topology: 'triangle-list' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
      });
      return { layout, pipeline };
    }, () => {}, signal);
    this.layout = pipelines.layout;
    this.pipeline = pipelines.pipeline;
  }

  /** Buffers propres au billboard. Hors plafond 384/768 et hors buffers de simulation. */
  async allocateOwnedBuffers(signal?: AbortSignal): Promise<void> {
    if (this.cameraBuffer && this.paramsBuffer && this.dummyIndexBuffer) return;
    signal?.throwIfAborted();
    const created: GPUBuffer[] = [];
    const make = (descriptor: GPUBufferDescriptor): GPUBuffer => {
      const buffer = this.device.createBuffer(descriptor);
      created.push(buffer);
      return buffer;
    };
    const uniformUsage = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    const owned = await checkedRenderTargetAllocation3D(this.device, () => ({
      cameraBuffer: make({ size: 128, usage: uniformUsage }),
      paramsBuffer: make({ size: 16, usage: uniformUsage }),
      dummyIndexBuffer: make({
        size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      }),
    }), () => { for (const buffer of created) buffer.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) { for (const buffer of created) buffer.destroy(); throw error; }
    this.cameraBuffer = owned.cameraBuffer;
    this.paramsBuffer = owned.paramsBuffer;
    this.dummyIndexBuffer = owned.dummyIndexBuffer;
  }

  async resize(cssW: number, cssH: number, dpr: number, signal?: AbortSignal): Promise<void> {
    const fitted = fitRenderSize(cssW, cssH, dpr, this.device.limits.maxTextureDimension2D);
    signal?.throwIfAborted();
    if (this.bw === fitted.width && this.bh === fitted.height) {
      this.cssW = fitted.cssWidth; this.cssH = fitted.cssHeight;
      this.resolutionLimited = fitted.limited;
      return;
    }
    const bw = fitted.width, bh = fitted.height;
    checkRenderTargetBudget3D(
      this.bw ? billboardRenderTargetBytes3D(this.bw, this.bh, this.offscreen) : 0,
      billboardRenderTargetBytes3D(bw, bh, this.offscreen),
    );
    const old = [this.depthTexture, this.offscreenTexture];
    const created: GPUTexture[] = [];
    const make = (descriptor: GPUTextureDescriptor) => {
      const texture = this.device.createTexture(descriptor);
      created.push(texture);
      return texture;
    };
    const candidate = await checkedRenderTargetAllocation3D(this.device, () => ({
      depth: make({ size: [bw, bh], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT }),
      offscreen: this.offscreen ? make({
        size: [bw, bh], format: this.format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      }) : undefined,
    }), () => { for (const texture of created) texture.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) { for (const texture of created) texture.destroy(); throw error; }
    this.depthTexture = candidate.depth;
    this.offscreenTexture = candidate.offscreen;
    this.cssW = fitted.cssWidth; this.cssH = fitted.cssHeight;
    this.resolutionLimited = fitted.limited;
    this.bw = bw; this.bh = bh;
    this.canvas.width = bw; this.canvas.height = bh;
    for (const texture of old) texture?.destroy();
  }

  attachParticles(buffer: GPUBuffer): void { this.particleBuffer = buffer; this.rebuildBindGroup(); }
  attachBodies(_buffer: GPUBuffer): void {}
  attachWhitewater(buffer: GPUBuffer): void {
    this.whitewaterBuffer = buffer;
    this.whitewater?.attach(buffer);
  }
  attachSolids(_buffer: GPUBuffer): void {}
  attachRocks(_buffer: GPUBuffer): void {}
  attachAniso(_buffer: GPUBuffer): void {}
  attachSurfaceSelection(indexBuffer: GPUBuffer, _indirectBuffer: GPUBuffer): void {
    this.surfaceIndexBuffer = indexBuffer;
    this.rebuildBindGroup();
  }

  setSurfaceSelectionCounts(selectedCount: number, surfaceCount: number, interiorStride: number): void {
    this.surfaceSelectedCount = Math.max(0, Math.trunc(selectedCount) || 0);
    this.surfaceParticleCount = Math.max(0, Math.trunc(surfaceCount) || 0);
    this.surfaceInteriorStride = [8, 16, 32].includes(Math.trunc(interiorStride))
      ? Math.trunc(interiorStride)
      : 1;
  }

  async setHeadless(signal?: AbortSignal): Promise<void> {
    if (this.bw < 8 || this.bh < 8) throw new Error('setHeadless doit être appelé après resize');
    signal?.throwIfAborted();
    if (this.offscreen && this.offscreenTexture) {
      this.headlessSet = true;
      return;
    }
    checkRenderTargetBudget3D(
      billboardRenderTargetBytes3D(this.bw, this.bh, false),
      billboardRenderTargetBytes3D(this.bw, this.bh, true),
    );
    const previous = this.offscreenTexture;
    const created: GPUTexture[] = [];
    const candidate = await checkedRenderTargetAllocation3D(this.device, () => {
      const texture = this.makeOffscreenTexture();
      created.push(texture);
      return texture;
    }, () => { for (const texture of created) texture.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) { candidate.destroy(); throw error; }
    this.offscreenTexture = candidate;
    this.offscreen = true;
    this.headlessSet = true;
    if (previous && previous !== candidate) previous.destroy();
  }

  setLights(_data: Float32Array, _count: number): void {}

  frame(count: number, _time: number, _env: Float32Array<ArrayBuffer> | null, maxPass = 99): void {
    if (!this.bindGroup || !this.depthTexture || this.bw < 1 || this.bh < 1 || maxPass < 1) return;
    const useSurfaceSelection = this.particleLodStrideOverride === 0
      && count > 32_000
      && !!this.surfaceIndexBuffer
      && this.surfaceSelectedCount > 0;
    const lod = ssfrParticleLod(count, this.particleLodStrideOverride, useSurfaceSelection ? {
      selectedCount: this.surfaceSelectedCount,
      surfaceCount: this.surfaceParticleCount,
      interiorStride: this.surfaceInteriorStride,
    } : null);
    this.lastParticleLod = lod;
    const camera = this._camBasis();
    const tanF = Math.tan(50 * Math.PI / 360);
    const vp = perspectiveViewProjection3D(camera, this.bw / this.bh, tanF, this.view, this.projection, this.vp);
    writeR3P(this.cameraData, vp, camera, tanF, this.bw / this.bh, this.bw, this.bh);
    // Debug particles stay individually readable at the nominal 16-unit spacing.
    // Keep ptR itself untouched so returning to the liquid restores its settings.
    this.paramsData.set([this.ptR * 0.35 * lod.radiusScale, lod.stride, count, lod.mode === 'surface' ? 1 : 0]);
    this.device.queue.writeBuffer(this.cameraBuffer, 0, this.cameraData);
    this.device.queue.writeBuffer(this.paramsBuffer, 0, this.paramsData);
    const encoder = this.device.createCommandEncoder();
    this.profiler.beginFrame();
    const colorTexture = this.offscreen ? this.offscreenTexture! : this.ctx.getCurrentTexture();
    this.frameColorTex = colorTexture;
    const pass = encoder.beginRenderPass(this.profiler.renderPassDescriptor('billboard', {
      colorAttachments: [{
        view: colorTexture.createView(),
        clearValue: { r: 0.015, g: 0.025, b: 0.045, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
      depthStencilAttachment: {
        view: this.depthTexture.createView(),
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    }));
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.draw(6, lod.renderedCount);
    // Spray, foam and bubbles among the particles, hidden by spheres in front.
    this.whitewaterOverlay()?.draw(pass);
    pass.end();
    this._renderPassCount = 1;
    this.profiler.resolve(encoder);
    this.device.queue.submit([encoder.finish()]);
  }

  get gpuTimestampSupported(): boolean { return this.profiler.supported; }
  readGpuProfile(): Promise<GpuPassTiming[] | null> { return this.profiler.read(); }
  _camBasis(): { eye: number[]; fwd: number[]; right: number[]; up: number[] } {
    return camBasis(this.yaw, this.pitch, this.dist, this.target, this.flyEye);
  }

  destroy(): void {
    this.device.removeEventListener?.('uncapturederror', this.deviceErrorHandler);
    this.profiler.destroy();
    this.cameraBuffer?.destroy();
    this.paramsBuffer?.destroy();
    this.dummyIndexBuffer?.destroy();
    this.depthTexture?.destroy();
    this.offscreenTexture?.destroy();
    this.bindGroup = undefined;
  }

  private whitewaterOverlay(): WhitewaterOverlay3D | undefined {
    if (!this.whitewaterBuffer || !this.cameraBuffer) return undefined;
    if (!this.whitewater) {
      this.whitewater = new WhitewaterOverlay3D(this.device, {
        format: this.format, camera: this.cameraBuffer, layer: 'all', depthFormat: 'depth24plus',
      });
      this.whitewater.attach(this.whitewaterBuffer);
    }
    return this.whitewater;
  }

  private makeOffscreenTexture(): GPUTexture {
    return this.device.createTexture({
      size: [this.bw, this.bh],
      format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
  }

  private rebuildBindGroup(): void {
    if (!this.particleBuffer || !this.layout) return;
    this.bindGroup = this.device.createBindGroup({
      layout: this.layout,
      entries: [
        { binding: 0, resource: { buffer: this.cameraBuffer } },
        { binding: 1, resource: { buffer: this.paramsBuffer } },
        { binding: 2, resource: { buffer: this.particleBuffer } },
        { binding: 3, resource: { buffer: this.surfaceIndexBuffer ?? this.dummyIndexBuffer } },
      ],
    });
  }
}
