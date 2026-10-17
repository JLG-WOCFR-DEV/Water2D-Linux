import shader from './water.wgsl?raw';
import type { Aabb } from '../../contracts/common';
import type { BodyBufferView, ParticleBufferView, SurfaceHeightView } from '../../liquid/apic/ApicSim3d';
import { invert, type Mat4, type V3 } from './math';
import { DEFAULT_SCENE } from './scene/environment';
import { decodeRgbe, irradianceSh, toRgbaHalf } from './environment/hdr';

/**
 * Water look presets. `clear` uses pure-water absorption (Pope & Fry 1997): almost colourless at tank scale,
 * which is physically right. The others are labelled artistic presets adding dissolved matter and scattering.
 */
export const WATER_LOOKS = {
  clear: { absorb: [0.34, 0.057, 0.0092], scatter: [0.0, 0.0, 0.0, 0.0] },
  aquarium: { absorb: [1.6, 0.42, 0.3], scatter: [0.01, 0.05, 0.06, 0.25] },
  pool: { absorb: [3.6, 1.05, 0.55], scatter: [0.04, 0.24, 0.32, 0.6] },
  sea: { absorb: [3.4, 1.0, 0.75], scatter: [0.02, 0.20, 0.24, 0.65] },
} as const;
export type WaterLook = keyof typeof WATER_LOOKS;

export interface RenderCamera { readonly view: Mat4; readonly proj: Mat4; readonly eye: V3; readonly near: number; readonly far: number }

/** Atelier panorama and oak table top rendered by artifacts/blender/atelier_env.py. */
const ENVIRONMENT_URL = new URL('./environment/assets/atelier.hdr', import.meta.url).href;
const TABLE_URL = new URL('./environment/assets/table_albedo.png', import.meta.url).href;
const TABLE_HALF_SIZE: readonly [number, number] = [0.8, 0.45];
/** Visual choices, uncalibrated: panorama exposure, contact shadow, caustic gain, iso-level of the normalized density. */
const LOOK = { exposure: 1.0, contactShadow: 0.35, caustic: 0.35, iso: 0.5, sun: [0.15, 0.85, -0.5] as V3 } as const;
const FRAME_FLOATS = 64 + 15 * 4 + 9 * 4;
const MARGIN_VOXELS = 2;

interface Environment { readonly texture: GPUTexture; readonly sh: Float32Array; readonly loaded: boolean }

export class WaterRenderer {
  private readonly frame: GPUBuffer;
  private readonly sampler: GPUSampler;
  private readonly emptyBodies: GPUBuffer;
  private volume: { dims: [number, number, number]; min: V3; voxel: number; accumulator: GPUBuffer; texture: GPUTexture } | null = null;
  look: WaterLook = 'aquarium';
  sun: V3 = LOOK.sun;
  selectedSlot = -1;
  /** Display-referred sRGB accent resolved from the UI tokens, not tone mapped with scene radiance. */
  selectionAccent: V3 = [0, 0, 0];

  private constructor(private readonly device: GPUDevice, private readonly pipelines: { splat: GPUComputePipeline; resolve: GPUComputePipeline;
    composite: GPURenderPipeline; capture: GPURenderPipeline }, private readonly environment: Environment, private readonly table: { texture: GPUTexture; loaded: boolean }) {
    this.frame = device.createBuffer({ label: 'water frame', size: FRAME_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.emptyBodies = device.createBuffer({ label: 'water no bodies', size: 8 * 80, usage: GPUBufferUsage.STORAGE });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'clamp-to-edge', addressModeW: 'clamp-to-edge' });
  }

