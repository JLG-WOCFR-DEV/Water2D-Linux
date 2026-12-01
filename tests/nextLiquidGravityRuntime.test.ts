import { afterEach, expect, it, vi } from 'vitest';
import { LiquidRuntime } from '../src/next/liquid/runtime';
import { productBaseScene } from '../src/next/liquid/productTank';
import { encodeGravityFields } from '../src/next/liquid/apic/gravityFields';
import { apicLayout, DEFAULT_TIER } from '../src/next/liquid/apic/layout';
import type { FieldSpec, LiquidStatus } from '../src/next/liquid/api';
import type { GravityField } from '../src/next/scene-v2/types';

afterEach(() => vi.unstubAllGlobals());

it('replaces live fields atomically, clears them, and returns admission failures without uploading', () => {
  const scene = productBaseScene(),
    layout = apicLayout(scene, DEFAULT_TIER);
  if (!layout.ok) throw new Error(layout.detail);
  const runtime = new LiquidRuntime({ canvas: {} as HTMLCanvasElement, scene });
  const internal = runtime as unknown as { current: LiquidStatus; sim: unknown };
  const upload = vi.fn();
  internal.sim = {
    dispose: vi.fn(),
    setFields(fields: readonly GravityField[]) {
      const encoded = encodeGravityFields(fields, scene, layout.value);
      if (encoded.ok) upload(encoded.value);
      return encoded.ok ? { ok: true, value: undefined } : encoded;
    },
  };
  const field: FieldSpec = {
    id: 'live-field',
    kind: 'repulsor',
    centerMetres: [0, 0.2, 0],
    rangeMetres: 0.1,
    strengthMPerSecond2: 8,
  };
  expect(runtime.setFields([field])).toMatchObject({ ok: false, code: 'busy' });
  internal.current = { ...runtime.status(), phase: 'ready' };
  expect(runtime.setFields([field]).ok).toBe(true);
  const data = new Float32Array(upload.mock.calls[0][0]);
  expect(data[25] * layout.value.dxMetres).toBeCloseTo(0.03, 7);
  expect(data[26]).toBe(3);
  for (const fields of [
    [{ ...field, centerMetres: [1, 0, 0] as const }],
    [{ ...field, id: 'water' }],
    [field, field],
    [{ ...field, strengthMPerSecond2: NaN }],
    Array.from({ length: 5 }, (_, i) => ({ ...field, id: `f${i}` })),
  ]) {
    expect(runtime.setFields(fields)).toMatchObject({ ok: false });
  }
  expect(upload).toHaveBeenCalledTimes(1);
  expect(runtime.setFields([]).ok).toBe(true);
  expect(new Uint32Array(upload.mock.calls[1][0])[0]).toBe(0);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  runtime.dispose();
  expect(runtime.setFields([field])).toMatchObject({ ok: false, code: 'disposed' });
});
