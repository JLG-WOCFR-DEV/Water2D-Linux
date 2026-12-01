import { expect, it, vi } from 'vitest';
import { ApicSim3d } from '../src/next/liquid/apic/ApicSim3d';
import { LiquidRuntime } from '../src/next/liquid/runtime';
import type { DyeRequest, LiquidStatus } from '../src/next/liquid/api';
import type { SceneDoc4 } from '../src/next/scene-v2/types';

const dye: DyeRequest = { positionMetres: [0, 0.1, 0], radiusMetres: 0.03, pigment: 'magenta', amount: 0.5 };

it('validates dye bounds, budgets and no-ops before queueing a GPU mutation', () => {
  const queuePaint = vi.fn(),
    matter = { pendingCount: 0, queuePaint },
    internal = Object.assign(Object.create(ApicSim3d.prototype), { disposed: false, matter });
  const paint = (request: DyeRequest) =>
    ApicSim3d.prototype.paintDye.call(internal as unknown as ApicSim3d, request);
  expect(paint({ ...dye, amount: -1 })).toMatchObject({ code: 'invalid-input' });
  expect(paint({ ...dye, radiusMetres: 0.001 })).toMatchObject({ code: 'invalid-input' });
  expect(paint({ ...dye, amount: 0 }).ok).toBe(true);
  expect(queuePaint).not.toHaveBeenCalled();
  expect(paint(dye).ok).toBe(true);
  expect(queuePaint).toHaveBeenCalledExactlyOnceWith(dye);
  matter.pendingCount = 16;
  expect(paint(dye)).toMatchObject({ code: 'busy' });
  expect(queuePaint).toHaveBeenCalledTimes(1);
  internal.disposed = true;
  expect(paint(dye)).toMatchObject({ code: 'disposed' });
  expect(queuePaint).toHaveBeenCalledTimes(1);
});

it('delegates a ready runtime to its solver, then respects disposal', () => {
  const runtime = new LiquidRuntime({
    canvas: {} as HTMLCanvasElement,
    scene: { fluidMaterials: [] } as unknown as SceneDoc4,
  });
  const paintDye = vi.fn(() => ({ ok: true as const, value: undefined }));
  const internal = runtime as unknown as { current: LiquidStatus; sim: unknown; disposed: boolean };
  internal.current = { ...runtime.status(), phase: 'ready' };
  internal.sim = { paintDye };
  expect(runtime.paintDye(dye).ok).toBe(true);
  expect(paintDye).toHaveBeenCalledExactlyOnceWith(dye);
  internal.disposed = true;
  expect(runtime.paintDye(dye)).toMatchObject({ code: 'disposed' });
  expect(paintDye).toHaveBeenCalledTimes(1);
});
