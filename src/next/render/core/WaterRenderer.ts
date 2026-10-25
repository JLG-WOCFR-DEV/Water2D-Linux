import shader from './water.wgsl?raw';
import { integrateJetPaths, JET_PATH_POINTS } from './jetPaths';
import postShader from './post.wgsl?raw';
import taaShader from './taa.wgsl?raw';
import type { Aabb } from '../../contracts/common';
import type { GravityField } from '../../scene-v2/types';
import type { BodyBufferView, ParticleBufferView, SurfaceHeightView } from '../../liquid/apic/ApicSim3d';
import { invert, multiply, transformPoint, type Mat4, type V3 } from './math';
import { DEFAULT_SCENE } from './scene/environment';
import { decodeRgbe, irradianceSh, toRgbaHalf } from './environment/hdr';
import { loadBakedBodies } from './bodies/visuals';
import { NOZZLE_GEOMETRY, type NozzleView } from './tap/Nozzle';
import { loadTapMesh, TAP_VERTEX_FLOATS, type TapMesh, type TapPlacement } from './tap/Tap';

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
const TABLE_URL = new URL('./environment/assets/table_albedo.jpg', import.meta.url).href;
const TABLE_HALF_SIZE: readonly [number, number] = [0.8, 0.45];
/** Visual choices, uncalibrated: panorama exposure, contact shadow, caustic gain, iso-level of the normalized density. */
const LOOK = { exposure: 1.0, contactShadow: 0.35, caustic: 0.35, iso: 0.5, sun: [0.15, 0.85, -0.5] as V3 } as const;
/** P10: nozzles drawn and jets lit at once (the solver's four emitters, water.wgsl MAX_JETS). */
export const MAX_JETS = 4;
const JET_PATH_FLOATS = (8 + 4 * JET_PATH_POINTS) * 4;
/** P18: fixed boxes drawn at once (the solver's limit, water.wgsl MAX_OBSTACLES). */
export const MAX_OBSTACLES = 4;
const FRAME_FLOATS = 64 + (38 + 5 * MAX_JETS + 1 + 3 * MAX_OBSTACLES) * 4 + 16 + 4 + 9 * 4;
/** Diffuse particles (spray, foam, bubbles): ring buffer of 32-byte records, overwritten oldest first. */
const DIFFUSE_CAPACITY = 32768;
const MARGIN_VOXELS = 2;
/** Surface foam map: texel size (m) and the most texels along a side (visual choice: about the foam sprite's width). */
const FOAM_TEXEL_METRES = 0.001;
const FOAM_MAX_TEXELS = 1024;
/** Foam texels per surface-flow texel along each side. */
const FOAM_FLOW_STRIDE = 4;
/** Simulated seconds between restarts of each bubble-lace phase (visual choice: long enough not to pulse, short enough not to smear). */
const FOAM_LACE_PERIOD = 2;
/** Bubble pops reported per frame at most (water.wgsl POP_CAPACITY). */
const POP_CAPACITY = 64;
/**
 * G7 finishing, visual choices: the scene is rendered in linear HDR, then a light bloom picks up only the highlights
 * above `threshold` (sun glints on water and glass), and AgX tone maps (ACES fit kept for comparison).
 */
const POST = { threshold: 1.4, knee: 0.7, bloom: 0.05, exposure: 1.0, levels: 4 } as const;
/** G7 TAA: history weight and the 8-point Halton(2, 3) jitter sequence in pixels (±0.5). */
const TAA_BLEND = 0.85;
const halton = (index: number, base: number) => { let f = 1, r = 0, i = index; while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base); } return r; };
const jitterSequence = (length: number): readonly [number, number][] => Array.from({ length }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);
const TAA_JITTER = jitterSequence(8);
/** F1: below display size each scene pixel covers several display pixels, so the sequence is longer (UE4 TAAU: 8 / scale²). */
const TAA_JITTER_UPSAMPLED = jitterSequence(16);
/** F1: lowest scene-to-display ratio accepted; below it the reconstruction smears thin edges (glass, threads). */
export const MIN_RENDER_SCALE = 0.25;

/** F1: size of the traced scene for a display size and a render scale, clamped to [MIN_RENDER_SCALE, 1]. */
export function sceneSize(width: number, height: number, scale: number): [number, number] {
  const s = Number.isFinite(scale) ? Math.min(1, Math.max(MIN_RENDER_SCALE, scale)) : 1;
  return [Math.max(1, Math.round(width * s)), Math.max(1, Math.round(height * s))];
}

/** F1: sub-pixel offset of frame `index`, in scene pixels; the longer sequence once the scene is smaller than the display. */
export function taaJitter(index: number, upsampling: boolean): readonly [number, number] {
  const sequence = upsampling ? TAA_JITTER_UPSAMPLED : TAA_JITTER;
  return sequence[index % sequence.length];
}
const HDR_FORMAT: GPUTextureFormat = 'rgba16float';

interface Environment { readonly texture: GPUTexture; readonly sh: Float32Array; readonly loaded: boolean }
interface BodyShapes { readonly distance: GPUTexture; readonly material: GPUTexture; readonly field: readonly [number, number, number, number] }

