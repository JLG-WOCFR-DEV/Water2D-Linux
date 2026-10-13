import { describe, expect, it, vi } from 'vitest';
import { waitForExteriorQueueRetirement } from '../src/next/mpm/exteriorGpuPilot3d';

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const device = (fence: () => Promise<void>, lost: Promise<GPUDeviceLostInfo>) => ({
  queue: { onSubmittedWorkDone: vi.fn(fence) }, lost,
}) as unknown as Pick<GPUDevice, 'queue' | 'lost'>;

describe('RF-23 uncertain GPU submission retirement', () => {
  it('releases after a successful queue fence without waiting for device loss', async () => {
    const fence = deferred<void>(), loss = deferred<GPUDeviceLostInfo>();
    const pending = waitForExteriorQueueRetirement(device(() => fence.promise, loss.promise));
    fence.resolve(undefined);
    await expect(pending).resolves.toBeUndefined();
  });

  it('retains resources after a rejected fence until device loss', async () => {
    const fence = deferred<void>(), loss = deferred<GPUDeviceLostInfo>();
    const pending = waitForExteriorQueueRetirement(device(() => fence.promise, loss.promise));
    let retired = false;
    void pending.then(() => { retired = true; });
    fence.reject(Error('fence cannot prove retirement'));
    await Promise.resolve(); await Promise.resolve();
    expect(retired).toBe(false);
    loss.resolve({ reason: 'destroyed', message: 'lost' } as GPUDeviceLostInfo);
    await pending;
    expect(retired).toBe(true);
  });

  it('retains resources when fence creation throws until device loss', async () => {
    const loss = deferred<GPUDeviceLostInfo>();
    const pending = waitForExteriorQueueRetirement(device(() => { throw Error('no fence'); }, loss.promise));
    let retired = false;
    void pending.then(() => { retired = true; });
    await Promise.resolve(); await Promise.resolve();
    expect(retired).toBe(false);
    loss.reject(Error('device lost'));
    await pending;
    expect(retired).toBe(true);
  });
});
