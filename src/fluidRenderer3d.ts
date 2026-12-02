import { primaryRasterRequested3D } from './sceneRaster3d';
import { BillboardRenderer3D } from './billboardRender3d';
import { HeightfieldRenderer3D } from './heightfieldRender3d';
import type { HeightfieldRenderSource3D } from './heightfieldSurface3d';
import { bloomFieldSize, Render3D, ssfrFieldSize, type SsfrParticleLod } from './render3d';
import type { GpuPassTiming } from './gpuProfiler';
import {
  billboardRenderTargetBytes3D, checkRenderTargetBudget3D, heightfieldRenderTargetBytes3D,
  ssfrRenderTargetBytes3D,
} from './renderTargetAllocation3d';
import { fitRenderSize } from './renderSafety';
import { SSFR_DEFAULTS, type SsfrTerms } from './ssfr';
import { normalizeReconstruction3D, type Reconstruction3D } from './reconstruction3d';

export const FLUID_RENDERER_KINDS_3D = ['ssfr', 'billboard', 'heightfield', 'hybrid'] as const;
export type FluidRendererKind3D = typeof FLUID_RENDERER_KINDS_3D[number];

/** Accepte aussi le nom `particles` utilisé par le dashboard de Jean Timex. */
export function fluidRendererKind3D(value: unknown): FluidRendererKind3D {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (normalized === 'heightfield' || normalized === 'waves' || normalized === 'water') return 'heightfield';
  if (normalized === 'hybrid' || normalized === 'compose') return 'hybrid';
  return normalized === 'billboard' || normalized === 'particles' ? 'billboard' : 'ssfr';
}

/**
 * Contrat volontairement limité au rendu. Le solveur et son cycle de vie
 * restent dans Sim3D : changer d'implémentation ne peut donc pas le recréer.
 */
export interface FluidRenderer3D extends Partial<Reconstruction3D> {
  readonly kind: FluidRendererKind3D;
  readonly canvas: HTMLCanvasElement;
  readonly device: GPUDevice;
  lastErr: string | null;
  ptR: number;
  wallAdhesion: number;
  blurIterations: number;
  cfIterations: number;
  ssfr: SsfrTerms;
  yaw: number;
  pitch: number;
  dist: number;
  target: [number, number, number];
  flyEye: [number, number, number] | null;
  cssW: number;
  cssH: number;
  bw: number;
  bh: number;
  resolutionLimited: boolean;
  ssfrFullResolutionPixelBudget: number;
  particleLodStrideOverride: number;
  lastParticleLod: SsfrParticleLod;
  bloomAmt: number;
  temporalWeight?: number;
  bloomOk: boolean;
  indirectBuf: GPUBuffer | null;
  headlessSet: boolean;
  frameColorTex: GPUTexture | null;
  _renderPassCount: number;
  readonly gpuTimestampSupported: boolean;
  resize(cssW: number, cssH: number, dpr: number, signal?: AbortSignal): Promise<void> | void;
  attachParticles(buffer: GPUBuffer): void;
  attachBodies(buffer: GPUBuffer): void;
  attachWhitewater(buffer: GPUBuffer): void;
  attachSolids(buffer: GPUBuffer): void;
  attachRocks(buffer: GPUBuffer): void;
  attachAniso(buffer: GPUBuffer): void;
  attachSurfaceSelection(indexBuffer: GPUBuffer, indirectBuffer: GPUBuffer): void;
  attachHeightfield?(source: HeightfieldRenderSource3D): void;
  setSurfaceSelectionCounts(selectedCount: number, surfaceCount: number, interiorStride: number): void;
  setHeadless(signal?: AbortSignal): Promise<void>;
  setLights(data: Float32Array, count: number): void;
  updateMeshWaterline?(bodies: { type: number; r: number; x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number }[], waterLevel: number): void;
  frame(count: number, time: number, env: Float32Array<ArrayBuffer> | null, maxPass?: number): void;
  readGpuProfile(): Promise<GpuPassTiming[] | null>;
  _camBasis(): { eye: number[]; fwd: number[]; right: number[]; up: number[] };
  destroy(): void;
}