export class WaterRenderer {
  private readonly frame: GPUBuffer;
  private readonly sampler: GPUSampler;
  private readonly clampSampler: GPUSampler;
  private readonly emptyBodies: GPUBuffer;
  private readonly emptyPoses: GPUBuffer;
  private readonly diffuse: GPUBuffer;
  private readonly diffuseCursor: GPUBuffer;
  private readonly spriteIndices: GPUBuffer;
  private readonly jetPaths: GPUBuffer;
  private readonly oilDraws: GPUBuffer;
  private readonly oilDrawDefaults: GPUBuffer;
  private oilColumns: GPUTexture | null = null;
  private sceneDepth: GPUTexture | null = null;
  private frameIndex = 0;
  /** Simulated seconds advanced since the previous frame (quanta x quantum); 0 freezes splashes, e.g. while paused. */
  stepSeconds = 0;
  /** Diffuse spray, foam and bubbles; the solver droplets are always drawn. */
  splashes = true;
  /** Floating foam drawn as a map carried by the surface flow (streaks) instead of sprites; prototype, off by default. */
  foamMap: boolean | 'debug' = false;
  /** Simulated seconds the foam map has advanced, for the bubble-lace phases. */
  private foamSeconds = 0;
  private foam: { dims: [number, number]; texel: number; key: string; layers: [GPUTexture, GPUTexture]; origins: [GPUTexture, GPUTexture]; step: GPUTexture; flow: GPUTexture; deposit: GPUBuffer; current: number } | null = null;
  /** F2 comparison switch: false draws no object (the solver still has them), to isolate what they cost. */
  drawBodies = true;
  /**
   * F2 measurement (development): the composite pass run this many times per frame, so that its cost stands out of the
   * vsync-quantized frame time. Whole passes: a tile-based GPU shades only the last of overlapping opaque draws.
   */
  compositeRepeat = 1;
  /** P16: current fluid fields, in tank-frame SI units, including restored/moved centres. */
  gravityFields: readonly GravityField[] = [];
  fieldWorld: Aabb | null = null;
  private jetPathKey = '';
  private volume: { dims: [number, number, number]; min: V3; voxel: number; accumulator: GPUBuffer; texture: GPUTexture } | null = null;
  look: WaterLook = 'aquarium';
  sun: V3 = LOOK.sun;
  selectedSlot = -1;
  /** Display-referred sRGB accent resolved from the UI tokens; the selected object gets a rim of it in the image. */
  selectionAccent: V3 = [0, 0, 0];
  /** Tone mapping operator of the final pass. */
  toneMapping: 'agx' | 'aces' = 'agx';
  /** G7 temporal antialiasing; off for captures and comparisons. */
  taa = true;
  /**
   * F1: traced scene size as a fraction of the display, in [MIN_RENDER_SCALE, 1]; TAA rebuilds the display image from
   * the jittered samples. Presentation only: the solver never sees it. Ignored (full size) without TAA and for captures.
   */
  renderScale = 1;
  private clearTemporal = false;
  private taaState: { history: [GPUTexture, GPUTexture]; index: number; valid: boolean; prevViewProj: Mat4; uniform: GPUBuffer; width: number; height: number } | null = null;
  /** P4: where the moving tank is in the room (offset, yaw about its vertical centre line); the scene is drawn in its frame. */
  tankMotion: { offsetMetres: V3; angleRadians: number } = { offsetMetres: [0, 0, 0], angleRadians: 0 };
  /** P6: a movable sun (linear colour × intensity) on top of the panorama; null keeps the panorama's light alone. */
  sunLight: V3 | null = null;
  /** P8 Colladon, P10 nozzles: lit jets (nozzle, initial velocity, radius, light intensity), MAX_JETS at most. */
  jets: readonly { nozzleMetres: V3; velocityMPerSecond: V3; radiusMetres: number; intensity: number }[] = [];
  /** P10: the jet nozzles on the walls, MAX_JETS at most. */
  nozzles: readonly NozzleView[] = [];
  /** P10: the wave-maker piston (wet face offset from tank.min.x, plate thickness towards the wall), or none. */
  waveMaker: { positionMetres: number; thicknessMetres: number } | null = null;
  /** P18: the scene's fixed boxes (tank frame): centre, half extents, orientation xyzw local → tank. */
  obstacles: readonly { centreMetres: V3; halfExtentMetres: V3; orientation: readonly [number, number, number, number] }[] = [];
  /** P7: the tap on the back rim, or none. */
  tap: TapPlacement | null = null;
  private tapTargets: { width: number; height: number; colour: GPUTexture; depth: GPUTexture; zBuffer: GPUTexture } | null = null;
  /** P6: the solver's pigment and salt volume (ApicSim3d.dyeView) while it carries matter; null keeps plain water. */
  dye: { view: GPUTextureView; dims: readonly [number, number, number]; originMetres: V3; dxMetres: number } | null = null;
  /** P7: the solver's liquid fractions (oil, honey, salt) on the dye grid, while a scene carries them. */
  materials: { view: GPUTextureView; dims: readonly [number, number, number]; originMetres: V3; dxMetres: number } | null = null;
  private readonly noDye: GPUTexture;
  /** P7 audio events: bubbles popping at the surface, read back a frame or two later. */
  private readonly pops: GPUBuffer;
  private readonly popCount: GPUBuffer;
  private readonly popStaging: GPUBuffer;
  private popPending = false;
  private targets: { width: number; height: number; sceneWidth: number; sceneHeight: number; hdr: GPUTexture; levels: GPUTexture[]; uniforms: GPUBuffer[] } | null = null;

