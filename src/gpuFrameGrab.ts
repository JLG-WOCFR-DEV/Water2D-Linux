/** Wait and lock around a GPU readback. Encode/PNG stay in frameCapture. */

export const GPU_GRAB_BUSY_MS = 4000;
export const GPU_GRAB_BUSY_MESSAGE = 'GPU occupé';

export type GpuFrameLock = {
  pending: () => boolean;
  setPending: (value: boolean) => void;
};

export async function waitWhileGpuFramePending(input: {
  pending: () => boolean;
  signal?: AbortSignal;
  now?: () => number;
  idle?: () => Promise<void>;
  timeoutMs?: number;
}): Promise<void> {
  const now = input.now ?? (() => performance.now());
  const idle = input.idle ?? (() => new Promise<void>(resolve => {
    requestAnimationFrame(() => resolve());
  }));
  const limit = input.timeoutMs ?? GPU_GRAB_BUSY_MS;
  const started = now();
  while (input.pending()) {
    input.signal?.throwIfAborted();
    if (now() - started > limit) throw new Error(GPU_GRAB_BUSY_MESSAGE);
    await idle();
  }
  input.signal?.throwIfAborted();
}

export async function withGpuFrameLock<T>(input: GpuFrameLock & {
  capture: () => Promise<T>;
  signal?: AbortSignal;
  onError?: (error: unknown) => void;
  now?: () => number;
  idle?: () => Promise<void>;
  timeoutMs?: number;
}): Promise<T> {
  await waitWhileGpuFramePending(input);
  input.setPending(true);
  try {
    return await input.capture();
  } catch (error) {
    input.onError?.(error);
    throw error;
  } finally {
    input.setPending(false);
  }
}

export function captureErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
