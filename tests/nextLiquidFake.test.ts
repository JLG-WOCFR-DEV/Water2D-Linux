import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type {
  LiquidStatus,
  LiquidRuntimeHandle,
  FieldSpec,
  ShakeSpec,
  LightSpec,
} from '../src/next/liquid/api';
import {
  DEFAULT_LIGHT,
  LIQUID_API_VERSION,
  LIQUID_LIMITS,
  checkFields,
  checkShake,
  checkLight,
} from '../src/next/liquid/api';
import { createLiquidRuntimeFake, type LiquidRuntimeFakeOptions } from '../src/next/liquid/fake';
import { LiquidRuntime } from '../src/next/liquid/runtime';
import type { SceneDoc4 } from '../src/next/scene-v2/types';

const field: FieldSpec = {
  id: 'field',
  kind: 'attractor',
  centerMetres: [0, 0.18, 0],
  rangeMetres: 0.1,
  strengthMPerSecond2: 10,
};
const shake: ShakeSpec = { axis: 'x', amplitudeMetres: 0.01, frequencyHz: 2 };
const spot: NonNullable<LightSpec['spot']> = {
  positionMetres: [0, 1, 0],
  targetMetres: [0, 0, 0],
  coneDeg: 30,
  intensity: 1,
};
function fake(options: LiquidRuntimeFakeOptions = {}) {
  return createLiquidRuntimeFake({ ...options, schedule: (task) => task() });
}
function runtimeDouble(): LiquidRuntimeHandle {
  const runtime = new LiquidRuntime({
    canvas: {} as HTMLCanvasElement,
    scene: { fluidMaterials: [] } as unknown as SceneDoc4,
  });
  // Run the actual runtime methods without start(), a canvas context, adapter or GPU allocation.
  (runtime as unknown as { current: LiquidStatus }).current = { ...runtime.status(), phase: 'ready' };
  return runtime;
}

describe('v4 pure input bounds', () => {
  it('publishes the exact authored defaults and inclusive bounds', () => {
    expect(LIQUID_API_VERSION).toBe(10);
    expect(DEFAULT_LIGHT).toEqual({
      sun: { azimuthDeg: 35, elevationDeg: 55, colorTemperatureK: 5600, intensity: 1 },
      spot: null,
    });
    expect(LIQUID_LIMITS.fields).toEqual({
      max: 4,
      rangeMetres: { min: 0.02, max: 0.5 },
      strength: { min: 0, max: 30 },
    });
    for (const [rangeMetres, strengthMPerSecond2] of [
      [0.02, 0],
      [0.5, 30],
    ])
      expect(checkFields([{ ...field, rangeMetres, strengthMPerSecond2 }]).ok).toBe(true);
    for (const [amplitudeMetres, frequencyHz] of [
      [0, 0.2],
      [0.02, 20],
    ])
      expect(checkShake({ ...shake, amplitudeMetres, frequencyHz }).ok).toBe(true);
    for (const [elevationDeg, colorTemperatureK, intensity] of [
      [5, 2000, 0],
      [90, 10000, 2],
    ]) {
      expect(
        checkLight({ sun: { ...DEFAULT_LIGHT.sun, elevationDeg, colorTemperatureK, intensity }, spot: null })
          .ok,
      ).toBe(true);
    }
    expect(checkFields([]).ok).toBe(true);
    expect(checkFields(Array.from({ length: 4 }, (_, i) => ({ ...field, id: `f${i}` }))).ok).toBe(true);
    expect(checkShake(null)).toEqual({ ok: true, value: null });
    expect(checkLight({ ...DEFAULT_LIGHT, sun: { ...DEFAULT_LIGHT.sun, azimuthDeg: -360 }, spot }).ok).toBe(
      true,
    );
  });
  it.each<Partial<FieldSpec>>([
    { id: '' },
    { id: ' ' },
    { kind: 'wrong' as never },
    { centerMetres: [0, NaN, 0] },
    { centerMetres: [0, 0] as never },
    { rangeMetres: 0.019 },
    { rangeMetres: 0.501 },
    { strengthMPerSecond2: -0.01 },
    { strengthMPerSecond2: 30.01 },
    { rangeMetres: Infinity },
  ])('rejects invalid fields %j', (patch) =>
    expect(checkFields([{ ...field, ...patch }])).toMatchObject({ ok: false, code: 'invalid-input' }),
  );
  it('rejects duplicated ids, excess fields, and sparse arrays', () => {
    for (const value of [
      [field, field],
      Array.from({ length: 5 }, (_, i) => ({ ...field, id: `f${i}` })),
      new Array<FieldSpec>(1),
    ]) {
      expect(checkFields(value)).toMatchObject({ ok: false, code: 'invalid-input' });
    }
  });
  it.each<Partial<ShakeSpec>>([
    { axis: 'z' as never },
    { amplitudeMetres: -0.001 },
    { amplitudeMetres: 0.021 },
    { frequencyHz: 0.199 },
    { frequencyHz: 20.01 },
    { frequencyHz: NaN },
  ])('rejects invalid shake %j', (patch) =>
    expect(checkShake({ ...shake, ...patch })).toMatchObject({ ok: false, code: 'invalid-input' }),
  );
  it.each<Partial<LightSpec['sun']>>([
    { azimuthDeg: NaN },
    { elevationDeg: 4.99 },
    { elevationDeg: 90.01 },
    { colorTemperatureK: 1999 },
    { colorTemperatureK: 10001 },
    { intensity: -0.01 },
    { intensity: 2.01 },
  ])('rejects invalid sun %j', (patch) =>
    expect(checkLight({ ...DEFAULT_LIGHT, sun: { ...DEFAULT_LIGHT.sun, ...patch } }).ok).toBe(false),
  );
  it.each<Partial<NonNullable<LightSpec['spot']>>>([
    { positionMetres: [0, Infinity, 0] },
    { targetMetres: spot.positionMetres },
    { coneDeg: 0 },
    { coneDeg: 180 },
    { coneDeg: NaN },
    { intensity: 2.01 },
  ])('rejects invalid spots %j', (patch) =>
    expect(checkLight({ ...DEFAULT_LIGHT, spot: { ...spot, ...patch } }).ok).toBe(false),
  );
});

