import shader from './water.wgsl?raw';
import type { Aabb } from '../../contracts/common';
import type { BodyBufferView, ParticleBufferView, SurfaceHeightView } from '../../liquid/apic/ApicSim3d';
import { invert, type Mat4, type V3 } from './math';
import { heightSurfaceSupported } from './surfaceMetrics';
import { DEFAULT_SCENE, SCENE_UNIFORM_FLOATS, packSceneUniforms } from './scene/environment';

/**
 * Water look presets. `clear` uses pure-water absorption (Pope & Fry 1997): almost colourless at tank scale,
 * which is physically right. The others are labelled artistic presets adding dissolved matter and scattering.
 */
export const WATER_LOOKS = {
  clear: { absorb: [0.34, 0.057, 0.0092], scatter: [0.0, 0.0, 0.0, 0.0] },
  pool: { absorb: [3.6, 1.05, 0.55], scatter: [0.04, 0.24, 0.32, 0.6] },
  sea: { absorb: [3.4, 1.0, 0.75], scatter: [0.02, 0.20, 0.24, 0.65] },
} as const;
export type WaterLook = keyof typeof WATER_LOOKS;

export interface RenderCamera { readonly view: Mat4; readonly proj: Mat4; readonly eye: V3; readonly near: number; readonly far: number }

const FRAME_BYTES = 4 * 64 + 12 * 16 + SCENE_UNIFORM_FLOATS * 4;
/** Sprite radius relative to the cell size, and the thickness correction for overlapping sprites. */
const SPRITE_RADIUS_CELLS = 0.7;
const THICKNESS_SCALE = (1 / 8) / (4 / 3 * Math.PI * SPRITE_RADIUS_CELLS ** 3);

export class WaterRenderer {
  private readonly frame: GPUBuffer;
  private readonly passes: [GPUBuffer, GPUBuffer, GPUBuffer];
  private readonly emptySurface: GPUTexture;
  private readonly sceneUniforms = packSceneUniforms();
  private readonly pipelines: { depth: GPURenderPipeline; thickness: GPURenderPipeline; smooth: GPUComputePipeline; composite: GPURenderPipeline; capture: GPURenderPipeline };
  private readonly emptyBodies: GPUBuffer;
  private targets: { width: number; height: number; depth: GPUTexture; zbuffer: GPUTexture; thickness: GPUTexture; ping: GPUTexture } | null = null;
  look: WaterLook = 'pool';
  sun: V3 = DEFAULT_SCENE.legacySunDirection;
  selectedSlot = -1;
  /** Display-referred sRGB accent resolved from the UI tokens, not tone mapped with scene radiance. */
  selectionAccent: V3 = [0, 0, 0];
  /** 0 none, 1 thickness, 2 depth coverage, 3 world normals, 4 visible-frame mask including refraction. */
  debugView = 0;