  static async create(device: GPUDevice, format: GPUTextureFormat): Promise<WaterRenderer> {
    const module = device.createShaderModule({ label: 'water', code: shader });
    const info = await module.getCompilationInfo();
    const errors = info.messages.filter(message => message.type === 'error');
    if (errors.length) throw new Error(errors.map(m => `${m.lineNum}:${m.linePos} ${m.message}`).join('\n'));
    const fullscreen = (target: GPUTextureFormat) => device.createRenderPipelineAsync({ label: `water composite ${target}`, layout: 'auto',
      vertex: { module, entryPoint: 'fullscreenVs' }, fragment: { module, entryPoint: 'compositeFs', targets: [{ format: target }] }, primitive: { topology: 'triangle-list' } });
    const [splat, resolve, composite, environment, table] = await Promise.all([
      device.createComputePipelineAsync({ label: 'water splat', layout: 'auto', compute: { module, entryPoint: 'splat' } }),
      device.createComputePipelineAsync({ label: 'water resolve', layout: 'auto', compute: { module, entryPoint: 'resolve' } }),
      fullscreen(format), loadEnvironment(device), loadTable(device)]);
    const capture = format === 'rgba8unorm' ? composite : await fullscreen('rgba8unorm');
    return new WaterRenderer(device, { splat, resolve, composite, capture }, environment, table);
  }

  /** Density volume over the tank interior plus a margin, one voxel per solver cell. */
  private ensureVolume(tank: Aabb, dx: number) {
    const min = tank.min.map(value => value - MARGIN_VOXELS * dx) as unknown as V3;
    const dims = tank.min.map((value, axis) => Math.ceil((tank.max[axis] - value) / dx) + 2 * MARGIN_VOXELS) as [number, number, number];
    const current = this.volume;
    if (current && current.voxel === dx && current.dims.every((value, axis) => value === dims[axis]) && current.min.every((value, axis) => value === min[axis])) return current;
    current?.accumulator.destroy(); current?.texture.destroy();
    this.volume = { dims, min, voxel: dx,
      accumulator: this.device.createBuffer({ label: 'water density accumulator', size: dims[0] * dims[1] * dims[2] * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }),
      texture: this.device.createTexture({ label: 'water density volume', dimension: '3d', size: dims, format: 'rgba16float',
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING }) };
    return this.volume;
  }

  private writeFrame(width: number, height: number, particles: ParticleBufferView, camera: RenderCamera, tank: Aabb, glassMetres: number, bodySlots: number,
    volume: NonNullable<WaterRenderer['volume']>): void {
    const data = new Float32Array(FRAME_FLOATS), look = WATER_LOOKS[this.look], sun = Math.hypot(...this.sun);
    data.set(camera.view, 0); data.set(camera.proj, 16); data.set(invert(camera.view), 32); data.set(invert(camera.proj), 48);
    const rows: number[][] = [
      [...camera.eye, this.environment.loaded ? 1 : 0],
      [width, height, 1 / width, 1 / height],
      [...particles.originMetres, particles.dxMetres],
      [...volume.min, volume.voxel],
      [...volume.dims, LOOK.iso],
      [...tank.min, glassMetres],
      [...tank.max, bodySlots],
      [...look.absorb, particles.count],
      [...look.scatter],
      [DEFAULT_SCENE.glass.ior, DEFAULT_SCENE.glass.bevelMetres, DEFAULT_SCENE.frame.widthMetres, LOOK.exposure],
      [...DEFAULT_SCENE.frame.colorLinear, DEFAULT_SCENE.frame.specular],
      [...TABLE_HALF_SIZE, this.table.loaded ? 1 : 0, LOOK.contactShadow],
      [DEFAULT_SCENE.floor.tileSizeMetres, DEFAULT_SCENE.floor.groutFraction, DEFAULT_SCENE.floor.groutContrast, LOOK.caustic],
      [this.sun[0] / sun, this.sun[1] / sun, this.sun[2] / sun, 0],
      [this.selectedSlot, ...this.selectionAccent],
    ];
    rows.forEach((row, i) => data.set(row, 64 + 4 * i));
    data.set(this.environment.sh, 64 + 4 * rows.length);
    this.device.queue.writeBuffer(this.frame, 0, data);
  }