for (const [name, create] of [
  ['fake without capabilities', () => fake({ capabilities: [] })],
  ['GPU-free runtime double', runtimeDouble],
] as const) {
  describe(`v4 contract: ${name}`, () => {
    it('retains the v4 methods in v7 with explicit unavailable or uninitialised responses', async () => {
      const runtime = create();
      expect(runtime.apiVersion).toBe(10);
      expect(runtime.setFields([field])).toMatchObject({ ok: false, code: 'unsupported' });
      // P6: the light is a capability of both runtimes now; before readiness the double is busy, the real one has no device.
      expect(runtime.setLight(DEFAULT_LIGHT)).toMatchObject({
        ok: false,
        code: name === 'GPU-free runtime double' ? 'busy' : 'unsupported',
      });
      expect(runtime.setShake(shake)).toMatchObject({
        ok: false,
        code: name === 'GPU-free runtime double' ? 'busy' : 'unsupported',
      });
      expect(runtime.light()).toEqual(DEFAULT_LIGHT);
      if (name === 'GPU-free runtime double')
        expect(await runtime.captureImage()).toMatchObject({
          ok: false,
          code: 'unsupported',
          detail: expect.stringContaining('M6'),
        });
      expect(runtime.setSelection('missing')).toMatchObject({ ok: false, code: 'invalid-input' });
      expect(runtime.setSelection(null).ok).toBe(true);
    });
  });
}

