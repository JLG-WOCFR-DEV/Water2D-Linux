import { sceneRasterBytes3D } from './sceneRaster3d';
/** Estimates only renderer-owned, resizable render targets, not driver or swapchain memory. */
export const RENDER_TARGET_CANDIDATE_LIMIT_3D = 384 * 1024 * 1024;
export const RENDER_TARGET_TRANSITION_LIMIT_3D = 768 * 1024 * 1024;

export type RenderAllocationReason3D = 'budget' | 'validation' | 'out-of-memory';

export class RenderAllocationError3D extends Error {
  constructor(readonly reason: RenderAllocationReason3D, detail: string) {
    super(`Allocation des cibles de rendu 3D (${reason}) : ${detail}`);
    this.name = 'RenderAllocationError3D';
  }
}

export interface RenderTargetBudget3D {
  candidateBytes?: number;
  transitionBytes?: number;
}

export function ssfrRenderTargetBytes3D(
  width: number, height: number, fieldWidth: number, fieldHeight: number,
  bloomWidth: number, bloomHeight: number, offscreen: boolean, sceneRaster = false,
): number {
  // Five field colors, one field depth, two history depths; scene and two
  // history colors at viewport size; two quarter-resolution bloom colors.
  // The primary-hit raster adds three colors and a depth at viewport size.
  return 60 * fieldWidth * fieldHeight + (24 + (offscreen ? 4 : 0)) * width * height
    + 16 * bloomWidth * bloomHeight + (sceneRaster ? sceneRasterBytes3D(width, height) : 0);
}

export function heightfieldRenderTargetBytes3D(width: number, height: number, offscreen: boolean): number {
  return (12 + (offscreen ? 4 : 0)) * width * height;
}

export function billboardRenderTargetBytes3D(width: number, height: number, offscreen: boolean): number {
  return (4 + (offscreen ? 4 : 0)) * width * height;
}

export function checkRenderTargetBudget3D(
  previousBytes: number,
  candidateBytes: number,
  limits: RenderTargetBudget3D = {},
): void {
  const candidateLimit = limits.candidateBytes ?? RENDER_TARGET_CANDIDATE_LIMIT_3D;
  const transitionLimit = limits.transitionBytes ?? RENDER_TARGET_TRANSITION_LIMIT_3D;
  if (!Number.isSafeInteger(previousBytes) || previousBytes < 0
      || !Number.isSafeInteger(candidateBytes) || candidateBytes < 0
      || candidateBytes > candidateLimit || previousBytes + candidateBytes > transitionLimit) {
    throw new RenderAllocationError3D('budget',
      `${candidateBytes} octets demandés, ${previousBytes} octets actifs`);
  }
}

/**
 * Configure la swapchain. Les essais suivants servent quand l’usage demandé est refusé.
 * Aucune taille n’est estimée : le navigateur choisit le nombre d’images.
 */
export async function configureCanvasSwapchain(
  device: GPUDevice,
  context: GPUCanvasContext,
  attempts: GPUCanvasConfiguration[],
  signal?: AbortSignal,
): Promise<number> {
  if (attempts.length < 1) throw new Error('configuration swapchain absente');
  let lastError: unknown;
  for (let index = 0; index < attempts.length; index++) {
    try {
      await checkedRenderTargetAllocation3D(device, () => {
        context.configure(attempts[index]);
        return index;
      }, () => { context.unconfigure(); }, signal);
      return index;
    } catch (error) {
      if (signal?.aborted) throw error;
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('configuration swapchain refusée');
}

/** WebGPU can report allocation failures asynchronously through error scopes. */
export async function checkedRenderTargetAllocation3D<T>(
  device: GPUDevice,
  allocate: () => T,
  dispose: (candidate?: T) => void,
  signal?: AbortSignal,
): Promise<T> {
  signal?.throwIfAborted();
  device.pushErrorScope('out-of-memory');
  device.pushErrorScope('validation');
  let candidate: T | undefined;
  let thrown: unknown;
  let hasThrown = false;
  try { candidate = allocate(); }
  catch (error) { thrown = error; hasThrown = true; }
  // Both scopes must be popped even when a synchronous create call throws.
  let validation: Promise<GPUError | null> | undefined;
  let memory: Promise<GPUError | null> | undefined;
  try { validation = device.popErrorScope(); }
  catch (error) { if (!hasThrown) { thrown = error; hasThrown = true; } }
  try { memory = device.popErrorScope(); }
  catch (error) { if (!hasThrown) { thrown = error; hasThrown = true; } }
  const [validationResult, memoryResult] = await Promise.allSettled([validation, memory]);
  const validationError = validationResult.status === 'fulfilled' ? validationResult.value : null;
  const memoryError = memoryResult.status === 'fulfilled' ? memoryResult.value : null;
  if (validationResult.status === 'rejected' && !hasThrown) { thrown = validationResult.reason; hasThrown = true; }
  if (memoryResult.status === 'rejected' && !hasThrown) { thrown = memoryResult.reason; hasThrown = true; }
  if (signal?.aborted) {
    dispose(candidate);
    signal.throwIfAborted();
  }
  if (validationError || memoryError || hasThrown) {
    dispose(candidate);
    if (hasThrown) throw thrown;
    if (memoryError) throw new RenderAllocationError3D('out-of-memory', memoryError.message);
    if (validationError) throw new RenderAllocationError3D('validation', validationError.message);
  }
  return candidate as T;
}