  /** `_surface` and `_gravity` are accepted for API compatibility: the volume needs no height field and no up axis. */
  render(encoder: GPUCommandEncoder, target: GPUTextureView, width: number, height: number,
    particles: ParticleBufferView, camera: RenderCamera, tank: Aabb, glassMetres: number = DEFAULT_SCENE.glass.thicknessMetres, bodies: BodyBufferView | null = null,
    _surface: SurfaceHeightView | null = null, _gravity: V3 = [0, -9.81, 0], targetFormat: 'canvas' | 'rgba8unorm' = 'canvas'): void {
    const volume = this.ensureVolume(tank, particles.dxMetres);
    this.writeFrame(width, height, particles, camera, tank, glassMetres, bodies?.slots ?? 0, volume);
    const group = (pipeline: GPURenderPipeline | GPUComputePipeline, entries: [number, GPUBindingResource][]) =>
      this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: entries.map(([binding, resource]) => ({ binding, resource })) });
    encoder.clearBuffer(volume.accumulator);
    const compute = encoder.beginComputePass({ label: 'water density volume' });
    compute.setPipeline(this.pipelines.splat);
    compute.setBindGroup(0, group(this.pipelines.splat, [[0, { buffer: this.frame }], [1, { buffer: particles.buffer }], [2, { buffer: volume.accumulator }]]));
    compute.dispatchWorkgroups(Math.ceil(particles.count / 64));
    compute.setPipeline(this.pipelines.resolve);
    compute.setBindGroup(0, group(this.pipelines.resolve, [[0, { buffer: this.frame }], [2, { buffer: volume.accumulator }], [3, volume.texture.createView()]]));
    compute.dispatchWorkgroups(...volume.dims.map(value => Math.ceil(value / 4)) as [number, number, number]);
    compute.end();
    const pass = encoder.beginRenderPass({ label: 'water composite',
      colorAttachments: [{ view: target, clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' }] });
    const pipeline = targetFormat === 'rgba8unorm' ? this.pipelines.capture : this.pipelines.composite;
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group(pipeline, [[0, { buffer: this.frame }], [4, volume.texture.createView()], [5, this.sampler],
      [6, this.environment.texture.createView()], [7, this.table.texture.createView()], [8, { buffer: bodies?.buffer ?? this.emptyBodies }]]));
    pass.draw(3); pass.end();
  }

  dispose(): void {
    this.volume?.accumulator.destroy(); this.volume?.texture.destroy(); this.volume = null;
    this.frame.destroy(); this.emptyBodies.destroy(); this.environment.texture.destroy(); this.table.texture.destroy();
  }
}

/** The panorama, or a 1x1 placeholder and the shader's procedural sky when it cannot be fetched or decoded. */
async function loadEnvironment(device: GPUDevice): Promise<Environment> {
  try {
    const response = await fetch(ENVIRONMENT_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const image = decodeRgbe(new Uint8Array(await response.arrayBuffer()));
    const texture = device.createTexture({ label: 'atelier environment', size: [image.width, image.height], format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture }, toRgbaHalf(image), { bytesPerRow: image.width * 8 }, [image.width, image.height]);
    return { texture, sh: irradianceSh(image), loaded: true };
  } catch {
    const texture = device.createTexture({ label: 'no environment', size: [1, 1], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING });
    return { texture, sh: new Float32Array(36), loaded: false };
  }
}

async function loadTable(device: GPUDevice): Promise<{ texture: GPUTexture; loaded: boolean }> {
  try {
    const response = await fetch(TABLE_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bitmap = await createImageBitmap(await response.blob());
    const texture = device.createTexture({ label: 'oak table top', size: [bitmap.width, bitmap.height], format: 'rgba8unorm-srgb',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    device.queue.copyExternalImageToTexture({ source: bitmap }, { texture }, [bitmap.width, bitmap.height]);
    bitmap.close();
    return { texture, loaded: true };
  } catch {
    return { texture: device.createTexture({ label: 'no table top', size: [1, 1], format: 'rgba8unorm-srgb', usage: GPUTextureUsage.TEXTURE_BINDING }), loaded: false };
  }
}