describe('v4 deterministic fake', () => {
  it('keeps default capabilities unchanged, and stores validated copies for explicit capabilities', () => {
    expect(fake().status().capabilities).toEqual(['bodies', 'waves', 'rewind']);
    const runtime = fake({ capabilities: ['gravity-fields', 'shake', 'caustics'] });
    const fields = [{ ...field, centerMetres: [...field.centerMetres] as [number, number, number] }],
      light = { sun: { ...DEFAULT_LIGHT.sun }, spot: structuredClone(spot) };
    expect(runtime.setFields(fields).ok).toBe(true);
    expect(runtime.setShake(shake).ok).toBe(true);
    expect(runtime.setLight(light).ok).toBe(true);
    fields[0].centerMetres = [9, 9, 9];
    light.sun.intensity = 0;
    expect(runtime.fields).toEqual([field]);
    expect(runtime.shake).toEqual(shake);
    expect(runtime.light().sun.intensity).toBe(1);
    expect(runtime.setFields([{ ...field, rangeMetres: 9 }]).ok).toBe(false);
    expect(runtime.setShake({ ...shake, amplitudeMetres: 9 }).ok).toBe(false);
    expect(runtime.setLight({ ...DEFAULT_LIGHT, sun: { ...DEFAULT_LIGHT.sun, intensity: 9 } }).ok).toBe(
      false,
    );
    expect(runtime.fields).toEqual([field]);
    expect(runtime.shake).toEqual(shake);
    expect(runtime.light().spot).toEqual(spot);
    expect(runtime.setFields([]).ok).toBe(true);
    expect(runtime.fields).toEqual([]);
    expect(runtime.setShake(null).ok).toBe(true);
    expect(runtime.shake).toBeNull();
  });
  it('maps CSS picking, zoom and body selection in the documented fictitious viewport', () => {
    const runtime = fake();
    expect(runtime.pickWorld([300, 200])).toEqual([0, 0.18, 0]);
    expect(runtime.pickWorld([400, 300])).toEqual([0.1, 0.18, 0.1]);
    for (const css of [
      [-1, 0],
      [601, 0],
      [0, NaN],
    ] as const)
      expect(runtime.pickWorld(css)).toBeNull();
    expect(runtime.bodyAt([300, 200])).toBeNull();
    const added = runtime.addBody({
      shape: 'sphere',
      sizeMetres: 0.03,
      densityKgPerM3: 600,
      positionMetres: [0.1, 0.3, 0.1],
    });
    if (!added.ok) throw new Error(added.detail);
    expect(runtime.bodyAt([400, 300])).toBe(added.value);
    expect(runtime.bodyAt([300, 200])).toBeNull();
    runtime.zoom(2);
    runtime.zoom(NaN);
    runtime.zoom(-1);
    expect(runtime.pickWorld([350, 250])).toEqual([0.1, 0.18, 0.1]);
    expect(runtime.setSelection(added.value).ok).toBe(true);
    expect(runtime.selection).toBe(added.value);
    expect(runtime.setSelection('missing').ok).toBe(false);
    expect(runtime.selection).toBe(added.value);
    runtime.removeBody(added.value);
    expect(runtime.selection).toBeNull();
  });
  it('captures the same valid 2×2 RGBA PNG on each call, without a browser', async () => {
    const runtime = fake();
    const first = await runtime.captureImage(),
      second = await runtime.captureImage();
    if (!first.ok || !second.ok) throw new Error('Expected fake capture');
    expect(first.value.type).toBe('image/png');
    const png = Buffer.from(await first.value.arrayBuffer());
    expect(png).toEqual(Buffer.from(await second.value.arrayBuffer()));
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect([png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]]).toEqual([2, 2, 8, 6]);
    expect(inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)))).toEqual(
      Buffer.from([0, 24, 96, 144, 255, 24, 96, 144, 255, 0, 24, 96, 144, 255, 24, 96, 144, 255]),
    );
  });
  it('gates the new methods on loading and disposal without changing state', async () => {
    const runtime = createLiquidRuntimeFake({
      schedule: () => {},
      capabilities: ['gravity-fields', 'shake', 'caustics'],
    });
    expect(runtime.setFields([field])).toMatchObject({ code: 'busy' });
    expect(runtime.setShake(shake)).toMatchObject({ code: 'busy' });
    expect(runtime.setLight(DEFAULT_LIGHT)).toMatchObject({ code: 'busy' });
    expect(runtime.setSelection(null)).toMatchObject({ code: 'busy' });
    expect(await runtime.captureImage()).toMatchObject({ code: 'busy' });
    expect(runtime.pickWorld([300, 200])).toBeNull();
    runtime.dispose();
    expect(runtime.setFields([field])).toMatchObject({ code: 'disposed' });
    expect(await runtime.captureImage()).toMatchObject({ code: 'disposed' });
  });

  it('opens and closes the rim during the run, and publishes it (v10)', () => {
    expect(fake({ capabilities: [] }).setOverflow(true)).toMatchObject({ ok: false, code: 'unsupported' });
    const runtime = fake({ capabilities: ['overflow'] });
    expect(runtime.status().overflowOpen).toBe(false);
    expect(runtime.setOverflow(true).ok).toBe(true);
    expect(runtime.status().overflowOpen).toBe(true);
    expect(runtime.setOverflow(false).ok).toBe(true);
    expect(runtime.status().overflowOpen).toBe(false);
  });
});
