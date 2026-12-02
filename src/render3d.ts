import { shadeProgramWithTargets } from './shaders/3d/shade';
import {
  SCENE_RASTER_DEPTH_CLEAR, SCENE_RASTER_DEPTH_COMPARE, SCENE_RASTER_DEPTH_FORMAT, SCENE_RASTER_FORMATS,
  sceneRasterProgram, sceneRasterRanges,
} from './sceneRaster3d';
import { MaterialError } from './fluidMaterial';
import { InkProxyError3D, type InkProxyFrameRequest3D, type InkProxyFrameInputs3D, type InkProxyPublication3D } from './inkProxyProducer3d';
import type { InkNativeFrontFrameRequest3D, InkNativeFrontPublication3D, InkNativeFrontRendererTargets3D } from './inkNativeFrontGpu3d';
import type { HeightfieldPublication3D } from './heightfieldSurface3d';
import { SceneAsset3D } from './tapAsset3d';
import {
  sphereProgram,
  blurDProgram,
  gaussProgram,
  curvatureFlowProgram,
  thickProgram,
  wwBillboardProgram,
  ellipsoidProgram,
  bloomBright3Program,
  bloomBlur3Program,
  bloomComp3Program,
  temporalResolve3Program,
  CORNERS_PER_PARTICLE,
  CAP3_MAX
} from './wgsl3d';
import { CAP_WW_MAX, fitRenderSize, MAX_BLUR_PASSES, MAX_BODIES, MAX_LIGHTS } from './renderSafety';
import { MAX_SOLID } from './shapeMatch';
import { LIGHT3_BYTES } from './light3d';
import { createUniformViews } from './gpuParams';
import { SSFR_DEFAULTS, SSFR_SIZE, SSFR_VIEW, writeSsfr, type SsfrTerms } from './ssfr';
import { normalizeReconstruction3D, RECONSTRUCTION_DEFAULTS } from './reconstruction3d';
import { ENV3_EXTRA_SLOT, ENV3_SLOT, writeEnv3Heightfield } from './envUniform3d';
import { CAUSTIC_MAP_SIZE_3D, CAUSTIC_VERTEX_COUNT_3D, causticMap3Program } from './causticMap3d';
import {
  bakeIblIrr,
  bakeIblSpec,
  bakeIblSpecMipChain,
  encodeRgba16Float,
  encodeRgba16FloatRows,
  IBL_IRR_H,
  IBL_IRR_W,
  IBL_SPEC_H,
  IBL_SPEC_MIP_COUNT,
  IBL_SPEC_W,
} from './ibl';
import type { HeightfieldRenderSource3D } from './heightfieldSurface3d';
import { GpuPassProfiler, type GpuPassTiming } from './gpuProfiler';
import { checkedRenderTargetAllocation3D, checkRenderTargetBudget3D, configureCanvasSwapchain, ssfrRenderTargetBytes3D } from './renderTargetAllocation3d';
import { camBasis } from './camera3d';
export { camBasis, cameraPointerMode3D, clampFlyEye, flyStep, FLY_BOUNDS, type CameraPointerMode3D } from './camera3d';

const FIELD_FORMAT = 'rgba16float';

export function ssfrOffscreenTextureUsage3D(flags: Readonly<{
  RENDER_ATTACHMENT: number;
  COPY_SRC: number;
  TEXTURE_BINDING: number;
}>): number {
  return flags.RENDER_ATTACHMENT | flags.COPY_SRC | flags.TEXTURE_BINDING;
}

function halton(index: number, base: number): number {
  let result = 0;
  let fraction = 1 / base;
  let i = Math.max(1, Math.trunc(index));
  while (i > 0) {
    result += fraction * (i % base);
    i = Math.floor(i / base);
    fraction /= base;
  }
  return result;
}

/** Séquence sous-pixel 8 phases centrée, déterministe pour les captures. */
export function taaJitterPx(frame: number): [number, number] {
  const phase = (Math.max(0, Math.trunc(frame)) % 8) + 1;
  return [halton(phase, 2) - 0.5, halton(phase, 3) - 0.5];
}

/** Décale le clip en NDC sans modifier la caméra physique. */
export function applyProjectionJitter(
  vp: Float32Array<ArrayBuffer>,
  jitterPx: readonly [number, number],
  width: number,
  height: number,
): Float32Array<ArrayBuffer> {
  const jx = 2 * jitterPx[0] / Math.max(1, width);
  const jy = 2 * jitterPx[1] / Math.max(1, height);
  for (let col = 0; col < 4; col++) {
    vp[col * 4] += jx * vp[col * 4 + 3];
    vp[col * 4 + 1] += jy * vp[col * 4 + 3];
  }
  return vp;
}

/** Rejette uniquement un saut/NaN ; les mouvements normaux sont reprojetés. */
export function temporalReprojectionUsable(
  current: ArrayLike<number>,
  previous: ArrayLike<number> | null | undefined,
  maxEyeDelta = 250,
): boolean {
  if (!previous || current.length < 32 || previous.length < 32) return false;
  for (let i = 0; i < 32; i++) {
    if (!Number.isFinite(current[i]) || !Number.isFinite(previous[i])) return false;
  }
  return Math.hypot(
    current[16] - previous[16],
    current[17] - previous[17],
    current[18] - previous[18],
  ) <= maxEyeDelta;
}

function persp(fovy: number, aspect: number, near: number, far: number, out: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
  const f = 1 / Math.tan(fovy / 2);
  // WebGPU : z NDC dans [0,1]
  out[0] = f/aspect; out[1] = 0; out[2] = 0; out[3] = 0;
  out[4] = 0; out[5] = f; out[6] = 0; out[7] = 0;
  out[8] = 0; out[9] = 0; out[10] = far/(near-far); out[11] = -1;
  out[12] = 0; out[13] = 0; out[14] = far*near/(near-far); out[15] = 0;
  return out;
}

/**
 * Pas du filtre NR en pixels. Suit le rayon projeté pour rester net en 4K,
 * mais un pas trop grand (caméra proche, gros sprite) dessine un quadrillage.
 */
/** Quart de résolution pour le bloom 3D (passe réelle, pas le glow ACES). */
export function bloomFieldSize(width: number, height: number): { bw: number; bh: number } {
  const w = Math.max(8, Math.floor(Number.isFinite(width) ? width : 8));
  const h = Math.max(8, Math.floor(Number.isFinite(height) ? height : 8));
  return { bw: Math.max(8, Math.floor(w / 4)), bh: Math.max(8, Math.floor(h / 4)) };
}

/** Full-resolution SSFR is reserved for small canvases; shading remains full-res. */
export const SSFR_FULL_RES_PIXEL_BUDGET = 500_000;

/** Champs SSFR à demi-résolution au-delà du budget (lisse les boules, allège le GPU). */
export function ssfrFieldSize(
  width: number,
  height: number,
  fullResolutionPixelBudget = SSFR_FULL_RES_PIXEL_BUDGET,
): { fw: number; fh: number; half: boolean } {
  const bw = Math.max(8, Math.floor(Number.isFinite(width) ? width : 8));
  const bh = Math.max(8, Math.floor(Number.isFinite(height) ? height : 8));
  const budget = Number.isFinite(fullResolutionPixelBudget)
    ? Math.max(64, fullResolutionPixelBudget)
    : Number.POSITIVE_INFINITY;
  const half = bw * bh > budget;
  return {
    fw: Math.max(8, half ? Math.floor(bw / 2) : bw),
    fh: Math.max(8, half ? Math.floor(bh / 2) : bh),
    half
  };
}

export interface SsfrParticleLod {
  sourceCount: number;
  renderedCount: number;
  stride: number;
  radiusScale: number;
  thicknessScale: number;
  mode: 'uniform' | 'surface';
  surfaceCount: number;
}

export interface SsfrSurfaceSelection {
  selectedCount: number;
  surfaceCount: number;
  interiorStride: number;
}

/**
 * Réduit seulement les billboards SSFR, jamais les particules simulées.
 * Le rayon reste proche de la taille physique pour ne pas recréer les fragments
 * économisés; l'épaisseur compense exactement le volume échantillonné.
 */
export function ssfrParticleLod(
  count: number,
  strideOverride = 0,
  surfaceSelection?: SsfrSurfaceSelection | null,
): SsfrParticleLod {
  const sourceCount = Math.min(CAP3_MAX, Math.max(0, Math.trunc(Number.isFinite(count) ? count : 0)));
  const requested = Math.trunc(Number.isFinite(strideOverride) ? strideOverride : 0);
  if (requested === 0 && sourceCount > 32_000 && surfaceSelection){
    const stride = [8, 16, 32].includes(Math.trunc(surfaceSelection.interiorStride))
      ? Math.trunc(surfaceSelection.interiorStride)
      : sourceCount > 80_000 ? 32 : 8;
    const selected = Math.min(sourceCount, Math.max(0, Math.trunc(surfaceSelection.selectedCount) || 0));
    const surfaceCount = Math.min(selected, Math.max(0, Math.trunc(surfaceSelection.surfaceCount) || 0));
    const radiusScale = 1.15;
    return {
      sourceCount,
      renderedCount: selected,
      stride,
      radiusScale,
      thicknessScale: stride / (radiusScale ** 3),
      mode: 'surface',
      surfaceCount,
    };
  }
  const stride = [1, 2, 4, 8].includes(requested)
    ? requested
    : sourceCount > 80_000 ? 4
      : sourceCount > 32_000 ? 2
        : 1;
  const radiusScale = Math.min(Math.cbrt(stride), 1.15);
  return {
    sourceCount,
    renderedCount: Math.ceil(sourceCount / stride),
    stride,
    radiusScale,
    thicknessScale: stride / (radiusScale ** 3),
    mode: 'uniform',
    surfaceCount: 0,
  };
}

export { writeRenderSceneCounts, ENV3_SLOT, ENV3_BYTES } from './envUniform3d';

/** Adhérence paroi SSFR : 1 collait des nappes ; 0.45 laisse voir le carrelage. */
export const WALL_ADHESION_DEFAULT = 0.45;

export function ssfrProjectedRadiusPx(
  ptR: number,
  dist: number,
  height: number,
  tanF: number,
): number {
  const r = Number.isFinite(ptR) && ptR > 0 ? ptR : 1;
  const d = Number.isFinite(dist) && dist > 0 ? dist : 1;
  const h = Number.isFinite(height) && height > 0 ? height : 1;
  const tf = Number.isFinite(tanF) && tanF > 0.05 ? tanF : 0.4;
  return (r / d) / tf * (h * 0.5);
}

/** Noyau NR en pixels : un rayon monde, la profondeur du sample. */
export function ssfrWorldKernelPx(
  depth: number,
  worldRadius: number,
  height: number,
  tanF: number,
  lo = 2,
  hi = 16,
): number {
  const px = ssfrProjectedRadiusPx(worldRadius, depth, height, tanF);
  const minPx = Number.isFinite(lo) ? lo : 2;
  const maxPx = Number.isFinite(hi) ? hi : 16;
  return Math.min(maxPx, Math.max(minPx, px));
}

export function ssfrFilterStepPx(
  ptR: number,
  dist: number,
  height: number,
  tanF: number,
  taps = 12
): number {
  const n = Number.isFinite(taps) && taps > 0 ? taps : 12;
  const kernel = Math.min(72, Math.max(16, ssfrProjectedRadiusPx(ptR, dist, height, tanF) * 1.05));
  return Math.min(7.0, Math.max(1.15, kernel / n));
}

/** Pas du curvature flow : à l'échelle du rayon projeté (1 texel ne fait rien). */
export function ssfrCfStepPx(
  ptR: number,
  dist: number,
  height: number,
  tanF: number
): number {
  const rPx = ssfrProjectedRadiusPx(ptR, dist, height, tanF);
  return Math.min(10, Math.max(2.2, rPx * 0.28));
}

export function writeR3P(
  out: Float32Array<ArrayBuffer>,
  vp: Float32Array<ArrayBuffer>,
  cam: { eye: number[]; right: number[]; up: number[]; fwd: number[] },
  tanF: number,
  aspect: number,
  canvasW = 0,
  canvasH = 0,
  jitterPx: readonly [number, number] = [0, 0],
): void {
  if (out.length < 32 || vp.length < 16) throw new RangeError('R3P buffer too small');
  out.fill(0);
  out.set(vp.subarray(0, 16), 0);
  // WGSL layout: mat4x4f occupies 16 floats, then four aligned vec4f.
  // up.w / fwd.w = taille framebuffer (whitewater vs depth demi-rés.).
  out.set(cam.eye, 16); out[19] = tanF;
  out.set(cam.right, 20); out[23] = aspect;
  const jw = Number.isFinite(jitterPx[0]) ? Math.max(-0.49, Math.min(0.49, jitterPx[0])) : 0;
  const jh = Number.isFinite(jitterPx[1]) ? Math.max(-0.49, Math.min(0.49, jitterPx[1])) : 0;
  out.set(cam.up, 24); out[27] = (Number.isFinite(canvasW) ? canvasW : 0) + jw;
  out.set(cam.fwd, 28); out[31] = (Number.isFinite(canvasH) ? canvasH : 0) + jh;
}