  private constructor(private readonly device: GPUDevice, private readonly pipelines: { splat: GPUComputePipeline; resolve: GPUComputePipeline;
    oil: GPUComputePipeline; emit: GPUComputePipeline; update: GPUComputePipeline; foamDeposit: GPUComputePipeline; foamSurface: GPUComputePipeline; foamAdvect: GPUComputePipeline; foamCorrect: GPUComputePipeline; foamOrigin: GPUComputePipeline; composite: GPURenderPipeline; compositeOil: GPURenderPipeline; capture: GPURenderPipeline;
    droplets: GPURenderPipeline; diffuse: GPURenderPipeline; prefilter: GPURenderPipeline; downsample: GPURenderPipeline; upsample: GPURenderPipeline;
    finish: GPURenderPipeline; finishCapture: GPURenderPipeline; tap: GPURenderPipeline; taa: GPURenderPipeline }, private readonly environment: Environment, private readonly tapMesh: TapMesh, private readonly table: { texture: GPUTexture; loaded: boolean },
    private readonly shapes: BodyShapes) {
    this.frame = device.createBuffer({ label: 'water frame', size: FRAME_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.oilDraws = device.createBuffer({ label: 'water oil draw selection', size: 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST });
    this.oilDrawDefaults = device.createBuffer({ label: 'water plain draw defaults', size: 32, usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(this.oilDrawDefaults, 0, new Uint32Array([3, 1, 0, 0, 0, 1, 0, 0]));
    this.jetPaths = device.createBuffer({ label: 'water jet paths', size: JET_PATH_FLOATS * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.emptyBodies = device.createBuffer({ label: 'water no bodies', size: 8 * 80, usage: GPUBufferUsage.STORAGE });
    this.emptyPoses = device.createBuffer({ label: 'water no poses', size: 8 * 80, usage: GPUBufferUsage.STORAGE });
    this.diffuse = device.createBuffer({ label: 'water diffuse particles', size: DIFFUSE_CAPACITY * 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.diffuseCursor = device.createBuffer({ label: 'water diffuse cursor', size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    // spriteCorner(3) = spriteCorner(0), spriteCorner(4) = spriteCorner(2). Keep both triangles and their order,
    // while letting the GPU reuse four vertex results per instance. Neither shader nor blending changes.
    this.spriteIndices = device.createBuffer({ label: 'water sprite quad indices', size: 12, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(this.spriteIndices, 0, new Uint16Array([0, 1, 2, 0, 2, 5]));
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'clamp-to-edge', addressModeW: 'clamp-to-edge' });
    this.clampSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.noDye = device.createTexture({ label: 'water no dye', dimension: '3d', size: [1, 1, 1], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING });
    this.pops = device.createBuffer({ label: 'water bubble pops', size: POP_CAPACITY * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    this.popCount = device.createBuffer({ label: 'water bubble pop count', size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    this.popStaging = device.createBuffer({ label: 'water bubble pops staging', size: 16 + POP_CAPACITY * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  }

  static async create(device: GPUDevice, format: GPUTextureFormat): Promise<WaterRenderer> {
    const module = device.createShaderModule({ label: 'water', code: shader });
    const info = await module.getCompilationInfo();
    const errors = info.messages.filter(message => message.type === 'error');
    if (errors.length) throw new Error(errors.map(m => `${m.lineNum}:${m.linePos} ${m.message}`).join('\n'));
    const fullscreen = (target: GPUTextureFormat, entryPoint = 'compositeFs') => device.createRenderPipelineAsync({ label: `water composite ${target}`, layout: 'auto',
      vertex: { module, entryPoint: 'fullscreenVs' }, fragment: { module, entryPoint, targets: [{ format: target }, { format: 'r32float' }] },
      primitive: { topology: 'triangle-list' } });
    const blend: GPUBlendState = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } };
    const sprites = (entryPoint: 'dropletVs' | 'diffuseVs', target: GPUTextureFormat) => device.createRenderPipelineAsync({ label: `water ${entryPoint} ${target}`, layout: 'auto',
      vertex: { module, entryPoint }, fragment: { module, entryPoint: 'spriteFs', targets: [{ format: target, blend }] }, primitive: { topology: 'triangle-list' } });
    const compute = (entryPoint: string) => device.createComputePipelineAsync({ label: `water ${entryPoint}`, layout: 'auto', compute: { module, entryPoint } });
    const postModule = device.createShaderModule({ label: 'water post', code: postShader });
    const postErrors = (await postModule.getCompilationInfo()).messages.filter(message => message.type === 'error');
    if (postErrors.length) throw new Error(postErrors.map(m => `${m.lineNum}:${m.linePos} ${m.message}`).join('\n'));
    const additive: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } };
    const post = (entryPoint: string, target: GPUTextureFormat, blendState?: GPUBlendState) => device.createRenderPipelineAsync({ label: `water post ${entryPoint} ${target}`,
      layout: 'auto', vertex: { module: postModule, entryPoint: 'fullscreenVs' }, fragment: { module: postModule, entryPoint, targets: [{ format: target, blend: blendState }] },
      primitive: { topology: 'triangle-list' } });
    const tapPipeline = device.createRenderPipelineAsync({ label: 'water tap', layout: 'auto',
      vertex: { module, entryPoint: 'tapVs', buffers: [{ arrayStride: TAP_VERTEX_FLOATS * 4, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32x3' },
        { shaderLocation: 3, offset: 36, format: 'float32' }, { shaderLocation: 4, offset: 40, format: 'float32' }] }] },
      fragment: { module, entryPoint: 'tapFs', targets: [{ format: HDR_FORMAT }, { format: 'r32float' }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' } });
    const taaModule = device.createShaderModule({ label: 'water taa', code: taaShader });
    const taaErrors = (await taaModule.getCompilationInfo()).messages.filter(message => message.type === 'error');
    if (taaErrors.length) throw new Error(taaErrors.map(m => `${m.lineNum}:${m.linePos} ${m.message}`).join('\n'));
    const taaPipeline = device.createRenderPipelineAsync({ label: 'water taa', layout: 'auto', vertex: { module: taaModule, entryPoint: 'fullscreenVs' },
      fragment: { module: taaModule, entryPoint: 'taaFs', targets: [{ format: HDR_FORMAT }] }, primitive: { topology: 'triangle-list' } });
    const [splat, resolve, oil, emit, update, foamDeposit, foamSurface, foamAdvect, foamCorrect, foamOrigin, composite, compositeOil, droplets, diffuse, prefilter, downsample, upsample, finish, finishCapture, tap, taa, environment, table, shapes, tapMesh] = await Promise.all([
      compute('splat'), compute('resolve'), compute('buildOilColumns'), compute('emitDiffuse'), compute('updateDiffuse'),
      compute('depositFoam'), compute('foamSurface'), compute('advectFoam'), compute('correctFoam'), compute('advectFoamOrigin'), fullscreen(HDR_FORMAT), fullscreen(HDR_FORMAT, 'oilCompositeFs'), sprites('dropletVs', HDR_FORMAT), sprites('diffuseVs', HDR_FORMAT),
      post('prefilterFs', HDR_FORMAT), post('downsampleFs', HDR_FORMAT), post('upsampleFs', HDR_FORMAT, additive), post('finishFs', format), post('finishFs', 'rgba8unorm'), tapPipeline, taaPipeline,
      loadEnvironment(device), loadTable(device), loadBodyShapes(device), loadTapMesh(device)]);
    return new WaterRenderer(device, { splat, resolve, oil, emit, update, foamDeposit, foamSurface, foamAdvect, foamCorrect, foamOrigin, composite, compositeOil, capture: composite, droplets, diffuse, prefilter, downsample, upsample, finish, finishCapture, tap, taa },
      environment, tapMesh, table, shapes);
  }

  /** Density volume over the tank interior plus a margin, one voxel per solver cell. */
  private ensureVolume(tank: Aabb, dx: number) {
    const min = tank.min.map(value => value - MARGIN_VOXELS * dx) as unknown as V3;
    const dims = tank.min.map((value, axis) => Math.ceil((tank.max[axis] - value) / dx) + 2 * MARGIN_VOXELS) as [number, number, number];
    const current = this.volume;
    if (current && current.voxel === dx && current.dims.every((value, axis) => value === dims[axis]) && current.min.every((value, axis) => value === min[axis])) return current;
    current?.accumulator.destroy(); current?.texture.destroy();
    this.volume = { dims, min, voxel: dx,
      accumulator: this.device.createBuffer({ label: 'water density and momentum accumulator', size: dims[0] * dims[1] * dims[2] * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }),
      texture: this.device.createTexture({ label: 'water density volume', dimension: '3d', size: dims, format: 'rgba16float',
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING }) };
    return this.volume;
  }

  /** Top-view foam layers over the tank interior (two, ping-pong), the surface flow and the deposit accumulator; zero at creation. */
  private ensureFoam(tank: Aabb): NonNullable<WaterRenderer['foam']> {
    const extent = [tank.max[0] - tank.min[0], tank.max[2] - tank.min[2]];
    const texel = Math.max(FOAM_TEXEL_METRES, Math.max(...extent) / FOAM_MAX_TEXELS);
    const dims = extent.map(value => Math.max(1, Math.ceil(value / texel))) as [number, number], key = `${dims}:${texel}:${tank.min}`;
    if (this.foam?.key === key) return this.foam;
    this.disposeFoam();
    const usage = GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING;
    const texture = (label: string, size = dims) => this.device.createTexture({ label, size, format: 'rgba16float', usage });
    this.foam = { dims, texel, key, layers: [texture('water foam layers A'), texture('water foam layers B')],
      origins: [texture('water foam lace origins A'), texture('water foam lace origins B')], step: texture('water foam plain step'),
      flow: texture('water foam surface flow', dims.map(value => Math.ceil(value / FOAM_FLOW_STRIDE)) as [number, number]), current: 0,
      deposit: this.device.createBuffer({ label: 'water foam deposit', size: dims[0] * dims[1] * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }) };
    return this.foam;
  }

  private disposeFoam(): void {
    this.foam?.layers.forEach(texture => texture.destroy()); this.foam?.origins.forEach(texture => texture.destroy()); this.foam?.step.destroy(); this.foam?.flow.destroy(); this.foam?.deposit.destroy(); this.foam = null;
  }

  /** Bubble-lace phases at this frame's simulated time: which one restarts during this step, and phase A's weight. */
  private foamClockRow(): number[] {
    const before = this.foamSeconds / FOAM_LACE_PERIOD, after = (this.foamSeconds + this.stepSeconds) / FOAM_LACE_PERIOD;
    const restarts = (shift: number) => this.stepSeconds > 0 && Math.floor(after + shift) !== Math.floor(before + shift) ? 1 : 0;
    const phase = after - Math.floor(after);
    return [restarts(0), restarts(0.5), 1 - Math.abs(2 * phase - 1), 0]; // A is invisible when it restarts, B half a period later
  }

  private writeFrame(width: number, height: number, particles: ParticleBufferView, camera: RenderCamera, tank: Aabb, glassMetres: number, bodySlots: number,
    volume: NonNullable<WaterRenderer['volume']>, gravity: V3, jitter: readonly [number, number] | null): void {
    const data = new Float32Array(FRAME_FLOATS), look = WATER_LOOKS[this.look], sun = Math.hypot(...this.sun);
    // The camera carries the inverse tank motion: view·M, M = tank frame → room.
    const toRoom = tankToRoom(tank, this.tankMotion), view = multiply(camera.view, toRoom), eye = transformPoint(invert(toRoom), camera.eye);
    const proj = new Float32Array(camera.proj), jets = this.jets, nozzles = this.nozzles;
    const fields = this.gravityFields.filter(f => f.enabled && f.affectFluid && f.maxAccelerationMPerSecond2 > 0).slice(0, 4);
    if (jitter) { proj[8] += jitter[0] * 2 / width; proj[9] += jitter[1] * 2 / height; } // sub-pixel offset of the projection centre
    data.set(view, 0); data.set(proj, 16); data.set(invert(view), 32); data.set(invert(proj), 48);
    const rows: number[][] = [
      [...eye, this.environment.loaded ? 1 : 0],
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
      [...this.shapes.field],
      [this.stepSeconds, this.frameIndex * 7919 % 1_000_003, DIFFUSE_CAPACITY, this.splashes ? 1 : 0],
      [...gravity, fields.length],
      [...this.tankMotion.offsetMetres, this.tankMotion.angleRadians],
      this.sunLight ? [...this.sunLight, 1] : [0, 0, 0, 0],
      (this.dye ?? this.materials) ? [...(this.dye ?? this.materials)!.originMetres, (this.dye ?? this.materials)!.dxMetres] : [0, 0, 0, 1],
      this.dye ? [...this.dye.dims, 1] : [1, 1, 1, 0],
      this.materials ? [...this.materials.dims, 1] : [1, 1, 1, 0],
      [Math.min(jets.length, MAX_JETS), Math.min(nozzles.length, MAX_JETS), 0, 0],
      ...Array.from({ length: MAX_JETS }, (_, i) => jets[i] ? [[...jets[i].nozzleMetres, jets[i].radiusMetres], [...jets[i].velocityMPerSecond, jets[i].intensity]] : [[0, 0, 0, 0], [0, 0, 0, 0]]).flat(),
      ...Array.from({ length: MAX_JETS }, (_, i) => nozzles[i] ? [[...nozzles[i].baseMetres, NOZZLE_GEOMETRY.radiusMetres], [...nozzles[i].direction, NOZZLE_GEOMETRY.lengthMetres],
        [...nozzles[i].wallNormal, 1]] : [[0, 0, 0, 0], [1, 0, 0, 0], [1, 0, 0, 0]]).flat(),
      [NOZZLE_GEOMETRY.flangeRadiusMetres, NOZZLE_GEOMETRY.flangeMetres, 0, 0],
      this.waveMaker ? [this.waveMaker.positionMetres, this.waveMaker.thicknessMetres, 1, 0] : [0, 0, 0, 0],
      [...(this.fieldWorld ?? tank).min, 0], [...(this.fieldWorld ?? tank).max, 0],
      ...Array.from({ length: 4 }, (_, i) => fields[i] ? [[...fields[i].centerMetres, fields[i].rangeMetres],
        [(fields[i].kind === 'attractor' ? -1 : 1) * fields[i].maxAccelerationMPerSecond2, fields[i].softeningMetres, fields[i].affectOutsideTank ? 1 : 0, 0]]
        : [[0, 0, 0, 0], [0, 1, 0, 0]]).flat(),
      [Math.min(this.obstacles.length, MAX_OBSTACLES), 0, 0, 0],
      ...Array.from({ length: MAX_OBSTACLES }, (_, i) => this.obstacles[i]
        ? [[...this.obstacles[i].centreMetres, 0], [...this.obstacles[i].halfExtentMetres, 0], [...this.obstacles[i].orientation]]
        : [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 1]]).flat(),
      this.foam ? [this.foamMap === 'debug' ? 2 : this.foamMap ? 1 : 0, this.foam.texel, ...this.foam.dims] : [0, 1, 1, 1],
      this.foamClockRow(),
    ];
    rows.forEach((row, i) => data.set(row, 64 + 4 * i));
    const tapAt = 64 + 4 * rows.length, drawTap = this.tap !== null && this.tapMesh.loaded;
    data.set(drawTap ? this.tap!.model : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], tapAt);
    data.set([drawTap ? 1 : 0, 0, 0, particles.strideBytes / 16], tapAt + 16);
    data.set(this.environment.sh, tapAt + 20);
    if (fields.length && jets.length) {
      const key = JSON.stringify([jets, gravity, fields, this.fieldWorld ?? tank, tank]);
      if (key !== this.jetPathKey) {
        this.device.queue.writeBuffer(this.jetPaths, 0, integrateJetPaths(jets, gravity, fields, this.fieldWorld ?? tank, tank));
        this.jetPathKey = key;
      }
    }
    this.device.queue.writeBuffer(this.frame, 0, data);
  }

  /** P8 rewind: forgets the TAA history and the spray in flight; the next frame starts from the restored state alone. */
  resetTemporal(): void { if (this.taaState) this.taaState.valid = false; this.clearTemporal = true; }

  /** `_surface` and `_gravity` are accepted for API compatibility: the volume needs no height field and no up axis. */
  render(encoder: GPUCommandEncoder, target: GPUTextureView, width: number, height: number,
    particles: ParticleBufferView, camera: RenderCamera, tank: Aabb, glassMetres: number = DEFAULT_SCENE.glass.thicknessMetres, bodies: BodyBufferView | null = null,
    _surface: SurfaceHeightView | null = null, gravity: V3 = [0, -9.81, 0], targetFormat: 'canvas' | 'rgba8unorm' = 'canvas'): void {
    const volume = this.ensureVolume(tank, particles.dxMetres);
    if (this.clearTemporal) this.disposeFoam();
    const foam = this.ensureFoam(tank);
    this.frameIndex++;
    const useTaa = this.taa && targetFormat !== 'rgba8unorm', taa = useTaa ? this.ensureTaa(width, height) : null;
    // F1: the scene is traced at the render scale and the TAA pass rebuilds the display size; full size without TAA.
    const [sceneWidth, sceneHeight] = taa ? sceneSize(width, height, this.renderScale) : [width, height];
    const upsampling = sceneWidth !== width || sceneHeight !== height, jitter = taa ? taaJitter(taa.index, upsampling) : null;
    this.writeFrame(sceneWidth, sceneHeight, particles, camera, tank, glassMetres, this.drawBodies ? bodies?.slots ?? 0 : 0, volume, gravity, jitter);
    const depth = this.ensureDepth(sceneWidth, sceneHeight);
    const group = (pipeline: GPURenderPipeline | GPUComputePipeline, entries: [number, GPUBindingResource][]) =>
      this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: entries.map(([binding, resource]) => ({ binding, resource })) });
    encoder.clearBuffer(volume.accumulator);
    if (this.materials) encoder.copyBufferToBuffer(this.oilDrawDefaults, 0, this.oilDraws, 0, 32);
    const columnSize: [number, number] = [this.materials?.dims[0] ?? 1, this.materials?.dims[2] ?? 1];
    if (this.materials && (!this.oilColumns || this.oilColumns.width !== columnSize[0] || this.oilColumns.height !== columnSize[1])) {
      this.oilColumns?.destroy();
      this.oilColumns = this.device.createTexture({ label: 'water oil columns', size: columnSize, format: 'rgba16float',
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING });
    }
    if (this.clearTemporal) { encoder.clearBuffer(this.diffuse); encoder.clearBuffer(this.diffuseCursor); this.clearTemporal = false; }
    const compute = encoder.beginComputePass({ label: 'water density volume' });
    compute.setPipeline(this.pipelines.splat);
    compute.setBindGroup(0, group(this.pipelines.splat, [[0, { buffer: this.frame }], [1, { buffer: particles.buffer }], [2, { buffer: volume.accumulator }]]));
    compute.dispatchWorkgroups(Math.ceil(particles.count / 64));
    compute.setPipeline(this.pipelines.resolve);
    compute.setBindGroup(0, group(this.pipelines.resolve, [[0, { buffer: this.frame }], [2, { buffer: volume.accumulator }], [3, volume.texture.createView()]]));
    compute.dispatchWorkgroups(...volume.dims.map(value => Math.ceil(value / 4)) as [number, number, number]);
    if (this.materials) {
      compute.setPipeline(this.pipelines.oil);
      compute.setBindGroup(0, group(this.pipelines.oil, [[0, { buffer: this.frame }], [22, this.materials.view],
        [23, this.oilColumns!.createView()], [26, { buffer: this.oilDraws }]]));
      compute.dispatchWorkgroups(Math.ceil(columnSize[0] / 8), Math.ceil(columnSize[1] / 8));
    }
    if (this.stepSeconds > 0) {
      compute.setPipeline(this.pipelines.emit);
      compute.setBindGroup(0, group(this.pipelines.emit, [[0, { buffer: this.frame }], [1, { buffer: particles.buffer }], [4, volume.texture.createView()],
        [11, this.clampSampler], [12, { buffer: this.diffuse }], [13, { buffer: this.diffuseCursor }]]));
      compute.dispatchWorkgroups(Math.ceil(particles.count / 64));
      compute.setPipeline(this.pipelines.update);
      compute.setBindGroup(0, group(this.pipelines.update, [[0, { buffer: this.frame }], [4, volume.texture.createView()], [11, this.clampSampler], [12, { buffer: this.diffuse }],
        [18, { buffer: this.pops }], [19, { buffer: this.popCount }]]));
      compute.dispatchWorkgroups(Math.ceil(DIFFUSE_CAPACITY / 64));
      if (this.foamMap) {
        // Floating foam particles deposit into the map, then the layers ride the surface flow into the other texture.
        const [previous, next] = [foam.layers[foam.current], foam.layers[1 - foam.current]], texels = foam.dims.map(value => Math.ceil(value / 8)) as [number, number];
        compute.setPipeline(this.pipelines.foamDeposit);
        compute.setBindGroup(0, group(this.pipelines.foamDeposit, [[0, { buffer: this.frame }], [15, { buffer: this.diffuse }], [27, { buffer: foam.deposit }]]));
        compute.dispatchWorkgroups(Math.ceil(DIFFUSE_CAPACITY / 64));
        compute.setPipeline(this.pipelines.foamSurface);
        compute.setBindGroup(0, group(this.pipelines.foamSurface, [[0, { buffer: this.frame }], [4, volume.texture.createView()], [11, this.clampSampler], [30, foam.flow.createView()]]));
        compute.dispatchWorkgroups(Math.ceil(foam.flow.width / 8), Math.ceil(foam.flow.height / 8));
        compute.setPipeline(this.pipelines.foamAdvect);
        compute.setBindGroup(0, group(this.pipelines.foamAdvect, [[0, { buffer: this.frame }], [11, this.clampSampler],
          [28, previous.createView()], [29, foam.step.createView()], [31, foam.flow.createView()]]));
        compute.dispatchWorkgroups(...texels);
        compute.setPipeline(this.pipelines.foamCorrect);
        compute.setBindGroup(0, group(this.pipelines.foamCorrect, [[0, { buffer: this.frame }], [11, this.clampSampler], [27, { buffer: foam.deposit }],
          [28, previous.createView()], [29, next.createView()], [31, foam.flow.createView()], [32, foam.step.createView()]]));
        compute.dispatchWorkgroups(...texels);
        compute.setPipeline(this.pipelines.foamOrigin);
        compute.setBindGroup(0, group(this.pipelines.foamOrigin, [[0, { buffer: this.frame }], [11, this.clampSampler], [31, foam.flow.createView()],
          [33, foam.origins[1 - foam.current].createView()], [34, foam.origins[foam.current].createView()]]));
        compute.dispatchWorkgroups(...texels);
        foam.current = 1 - foam.current;
        this.foamSeconds += this.stepSeconds;
      }
    }
    compute.end();
    if (this.stepSeconds > 0 && !this.popPending && this.popStaging.mapState === 'unmapped') {
      encoder.copyBufferToBuffer(this.popCount, 0, this.popStaging, 0, 16);
      encoder.copyBufferToBuffer(this.pops, 0, this.popStaging, 16, POP_CAPACITY * 16);
      encoder.clearBuffer(this.popCount);
      this.popPending = true;
    }
    const targets = this.ensureTargets(width, height, sceneWidth, sceneHeight), hdr = targets.hdr.createView();
    const tapTargets = this.ensureTapTargets(sceneWidth, sceneHeight), drawTap = this.tap !== null && this.tapMesh.loaded;
    if (drawTap) {
      const tapPass = encoder.beginRenderPass({ label: 'water tap',
        colorAttachments: [{ view: tapTargets.colour.createView(), clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' },
          { view: tapTargets.depth.createView(), clearValue: [1e6, 0, 0, 0], loadOp: 'clear', storeOp: 'store' }],
        depthStencilAttachment: { view: tapTargets.zBuffer.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } });
      tapPass.setPipeline(this.pipelines.tap);
      tapPass.setBindGroup(0, group(this.pipelines.tap, [[0, { buffer: this.frame }], [5, this.sampler], [6, this.environment.texture.createView()]]));
      tapPass.setVertexBuffer(0, this.tapMesh.vertices);
      tapPass.draw(this.tapMesh.count); tapPass.end();
    }
    for (let repeat = 0; repeat < this.compositeRepeat; repeat++) {
      const pass = encoder.beginRenderPass({ label: 'water composite',
        colorAttachments: [{ view: hdr, clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' },
          { view: depth.createView(), clearValue: [1e6, 0, 0, 0], loadOp: 'clear', storeOp: 'store' }] });
      // Keep the oil-free shader's call graph intact, including honey/salt scenes with no oil. The GPU selects
      // exactly one draw after scanning the current material columns; there is no CPU readback or two-tracer branch.
      const composite = (pipeline: GPURenderPipeline, oil: boolean) => {
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group(pipeline, [[0, { buffer: this.frame }], [4, volume.texture.createView()], [5, this.sampler],
          [6, this.environment.texture.createView()], [7, this.table.texture.createView()], [8, { buffer: bodies?.buffer ?? this.emptyBodies }],
          [9, this.shapes.distance.createView()], [10, this.shapes.material.createView()], [11, this.clampSampler],
          [16, { buffer: bodies?.poses ?? this.emptyPoses }], [17, this.dye?.view ?? this.noDye.createView()],
          [20, tapTargets.colour.createView()], [21, tapTargets.depth.createView()], [22, this.materials?.view ?? this.noDye.createView()],
          [25, { buffer: this.jetPaths }], ...(oil ? [[24, this.oilColumns!.createView()]] : [[28, foam.layers[foam.current].createView()], [34, foam.origins[foam.current].createView()]]) as [number, GPUBindingResource][]]));
        if (this.materials) pass.drawIndirect(this.oilDraws, oil ? 16 : 0); else pass.draw(3);
      };
      composite(this.pipelines.composite, false);
      if (this.materials) composite(this.pipelines.compositeOil, true);
      pass.end();
    }
    const sprites = encoder.beginRenderPass({ label: 'water splashes', colorAttachments: [{ view: hdr, loadOp: 'load', storeOp: 'store' }] });
    sprites.setIndexBuffer(this.spriteIndices, 'uint16');
    const droplets = this.pipelines.droplets;
    sprites.setPipeline(droplets);
    sprites.setBindGroup(0, group(droplets, [[0, { buffer: this.frame }], [1, { buffer: particles.buffer }], [4, volume.texture.createView()], [5, this.sampler],
      [6, this.environment.texture.createView()], [11, this.clampSampler], [14, depth.createView()], [25, { buffer: this.jetPaths }]]));
    sprites.drawIndexed(6, particles.count);
    if (this.splashes) {
      const diffuse = this.pipelines.diffuse;
      sprites.setPipeline(diffuse);
      sprites.setBindGroup(0, group(diffuse, [[0, { buffer: this.frame }], [5, this.sampler], [6, this.environment.texture.createView()],
        [14, depth.createView()], [15, { buffer: this.diffuse }], [25, { buffer: this.jetPaths }]]));
      sprites.drawIndexed(6, DIFFUSE_CAPACITY);
    }
    sprites.end();
    let resolved = targets.hdr;
    if (taa) {
      // Unjittered camera of this frame (tank frame) for reprojection; the previous one is kept from the last frame.
      const toRoom = tankToRoom(tank, this.tankMotion), view = multiply(camera.view, toRoom), viewProj = multiply(camera.proj, view);
      const eye = transformPoint(invert(toRoom), camera.eye), weight = taa.valid ? TAA_BLEND : 0;
      const data = new Float32Array(44);
      data.set(taa.prevViewProj, 0); data.set(invert(viewProj), 16); data.set([...eye, weight], 32); data.set([1 / width, 1 / height, width, height], 36);
      data.set([sceneWidth, sceneHeight, ...jitter!], 40);
      this.device.queue.writeBuffer(taa.uniform, 0, data);
      const [previous, next] = taa.index % 2 === 0 ? [taa.history[0], taa.history[1]] : [taa.history[1], taa.history[0]];
      const pass = encoder.beginRenderPass({ label: 'water taa', colorAttachments: [{ view: next.createView(), clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' }] });
      pass.setPipeline(this.pipelines.taa);
      pass.setBindGroup(0, group(this.pipelines.taa, [[0, { buffer: taa.uniform }], [1, targets.hdr.createView()], [2, this.clampSampler], [3, previous.createView()], [4, depth.createView()]]));
      pass.draw(3); pass.end();
      taa.prevViewProj = viewProj; taa.valid = true; taa.index++;
      resolved = next;
    }
    // F1: below display size the bloom starts from the traced scene, a quarter of the pixels; it is blurred anyway.
    this.encodePost(encoder, targets, target, targetFormat === 'rgba8unorm', resolved, upsampling ? targets.hdr : resolved);
  }

  private ensureTaa(width: number, height: number): NonNullable<WaterRenderer['taaState']> {
    const current = this.taaState;
    if (current && current.width === width && current.height === height) return current;
    current?.history.forEach(texture => texture.destroy()); current?.uniform.destroy();
    const make = (label: string) => this.device.createTexture({ label, size: [width, height], format: HDR_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    this.taaState = { history: [make('taa history A'), make('taa history B')], index: 0, valid: false, prevViewProj: new Float32Array(16), width, height,
      uniform: this.device.createBuffer({ label: 'taa uniform', size: 176, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }) };
    return this.taaState;
  }

  /** Bloom chain (half, quarter, eighth, sixteenth resolution of `glow`), then tone mapping of `source` into the display or capture target. */
  private encodePost(encoder: GPUCommandEncoder, targets: NonNullable<WaterRenderer['targets']>, target: GPUTextureView, capture: boolean, source = targets.hdr, glow = source): void {
    const { levels, uniforms } = targets, hdr = source;
    const sizeOf = (texture: GPUTexture) => [1 / texture.width, 1 / texture.height] as const;
    // Uniform per pass: texel of the pass's source, then the look.
    const look = [POST.bloom, POST.exposure, this.frameIndex % 64, this.toneMapping === 'aces' ? 1 : 0];
    const sources = [glow, ...levels.slice(0, -1), ...levels.slice(1).reverse(), hdr];
    sources.forEach((source, index) => this.device.queue.writeBuffer(uniforms[index], 0, new Float32Array([...sizeOf(source), POST.threshold, POST.knee, ...look])));
    const run = (pipeline: GPURenderPipeline, uniform: GPUBuffer, source: GPUTexture, view: GPUTextureView, load: boolean, bloom?: GPUTexture) => {
      const entries: GPUBindGroupEntry[] = [{ binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: source.createView() }, { binding: 2, resource: this.clampSampler }];
      if (bloom) entries.push({ binding: 3, resource: bloom.createView() });
      const pass = encoder.beginRenderPass({ label: pipeline.label, colorAttachments: [{ view, clearValue: [0, 0, 0, 1], loadOp: load ? 'load' : 'clear', storeOp: 'store' }] });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }));
      pass.draw(3); pass.end();
    };
    let u = 0;
    run(this.pipelines.prefilter, uniforms[u++], glow, levels[0].createView(), false);
    for (let i = 1; i < levels.length; i++) run(this.pipelines.downsample, uniforms[u++], levels[i - 1], levels[i].createView(), false);
    for (let i = levels.length - 1; i > 0; i--) run(this.pipelines.upsample, uniforms[u++], levels[i], levels[i - 1].createView(), true);
    run(capture ? this.pipelines.finishCapture : this.pipelines.finish, uniforms[u], hdr, target, false, levels[0]);
  }

  /** Scene HDR and bloom levels at the traced size; the TAA output alone is at display size. */
  private ensureTargets(width: number, height: number, sceneWidth: number, sceneHeight: number): NonNullable<WaterRenderer['targets']> {
    const current = this.targets;
    if (current && current.width === width && current.height === height && current.sceneWidth === sceneWidth && current.sceneHeight === sceneHeight) return current;
    current?.hdr.destroy(); current?.levels.forEach(level => level.destroy()); current?.uniforms.forEach(buffer => buffer.destroy());
    const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    const levels = Array.from({ length: POST.levels }, (_, i) => this.device.createTexture({ label: `water bloom ${i + 1}`,
      size: [Math.max(1, Math.ceil(sceneWidth / 2 ** (i + 1))), Math.max(1, Math.ceil(sceneHeight / 2 ** (i + 1)))], format: HDR_FORMAT, usage }));
    this.targets = { width, height, sceneWidth, sceneHeight, levels,
      hdr: this.device.createTexture({ label: 'water scene hdr', size: [sceneWidth, sceneHeight], format: HDR_FORMAT, usage }),
      uniforms: Array.from({ length: 2 * POST.levels }, (_, i) => this.device.createBuffer({ label: `water post ${i}`, size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })) };
    return this.targets;
  }

  /**
   * Bubbles that popped at the surface since the previous read (position m, radius m); empty while a read is in
   * flight or nothing popped. Call after the frame's submit.
   */
  async readPops(): Promise<{ positionMetres: V3; radiusMetres: number }[]> {
    if (!this.popPending) return [];
    await this.popStaging.mapAsync(GPUMapMode.READ);
    const bytes = this.popStaging.getMappedRange().slice(0), count = Math.min(new Uint32Array(bytes, 0, 1)[0], POP_CAPACITY), data = new Float32Array(bytes, 16);
    this.popStaging.unmap(); this.popPending = false;
    return Array.from({ length: count }, (_, i) => ({ positionMetres: [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]] as V3, radiusMetres: data[i * 4 + 3] }));
  }

  private ensureTapTargets(width: number, height: number): NonNullable<WaterRenderer['tapTargets']> {
    const current = this.tapTargets;
    if (current && current.width === width && current.height === height) return current;
    current?.colour.destroy(); current?.depth.destroy(); current?.zBuffer.destroy();
    const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    this.tapTargets = { width, height,
      colour: this.device.createTexture({ label: 'tap colour', size: [width, height], format: HDR_FORMAT, usage }),
      depth: this.device.createTexture({ label: 'tap distance', size: [width, height], format: 'r32float', usage }),
      zBuffer: this.device.createTexture({ label: 'tap z', size: [width, height], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT }) };
    return this.tapTargets;
  }

  private ensureDepth(width: number, height: number): GPUTexture {
    if (this.sceneDepth && this.sceneDepth.width === width && this.sceneDepth.height === height) return this.sceneDepth;
    this.sceneDepth?.destroy();
    this.sceneDepth = this.device.createTexture({ label: 'water scene depth', size: [width, height], format: 'r32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    return this.sceneDepth;
  }

  dispose(): void {
    this.volume?.accumulator.destroy(); this.volume?.texture.destroy(); this.volume = null; this.disposeFoam();
    this.targets?.hdr.destroy(); this.targets?.levels.forEach(level => level.destroy()); this.targets?.uniforms.forEach(buffer => buffer.destroy()); this.targets = null;
    this.tapTargets?.colour.destroy(); this.tapTargets?.depth.destroy(); this.tapTargets?.zBuffer.destroy(); this.tapTargets = null; this.tapMesh.vertices.destroy();
    this.taaState?.history.forEach(texture => texture.destroy()); this.taaState?.uniform.destroy(); this.taaState = null;
    this.frame.destroy(); this.jetPaths.destroy(); this.emptyBodies.destroy(); this.emptyPoses.destroy(); this.noDye.destroy(); this.pops.destroy(); this.popCount.destroy(); this.popStaging.destroy(); this.environment.texture.destroy(); this.table.texture.destroy();
    this.shapes.distance.destroy(); this.shapes.material.destroy();
    this.oilDraws.destroy(); this.oilDrawDefaults.destroy(); this.oilColumns?.destroy(); this.diffuse.destroy(); this.diffuseCursor.destroy(); this.spriteIndices.destroy(); this.sceneDepth?.destroy();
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

/** Baked body shapes as two stacked 3D textures, or 1x1x1 placeholders (every body drawn as its sphere) on failure. */
async function loadBodyShapes(device: GPUDevice): Promise<BodyShapes> {
  try {
    const baked = await loadBakedBodies();
    if (!baked) throw new Error('No baked bodies');
    const size: [number, number, number] = [baked.n, baked.n, baked.n * baked.count];
    const distance = device.createTexture({ label: 'body shape distances', dimension: '3d', size, format: 'r16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    const material = device.createTexture({ label: 'body shape materials', dimension: '3d', size, format: 'r8uint', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: distance }, baked.distances, { bytesPerRow: baked.n * 2, rowsPerImage: baked.n }, size);
    device.queue.writeTexture({ texture: material }, baked.materials, { bytesPerRow: baked.n, rowsPerImage: baked.n }, size);
    return { distance, material, field: [baked.n, baked.count, baked.extent, 1] };
  } catch {
    const placeholder = (format: GPUTextureFormat) => device.createTexture({ label: 'no body shapes', dimension: '3d', size: [1, 1, 1], format, usage: GPUTextureUsage.TEXTURE_BINDING });
    return { distance: placeholder('r16float'), material: placeholder('r8uint'), field: [1, 1, 1, 0] };
  }
}

/** Tank frame → room: yaw about the tank's vertical centre line, then the offset (P4). Identity for a still tank. */
export function tankToRoom(tank: Aabb, motion: { readonly offsetMetres: V3; readonly angleRadians: number }): Mat4 {
  const cx = (tank.min[0] + tank.max[0]) / 2, cz = (tank.min[2] + tank.max[2]) / 2, c = Math.cos(motion.angleRadians), s = Math.sin(motion.angleRadians);
  const [ox, oy, oz] = motion.offsetMetres, m = new Float32Array(16);
  // Column-major: x' = c x + s z, z' = -s x + c z around (cx, cz), as rotateYaw in water.wgsl.
  m.set([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, cx - c * cx - s * cz + ox, oy, cz + s * cx - c * cz + oz, 1]);
  return m;
}
