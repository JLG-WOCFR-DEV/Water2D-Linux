import { expect, it, vi } from 'vitest';
import { LiquidRuntime } from '../src/next/liquid/runtime';
import { productBaseScene } from '../src/next/liquid/productTank';
import type { LiquidStatus } from '../src/next/liquid/api';

it('publishes the tap id and remaining budget for commands in pause, and refuses mutations before ready or disposed', () => {
  const runtime = new LiquidRuntime({ canvas: {} as HTMLCanvasElement, scene: productBaseScene() });
  let pool = { activeEmitterId: 'pour-1' as string | null, remainingParticles: 32768, capacity: 98304 };
  const pour = vi.fn(() => ({ ok: true as const, value: 'pour-1' })),
    stopPour = vi.fn(() => ({ ok: true as const, value: undefined }));
  const sim = {
      pour,
      stopPour,
      pourState: () => pool,
      jet: () => null,
      jets: () => [],
      waveMaker: () => null,
      rewindInfo: () => ({
        availableSeconds: 0,
        gpuBytes: 0,
        gpuMaxBytes: 0,
        journalBytes: 0,
        snapshotIntervalSeconds: 0.5,
      }),
    },
    request = { materialId: 'miel', positionMetres: [0, 0.3, 0] as const, rateLitresPerSecond: 0.1 };
  const internal = runtime as unknown as { current: LiquidStatus; sim: unknown; disposed: boolean };
  internal.sim = sim;
  expect(runtime.pour(request)).toMatchObject({ code: 'busy' });
  expect(pour).not.toHaveBeenCalled();
  internal.current = { ...runtime.status(), phase: 'ready' };
  runtime.setTime({ paused: true });
  expect(runtime.time().paused).toBe(true);
  const published = vi.fn();
  runtime.subscribe(published);
  expect(runtime.pour(request)).toEqual({ ok: true, value: 'pour-1' });
  expect(runtime.status().pour).toEqual(pool);
  pool = { ...pool, activeEmitterId: null };
  expect(runtime.stopPour('pour-1').ok).toBe(true);
  expect(runtime.status().pour?.activeEmitterId).toBeNull();
  expect(published).toHaveBeenCalledTimes(2);
  internal.disposed = true;
  expect(runtime.stopPour('pour-1')).toMatchObject({ code: 'disposed' });
  expect(stopPour).toHaveBeenCalledTimes(1);
});