  private constructor(private readonly device: GPUDevice, pipelines: WaterRenderer['pipelines']) {
    this.pipelines = pipelines;
    this.frame = device.createBuffer({ label: 'water frame', size: FRAME_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.emptyBodies = device.createBuffer({ label: 'water no bodies', size: 8 * 80, usage: GPUBufferUsage.STORAGE });
    this.emptySurface = device.createTexture({ label: 'water no height field', size: [1, 1], format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: this.emptySurface }, new Float32Array([-1]), {}, [1, 1]);
    this.passes = [[1, 0], [0, 1], [0, 0]].map((direction, i) => {
      const buffer = device.createBuffer({ label: `water smooth ${i}`, size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(buffer, 0, new Float32Array([direction[0], direction[1], i, 0]));
      return buffer;
    }) as [GPUBuffer, GPUBuffer, GPUBuffer];
  }

  static async create(device: GPUDevice, format: GPUTextureFormat): Promise<WaterRenderer> {
    const module = device.createShaderModule({ label: 'water', code: shader });
    const info = await module.getCompilationInfo();
    const errors = info.messages.filter(message => message.type === 'error');
    if (errors.length) throw new Error(errors.map(m => `${m.lineNum}:${m.linePos} ${m.message}`).join('\n'));
    const [depth, thickness, smooth, composite] = await Promise.all([
      device.createRenderPipelineAsync({ label: 'water depth', layout: 'auto', vertex: { module, entryPoint: 'spriteVs' },
        fragment: { module, entryPoint: 'depthFs', targets: [{ format: 'r32float' }] },
        depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' }, primitive: { topology: 'triangle-list' } }),
      device.createRenderPipelineAsync({ label: 'water thickness', layout: 'auto', vertex: { module, entryPoint: 'spriteVs' },
        fragment: { module, entryPoint: 'thicknessFs', targets: [{ format: 'r16float',
          blend: { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } } }] },
        primitive: { topology: 'triangle-list' } }),
      device.createComputePipelineAsync({ label: 'water smooth', layout: 'auto', compute: { module, entryPoint: 'smoothDepth' } }),
      device.createRenderPipelineAsync({ label: 'water composite', layout: 'auto', vertex: { module, entryPoint: 'fullscreenVs' },
        fragment: { module, entryPoint: 'compositeFs', targets: [{ format }] }, primitive: { topology: 'triangle-list' } }),
    ]);
    const capture = format === 'rgba8unorm' ? composite : await device.createRenderPipelineAsync({ label: 'water PNG composite', layout: 'auto',
      vertex: { module, entryPoint: 'fullscreenVs' }, fragment: { module, entryPoint: 'compositeFs', targets: [{ format: 'rgba8unorm' }] }, primitive: { topology: 'triangle-list' } });
    return new WaterRenderer(device, { depth, thickness, smooth, composite, capture });
  }

  private ensureTargets(width: number, height: number) {
    if (this.targets && this.targets.width === width && this.targets.height === height) return this.targets;
    this.disposeTargets();
    const make = (label: string, format: GPUTextureFormat, usage: number) => this.device.createTexture({ label, size: [width, height], format, usage });
    const attach = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    this.targets = { width, height,
      depth: make('water depth', 'r32float', attach | GPUTextureUsage.STORAGE_BINDING),
      zbuffer: make('water z', 'depth32float', GPUTextureUsage.RENDER_ATTACHMENT),
      thickness: make('water thickness', 'r16float', attach),
      ping: make('water depth ping', 'r32float', GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING) };
    return this.targets;
  }

  private writeFrame(width: number, height: number, particles: ParticleBufferView, camera: RenderCamera, tank: Aabb, glassMetres: number, bodySlots: number, surface: SurfaceHeightView | null): void {
    const data = new Float32Array(FRAME_BYTES / 4);
    data.set(camera.view, 0); data.set(camera.proj, 16); data.set(invert(camera.view), 32); data.set(invert(camera.proj), 48);
    data.set([...camera.eye, this.debugView], 64);
    data.set([width, height, 1 / width, 1 / height], 68);
    data.set([...particles.originMetres, particles.dxMetres], 72);
    data.set([SPRITE_RADIUS_CELLS * particles.dxMetres, THICKNESS_SCALE, camera.near, camera.far], 76);
    data.set([...tank.min, glassMetres], 80);
    data.set([...tank.max, bodySlots], 84);
    const length = Math.hypot(...this.sun);
    data.set([this.sun[0] / length, this.sun[1] / length, this.sun[2] / length, DEFAULT_SCENE.directSunIntensity], 88);
    const look = WATER_LOOKS[this.look];
    data.set([...look.absorb, 0], 92);
    data.set(look.scatter, 96);
    data.set(surface ? [...surface.dims, surface.dxMetres, 1] : [0, 0, particles.dxMetres, 0], 100);
    data.set(surface ? [...surface.originMetres, 0] : [...particles.originMetres, 0], 104);
    data.set(this.sceneUniforms, 108);
    data.set([this.selectedSlot, ...this.selectionAccent], 108 + SCENE_UNIFORM_FLOATS);
    this.device.queue.writeBuffer(this.frame, 0, data);
  }

  render(encoder: GPUCommandEncoder, target: GPUTextureView, width: number, height: number,
    particles: ParticleBufferView, camera: RenderCamera, tank: Aabb, glassMetres: number = DEFAULT_SCENE.glass.thicknessMetres, bodies: BodyBufferView | null = null,
    surface: SurfaceHeightView | null = null, gravity: V3 = [0, -9.81, 0], targetFormat: 'canvas' | 'rgba8unorm' = 'canvas'): void {
    const t = this.ensureTargets(width, height);
    const heightSurface = heightSurfaceSupported(gravity) ? surface : null;
    this.writeFrame(width, height, particles, camera, tank, glassMetres, bodies?.slots ?? 0, heightSurface);
    const group = (pipeline: GPURenderPipeline | GPUComputePipeline, entries: [number, GPUBindingResource][]) =>
      this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: entries.map(([binding, resource]) => ({ binding, resource })) });
    const spriteEntries: [number, GPUBindingResource][] = [[0, { buffer: this.frame }], [1, { buffer: particles.buffer }]];

    const depthPass = encoder.beginRenderPass({ label: 'water depth',
      colorAttachments: [{ view: t.depth.createView(), clearValue: [camera.far, 0, 0, 0], loadOp: 'clear', storeOp: 'store' }],
      depthStencilAttachment: { view: t.zbuffer.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' } });
    depthPass.setPipeline(this.pipelines.depth); depthPass.setBindGroup(0, group(this.pipelines.depth, spriteEntries));
    depthPass.draw(6, particles.count); depthPass.end();

    const thicknessPass = encoder.beginRenderPass({ label: 'water thickness',
      colorAttachments: [{ view: t.thickness.createView(), clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' }] });
    thicknessPass.setPipeline(this.pipelines.thickness); thicknessPass.setBindGroup(0, group(this.pipelines.thickness, spriteEntries));
    thicknessPass.draw(6, particles.count); thicknessPass.end();

    const compute = encoder.beginComputePass({ label: 'water smooth' });
    compute.setPipeline(this.pipelines.smooth);
    const groupsX = Math.ceil(width / 8), groupsY = Math.ceil(height / 8);
    for (let iteration = 0; iteration < 3; iteration++) {
      compute.setBindGroup(0, group(this.pipelines.smooth, [[0, { buffer: this.frame }], [2, t.depth.createView()], [3, t.ping.createView()], [4, { buffer: this.passes[0] }]]));
      compute.dispatchWorkgroups(groupsX, groupsY);
      compute.setBindGroup(0, group(this.pipelines.smooth, [[0, { buffer: this.frame }], [2, t.ping.createView()], [3, t.depth.createView()], [4, { buffer: this.passes[1] }]]));
      compute.dispatchWorkgroups(groupsX, groupsY);
    }
    compute.setBindGroup(0, group(this.pipelines.smooth, [[0, { buffer: this.frame }], [2, t.depth.createView()], [3, t.ping.createView()], [4, { buffer: this.passes[2] }]]));
    compute.dispatchWorkgroups(groupsX, groupsY);
    compute.end();

    const composite = encoder.beginRenderPass({ label: 'water composite',
      colorAttachments: [{ view: target, clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' }] });
    const pipeline = targetFormat === 'rgba8unorm' ? this.pipelines.capture : this.pipelines.composite;
    composite.setPipeline(pipeline);
    composite.setBindGroup(0, group(pipeline, [[0, { buffer: this.frame }], [5, t.ping.createView()], [6, t.thickness.createView()],
      [7, { buffer: bodies?.buffer ?? this.emptyBodies }], [8, (heightSurface?.texture ?? this.emptySurface).createView()]]));
    composite.draw(3); composite.end();
  }

  private disposeTargets(): void {
    if (!this.targets) return;
    for (const texture of [this.targets.depth, this.targets.zbuffer, this.targets.thickness, this.targets.ping]) texture.destroy();
    this.targets = null;
  }

  dispose(): void {
    this.disposeTargets();
    for (const buffer of [this.frame, ...this.passes, this.emptyBodies]) buffer.destroy();
    this.emptySurface.destroy();
  }
}