export interface FluidRendererBindings3D {
  particles: GPUBuffer;
  bodies?: GPUBuffer;
  whitewater?: GPUBuffer;
  solids?: GPUBuffer;
  rocks?: GPUBuffer;
  anisotropy?: GPUBuffer;
  surfaceIndices?: GPUBuffer;
  surfaceIndirect?: GPUBuffer;
  indirect?: GPUBuffer | null;
  heightfield?: HeightfieldRenderSource3D;
}

export interface FluidRendererState3D extends Reconstruction3D {
  yaw: number;
  pitch: number;
  dist: number;
  target: [number, number, number];
  flyEye: [number, number, number] | null;
  ptR: number;
  wallAdhesion: number;
  blurIterations: number;
  cfIterations: number;
  bloomAmt: number;
  temporalWeight: number;
  ssfr: SsfrTerms;
  ssfrFullResolutionPixelBudget: number;
  particleLodStrideOverride: number;
}

export function snapshotFluidRendererState3D(renderer: FluidRenderer3D): FluidRendererState3D {
  return {
    ...normalizeReconstruction3D(renderer),
    yaw: renderer.yaw,
    pitch: renderer.pitch,
    dist: renderer.dist,
    target: [...renderer.target],
    flyEye: renderer.flyEye ? [...renderer.flyEye] : null,
    ptR: renderer.ptR,
    wallAdhesion: renderer.wallAdhesion,
    blurIterations: renderer.blurIterations,
    cfIterations: renderer.cfIterations,
    bloomAmt: renderer.bloomAmt,
    temporalWeight: renderer.temporalWeight ?? 0.68,
    ssfr: { ...renderer.ssfr },
    ssfrFullResolutionPixelBudget: renderer.ssfrFullResolutionPixelBudget,
    particleLodStrideOverride: renderer.particleLodStrideOverride,
  };
}

export function applyFluidRendererState3D(renderer: FluidRenderer3D, state: FluidRendererState3D): void {
  Object.assign(renderer, normalizeReconstruction3D(state));
  renderer.yaw = state.yaw;
  renderer.pitch = state.pitch;
  renderer.dist = state.dist;
  renderer.target = [...state.target];
  renderer.flyEye = state.flyEye ? [...state.flyEye] : null;
  renderer.ptR = state.ptR;
  renderer.wallAdhesion = state.wallAdhesion;
  renderer.blurIterations = state.blurIterations;
  renderer.cfIterations = state.cfIterations;
  renderer.bloomAmt = state.bloomAmt;
  renderer.temporalWeight = state.temporalWeight;
  renderer.ssfr = { ...SSFR_DEFAULTS, ...state.ssfr };
  renderer.ssfrFullResolutionPixelBudget = state.ssfrFullResolutionPixelBudget;
  renderer.particleLodStrideOverride = state.particleLodStrideOverride;
}

export function bindFluidRenderer3D(renderer: FluidRenderer3D, bindings: FluidRendererBindings3D): void {
  renderer.attachParticles(bindings.particles);
  if (bindings.anisotropy) renderer.attachAniso(bindings.anisotropy);
  if (bindings.surfaceIndices && bindings.surfaceIndirect){
    renderer.attachSurfaceSelection(bindings.surfaceIndices, bindings.surfaceIndirect);
  }
  if (bindings.bodies) renderer.attachBodies(bindings.bodies);
  if (bindings.solids) renderer.attachSolids(bindings.solids);
  if (bindings.rocks) renderer.attachRocks(bindings.rocks);
  if (bindings.whitewater) renderer.attachWhitewater(bindings.whitewater);
  if (bindings.heightfield) renderer.attachHeightfield?.(bindings.heightfield);
  renderer.indirectBuf = bindings.indirect ?? null;
}

/**
 * Prepare capacity-dependent bind groups on a private stage. The caller must
 * run this inside its allocation scopes and hold the shared GPU reservation
 * until the returned, allocation-free commit and the simulation commit finish.
 */
