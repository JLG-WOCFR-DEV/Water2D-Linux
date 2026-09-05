export const RENDER_PIXEL_BUDGET = 8_000_000;
/**
 * 2D keeps two full-res rgba16float fields plus a swapchain. 8 Mpx × 8 B × 2
 * plus swapchain images blows past many iGPUs (VK_ERROR_OUT_OF_DEVICE_MEMORY).
 */
export const RENDER_PIXEL_BUDGET_2D = 3_000_000;
/** Exclusive prefix-scan workgroup covers at most this many cells. */
export const GRID_CELL_MAX = 16383;
export const MAX_BLUR_PASSES = 6;
export const CAP2D_MAX = 12000;
/** Default 3D allocation keeps the normal product footprint unchanged. */
export const CAP3D_DEFAULT = 12000;
/** Explicit scale tests may request a larger startup allocation. */
export const CAP3D_MAX = 100000;
/** Secondary whitewater particles (spray / foam / bubbles). */
export const CAP_WW_MAX = 4000;
export const MAX_WW_SPAWN = 96;
export const MAX_LIGHTS = 8;
/** Corps flottants (canard / balle) 2D et 3D. */
export const MAX_BODIES = 8;
/** Rochers / obstacles. */
export const MAX_ROCKS = 24;

export interface ParticleCapacityLimits3D {
  maxStorageBufferBindingSize?: number;
  maxBufferSize?: number;
  maxComputeWorkgroupsPerDimension?: number;
}

/**
 * Chooses a startup-only 3D capacity. The largest per-particle buffer is the
 * 32-byte anisotropy tensor, so both binding and buffer limits are checked
 * against that stride. Dispatches use 64 threads throughout the particle path.
 */
export function fitParticleCapacity3D(
  requested: number | undefined,
  limits: ParticleCapacityLimits3D,
): number {
  const wanted = Number.isFinite(requested)
    ? clampInt(requested as number, 1, CAP3D_MAX)
    : CAP3D_DEFAULT;
  const target = wanted <= CAP3D_DEFAULT
    ? CAP3D_DEFAULT
    : Math.ceil(wanted / 256) * 256;
  const finiteFloor = (value: number | undefined, fallback: number) =>
    Number.isFinite(value) && (value ?? 0) > 0 ? Math.floor(value as number) : fallback;
  const bindingBytes = finiteFloor(limits.maxStorageBufferBindingSize, 128 * 1024 * 1024);
  const bufferBytes = finiteFloor(limits.maxBufferSize, 256 * 1024 * 1024);
  const byBuffer = Math.floor(Math.min(bindingBytes, bufferBytes) / 32);
  const byDispatch = finiteFloor(limits.maxComputeWorkgroupsPerDimension, 65_535) * 64;
  return Math.max(1, Math.min(target, CAP3D_MAX, byBuffer, byDispatch));
}

/** Raise storage-buffer count and request optional profiling when supported. */
export function gpuDeviceDescriptor(
  adapter: GPUAdapter,
  options: { timestampQuery?: boolean; subgroups?: boolean } = {},
): GPUDeviceDescriptor {
  const cap = adapter.limits?.maxStorageBuffersPerShaderStage ?? 8;
  const desc: GPUDeviceDescriptor = {};
  if (cap > 8){
    desc.requiredLimits = {
      maxStorageBuffersPerShaderStage: Math.min(16, cap)
    };
  }
  const requiredFeatures: GPUFeatureName[] = [];
  if (options.timestampQuery && adapter.features.has('timestamp-query')) requiredFeatures.push('timestamp-query');
  if (options.subgroups && adapter.features.has('subgroups')) requiredFeatures.push('subgroups');
  if (requiredFeatures.length > 0) desc.requiredFeatures = requiredFeatures;
  return desc;
}

export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(Math.trunc(value), min), max);
}

export interface GridSize {
  gw: number;
  gh: number;
  gz: number;
  nc: number;
  limited: boolean;
}

/**
 * Fits a 2D occupancy grid to GRID_CELL_MAX. A huge window must not allocate
 * a multi-million-cell GPU buffer or turn the single-workgroup scan into a hang.
 */
export function fitGrid2D(
  simW: number,
  simH: number,
  cellSize: number,
  maxCells = GRID_CELL_MAX
): GridSize {
  const cell = Number.isFinite(cellSize) && cellSize > 0 ? cellSize : 26;
  const w = Number.isFinite(simW) && simW > 0 ? simW : cell;
  const h = Number.isFinite(simH) && simH > 0 ? simH : cell;
  const budget = Math.max(1, Math.floor(positiveFinite(maxCells, GRID_CELL_MAX)));

  let gw = Math.ceil(w / cell) + 1;
  let gh = Math.ceil(h / cell) + 1;
  if (!Number.isFinite(gw) || gw < 1) gw = 1;
  if (!Number.isFinite(gh) || gh < 1) gh = 1;
  gw = Math.min(gw, budget);
  gh = Math.min(gh, budget);
  const unlimited = gw * gh;
  while (gw * gh > budget) {
    if (gw >= gh && gw > 1) gw--;
    else if (gh > 1) gh--;
    else break;
  }
  return { gw, gh, gz: 1, nc: gw * gh, limited: unlimited > budget };
}

export interface RenderSize {
  width: number;
  height: number;
  cssWidth: number;
  cssHeight: number;
  effectiveDpr: number;
  limited: boolean;
}

export function isSoftwareAdapterInfo(info: {
  vendor?: unknown;
  architecture?: unknown;
  device?: unknown;
  description?: unknown;
} | null | undefined): boolean {
  const text = [info?.vendor, info?.architecture, info?.device, info?.description]
    .map(value => typeof value === 'string' ? value : '')
    .join(' ');
  return !text.trim() || /swiftshader|llvmpipe|softwar|lavapipe|cpu/i.test(text);
}

function positiveFinite(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Fits render targets to both the device limit and a fixed pixel budget.
 * Full-screen rgba16float targets are expensive; a DPR-only cap is not a
 * memory bound on 4K/5K/8K or multi-monitor desktops.
 */
export function fitRenderSize(
  cssWidth: number,
  cssHeight: number,
  requestedDpr: number,
  maxTextureDimension2D: number,
  maxPixels = RENDER_PIXEL_BUDGET
): RenderSize {
  const cw = positiveFinite(cssWidth, 1);
  const ch = positiveFinite(cssHeight, 1);
  const dpr = Math.min(4, positiveFinite(requestedDpr, 1));
  const maxDim = Math.max(8, Math.floor(positiveFinite(maxTextureDimension2D, 4096)));
  const pixelBudget = Math.max(64, Math.floor(positiveFinite(maxPixels, RENDER_PIXEL_BUDGET)));

  const desiredWidth = cw * dpr;
  const desiredHeight = ch * dpr;
  const scale = Math.min(
    1,
    maxDim / desiredWidth,
    maxDim / desiredHeight,
    Math.sqrt(pixelBudget / (desiredWidth * desiredHeight))
  );
  const width = Math.max(8, Math.min(maxDim, Math.floor(desiredWidth * scale)));
  const height = Math.max(8, Math.min(maxDim, Math.floor(desiredHeight * scale)));
  const effectiveDpr = Math.min(width / cw, height / ch);

  return {
    width,
    height,
    cssWidth: cw,
    cssHeight: ch,
    effectiveDpr,
    limited: scale < 0.9999
  };
}