export class Render3D {
  private proxyBound?:{bg:GPUBindGroup;entries:readonly GPUBindGroupEntry[]};
  private proxyCallback=false;
  private proxyClosed=false;
  private proxySerial=0;
  private proxyAllocationRevision=0;
  private proxyEnvDefault=true;
  private proxyEnvShadow?:readonly number[];
  private assertProxyMutable(){if(this.proxyCallback)throw new MaterialError('busy');}
  private proxyFingerprint(){return JSON.stringify([this.kind,this.ssfr.view,this.temporalWeight,this.ptR,this.wallAdhesion,this.particleLodStrideOverride,this.yaw,this.pitch,this.dist,this.target,this.flyEye,this.bw,this.bh,this.fw,this.fh,this.aniso,this.surfaceSelectedCount,this.surfaceParticleCount,this.surfaceInteriorStride]);}
  readonly kind: 'ssfr' | 'hybrid';
  canvas: HTMLCanvasElement;
  device: GPUDevice;
  ctx: GPUCanvasContext;
  format: GPUTextureFormat;
  lastErr: string | null = null;
  ptR = 15.0;
  wallAdhesion = WALL_ADHESION_DEFAULT;
  blurIterations = 2;
  cfIterations = 3;
  depthRadiusScale: number = RECONSTRUCTION_DEFAULTS.depthRadiusScale;
  depthMaxRadiusPx: number = RECONSTRUCTION_DEFAULTS.depthMaxRadiusPx;
  thicknessBlurIterations: number = RECONSTRUCTION_DEFAULTS.thicknessBlurIterations;
  ssfr: SsfrTerms = { ...SSFR_DEFAULTS };
  yaw = 0.52; pitch = -0.38; dist = 820;
  target: [number, number, number] = [0, 150, 0];
  flyEye: [number, number, number] | null = null;

  r3pBuf!: GPUBuffer; sphBuf!: GPUBuffer; dirBufH!: GPUBuffer; dirBufV!: GPUBuffer; dirBufCf!: GPUBuffer;
  envBuf!: GPUBuffer; ssfrBuf!: GPUBuffer; icoBuf!: GPUBuffer; sphBufBody!: GPUBuffer;
  dummySolidBuf!: GPUBuffer;
  dummyClusterBuf!: GPUBuffer;
  lightBuf!: GPUBuffer;
  pipeSph!: GPURenderPipeline; pipeBack!: GPURenderPipeline; pipeThick!: GPURenderPipeline;
  pipeBlur!: GPURenderPipeline; pipeGauss!: GPURenderPipeline; pipeCf!: GPURenderPipeline;
  pipeShade!: GPURenderPipeline; pipeWw!: GPURenderPipeline; pipeTemporal!: GPURenderPipeline;
  pipeCaustic?: GPURenderPipeline;
  L_cam!: GPUBindGroupLayout; L_blur!: GPUBindGroupLayout; L_shade!: GPUBindGroupLayout; L_ww!: GPUBindGroupLayout; L_temporal!: GPUBindGroupLayout;
  /** Primary hits of the tank frame and the tap come from a raster pass (src/sceneRaster3d.ts). */
  primaryRaster = true;
  L_sceneRaster?: GPUBindGroupLayout; pipeSceneRaster?: GPURenderPipeline; bgSceneRaster?: GPUBindGroup;
  sceneRasterRangeBuf?: GPUBuffer;
  rasterHitTex?: GPUTexture; rasterNormalTex?: GPUTexture; rasterAlbedoTex?: GPUTexture; rasterDepthTex?: GPUTexture;
  rasterViews?: { hit: GPUTextureView; normal: GPUTextureView; albedo: GPUTextureView; depth: GPUTextureView };
  L_caustic?: GPUBindGroupLayout;
  bgCaustic?: GPUBindGroup;
  causticTex?: GPUTexture;
  causticView?: GPUTextureView;
  bgWw?: GPUBindGroup[];
  wwBuf?: GPUBuffer;
  dummyWw!: GPUBuffer;
  sampler!: GPUSampler;
  particleBuf?: GPUBuffer; bodyBuf?: GPUBuffer; rockGpuBuf?: GPUBuffer; solidGpuBuf?: GPUBuffer;
  bgSph?: GPUBindGroup; bgSphBody?: GPUBindGroup; bgSphRock?: GPUBindGroup;
  bgBlurAH?: GPUBindGroup; bgBlurBV?: GPUBindGroup; bgGaussThH?: GPUBindGroup;
  private sceneAsset!: SceneAsset3D;
  bgCfA?: GPUBindGroup; bgCfB?: GPUBindGroup; bgShade?: GPUBindGroup;
  cssW = 0; cssH = 0; bw = 0; bh = 0;
  fw = 0; fh = 0;
  resolutionLimited = false;
  ssfrFullResolutionPixelBudget = SSFR_FULL_RES_PIXEL_BUDGET;
  particleLodStrideOverride = 0;
  lastParticleLod: SsfrParticleLod = ssfrParticleLod(0);
  surfaceIndexBuf?: GPUBuffer;
  surfaceIndirectBuf?: GPUBuffer;
  surfaceSelectedCount = 0;
  surfaceParticleCount = 0;
  surfaceInteriorStride = 1;
  fieldA!: GPUTexture; fieldB!: GPUTexture; fieldRaw!: GPUTexture; fieldBack!: GPUTexture;
  fieldThick!: GPUTexture; depthTex!: GPUTexture;
  viewA!: GPUTextureView; viewB!: GPUTextureView; viewRaw!: GPUTextureView; viewBack!: GPUTextureView;
  viewThick!: GPUTextureView; viewDepth!: GPUTextureView;
  offscreen = false; offTex: GPUTexture | null = null; headlessSet = false;
  frameColorTex: GPUTexture | null = null;
  indirectBuf: GPUBuffer | null = null;
  _r3p?: Float32Array<ArrayBuffer>;
  _sph16?: Float32Array<ArrayBuffer>;
  _ssfrViews = createUniformViews(SSFR_SIZE);
  _maxPass = 99;
  _renderPassCount = 0;
  _gpuProfiler: GpuPassProfiler;
  aniso = false;
  gBuf?: GPUBuffer;
  bloomAmt = 0.6;
  bloomOk = true;
  bloomA?: GPUTexture; bloomB?: GPUTexture;
  viewBloomA?: GPUTextureView; viewBloomB?: GPUTextureView;
  pipeBright3?: GPURenderPipeline;
  pipeBloomBlur?: GPURenderPipeline;
  pipeBloomComp?: GPURenderPipeline;
  L_bright?: GPUBindGroupLayout;
  dirBufBloomH?: GPUBuffer;
  dirBufBloomV?: GPUBuffer;
  bloomW = 0; bloomH = 0;
  sceneTex!: GPUTexture; viewScene!: GPUTextureView;
  historyColorViews!: GPUTextureView[];
  temporalGroups!: GPUBindGroup[];
  bloomGroups?: { bright: GPUBindGroup; horizontal: GPUBindGroup; vertical: GPUBindGroup; composite: GPUBindGroup };
  private uploadedBloomAmount = NaN;
  historyColor!: [GPUTexture, GPUTexture];
  historyDepth!: [GPUTexture, GPUTexture];
  temporalBuf!: GPUBuffer;
  previousBodyBuf!: GPUBuffer;
  temporalIndex = 0;
  temporalFrame = 0;
  temporalValid = false;
  temporalWeight = 0.68;
  _prevTemporalCamera?: Float32Array<ArrayBuffer>;
  _temporalParams?: Float32Array<ArrayBuffer>;
  _prevTemporalView = -1;
  _prevTemporalBodyCount = 0;
  iblSamp!: GPUSampler;
  iblSpecTex!: GPUTexture;
  iblIrrTex!: GPUTexture;
  _iblKey = '';
  heightfieldSource?: HeightfieldRenderSource3D;
  dummyHfBuf!: GPUBuffer;
  private readonly _deviceErrorHandler: (event: GPUUncapturedErrorEvent) => void;

  static async create(canvas: HTMLCanvasElement, device: GPUDevice, opts?: { aniso?: boolean; hybrid?: boolean; primaryRaster?: boolean; signal?: AbortSignal }){
    opts?.signal?.throwIfAborted();
    const r = new Render3D(canvas, device, opts?.hybrid ? 'hybrid' : 'ssfr');
    r.aniso = opts?.aniso !== false;
    r.primaryRaster = opts?.primaryRaster !== false;
    r.ssfr.range = r.aniso ? 40 : 36;
    try { await r.init(opts?.signal); opts?.signal?.throwIfAborted(); } catch (error) { r.destroy(); throw error; }
    return r;
  }

  constructor(canvas: HTMLCanvasElement, device: GPUDevice, kind: 'ssfr' | 'hybrid' = 'ssfr'){
    this.kind = kind;
    this.canvas = canvas;
    this.device = device;
    this._gpuProfiler = new GpuPassProfiler(device, 48);
    this.ctx = canvas.getContext('webgpu') as GPUCanvasContext;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.lastErr = null;
    this.ptR = 15.0;
    this.wallAdhesion = WALL_ADHESION_DEFAULT;
    this.blurIterations = 2;
    this.cfIterations = 3;
    this.ssfr = { ...SSFR_DEFAULTS };
    this._deviceErrorHandler = event => {
      this.lastErr = (event.error && event.error.message) || String(event.error || event);
    };
    // caméra orbitale ; flyEye non-null = vol libre dans le bac
    this.yaw = 0.52;
    this.pitch = -0.38;
    this.dist = 820;
    this.target = [0, 150, 0];
    this.flyEye = null;
    device.addEventListener?.('uncapturederror', this._deviceErrorHandler);
  }

  async init(signal?: AbortSignal): Promise<void> {
    this.assertProxyMutable();
    await this._gpuProfiler.allocate(signal);
    const attempt = await configureCanvasSwapchain(this.device, this.ctx, [
      {
        device: this.device, format: this.format, alphaMode: 'opaque',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
      },
      {
        device: this.device, format: this.format, alphaMode: 'opaque',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      },
      { device: this.device, format: this.format, alphaMode: 'opaque' },
    ], signal);
    this.bloomOk = attempt === 0;
    this.sceneAsset = await SceneAsset3D.acquire(this.device, signal);
    signal?.throwIfAborted();
    const d = this.device;
    const mods = {
      sph: d.createShaderModule({ label: 'ssfr.sph', code: this.aniso ? ellipsoidProgram : sphereProgram }),
      thick: d.createShaderModule({ label: 'ssfr.thick', code: thickProgram }),
      blur: d.createShaderModule({ label: 'ssfr.blur', code: blurDProgram(this.aniso ? 16 : 12) }),
      gauss: d.createShaderModule({ label: 'ssfr.gauss', code: gaussProgram(8) }),
      cf: d.createShaderModule({ label: 'ssfr.curvatureFlow', code: curvatureFlowProgram }),
      shade: d.createShaderModule({ label: 'ssfr.shade', code: shadeProgramWithTargets(true, this.primaryRaster) }),
      sceneRaster: this.primaryRaster
        ? d.createShaderModule({ label: 'ssfr.sceneRaster', code: sceneRasterProgram }) : undefined,
      ww: d.createShaderModule({ label: 'ssfr.whitewater', code: wwBillboardProgram }),
      bloomBright: d.createShaderModule({ label: 'ssfr.bloomBright', code: bloomBright3Program }),
      bloomBlur: d.createShaderModule({ label: 'ssfr.bloomBlur', code: bloomBlur3Program }),
      bloomComp: d.createShaderModule({ label: 'ssfr.bloomComp', code: bloomComp3Program }),
      temporal: d.createShaderModule({ label: 'ssfr.temporal', code: temporalResolve3Program }),
      caustic: d.createShaderModule({ label: 'ssfr.causticMap', code: causticMap3Program })
    };
    for (const [name, mod] of Object.entries(mods)){
      if (!mod) continue;
      const info = await Promise.race<GPUCompilationInfo | null>([
        mod.getCompilationInfo(),
        new Promise(r => setTimeout(() => r(null), 2500))
      ]);
      signal?.throwIfAborted();
      if (!info) continue;
      for (const msg of info.messages){
        if (msg.type === 'error') throw new Error(name + ' ' + msg.lineNum + ':' + msg.linePos + ' ' + msg.message);
      }
    }
    await this.allocateOwnedBuffers(signal);
    await this.allocatePipelines(mods, signal);
    this.sampler = d.createSampler({
      magFilter: 'linear', minFilter: 'linear',
      addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge'
    });
    this.iblSamp = d.createSampler({
      magFilter: 'linear', minFilter: 'linear',
      mipmapFilter: 'linear',
      addressModeU: 'repeat', addressModeV: 'clamp-to-edge'
    });
    await this.allocateFixedTextures(signal);
  }