export function prepareFluidRendererParticleCapacity3D(
  renderer: FluidRenderer3D,
  bindings: Pick<FluidRendererBindings3D, 'particles' | 'anisotropy' | 'surfaceIndices' | 'surfaceIndirect'>,
): () => void {
  const stage = Object.create(renderer) as FluidRenderer3D;
  stage.attachParticles(bindings.particles);
  if (bindings.anisotropy) stage.attachAniso(bindings.anisotropy);
  if (bindings.surfaceIndices && bindings.surfaceIndirect) {
    stage.attachSurfaceSelection(bindings.surfaceIndices, bindings.surfaceIndirect);
  }
  const changes = Object.entries(stage);
  return () => {
    for (const [key, value] of changes) Reflect.set(renderer, key, value);
  };
}

export async function createFluidRenderer3D(
  kind: FluidRendererKind3D,
  canvas: HTMLCanvasElement,
  device: GPUDevice,
  signal?: AbortSignal,
): Promise<FluidRenderer3D> {
  signal?.throwIfAborted();
  const renderer = kind === 'billboard' ? await BillboardRenderer3D.create(canvas, device)
    : kind === 'heightfield' ? await HeightfieldRenderer3D.create(canvas, device, signal)
    : await Render3D.create(canvas, device, {
      aniso: true, hybrid: kind === 'hybrid', primaryRaster: primaryRasterRequested3D(), signal,
    });
  if (signal?.aborted) { renderer.destroy(); signal.throwIfAborted(); }
  return renderer;
}

export interface FluidRendererViewport3D {
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  headless: boolean;
}

function fittedViewport3D(current: FluidRenderer3D, viewport: FluidRendererViewport3D) {
  const maxDimension = current.device.limits?.maxTextureDimension2D ?? 4096;
  return fitRenderSize(viewport.cssWidth, viewport.cssHeight, viewport.dpr, maxDimension);
}

/** Empreinte des cibles redimensionnables seulement, pas des textures fixes ni des buffers. */
export function resizableTargetBytes3D(
  kind: FluidRendererKind3D,
  width: number,
  height: number,
  offscreen: boolean,
  fullResolutionPixelBudget?: number,
): number {
  if (width < 1 || height < 1) return 0;
  if (kind === 'billboard') return billboardRenderTargetBytes3D(width, height, offscreen);
  if (kind === 'heightfield') return heightfieldRenderTargetBytes3D(width, height, offscreen);
  const field = ssfrFieldSize(width, height, fullResolutionPixelBudget);
  const bloom = bloomFieldSize(width, height);
  return ssfrRenderTargetBytes3D(width, height, field.fw, field.fh, bloom.bw, bloom.bh, offscreen, primaryRasterRequested3D());
}

/** Attend la dernière soumission avant de libérer les seules ressources du renderer sortant. */
export async function replaceFluidRenderer3D(
  current: FluidRenderer3D,
  kind: FluidRendererKind3D,
  bindings: FluidRendererBindings3D,
  viewport: FluidRendererViewport3D,
  signal?: AbortSignal,
): Promise<FluidRenderer3D> {
  signal?.throwIfAborted();
  if (current.kind === kind) return current;
  const fitted = fittedViewport3D(current, viewport);
  checkRenderTargetBudget3D(
    resizableTargetBytes3D(current.kind, current.bw || 0, current.bh || 0, current.headlessSet, current.ssfrFullResolutionPixelBudget),
    resizableTargetBytes3D(kind, fitted.width, fitted.height, viewport.headless, current.ssfrFullResolutionPixelBudget),
  );
  const state = snapshotFluidRendererState3D(current);
  await current.device.queue.onSubmittedWorkDone();
  signal?.throwIfAborted();
  const context = current.canvas.getContext('webgpu') as GPUCanvasContext;
  const configuration = context.getConfiguration?.();
  let next: FluidRenderer3D | undefined;
  try {
    next = await createFluidRenderer3D(kind, current.canvas, current.device, signal);
    signal?.throwIfAborted();
    applyFluidRendererState3D(next, state);
    bindFluidRenderer3D(next, bindings);
    await next.resize(viewport.cssWidth, viewport.cssHeight, viewport.dpr, signal);
    signal?.throwIfAborted();
    if (viewport.headless) await next.setHeadless(signal);
    signal?.throwIfAborted();
  } catch (error) {
    next?.destroy();
    // Constructors configure the shared canvas before async asset loading.
    if (configuration && !signal?.aborted) context.configure(configuration);
    throw error;
  }
  current.destroy();
  return next;
}