  /** Pipelines du renderer. Pas de plafond en octets : un pipeline n’a pas de taille portable. */
  async allocatePipelines(mods: {
    sph: GPUShaderModule; thick: GPUShaderModule; blur: GPUShaderModule; gauss: GPUShaderModule;
    cf: GPUShaderModule; shade: GPUShaderModule; sceneRaster?: GPUShaderModule; ww: GPUShaderModule; bloomBright: GPUShaderModule;
    bloomBlur: GPUShaderModule; bloomComp: GPUShaderModule; temporal: GPUShaderModule;
    caustic?: GPUShaderModule;
  }, signal?: AbortSignal): Promise<void> {
    if (this.pipeSph && this.pipeTemporal) return;
    signal?.throwIfAborted();
    const d = this.device;
    const pipelines = await checkedRenderTargetAllocation3D(d, () => {
    const L_cam = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 5, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
        { binding: 6, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }
      ]
    });
    const pipeSph = d.createRenderPipeline({
      label: 'ssfr.depth',
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_cam] }),
      vertex: { module: mods.sph, entryPoint: 'vs' },
      fragment: {
        module: mods.sph, entryPoint: 'fs',
        targets: [{ format: FIELD_FORMAT }]
      },
      primitive: { topology: 'triangle-list' },
      depthStencil: {
        format: 'depth24plus',
        depthWriteEnabled: true,
        depthCompare: 'less'
      }
    });

    const pipeBack = d.createRenderPipeline({
      label: 'ssfr.backDepth',
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_cam] }),
      vertex: { module: mods.sph, entryPoint: 'vs' },
      fragment: {
        module: mods.sph, entryPoint: 'fsBack',
        targets: [{
          format: FIELD_FORMAT,
          blend: {
            color: { srcFactor: 'one', dstFactor: 'one', operation: 'max' },
            alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'max' }
          }
        }]
      },
      primitive: { topology: 'triangle-list' }
    });

    const pipeThick = d.createRenderPipeline({
      label: 'ssfr.thick',
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_cam] }),
      vertex: { module: mods.thick, entryPoint: 'vs' },
      fragment: {
        module: mods.thick, entryPoint: 'fs',
        targets: [{
          format: FIELD_FORMAT,
          blend: {
            color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }
          }
        }]
      },
      primitive: { topology: 'triangle-list' }
    });

    const L_blur = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }
      ]
    });
    const pipeBlur = d.createRenderPipeline({
      label: 'ssfr.blur',
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_blur] }),
      vertex: { module: mods.blur, entryPoint: 'vs' },
      fragment: { module: mods.blur, entryPoint: 'fs', targets: [{ format: FIELD_FORMAT }] },
      primitive: { topology: 'triangle-strip' }
    });
    const pipeGauss = d.createRenderPipeline({
      label: 'ssfr.gauss',
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_blur] }),
      vertex: { module: mods.gauss, entryPoint: 'vs' },
      fragment: { module: mods.gauss, entryPoint: 'fs', targets: [{ format: FIELD_FORMAT }] },
      primitive: { topology: 'triangle-strip' }
    });
    const pipeCf = d.createRenderPipeline({
      label: 'ssfr.curvatureFlow',
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_blur] }),
      vertex: { module: mods.cf, entryPoint: 'vs' },
      fragment: { module: mods.cf, entryPoint: 'fs', targets: [{ format: FIELD_FORMAT }] },
      primitive: { topology: 'triangle-strip' }
    });

    const L_shade = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
        { binding: 6, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
        { binding: 7, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 8, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 12, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
        { binding: 13, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
        { binding: 14, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 15, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 16, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 17, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
        { binding: 18, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 19, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        ...(this.primaryRaster ? [
          { binding: 20, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' as const } },
          { binding: 21, visibility: GPUShaderStage.FRAGMENT, texture: {} },
          { binding: 22, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        ] : []),
      ]
    });
    const L_sceneRaster = this.primaryRaster ? d.createBindGroupLayout({
      label: 'ssfr.sceneRaster',
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
        { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
      ],
    }) : undefined;
    const pipeSceneRaster = L_sceneRaster && mods.sceneRaster ? d.createRenderPipeline({
      label: 'ssfr.sceneRaster',
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_sceneRaster, this.sceneAsset.rasterLayout] }),
      vertex: { module: mods.sceneRaster, entryPoint: 'vs' },
      fragment: { module: mods.sceneRaster, entryPoint: 'fs', targets: SCENE_RASTER_FORMATS.map(format => ({ format })) },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: SCENE_RASTER_DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: SCENE_RASTER_DEPTH_COMPARE },
    }) : undefined;
    const L_caustic = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }
      ]
    });
    const pipeCaustic = mods.caustic ? d.createRenderPipeline({
      label: 'ssfr.causticMap',
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_caustic] }),
      vertex: { module: mods.caustic, entryPoint: 'vs' },
      fragment: {
        module: mods.caustic,
        entryPoint: 'fs',
        targets: [{
          format: FIELD_FORMAT,
          blend: {
            color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
          },
        }]
      },
      primitive: { topology: 'triangle-list', cullMode: 'none' }
    }) : undefined;
    const pipeShade = d.createRenderPipeline({
      label: 'ssfr.shade',
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_shade, this.sceneAsset.layout] }),
      vertex: { module: mods.shade, entryPoint: 'vs' },
      fragment: { module: mods.shade, entryPoint: 'fs', targets: [
        { format: FIELD_FORMAT }, { format: FIELD_FORMAT },
      ] },
      primitive: { topology: 'triangle-strip' }
    });

    const L_ww = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: {} }
      ]
    });
    const pipeWw = d.createRenderPipeline({
      label: 'ssfr.whitewater',
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_ww] }),
      vertex: { module: mods.ww, entryPoint: 'vs' },
      fragment: {
        module: mods.ww, entryPoint: 'fs',
        targets: [{
          format: FIELD_FORMAT,
          blend: {
            color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }
          }
        }]
      },
      primitive: { topology: 'triangle-list' }
    });

    const L_bright = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} }
      ]
    });
    const pipeBright3 = d.createRenderPipeline({
      label: 'ssfr.bloomBright',
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_bright] }),
      vertex: { module: mods.bloomBright, entryPoint: 'vs' },
      fragment: { module: mods.bloomBright, entryPoint: 'fs', targets: [{ format: FIELD_FORMAT }] },
      primitive: { topology: 'triangle-strip' }
    });
    const pipeBloomBlur = d.createRenderPipeline({
      label: 'ssfr.bloomBlur',
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_blur] }),
      vertex: { module: mods.bloomBlur, entryPoint: 'vs' },
      fragment: { module: mods.bloomBlur, entryPoint: 'fs', targets: [{ format: FIELD_FORMAT }] },
      primitive: { topology: 'triangle-strip' }
    });
    const pipeBloomComp = d.createRenderPipeline({
      label: 'ssfr.bloomComp',
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_blur] }),
      vertex: { module: mods.bloomComp, entryPoint: 'vs' },
      fragment: {
        module: mods.bloomComp, entryPoint: 'fs',
        targets: [{
          format: FIELD_FORMAT,
          blend: {
            color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
            alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' }
          }
        }]
      },
      primitive: { topology: 'triangle-strip' }
    });
    const L_temporal = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 6, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 7, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
        { binding: 8, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } }
      ]
    });
    const pipeTemporal = d.createRenderPipeline({
      label: 'ssfr.temporalResolve',
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_temporal] }),
      vertex: { module: mods.temporal, entryPoint: 'vs' },
      fragment: {
        module: mods.temporal,
        entryPoint: 'fs',
        targets: [{ format: this.format }, { format: FIELD_FORMAT }]
      },
      primitive: { topology: 'triangle-strip' }
    });
    return {
      L_cam, L_blur, L_shade, L_ww, L_bright, L_temporal, L_caustic, L_sceneRaster, pipeSceneRaster,
      pipeSph, pipeBack, pipeThick, pipeBlur, pipeGauss, pipeCf, pipeShade, pipeWw,
      pipeBright3, pipeBloomBlur, pipeBloomComp, pipeTemporal, pipeCaustic,
    };
    }, () => {}, signal);
    Object.assign(this, pipelines);
  }

  /** Buffers propres au renderer. Les buffers de Sim3D restent fournis par attach*. Hors plafond 384/768. */
  async allocateOwnedBuffers(signal?: AbortSignal): Promise<void> {
    this.assertProxyMutable();
    if (this.r3pBuf && this.sphBufBody && this.previousBodyBuf) return;
    signal?.throwIfAborted();
    const created: GPUBuffer[] = [];
    const make = (descriptor: GPUBufferDescriptor): GPUBuffer => {
      const buffer = this.device.createBuffer(descriptor);
      created.push(buffer);
      return buffer;
    };
    const U = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    const owned = await checkedRenderTargetAllocation3D(this.device, () => {
      const r3pBuf = make({ label: 'ssfr.r3p', size: 128, usage: U });
      const sceneRasterRangeBuf = this.primaryRaster ? make({ label: 'ssfr.sceneRasterRanges', size: 16, usage: U }) : undefined;
      const sphBuf = make({ label: 'ssfr.sph', size: 64, usage: U });
      const dirBufH = make({ label: 'ssfr.nrH', size: 32, usage: U });
      const dirBufV = make({ label: 'ssfr.nrV', size: 32, usage: U });
      const dirBufCf = make({ label: 'ssfr.cfDir', size: 32, usage: U });
      const envBuf = make({ label: 'ssfr.env', size: 128, usage: U });
      const env0 = new Float32Array(32);
      env0[ENV3_SLOT.keyI] = 1;
      env0[ENV3_SLOT.fillI] = 0.42;
      this.device.queue.writeBuffer(envBuf, 0, env0);
      const dummyHfBuf = make({ size: 16, usage: storage });
      this.device.queue.writeBuffer(dummyHfBuf, 0, new Float32Array(4));
      const lightBuf = make({ size: MAX_LIGHTS * LIGHT3_BYTES, usage: storage });
      this.device.queue.writeBuffer(lightBuf, 0, new Float32Array(MAX_LIGHTS * 12));
      const ssfrBuf = make({ size: SSFR_SIZE, usage: U });
      writeSsfr(this._ssfrViews, this.ssfr);
      this.device.queue.writeBuffer(ssfrBuf, 0, this._ssfrViews.f32);
      const dummySolidBuf = make({ size: MAX_BODIES * 64, usage: storage });
      this.device.queue.writeBuffer(dummySolidBuf, 0, new Float32Array(MAX_BODIES * 16));
      const dummyClusterBuf = make({ size: MAX_SOLID * 16, usage: storage });
      this.device.queue.writeBuffer(dummyClusterBuf, 0, new Float32Array(MAX_SOLID * 4));
      const dummyWw = make({ size: 16, usage: storage });
      this.device.queue.writeBuffer(dummyWw, 0, new Float32Array(4));
      const icoBuf = make({ size: 16, usage: storage });
      this.device.queue.writeBuffer(icoBuf, 0, new Float32Array(4));
      const dirBufBloomH = make({ size: 32, usage: U });
      const dirBufBloomV = make({ size: 32, usage: U });
      const temporalBuf = make({ size: 96, usage: U });
      const previousBodyBuf = make({
        label: 'ssfr.temporalPreviousBodies', size: MAX_BODIES * 64, usage: storage,
      });
      this.device.queue.writeBuffer(previousBodyBuf, 0, new Float32Array(MAX_BODIES * 16));
      const sphBufBody = make({ size: 64, usage: U });
      const sph0 = new Float32Array(16);
      sph0[0] = this.ptR;
      sph0[12] = this.wallAdhesion;
      this.device.queue.writeBuffer(sphBuf, 0, sph0);
      const sphB = new Float32Array(16);
      sphB[0] = this.ptR; sphB[1] = 1;
      this.device.queue.writeBuffer(sphBufBody, 0, sphB);
      return {
        r3pBuf, sphBuf, dirBufH, dirBufV, dirBufCf, envBuf, dummyHfBuf, lightBuf, ssfrBuf,
        dummySolidBuf, dummyClusterBuf, dummyWw, icoBuf, dirBufBloomH, dirBufBloomV,
        temporalBuf, previousBodyBuf, sphBufBody, sceneRasterRangeBuf,
      };
    }, () => { for (const buffer of created) buffer.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) { for (const buffer of created) buffer.destroy(); throw error; }
    Object.assign(this, owned);
  }

  /** Textures IBL de taille fixe. Hors du plafond 384/768, qui ne couvre que les cibles redimensionnables. */
  async allocateFixedTextures(signal?: AbortSignal): Promise<void> {
    this.assertProxyMutable();
    if (this.iblSpecTex && this.iblIrrTex) return;
    signal?.throwIfAborted();
    const created: GPUTexture[] = [];
    const make = (descriptor: GPUTextureDescriptor): GPUTexture => {
      const texture = this.device.createTexture(descriptor);
      created.push(texture);
      return texture;
    };
    const iblUsage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST;
    const causticUsage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    const fixed = await checkedRenderTargetAllocation3D(this.device, () => ({
      spec: make({
        size: [IBL_SPEC_W, IBL_SPEC_H], format: 'rgba16float',
        mipLevelCount: IBL_SPEC_MIP_COUNT, usage: iblUsage,
      }),
      irr: make({ size: [IBL_IRR_W, IBL_IRR_H], format: 'rgba16float', usage: iblUsage }),
      caustic: make({
        label: 'ssfr.causticMapTex',
        size: [CAUSTIC_MAP_SIZE_3D, CAUSTIC_MAP_SIZE_3D],
        format: FIELD_FORMAT,
        usage: causticUsage,
      }),
    }), () => { for (const texture of created) texture.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) { for (const texture of created) texture.destroy(); throw error; }
    this.iblSpecTex = fixed.spec;
    this.iblIrrTex = fixed.irr;
    this.causticTex = fixed.caustic;
    this.causticView = fixed.caustic.createView();
    this.setIbl(129, 59, 1, 0.42);
  }

  async resize(cssW: number, cssH: number, dpr: number, signal?: AbortSignal): Promise<void> {
    this.assertProxyMutable();
    const fitted = fitRenderSize(
      cssW,
      cssH,
      dpr,
      this.device.limits.maxTextureDimension2D
    );
    const bw = fitted.width;
    const bh = fitted.height;
    const { fw, fh } = ssfrFieldSize(bw, bh, this.ssfrFullResolutionPixelBudget);
    signal?.throwIfAborted();
    if (this.bw === bw && this.bh === bh && this.fw === fw && this.fh === fh) {
      this.cssW = fitted.cssWidth; this.cssH = fitted.cssHeight;
      this.resolutionLimited = fitted.limited;
      return;
    }
    const bsz = bloomFieldSize(bw, bh);
    checkRenderTargetBudget3D(
      this.bw ? ssfrRenderTargetBytes3D(this.bw, this.bh, this.fw, this.fh,
        this.bloomW, this.bloomH, this.offscreen, this.primaryRaster) : 0,
      ssfrRenderTargetBytes3D(bw, bh, fw, fh, bsz.bw, bsz.bh, this.offscreen, this.primaryRaster),
    );
    const d = this.device;
    const oldTextures = [
      this.fieldA, this.fieldB, this.fieldRaw, this.fieldBack, this.fieldThick, this.depthTex,
      this.sceneTex, ...(this.historyColor ?? []), ...(this.historyDepth ?? []),
      this.bloomA, this.bloomB, this.offTex,
      this.rasterHitTex, this.rasterNormalTex, this.rasterAlbedoTex, this.rasterDepthTex,
    ];
    const fieldUsage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST;
    const created: GPUTexture[] = [];
    const make = (descriptor: GPUTextureDescriptor): GPUTexture => {
      const texture = d.createTexture(descriptor);
      created.push(texture);
      return texture;
    };
    const stage = await checkedRenderTargetAllocation3D(d, () => {
      const next = Object.create(this) as Render3D;
      next.bw = bw; next.bh = bh; next.fw = fw; next.fh = fh;
      next.bloomW = bsz.bw; next.bloomH = bsz.bh;
      next.fieldA = make({ size: [fw, fh], format: FIELD_FORMAT, usage: fieldUsage });
      next.fieldB = make({ size: [fw, fh], format: FIELD_FORMAT, usage: fieldUsage });
      next.fieldRaw = make({
      size: [fw, fh],
      format: FIELD_FORMAT,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
    });
      next.fieldBack = make({
      size: [fw, fh],
      format: FIELD_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
    });
      next.fieldThick = make({
      size: [fw, fh],
      format: FIELD_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
    });
      next.depthTex = make({ size: [fw, fh], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT });
      next.viewA = next.fieldA.createView();
      next.viewB = next.fieldB.createView();
      next.viewRaw = next.fieldRaw.createView();
      next.viewBack = next.fieldBack.createView();
      next.viewThick = next.fieldThick.createView();
      next.viewDepth = next.depthTex.createView();
    const temporalColorUsage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
      next.sceneTex = make({ size: [bw, bh], format: FIELD_FORMAT, usage: temporalColorUsage });
      next.viewScene = next.sceneTex.createView();
      next.historyColor = [
        make({ size: [bw, bh], format: FIELD_FORMAT, usage: temporalColorUsage }),
        make({ size: [bw, bh], format: FIELD_FORMAT, usage: temporalColorUsage }),
      ];
      next.historyDepth = [
        make({ size: [fw, fh], format: FIELD_FORMAT, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }),
        make({ size: [fw, fh], format: FIELD_FORMAT, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }),
      ];
      next.bloomA = make({
      size: [bsz.bw, bsz.bh],
      format: FIELD_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
    });
      next.bloomB = make({
      size: [bsz.bw, bsz.bh],
      format: FIELD_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
    });
      next.viewBloomA = next.bloomA.createView();
      next.viewBloomB = next.bloomB.createView();
      if (this.primaryRaster) {
        const rasterUsage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
        next.rasterHitTex = make({ label: 'ssfr.rasterHit', size: [bw, bh], format: SCENE_RASTER_FORMATS[0], usage: rasterUsage });
        next.rasterNormalTex = make({ label: 'ssfr.rasterNormal', size: [bw, bh], format: SCENE_RASTER_FORMATS[1], usage: rasterUsage });
        next.rasterAlbedoTex = make({ label: 'ssfr.rasterAlbedo', size: [bw, bh], format: SCENE_RASTER_FORMATS[2], usage: rasterUsage });
        next.rasterDepthTex = make({
          label: 'ssfr.rasterDepth', size: [bw, bh], format: SCENE_RASTER_DEPTH_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT,
        });
        next.rasterViews = {
          hit: next.rasterHitTex.createView(), normal: next.rasterNormalTex.createView(),
          albedo: next.rasterAlbedoTex.createView(), depth: next.rasterDepthTex.createView(),
        };
      }

    const view = (t: GPUTexture) => t.createView();
      if (next.particleBuf) next._rebuildSphBg();
      next.bgBlurAH = d.createBindGroup({ layout: this.L_blur, entries: [
      { binding: 0, resource: this.sampler },
      { binding: 1, resource: view(next.fieldA) },
      { binding: 2, resource: { buffer: this.dirBufH } }
    ]});
      next.bgBlurBV = d.createBindGroup({ layout: this.L_blur, entries: [
      { binding: 0, resource: this.sampler },
      { binding: 1, resource: view(next.fieldB) },
      { binding: 2, resource: { buffer: this.dirBufV } }
    ]});
      next.bgGaussThH = d.createBindGroup({ layout: this.L_blur, entries: [
      { binding: 0, resource: this.sampler },
      { binding: 1, resource: view(next.fieldThick) },
      { binding: 2, resource: { buffer: this.dirBufH } }
    ]});
      next.bgCfA = d.createBindGroup({ layout: this.L_blur, entries: [
      { binding: 0, resource: this.sampler },
      { binding: 1, resource: view(next.fieldA) },
      { binding: 2, resource: { buffer: this.dirBufCf } }
    ]});
      next.bgCfB = d.createBindGroup({ layout: this.L_blur, entries: [
      { binding: 0, resource: this.sampler },
      { binding: 1, resource: view(next.fieldB) },
      { binding: 2, resource: { buffer: this.dirBufCf } }
    ]});
      next._rebuildShadeBg();
      next.historyColorViews = next.historyColor.map(texture => texture.createView());
      next._rebuildTemporalGroups();
      if (next.dirBufBloomH && next.dirBufBloomV && next.L_bright) {
        const blur = (image: GPUTextureView, buffer: GPUBuffer) => d.createBindGroup({
          layout: next.L_blur, entries: [
            { binding: 0, resource: next.sampler }, { binding: 1, resource: image },
            { binding: 2, resource: { buffer } },
          ],
        });
        next.bloomGroups = {
          bright: d.createBindGroup({ layout: next.L_bright, entries: [
            { binding: 0, resource: next.sampler }, { binding: 1, resource: next.viewScene },
          ] }),
          horizontal: blur(next.viewBloomA, next.dirBufBloomH),
          vertical: blur(next.viewBloomB, next.dirBufBloomV),
          composite: blur(next.viewBloomA, next.dirBufBloomV),
        };
      }
      next._rebuildWwBg();
      if (this.offscreen){
        next.offTex = make({
        size: [bw, bh],
        format: this.format,
        usage: ssfrOffscreenTextureUsage3D(GPUTextureUsage),
      });
      }
      return next;
    }, () => { for (const texture of created) texture.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) { for (const texture of created) texture.destroy(); throw error; }
    // Commit only after both WebGPU error scopes have settled and abort is checked.
    for (const key of [
      'fieldA', 'fieldB', 'fieldRaw', 'fieldBack', 'fieldThick', 'depthTex',
      'viewA', 'viewB', 'viewRaw', 'viewBack', 'viewThick', 'viewDepth',
      'sceneTex', 'viewScene', 'historyColor', 'historyDepth', 'bloomA', 'bloomB',
      'viewBloomA', 'viewBloomB', 'bgSph', 'bgBlurAH', 'bgBlurBV', 'bgGaussThH',
      'bgCfA', 'bgCfB', 'bgShade', 'bgWw', 'offTex', 'historyColorViews', 'temporalGroups', 'bloomGroups',
      'rasterHitTex', 'rasterNormalTex', 'rasterAlbedoTex', 'rasterDepthTex', 'rasterViews', 'bgSceneRaster',
    ] as const) (this as unknown as Record<string, unknown>)[key] =
      (stage as unknown as Record<string, unknown>)[key];
    this.cssW = fitted.cssWidth; this.cssH = fitted.cssHeight;
    this.resolutionLimited = fitted.limited;
    this.bw = bw; this.bh = bh; this.fw = fw; this.fh = fh;
    this.bloomW = bsz.bw; this.bloomH = bsz.bh;
    this.temporalIndex = 0; this.temporalFrame = 0;
    this.temporalValid = false; this._prevTemporalCamera = undefined;
    this.canvas.width = bw; this.canvas.height = bh;
    this.uploadedBloomAmount = NaN;
    this._writeBloomUniforms();
    this._writeNrDir();
    for (const texture of oldTextures) texture?.destroy();
  }

  private _writeBloomUniforms(){
    if (this.dirBufBloomH && this.dirBufBloomV && this.uploadedBloomAmount !== this.bloomAmt){
      this.uploadedBloomAmount = this.bloomAmt;
      this.device.queue.writeBuffer(this.dirBufBloomH, 0, new Float32Array([1 / this.bloomW, 0, 0, this.bloomAmt]));
      this.device.queue.writeBuffer(this.dirBufBloomV, 0, new Float32Array([0, 1 / this.bloomH, 0, this.bloomAmt]));
    }
  }

  attachParticles(buf: GPUBuffer): void {
    this.assertProxyMutable();
    this.particleBuf = buf;
    if (this.bgSph) this._rebuildSphBg();
  }

  attachBodies(buf: GPUBuffer): void {
    this.assertProxyMutable();
    this.bodyBuf = buf;
    this._prevTemporalBodyCount = 0;
    this.temporalValid = false;
    if (this.previousBodyBuf) {
      this.device.queue.writeBuffer(this.previousBodyBuf, 0, new Float32Array(MAX_BODIES * 16));
    }
    if (this.historyColorViews) this._rebuildTemporalGroups();
    this._rebuildBodyBg();
    if (this.L_shade && this.fieldA && this.fieldThick) this._rebuildShadeBg();
  }

  attachWhitewater(buf: GPUBuffer): void {
    this.assertProxyMutable();
    this.wwBuf = buf;
    this._rebuildWwBg();
  }

  private _rebuildTemporalGroups(){
    this.temporalGroups = this.historyColorViews.map((color, src) => this.device.createBindGroup({
      layout: this.L_temporal,
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: this.viewScene },
        { binding: 2, resource: color },
        { binding: 3, resource: this.viewA },
        { binding: 4, resource: this.historyDepth[src].createView() },
        { binding: 5, resource: { buffer: this.temporalBuf } },
        { binding: 6, resource: { buffer: this.r3pBuf } },
        { binding: 7, resource: { buffer: this.bodyBuf ?? this.dummySolidBuf } },
        { binding: 8, resource: { buffer: this.previousBodyBuf } },
      ],
    }));
  }

  _rebuildWwBg(){
    this.assertProxyMutable();
    if (!this.L_ww || !this.fieldA || !this.fieldBack || !this.historyColor) return;
    this.bgWw = this.historyColor.map(texture => this.device.createBindGroup({
      layout: this.L_ww,
      entries: [
        { binding: 0, resource: { buffer: this.r3pBuf } },
        { binding: 1, resource: { buffer: this.wwBuf ?? this.dummyWw } },
        { binding: 2, resource: this.sampler },
        { binding: 3, resource: this.fieldA.createView() },
        { binding: 4, resource: this.fieldBack.createView() },
        { binding: 5, resource: texture.createView() }
      ]
    }));
  }

  attachSolids(buf: GPUBuffer): void {
    this.assertProxyMutable();
    this.solidGpuBuf = buf;
    if (this.L_shade && this.fieldA && this.fieldThick) this._rebuildShadeBg();
  }

  attachRocks(buf: GPUBuffer): void {
    this.assertProxyMutable();
    this.rockGpuBuf = buf;
    if (this.L_cam){
      this.bgSphRock = this.device.createBindGroup({
        layout: this.L_cam,
        entries: [
          { binding: 0, resource: { buffer: this.r3pBuf } },
          { binding: 1, resource: { buffer: this.sphBufBody } },
          { binding: 2, resource: { buffer: this.rockGpuBuf } },
          { binding: 3, resource: { buffer: this.icoBuf } },
          { binding: 4, resource: { buffer: this.icoBuf } },
          { binding: 5, resource: { buffer: this.envBuf } },
          { binding: 6, resource: { buffer: this.dummyHfBuf } }
        ]
      });
    }
    if (this.L_shade && this.fieldA && this.fieldThick) this._rebuildShadeBg();
  }

  _rebuildBodyBg(){
    this.assertProxyMutable();
    if (!this.bodyBuf) return;
    this.bgSphBody = this.device.createBindGroup({
      layout: this.L_cam,
      entries: [
        { binding: 0, resource: { buffer: this.r3pBuf } },
        { binding: 1, resource: { buffer: this.sphBufBody } },
        { binding: 2, resource: { buffer: this.bodyBuf! } },
        { binding: 3, resource: { buffer: this.icoBuf } },
        { binding: 4, resource: { buffer: this.icoBuf } },
        { binding: 5, resource: { buffer: this.envBuf } },
        { binding: 6, resource: { buffer: this.dummyHfBuf } }
      ]
    });
  }

  _rebuildSphBg(){
    this.assertProxyMutable();
    const entries:GPUBindGroupEntry[] = [
        { binding: 0, resource: { buffer: this.r3pBuf } },
        { binding: 1, resource: { buffer: this.sphBuf } },
        { binding: 2, resource: { buffer: this.particleBuf! } },
        { binding: 3, resource: { buffer: this.gBuf ?? this.icoBuf } },
        { binding: 4, resource: { buffer: this.surfaceIndexBuf ?? this.icoBuf } },
        { binding: 5, resource: { buffer: this.envBuf } },
        { binding: 6, resource: { buffer: this.heightfieldSource?.stateBuffer ?? this.dummyHfBuf } }
      ];
    const bg=this.device.createBindGroup({layout:this.L_cam,entries});
    this.bgSph=bg;this.proxyBound={bg,entries};this.proxyAllocationRevision++;
  }

  attachAniso(buf: GPUBuffer): void {
    this.assertProxyMutable();
    this.gBuf = buf;
    if (this.particleBuf) this._rebuildSphBg();
  }

  attachSurfaceSelection(indexBuf: GPUBuffer, indirectBuf: GPUBuffer): void {
    this.assertProxyMutable();
    this.surfaceIndexBuf = indexBuf;
    this.surfaceIndirectBuf = indirectBuf;
    if (this.particleBuf) this._rebuildSphBg();
  }

  setSurfaceSelectionCounts(selectedCount: number, surfaceCount: number, interiorStride: number): void {
    this.assertProxyMutable();
    this.surfaceSelectedCount = Math.max(0, Math.trunc(selectedCount) || 0);
    this.surfaceParticleCount = Math.max(0, Math.trunc(surfaceCount) || 0);
    this.surfaceInteriorStride = [8, 16, 32].includes(Math.trunc(interiorStride))
      ? Math.trunc(interiorStride)
      : 1;
  }

  _rebuildShadeBg(){
    this.assertProxyMutable();
    const view = (t: GPUTexture) => t.createView();
    this.bgShade = this.device.createBindGroup({
      layout: this.L_shade,
      entries: [
        { binding: 0, resource: { buffer: this.r3pBuf } },
        { binding: 1, resource: this.sampler },
        { binding: 2, resource: view(this.fieldA) },
        { binding: 3, resource: view(this.fieldRaw) },
        { binding: 4, resource: { buffer: this.envBuf } },
        { binding: 5, resource: { buffer: this.bodyBuf ?? this.dummySolidBuf } },
        { binding: 6, resource: { buffer: this.rockGpuBuf ?? this.dummySolidBuf } },
        { binding: 7, resource: view(this.fieldThick) },
        { binding: 8, resource: { buffer: this.ssfrBuf } },
        { binding: 12, resource: { buffer: this.lightBuf } },
        { binding: 13, resource: { buffer: this.solidGpuBuf ?? this.dummyClusterBuf } },
        { binding: 14, resource: this.iblSamp },
        { binding: 15, resource: this.iblSpecTex.createView() },
        { binding: 16, resource: this.iblIrrTex.createView() },
        { binding: 17, resource: { buffer: this.heightfieldSource?.stateBuffer ?? this.dummyHfBuf } },
        { binding: 18, resource: view(this.fieldBack) },
        { binding: 19, resource: this.causticView ?? this.iblIrrTex.createView() },
        ...(this.primaryRaster && this.rasterViews ? [
          { binding: 20, resource: this.rasterViews.hit },
          { binding: 21, resource: this.rasterViews.normal },
          { binding: 22, resource: this.rasterViews.albedo },
        ] : []),
      ]
    });
    if (this.L_sceneRaster && this.sceneRasterRangeBuf && !this.bgSceneRaster) {
      const [tap, tank] = this.sceneAsset.triangleRanges;
      this.device.queue.writeBuffer(this.sceneRasterRangeBuf, 0, sceneRasterRanges(tap, tank));
      this.bgSceneRaster = this.device.createBindGroup({
        layout: this.L_sceneRaster,
        entries: [
          { binding: 0, resource: { buffer: this.r3pBuf } },
          { binding: 1, resource: { buffer: this.envBuf } },
          { binding: 2, resource: { buffer: this.sceneRasterRangeBuf } },
        ],
      });
    }
    if (this.L_caustic && this.envBuf && this.ssfrBuf) {
      this.bgCaustic = this.device.createBindGroup({
        layout: this.L_caustic,
        entries: [
          { binding: 0, resource: { buffer: this.envBuf } },
          { binding: 1, resource: { buffer: this.ssfrBuf } },
          { binding: 2, resource: { buffer: this.heightfieldSource?.stateBuffer ?? this.dummyHfBuf } },
        ]
      });
    }
  }

  attachHeightfield(source: HeightfieldRenderSource3D): void {
    this.assertProxyMutable();
    this.heightfieldSource = source;
    if (this.L_cam && this.particleBuf) this._rebuildSphBg();
    if (this.L_shade && this.fieldA && this.fieldThick) this._rebuildShadeBg();
  }

  setIbl(az: number, el: number, keyI: number, fillI: number): void {
    this.assertProxyMutable();
    const key = az.toFixed(1) + ',' + el.toFixed(1) + ',' + keyI.toFixed(2) + ',' + fillI.toFixed(2);
    if (key === this._iblKey && this.iblSpecTex) return;
    this._iblKey = key;
    const specF = bakeIblSpec(az, el, keyI, fillI);
    const specMips = bakeIblSpecMipChain(specF);
    const irr = encodeRgba16Float(bakeIblIrr(specF, IBL_SPEC_W, IBL_SPEC_H));
    const q = this.device.queue;
    for (let level = 0; level < specMips.length; level++) {
      const mip = specMips[level];
      const encoded = encodeRgba16FloatRows(mip.data, mip.width, mip.height);
      q.writeTexture(
        { texture: this.iblSpecTex, mipLevel: level },
        encoded.data,
        { bytesPerRow: encoded.bytesPerRow },
        [mip.width, mip.height],
      );
    }
    q.writeTexture({ texture: this.iblIrrTex }, irr, { bytesPerRow: IBL_IRR_W * 8 }, [IBL_IRR_W, IBL_IRR_H]);
  }

  _writeNrDir(ptR = this.ptR): void {
    this.assertProxyMutable();
    if (!this.fw || !this.fh) return;
    const tanF = Math.tan(50 * Math.PI / 360);
    const cam = this._camBasis();
    // En vol, l'œil est dans le bac : la distance au pivot orbital devient
    // minuscule et gonflerait le rayon projeté ; on la plafonne par le bas.
    const dist = Math.max(this.flyEye ? 200 : 36, Math.hypot(
      cam.eye[0] - this.target[0],
      cam.eye[1] - this.target[1],
      cam.eye[2] - this.target[2]
    ));
    const radius = Number.isFinite(ptR) && ptR > 0 ? ptR : this.ptR;
    // Peigne à 12 taps : au-delà de ~2 texels d'écart il replie le spectre
    // (ondulations « ribbing ») ; le stencil du curvature flow au-delà de
    // 4 texels découple des sous-réseaux entrelacés (stries).
    const step = Math.min(2.0, ssfrFilterStepPx(radius, dist, this.fh, tanF));
    const range = Math.max(this.ssfr.range, radius * 1.2);
    const focal = (this.fh * 0.5) / tanF;
    const filter = normalizeReconstruction3D(this);
    this.device.queue.writeBuffer(this.dirBufH, 0, new Float32Array([
      1 / this.fw, 0, range, radius, focal, step, filter.depthRadiusScale, filter.depthMaxRadiusPx,
    ]));
    this.device.queue.writeBuffer(this.dirBufV, 0, new Float32Array([
      0, 1 / this.fh, range, radius, focal, step, filter.depthRadiusScale, filter.depthMaxRadiusPx,
    ]));
    this.device.queue.writeBuffer(this.dirBufCf, 0, new Float32Array([
      1 / this.fw, 1 / this.fh, range, radius, focal, step, 0, 0,
    ]));
  }

  async setHeadless(signal?: AbortSignal): Promise<void> {
    this.assertProxyMutable();
    if (this.bw < 8 || this.bh < 8) {
      throw new Error('setHeadless doit être appelé après resize');
    }
    signal?.throwIfAborted();
    if (this.offscreen && this.offTex) {
      this.headlessSet = true;
      return;
    }
    checkRenderTargetBudget3D(
      ssfrRenderTargetBytes3D(this.bw, this.bh, this.fw, this.fh, this.bloomW, this.bloomH, false, this.primaryRaster),
      ssfrRenderTargetBytes3D(this.bw, this.bh, this.fw, this.fh, this.bloomW, this.bloomH, true, this.primaryRaster),
    );
    const previous = this.offTex;
    const created: GPUTexture[] = [];
    const candidate = await checkedRenderTargetAllocation3D(this.device, () => {
      const texture = this.device.createTexture({
        size: [this.bw, this.bh], format: this.format,
        usage: ssfrOffscreenTextureUsage3D(GPUTextureUsage),
      });
      created.push(texture);
      return texture;
    }, () => { for (const texture of created) texture.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) { candidate.destroy(); throw error; }
    this.offTex = candidate;
    this.offscreen = true;
    this.headlessSet = true;
    if (previous && previous !== candidate) previous.destroy();
  }

  setLights(data: Float32Array, count: number): void {
    this.assertProxyMutable();
    const n = Math.max(0, Math.min(MAX_LIGHTS, count | 0));
    const packed = new Float32Array(MAX_LIGHTS * 12);
    if (n > 0) packed.set(data.subarray(0, n * 12));
    this.device.queue.writeBuffer(this.lightBuf, 0, packed);
  }

  private proxyInputs(count:number,proxy:Pick<InkProxyFrameRequest3D,'gate'|'lease'|'source'>,guide?:Readonly<HeightfieldPublication3D>){
      if(!Number.isSafeInteger(count)||count<0||count>proxy.source.identity.capacity)throw new MaterialError('invalid');
      const surface=this.particleLodStrideOverride===0&&count>32000&&!!this.surfaceIndexBuf&&!!this.surfaceIndirectBuf;
      const lod=ssfrParticleLod(count,this.particleLodStrideOverride,surface?{selectedCount:this.surfaceSelectedCount,surfaceCount:this.surfaceParticleCount,interiorStride:this.surfaceInteriorStride}:null);
      const draw=Object.freeze({kind:(lod.mode==='surface'?2:this.indirectBuf&&lod.stride===1?1:0) as 0|1|2,
        buffer:lod.mode==='surface'?this.surfaceIndirectBuf:this.indirectBuf&&lod.stride===1?this.indirectBuf:undefined,offset:0,
        args:lod.mode==='surface'||this.indirectBuf&&lod.stride===1?undefined:Object.freeze([6,lod.renderedCount,0,0]) as readonly [number,number,number,number],stride:lod.stride});
      const bound=this.proxyBound,allocation=this.proxyAllocationRevision,fingerprint=this.proxyFingerprint(),front=this.pipeSph,back=this.pipeBack;
      if(!bound||bound.bg!==this.bgSph)throw new MaterialError('unsupported');
      const ranges=Object.freeze(bound.entries.map(e=>{const resource=e.resource as GPUBufferBinding;
        if(!resource.buffer)throw new MaterialError('unsupported');
        return Object.freeze({binding:e.binding,buffer:resource.buffer,offset:resource.offset??0,size:resource.size??resource.buffer.size-(resource.offset??0)});}));
      const buffer=(binding:number)=>ranges.find(e=>e.binding===binding)!.buffer;
      const inputs:Readonly<InkProxyFrameInputs3D>=Object.freeze({source:proxy.source,gate:proxy.gate,lease:proxy.lease,kind:this.kind,capacity:proxy.source.identity.capacity,
        r:buffer(0),sph:buffer(1),env:buffer(5),parts:buffer(2),gdata:buffer(3),renderIndices:buffer(4),waveState:buffer(6),boundRanges:ranges,draw,guide,
        canPrepare:()=>!this.proxyCallback&&!proxy.source.isBorrowed()&&!guide?.isBorrowed(),
        isCurrent:()=>!this.proxyClosed&&allocation===this.proxyAllocationRevision&&bound===this.proxyBound&&bound.bg===this.bgSph
          &&fingerprint===this.proxyFingerprint()&&front===this.pipeSph&&back===this.pipeBack&&proxy.source.isCurrent(true)&&(!guide||guide.isCurrent())
          &&buffer(0)===this.r3pBuf&&buffer(1)===this.sphBuf&&buffer(5)===this.envBuf&&buffer(2)===this.particleBuf&&buffer(3)===this.gBuf
          &&buffer(4)===(this.surfaceIndexBuf??this.icoBuf)&&buffer(6)===(this.heightfieldSource?.stateBuffer??this.dummyHfBuf)
          &&draw.buffer===(draw.kind===2?this.surfaceIndirectBuf:draw.kind===1?this.indirectBuf:undefined)});
      if(!this.bgSph||!this.pipeSph||!this.pipeBack||inputs.parts!==proxy.source.proxies.positions||inputs.gdata!==proxy.source.proxies.anisotropy
        ||surface&&(inputs.renderIndices!==proxy.source.proxies.renderIndices||draw.buffer!==proxy.source.proxies.renderIndirect))throw new MaterialError('unsupported');
    if(!inputs.isCurrent())throw new MaterialError('stale');
    return {inputs,lod};
  }
  withInkProxyInputs<T>(count:number,gate:InkProxyFrameRequest3D['gate'],lease:InkProxyFrameRequest3D['lease'],source:InkProxyFrameRequest3D['source'],use:(inputs:Readonly<InkProxyFrameInputs3D>)=>T):T{
    this.assertProxyMutable();gate.check(lease);
    if(this.proxyClosed)throw new MaterialError('aborted');
    if(!source.isBorrowed())throw new MaterialError('busy');
    if(!this.aniso||source.profile.diffusionPerSecond!==0)throw new MaterialError('unsupported');
    if(source.lease.token!==lease.token||!source.isCurrent(true)||!source.proxies.ready)throw new MaterialError('stale');
    const run=(guide?:Readonly<HeightfieldPublication3D>)=>{
      const {inputs}=this.proxyInputs(count,{gate,lease,source},guide),fingerprint=this.proxyFingerprint();
      this.proxyCallback=true;
      try{const result=use(inputs);gate.check(lease);if(!inputs.isCurrent()||fingerprint!==this.proxyFingerprint())throw new MaterialError('stale');
        if(result&&typeof (result as {then?:unknown}).then==='function')throw new MaterialError('invalid');return result;
      }finally{this.proxyCallback=false;}
    };
    if(this.heightfieldSource){if(!this.heightfieldSource.withPublication)throw new MaterialError('unsupported');return this.heightfieldSource.withPublication(run);}return run();
  }
  frame(count: number, _time: number, env: Float32Array<ArrayBuffer> | null, maxPass = 99, proxy?:InkProxyFrameRequest3D, nativeFront?:InkNativeFrontFrameRequest3D): void {
    this.assertProxyMutable();
    if(!proxy){if(nativeFront)throw new MaterialError('unsupported');this.frameUnreserved(count,_time,env,maxPass);return;}
    proxy.gate.check(proxy.lease);
    if(this.proxyClosed)throw new MaterialError('aborted');
    if(!proxy.source.isBorrowed())throw new MaterialError('busy');
    if(!Number.isFinite(maxPass)||maxPass<99||!this.aniso||proxy.source.profile.diffusionPerSecond!==0)throw new MaterialError('unsupported');
    if(proxy.source.lease.token!==proxy.lease.token||!proxy.source.isCurrent(true)||!proxy.source.proxies.ready)throw new MaterialError('stale');
    if(!Number.isSafeInteger(this.proxySerial)||this.proxySerial<0||this.proxySerial>=0xffffffff
      ||!Number.isSafeInteger(this.proxyAllocationRevision)||this.proxyAllocationRevision<0||this.proxyAllocationRevision>=0xffffffff)throw new MaterialError('budget');
    if(env&& (env.length!==32||!env.every(Number.isFinite)))throw new MaterialError('invalid');
    if(!env&&!this.proxyEnvDefault&&!this.proxyEnvShadow)throw new InkProxyError3D('source-unavailable');
    if(![this.ptR,this.wallAdhesion].every(v=>Number.isFinite(Math.fround(v)))
      ||![count,this.bw,this.bh,this.fw,this.fh].every(Number.isSafeInteger)||count<0||count>proxy.source.identity.capacity
      ||[this.bw,this.bh,this.fw,this.fh].some(v=>v<1||v>0xffffffff))throw new MaterialError('invalid');
    const run=(guide?:Readonly<HeightfieldPublication3D>)=>{
      if(guide&&(![guide.minX,guide.maxX,guide.minZ,guide.maxZ,guide.waterLevel].every(v=>Number.isFinite(Math.fround(v)))
        ||!Number.isSafeInteger(guide.resolution)||guide.resolution<2||guide.resolution>512||guide.maxX<=guide.minX||guide.maxZ<=guide.minZ
        ||guide.stateBuffer.size<8*guide.resolution*guide.resolution))throw new MaterialError('invalid');
      const cam=this._camBasis(),stage=Object.create(this) as Render3D;
      stage._vpV=undefined;stage._vpP=undefined;stage._vpO=undefined;
      const tanF=Math.tan(50*Math.PI/360),aspect=this.bw/this.bh,vp=stage._viewProj(cam,aspect,tanF),r=new Float32Array(32);
      const jitter=this.ssfr.view===SSFR_VIEW.final&&this.temporalWeight>0.001?taaJitterPx(this.temporalFrame):[0,0] as [number,number];
      if(this.ssfr.view===SSFR_VIEW.final&&this.temporalWeight>0.001)applyProjectionJitter(vp,jitter,this.bw,this.bh);
      writeR3P(r,vp,cam,tanF,aspect,this.bw,this.bh,jitter);if(!r.every(Number.isFinite))throw new MaterialError('invalid');
      const {inputs,lod}=this.proxyInputs(count,proxy,guide);
      const fingerprint=this.proxyFingerprint(),bg=this.bgSph;
      if(!bg)throw new MaterialError('unsupported');
      const nativeTargets:Readonly<InkNativeFrontRendererTargets3D>|undefined=nativeFront?Object.freeze({width:this.fw,height:this.fh,legacyPipeline:this.pipeSph,bg,
        target0:this.fieldA,target0View:this.viewA,depth:this.depthTex,depthView:this.viewDepth,
        isCurrent:()=>inputs.isCurrent()&&this.fieldA===nativeTargets!.target0&&this.viewA===nativeTargets!.target0View
          &&this.depthTex===nativeTargets!.depth&&this.viewDepth===nativeTargets!.depthView&&this.pipeSph===nativeTargets!.legacyPipeline&&this.bgSph===nativeTargets!.bg}):undefined;
      this.proxyCallback=true;
      try{const result=proxy.preflight(inputs);if(result&&typeof (result as {then?:unknown}).then==='function')throw new MaterialError('invalid');
        if(proxy.geometry){const geometryResult=proxy.geometry.preflight(inputs);if(geometryResult&&typeof (geometryResult as {then?:unknown}).then==='function')throw new MaterialError('invalid');}
        if(nativeFront){const nativeResult=nativeFront.preflight(inputs,nativeTargets!);if(nativeResult&&typeof (nativeResult as {then?:unknown}).then==='function')throw new MaterialError('invalid');}}
      finally{this.proxyCallback=false;}
      proxy.gate.check(proxy.lease);
      if(fingerprint!==this.proxyFingerprint()||bg!==this.bgSph||!inputs.isCurrent())throw new MaterialError('stale');
      this.frameUnreserved(count,_time,env,maxPass,{request:proxy,inputs,lod},nativeFront,nativeTargets);
    };
    if(this.heightfieldSource){if(!this.heightfieldSource.withPublication)throw new MaterialError('unsupported');this.heightfieldSource.withPublication(run);}else run();
  }
  private frameUnreserved(count:number,_time:number,env:Float32Array<ArrayBuffer>|null,maxPass:number,
    proxy?:{request:InkProxyFrameRequest3D;inputs:Readonly<InkProxyFrameInputs3D>;lod:SsfrParticleLod},nativeFront?:InkNativeFrontFrameRequest3D,nativeTargets?:Readonly<InkNativeFrontRendererTargets3D>):void {
    const serial=++this.proxySerial;
    this._maxPass = maxPass;
    const d = this.device;
    this.sceneAsset.update(env);
    const exoticGravity = !!env && env.length > ENV3_EXTRA_SLOT.gravityMode && env[ENV3_EXTRA_SLOT.gravityMode] > 0.5;
    const causticMapActive = !proxy
      && !exoticGravity
      && !!this.pipeCaustic
      && !!this.bgCaustic
      && !!this.causticView
      && !!this.heightfieldSource
      && this.ssfr.wCaustics > 0.001
      && this.ssfr.view === SSFR_VIEW.final;
    if (env){
      if (env.length >= 28 && this.heightfieldSource){
        if (exoticGravity) {
          writeEnv3Heightfield(env, 0, 0, false);
        } else {
          writeEnv3Heightfield(
            env,
            this.heightfieldSource.resolution,
            this.heightfieldSource.waterLevel,
            this.kind === 'hybrid'
          );
        }
      }
      if (env.length > ENV3_EXTRA_SLOT.causticMapOn) {
        env[ENV3_EXTRA_SLOT.causticMapOn] = causticMapActive ? 1 : 0;
      }
      d.queue.writeBuffer(this.envBuf, 0, env);
      this.proxyEnvDefault=false;
      this.proxyEnvShadow=proxy?Object.freeze(Array.from(env)):undefined;
      this.setIbl(env[ENV3_SLOT.sunAz], env[ENV3_SLOT.sunEl], env[ENV3_SLOT.keyI], env[ENV3_SLOT.fillI]);
    }
    const cam = this._camBasis();
    const tanF = Math.tan(50 * Math.PI / 360);
    const aspect = this.bw / this.bh;
    const vp = this._viewProj(cam, aspect, tanF);
    const temporalEnabled = this.ssfr.view === SSFR_VIEW.final && this.temporalWeight > 0.001;
    const jitterPx = temporalEnabled ? taaJitterPx(this.temporalFrame) : [0, 0] as [number, number];
    if (temporalEnabled) applyProjectionJitter(vp, jitterPx, this.bw, this.bh);
    this._r3p ||= new Float32Array(32);
    const r3p = this._r3p;
    writeR3P(r3p, vp, cam, tanF, aspect, this.bw, this.bh, jitterPx);
    const previousCamera = this._prevTemporalCamera;
    const reprojectionUsable = temporalReprojectionUsable(r3p, previousCamera);
    const temporalBlend = this.temporalValid
      && reprojectionUsable
      && this._prevTemporalView === this.ssfr.view
      && this.ssfr.view === SSFR_VIEW.final
      ? Math.min(0.82, Math.max(0, this.temporalWeight))
      : 0;
    this._temporalParams ||= new Float32Array(24);
    const temporalParams = this._temporalParams;
    temporalParams.fill(0);
    temporalParams[0] = temporalBlend;
    temporalParams[1] = 3.0;
    const currentBodyCount = env
      ? Math.min(MAX_BODIES, Math.max(0, Math.trunc(env[ENV3_SLOT.bodies] || 0)))
      : 0;
    temporalParams[2] = currentBodyCount;
    temporalParams[3] = this._prevTemporalBodyCount;
    if (previousCamera) {
      temporalParams.set(previousCamera.subarray(0, 16), 4);
      temporalParams.set(previousCamera.subarray(16, 19), 20);
      temporalParams[23] = 1;
    }
    d.queue.writeBuffer(this.temporalBuf, 0, temporalParams);
    this._prevTemporalCamera ||= new Float32Array(32);
    this._prevTemporalCamera.set(r3p);
    this._prevTemporalView = this.ssfr.view;
    d.queue.writeBuffer(this.r3pBuf, 0, r3p);
    const useSurfaceSelection = this.particleLodStrideOverride === 0
      && count > 32_000
      && !!this.surfaceIndexBuf
      && !!this.surfaceIndirectBuf;
    const particleLod = proxy?.lod??ssfrParticleLod(
      count,
      this.particleLodStrideOverride,
      useSurfaceSelection ? {
        selectedCount: this.surfaceSelectedCount,
        surfaceCount: this.surfaceParticleCount,
        interiorStride: this.surfaceInteriorStride,
      } : null,
    );
    this.lastParticleLod = particleLod;
    const effectivePtR = this.ptR * particleLod.radiusScale;
    this._sph16 ||= new Float32Array(16);
    const sph = this._sph16;
    sph[0] = this.ptR;
    sph[1] = 0;
    sph[2] = 80;
    sph[3] = particleLod.mode === 'surface' ? -particleLod.stride : particleLod.stride;
    if (env){
      sph[4] = env[ENV3_SLOT.minX]; sph[5] = env[ENV3_SLOT.minY]; sph[6] = env[ENV3_SLOT.minZ]; sph[7] = env[ENV3_SLOT.tapX];
      sph[8] = env[ENV3_SLOT.maxX]; sph[9] = env[ENV3_SLOT.maxY]; sph[10] = env[ENV3_SLOT.maxZ]; sph[11] = env[ENV3_SLOT.tapZ] - 38;
    }
    sph[12] = Math.min(1, Math.max(0, this.wallAdhesion));
    d.queue.writeBuffer(this.sphBuf, 0, sph);
    this.ssfr.ptR = effectivePtR;
    this.ssfr.renderLod = particleLod.mode === 'surface' ? 1 : 0;
    writeSsfr(this._ssfrViews, this.ssfr);
    d.queue.writeBuffer(this.ssfrBuf, 0, this._ssfrViews.f32);
    this._writeNrDir(effectivePtR);

    const enc = d.createCommandEncoder();
    let packet:Readonly<InkProxyPublication3D>|undefined;
    if(proxy){
      const inputs=proxy.inputs,allocation=this.proxyAllocationRevision,bg=this.bgSph,fingerprint=this.proxyFingerprint();
      const envValues=this.proxyEnvShadow??Object.freeze(Array.from({length:32},(_,i)=>i===ENV3_SLOT.keyI?1:i===ENV3_SLOT.fillI?Math.fround(.42):0));
      packet=Object.freeze({...inputs,identity:Object.freeze({source:Object.freeze({...inputs.source.identity}),renderer:this,allocationRevision:allocation,serial,kind:this.kind,
        guideOwner:inputs.guide?.ownerGeneration??0,guideRevision:inputs.guide?.revision??0,fw:this.fw,fh:this.fh,bw:this.bw,bh:this.bh}),
        uniforms:Object.freeze({sph:Object.freeze(Array.from(sph)),env:envValues,r:Object.freeze(Array.from(r3p))}),frontPipeline:this.pipeSph,backPipeline:this.pipeBack,
        isCurrent:()=>!this.proxyClosed&&serial===this.proxySerial&&allocation===this.proxyAllocationRevision&&bg===this.bgSph&&fingerprint===this.proxyFingerprint()
          &&inputs.isCurrent()
          &&inputs.parts===this.particleBuf&&inputs.gdata===this.gBuf&&inputs.renderIndices===(this.surfaceIndexBuf??this.icoBuf)
          &&inputs.waveState===(this.heightfieldSource?.stateBuffer??this.dummyHfBuf)});
      this.proxyCallback=true;
      try{const result=proxy.request.encode(enc,packet);if(result&&typeof (result as {then?:unknown}).then==='function')throw new MaterialError('invalid');
        proxy.request.gate.check(proxy.request.lease);if(!packet.isCurrent())throw new MaterialError('stale');
        if(proxy.request.geometry){const geometryResult=proxy.request.geometry.encode(enc,packet);if(geometryResult&&typeof (geometryResult as {then?:unknown}).then==='function')throw new MaterialError('invalid');}}
      finally{this.proxyCallback=false;}
      proxy.request.gate.check(proxy.request.lease);
      if(!packet.isCurrent())throw new MaterialError('stale');
    }
    let nativePublication:Readonly<InkNativeFrontPublication3D>|undefined;
    if(nativeFront&&packet){
      this.proxyCallback=true;
      try{nativePublication=nativeFront.begin(packet,nativeTargets!);}finally{this.proxyCallback=false;}
      proxy!.request.gate.check(proxy!.request.lease);
      if(!nativePublication.isCurrent()||!nativeTargets!.isCurrent())throw new MaterialError('stale');
    }
    this._gpuProfiler.beginFrame();
    const beginPass = (name: string, descriptor: GPURenderPassDescriptor) =>
      enc.beginRenderPass(this._gpuProfiler.renderPassDescriptor(name, descriptor));

    // SSFR-1 profondeur sphérique
    let pi = 0;
    if (++pi <= maxPass){
      const p = beginPass('depth', {
        colorAttachments: [{
          view: this.viewA,
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear', storeOp: 'store'
        },...(nativePublication?[{view:nativePublication.tagView,clearValue:{r:0,g:0,b:0,a:0},loadOp:'clear' as const,storeOp:'store' as const}]:[])],
        depthStencilAttachment: {
          view: this.viewDepth,
          depthClearValue: 1.0,
          depthLoadOp: 'clear',
          depthStoreOp: 'store'
        }
      });
      p.setPipeline(nativePublication?.actualFrontPipeline??this.pipeSph);
      p.setBindGroup(0, this.bgSph);
      if (particleLod.mode === 'surface' && this.surfaceIndirectBuf) p.drawIndirect(this.surfaceIndirectBuf, 0);
      else if (this.indirectBuf && particleLod.stride === 1) p.drawIndirect(this.indirectBuf, 0);
      else p.draw(CORNERS_PER_PARTICLE, particleLod.renderedCount);
      p.end();
      enc.copyTextureToTexture(
        { texture: this.fieldA },
        { texture: this.fieldRaw },
        [this.fw, this.fh]
      );
    }

    if(nativePublication){
      this.proxyCallback=true;
      try{const result=nativeFront!.encodeAfterFront(enc,nativePublication);if(result&&typeof (result as {then?:unknown}).then==='function')throw new MaterialError('invalid');}finally{this.proxyCallback=false;}
      proxy!.request.gate.check(proxy!.request.lease);
      if(!nativePublication.isCurrent())throw new MaterialError('stale');
    }

    // SSFR-2 profondeur arrière : max des sorties analytiques. Couplée à la
    // profondeur avant, elle donne une longueur de trajet géométrique stable
    // dans les volumes continus, sans dépendre du nombre de noyaux superposés.
    if (++pi <= maxPass){
      const p = beginPass('backDepth', {
        colorAttachments: [{
          view: this.viewBack,
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear', storeOp: 'store'
        }]
      });
      p.setPipeline(this.pipeBack);
      p.setBindGroup(0, this.bgSph);
      if (particleLod.mode === 'surface' && this.surfaceIndirectBuf) p.drawIndirect(this.surfaceIndirectBuf, 0);
      else if (this.indirectBuf && particleLod.stride === 1) p.drawIndirect(this.indirectBuf, 0);
      else p.draw(CORNERS_PER_PARTICLE, particleLod.renderedCount);
      p.end();
    }

    // SSFR-3 épaisseur additive (corde des sphères), conservée en secours pour
    // les gouttes et nappes disjointes où un intervalle global avant/arrière
    // inclurait de l'air.
    if (++pi <= maxPass){
      const p = beginPass('thickness', {
        colorAttachments: [{
          view: this.viewThick,
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear', storeOp: 'store'
        }]
      });
      p.setPipeline(this.pipeThick);
      p.setBindGroup(0, this.bgSph);
      if (particleLod.mode === 'surface' && this.surfaceIndirectBuf) p.drawIndirect(this.surfaceIndirectBuf, 0);
      else if (this.indirectBuf && particleLod.stride === 1) p.drawIndirect(this.indirectBuf, 0);
      else p.draw(CORNERS_PER_PARTICLE, particleLod.renderedCount);
      p.end();
    }

    // SSFR-3b lissage indépendant de l'épaisseur. Chaque paire revient dans
    // fieldThick ; B peut ensuite servir au filtre de profondeur sans alias.
    const thicknessN = normalizeReconstruction3D(this).thicknessBlurIterations;
    for (let it = 0; it < thicknessN; it++){
      if (++pi <= maxPass){
        const p1 = beginPass('thicknessBlurH', {
          colorAttachments: [{ view: this.viewB, clearValue: { r:0,g:0,b:0,a:0 }, loadOp: 'clear', storeOp: 'store' }]
        });
        p1.setPipeline(this.pipeGauss);
        p1.setBindGroup(0, this.bgGaussThH);
        p1.draw(4);
        p1.end();
      }
      if (++pi <= maxPass){
        const p2 = beginPass('thicknessBlurV', {
          colorAttachments: [{ view: this.viewThick, clearValue: { r:0,g:0,b:0,a:0 }, loadOp: 'clear', storeOp: 'store' }]
        });
        p2.setPipeline(this.pipeGauss);
        p2.setBindGroup(0, this.bgBlurBV);
        p2.draw(4);
        p2.end();
    }
    }

    // SSFR-4 filtre narrow-range H/V
    const blurN = Math.min(Math.max(this.blurIterations | 0, 0), MAX_BLUR_PASSES);
    for (let it = 0; it < blurN; it++){
      if (++pi <= maxPass){
        const p1 = beginPass('narrowRangeH', {
          colorAttachments: [{ view: this.viewB, clearValue: { r:0,g:0,b:0,a:0 }, loadOp: 'clear', storeOp: 'store' }]
        });
        p1.setPipeline(this.pipeBlur);
        p1.setBindGroup(0, this.bgBlurAH);
        p1.draw(4);
        p1.end();
      }
      if (++pi <= maxPass){
        const p2 = beginPass('narrowRangeV', {
          colorAttachments: [{ view: this.viewA, clearValue: { r:0,g:0,b:0,a:0 }, loadOp: 'clear', storeOp: 'store' }]
        });
        p2.setPipeline(this.pipeBlur);
        p2.setBindGroup(0, this.bgBlurBV);
        p2.draw(4);
        p2.end();
      }
    }

    // SSFR-4b curvature flow (calottes → nappe)
    const cfN = Math.min(Math.max(this.cfIterations | 0, 0), 4);
    for (let it = 0; it < cfN; it++){
      if (++pi <= maxPass){
        const p1 = beginPass('curvatureH', {
          colorAttachments: [{ view: this.viewB, clearValue: { r:0,g:0,b:0,a:0 }, loadOp: 'clear', storeOp: 'store' }]
        });
        p1.setPipeline(this.pipeCf);
        p1.setBindGroup(0, this.bgCfA);
        p1.draw(4);
        p1.end();
      }
      if (++pi <= maxPass){
        const p2 = beginPass('curvatureV', {
          colorAttachments: [{ view: this.viewA, clearValue: { r:0,g:0,b:0,a:0 }, loadOp: 'clear', storeOp: 'store' }]
        });
        p2.setPipeline(this.pipeCf);
        p2.setBindGroup(0, this.bgCfB);
        p2.draw(4);
        p2.end();
      }
    }

    // SSFR-4.5 carte caustique forward-projected (differential area additive, style threejs-water)
    if (causticMapActive && this.pipeCaustic && this.bgCaustic && this.causticView) {
      const pc = beginPass('causticMap', {
        colorAttachments: [{
          view: this.causticView,
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear',
          storeOp: 'store',
        }]
      });
      pc.setPipeline(this.pipeCaustic);
      pc.setBindGroup(0, this.bgCaustic);
      pc.draw(CAUSTIC_VERTEX_COUNT_3D, 3);
      pc.end();
    }

    // SSFR-4.9 primary hits of the tank frame and the tap, read by shade.
    if (pi < maxPass && this.pipeSceneRaster && this.bgSceneRaster && this.rasterViews) {
      const [tap, tank] = this.sceneAsset.triangleRanges;
      const clear = { r: 0, g: 0, b: 0, a: 0 };
      const pr = beginPass('sceneRaster', {
        colorAttachments: [
          { view: this.rasterViews.hit, clearValue: clear, loadOp: 'clear', storeOp: 'store' },
          { view: this.rasterViews.normal, clearValue: clear, loadOp: 'clear', storeOp: 'store' },
          { view: this.rasterViews.albedo, clearValue: clear, loadOp: 'clear', storeOp: 'store' },
        ],
        depthStencilAttachment: {
          view: this.rasterViews.depth, depthClearValue: SCENE_RASTER_DEPTH_CLEAR, depthLoadOp: 'clear', depthStoreOp: 'discard',
        },
      });
      pr.setPipeline(this.pipeSceneRaster);
      pr.setBindGroup(0, this.bgSceneRaster);
      pr.setBindGroup(1, this.sceneAsset.rasterBindGroup);
      pr.draw(tank[1] * 3, 1, 0, 0);
      pr.draw(tap[1] * 3, 1, 0, 1);
      pr.end();
    }

    // SSFR-5 shade (termes isolables via S.view / S.w*)
    if (++pi <= maxPass){
      const outputTex = this.offscreen ? this.offTex! : this.ctx.getCurrentTexture();
      this.frameColorTex = outputTex;
      const outputView = outputTex.createView();
      const cv = this.viewScene;
      // The temporal destination is scratch until resolve overwrites it. Keep
      // the exact opaque hit from shade for the intervening whitewater pass.
      const dst = 1 - this.temporalIndex;
      const whitewater = this.bgWw?.[dst];
      const drawWhitewater = whitewater && this.wwBuf && this.ssfr.view === SSFR_VIEW.final;
      const p = beginPass('shade', {
        colorAttachments: [{
          view: cv,
          clearValue: { r: 0.02, g: 0.03, b: 0.05, a: 1 },
          loadOp: 'clear', storeOp: 'store'
        }, {
          view: this.historyColorViews[dst], loadOp: 'clear',
          clearValue: { r: 65504, g: 0, b: 0, a: 0 }, storeOp: drawWhitewater ? 'store' : 'discard',
        }]
      });
      p.setPipeline(this.pipeShade);
      p.setBindGroup(0, this.bgShade);
      p.setBindGroup(1, this.sceneAsset.bindGroup);
      p.draw(4);
      p.end();
      // SSFR-6 whitewater : uniquement le composite final
      if (drawWhitewater){
        const pw = beginPass('whitewater', {
          colorAttachments: [{
            view: cv,
            loadOp: 'load', storeOp: 'store'
          }]
        });
        pw.setPipeline(this.pipeWw);
        pw.setBindGroup(0, whitewater);
        pw.draw(6, CAP_WW_MAX);
        pw.end();
      }
      const doBloom = this.bloomOk && this.bloomAmt > 0.02 && this.ssfr.view === SSFR_VIEW.final
        && this.pipeBright3 && this.pipeBloomBlur && this.pipeBloomComp
        && this.viewBloomA && this.viewBloomB && this.L_bright && this.L_blur
        && this.dirBufBloomH && this.dirBufBloomV;
      if (doBloom && this.bloomGroups){
        this._writeBloomUniforms();
        if (++pi <= maxPass){
          const pb = beginPass('bloomBright', {
            colorAttachments: [{
              view: this.viewBloomA!,
              clearValue: { r: 0, g: 0, b: 0, a: 0 },
              loadOp: 'clear', storeOp: 'store'
            }]
          });
          pb.setPipeline(this.pipeBright3!);
          pb.setBindGroup(0, this.bloomGroups.bright);
          pb.draw(4);
          pb.end();
        }
        if (++pi <= maxPass){
          const ph = beginPass('bloomBlurH', {
            colorAttachments: [{
              view: this.viewBloomB!,
              clearValue: { r: 0, g: 0, b: 0, a: 0 },
              loadOp: 'clear', storeOp: 'store'
            }]
          });
          ph.setPipeline(this.pipeBloomBlur!);
          ph.setBindGroup(0, this.bloomGroups.horizontal);
          ph.draw(4);
          ph.end();
        }
        if (++pi <= maxPass){
          const pv = beginPass('bloomBlurV', {
            colorAttachments: [{
              view: this.viewBloomA!,
              clearValue: { r: 0, g: 0, b: 0, a: 0 },
              loadOp: 'clear', storeOp: 'store'
            }]
          });
          pv.setPipeline(this.pipeBloomBlur!);
          pv.setBindGroup(0, this.bloomGroups.vertical);
          pv.draw(4);
          pv.end();
        }
        if (++pi <= maxPass){
          const pc = beginPass('bloomComposite', {
            colorAttachments: [{
              view: cv,
              loadOp: 'load', storeOp: 'store'
            }]
          });
          pc.setPipeline(this.pipeBloomComp!);
          pc.setBindGroup(0, this.bloomGroups.composite);
          pc.draw(4);
          pc.end();
        }
      }
      if (++pi <= maxPass) {
        const src = this.temporalIndex;
        const pt = beginPass('temporalResolve', {
          colorAttachments: [
            {
              view: outputView,
              clearValue: { r: 0.02, g: 0.03, b: 0.05, a: 1 },
              loadOp: 'clear', storeOp: 'store',
            },
            {
              view: this.historyColorViews[dst],
              clearValue: { r: 0, g: 0, b: 0, a: 0 },
              loadOp: 'clear', storeOp: 'store',
            },
          ],
        });
        pt.setPipeline(this.pipeTemporal);
        pt.setBindGroup(0, this.temporalGroups[src]);
        pt.draw(4);
        pt.end();
        enc.copyTextureToTexture(
          { texture: this.fieldA },
          { texture: this.historyDepth[dst] },
          [this.fw, this.fh],
        );
        this.temporalIndex = dst;
        this.temporalValid = true;
        this.temporalFrame = (this.temporalFrame + 1) % 8;
      }
    }
    if (this.bodyBuf) {
      enc.copyBufferToBuffer(this.bodyBuf, 0, this.previousBodyBuf, 0, MAX_BODIES * 64);
    }
    this._prevTemporalBodyCount = currentBodyCount;
    this._renderPassCount = pi;

    this._gpuProfiler.resolve(enc);
    if(proxy)proxy.request.gate.check(proxy.request.lease);
    if((packet&&!packet.isCurrent())||(nativePublication&&!nativePublication.isCurrent()))throw new MaterialError('stale');
    d.queue.submit([enc.finish()]);
    if(proxy?.request.geometry){
      this.proxyCallback=true;
      try{const result=proxy.request.geometry.submitted(enc);if(result&&typeof (result as {then?:unknown}).then==='function')throw new MaterialError('invalid');}
      finally{this.proxyCallback=false;}
      proxy.request.gate.check(proxy.request.lease);if(!packet!.isCurrent())throw new MaterialError('stale');
    }
    if(nativePublication){
      this.proxyCallback=true;
      try{nativeFront!.submitted(nativePublication);}finally{this.proxyCallback=false;}
      proxy!.request.gate.check(proxy!.request.lease);
      if(!nativePublication.isCurrent())throw new MaterialError('stale');
    }
  }

  get gpuTimestampSupported(): boolean { return this._gpuProfiler.supported; }

  readGpuProfile(): Promise<GpuPassTiming[] | null> {
    return this._gpuProfiler.read();
  }

  /** Libère uniquement les ressources propres au renderer, jamais les buffers de Sim3D. */
  destroy(): void {
    this.assertProxyMutable();
    this.proxyClosed=true;this.proxySerial++;
    this.device.removeEventListener?.('uncapturederror', this._deviceErrorHandler);
    this._gpuProfiler.destroy();
    for (const buffer of [
      this.r3pBuf, this.sphBuf, this.dirBufH, this.dirBufV, this.dirBufCf,
      this.envBuf, this.ssfrBuf, this.icoBuf, this.sphBufBody,
      this.dummySolidBuf, this.dummyClusterBuf, this.lightBuf, this.dummyWw, this.dummyHfBuf,
      this.dirBufBloomH, this.dirBufBloomV, this.temporalBuf, this.previousBodyBuf, this.sceneRasterRangeBuf,
    ]) buffer?.destroy();
    for (const texture of [
      this.fieldA, this.fieldB, this.fieldRaw, this.fieldBack, this.fieldThick, this.depthTex,
      this.sceneTex, ...(this.historyColor ?? []), ...(this.historyDepth ?? []),
      this.offTex, this.bloomA, this.bloomB,
      this.iblSpecTex, this.iblIrrTex, this.causticTex,
      this.rasterHitTex, this.rasterNormalTex, this.rasterAlbedoTex, this.rasterDepthTex,
    ]) texture?.destroy();
    this.bgSph = undefined;
    this.sceneAsset?.release();
    this.bgShade = undefined;
    this.bgSceneRaster = undefined;
    this.bgCaustic = undefined;
    this.bgWw = undefined;
  }

  _camBasis(): { eye: number[]; fwd: number[]; right: number[]; up: number[] } {
    return camBasis(this.yaw, this.pitch, this.dist, this.target, this.flyEye);
  }

  _vpV?: Float32Array<ArrayBuffer>;
  _vpP?: Float32Array<ArrayBuffer>;
  _vpO?: Float32Array<ArrayBuffer>;

  _viewProj(cam: { eye: number[]; fwd: number[]; right: number[]; up: number[] }, aspect: number, tanF: number): Float32Array<ArrayBuffer> {
    const e = cam.eye, r = cam.right, u = cam.up, f = cam.fwd;
    // view matrix (lookAt) — buffers réutilisés
    const V = this._vpV || (this._vpV = new Float32Array(16));
    V[0] = r[0]; V[1] = u[0]; V[2] = -f[0]; V[3] = 0;
    V[4] = r[1]; V[5] = u[1]; V[6] = -f[1]; V[7] = 0;
    V[8] = r[2]; V[9] = u[2]; V[10] = -f[2]; V[11] = 0;
    V[12] = -(r[0]*e[0]+r[1]*e[1]+r[2]*e[2]);
    V[13] = -(u[0]*e[0]+u[1]*e[1]+u[2]*e[2]);
    V[14] = (f[0]*e[0]+f[1]*e[1]+f[2]*e[2]);
    V[15] = 1;
    const Pm = persp(2 * Math.atan(tanF), aspect, 5, 6000, this._vpP || (this._vpP = new Float32Array(16)));
    // multiplication colonne-major : out[col*4+row] = sum_k Pm[row + k*4] * V[k + col*4]
    const out = this._vpO || (this._vpO = new Float32Array(16));
    for (let col = 0; col < 4; col++){
      for (let row = 0; row < 4; row++){
        let s = 0;
        for (let k = 0; k < 4; k++) s += Pm[row + k*4] * V[k + col*4];
        out[col*4+row] = s;
      }
    }
    return out;
  }
}
