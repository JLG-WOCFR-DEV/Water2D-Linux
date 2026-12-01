import { describe, expect, it, vi } from 'vitest';
import {
  GRID_FIELDS,
  LIQUID_API_VERSION,
  checkObjective,
  type GridView,
  type ObjectiveReading,
  type ObjectiveSpec,
} from '../src/next/liquid/api';
import { createLiquidRuntimeFake } from '../src/next/liquid/fake';
import { LiquidRuntime } from '../src/next/liquid/runtime';
import {
  checkGridFixture,
  type GridFixture,
  type ObjectiveFixture,
} from '../src/next/liquid/objectives/model';
import type { Aabb, Result } from '../src/next/contracts/common';
import type { SceneDoc4 } from '../src/next/scene-v2/types';

const cube: Aabb = { min: [0, 0, 0], max: [0.1, 0.1, 0.1] }; // Constructed 1 L, not a physical reference value.
const half: Aabb = { min: [0, 0, 0], max: [0.05, 0.1, 0.1] };
const away: Aabb = { min: [1, 1, 1], max: [2, 2, 2] };
const fixture: ObjectiveFixture = {
  fluidRegions: [
    { materialId: 'eau', boundsMetres: cube },
    { materialId: 'huile-olive', boundsMetres: { min: [0.1, 0, 0], max: [0.2, 0.1, 0.1] } },
  ],
};
const volume: ObjectiveSpec = {
  kind: 'volume-in-region',
  parameters: { materialId: 'eau', regionMetres: cube },
};
function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.detail);
  return result.value;
}
const fake = () =>
  createLiquidRuntimeFake({
    schedule: (task) => task(),
    capabilities: ['objectives', 'bodies', 'rotation'],
    objectiveFixture: fixture,
  });
const cpu = (view: GridView) => {
  const payload = unwrap(view.read());
  if (payload.kind !== 'cpu') throw new Error('Expected CPU fixture');
  return payload.values;
};

describe('API6 objective guards', () => {
  it('publishes the prescribed four kinds with explicit 3D regions and material filters', () => {
    expect(LIQUID_API_VERSION).toBe(10);
    for (const objective of [
      volume,
      { kind: 'body-in-region', parameters: { bodyId: 'body-1', regionMetres: cube } },
      { kind: 'max-height', parameters: { materialId: null, regionMetres: cube } },
      { kind: 'max-spill', parameters: { materialId: null, tankBoundsMetres: cube } },
    ])
      expect(checkObjective(objective).ok).toBe(true);
  });
  it.each([
    null,
    {},
    { ...volume, extra: true },
    { ...volume, kind: 'volume' },
    { ...volume, parameters: { litres: 1 } },
    { ...volume, parameters: { materialId: 'bad id', regionMetres: cube } },
    { ...volume, parameters: { ...volume.parameters, extra: true } },
    { ...volume, parameters: { materialId: null, regionMetres: { min: [0, 0, 0], max: [0, 1, 1] } } },
    { ...volume, parameters: { materialId: null, regionMetres: { min: [0, 0], max: [1, 1, 1] } } },
    { ...volume, parameters: { materialId: null, regionMetres: { min: [0, 0, 0], max: [NaN, 1, 1] } } },
    { kind: 'body-in-region', parameters: { bodyId: '', regionMetres: cube } },
    { kind: 'max-spill', parameters: { materialId: null, regionMetres: cube } },
  ])('rejects ambiguous or malformed objectives %j', (input) =>
    expect(checkObjective(input)).toMatchObject({ code: 'invalid-input' }),
  );
});

describe('API6 CPU objective fixture', () => {
  it('measures known full, half and material-filtered volumes within the unchanged ±1% criterion', () => {
    const runtime = fake();
    for (const [regionMetres, materialId, expected] of [
      [cube, 'eau', 1],
      [half, 'eau', 0.5],
      [{ min: [0, 0, 0], max: [0.2, 0.1, 0.1] }, null, 2],
    ] as const) {
      const reading = unwrap(
        runtime.evaluate({ kind: 'volume-in-region', parameters: { regionMetres, materialId } }),
      );
      expect(reading).toMatchObject({ kind: 'volume-in-region', unit: 'litres', tick: 0, simSeconds: 0 });
      expect(Math.abs(reading.value! - expected) / expected).toBeLessThanOrEqual(0.01);
    }
    expect(
      unwrap(runtime.evaluate({ ...volume, parameters: { materialId: 'eau', regionMetres: away } })).value,
    ).toBe(0);
    expect(
      runtime.evaluate({ ...volume, parameters: { materialId: 'unknown', regionMetres: cube } }),
    ).toMatchObject({ code: 'invalid-input' });
  });
  it('reports instantaneous spatial height, empty regions and litres outside the declared tank', () => {
    const runtime = fake();
    expect(
      unwrap(runtime.evaluate({ kind: 'max-height', parameters: { materialId: null, regionMetres: cube } })),
    ).toMatchObject({ value: 0.1, unit: 'metres' });
    expect(
      unwrap(runtime.evaluate({ kind: 'max-height', parameters: { materialId: null, regionMetres: away } }))
        .value,
    ).toBeNull();
    const spill = unwrap(
      runtime.evaluate({ kind: 'max-spill', parameters: { materialId: null, tankBoundsMetres: half } }),
    );
    expect(spill.unit).toBe('litres');
    expect(Math.abs(spill.value! - 1.5) / 1.5).toBeLessThanOrEqual(0.01);
  });
  it('uses body centres in closed bounds and updates subscriptions on add/remove without listener leaks', () => {
    const runtime = fake(),
      seen: ObjectiveReading[] = [];
    const objective: ObjectiveSpec = {
      kind: 'body-in-region',
      parameters: { bodyId: 'body-1', regionMetres: cube },
    };
    const off = runtime.subscribeObjective(objective, (reading) => seen.push(reading));
    expect(seen.at(-1)).toMatchObject({ value: 0, unit: 'boolean' });
    const id = unwrap(
      runtime.addBody({ shape: 'sphere', sizeMetres: 0.02, densityKgPerM3: 500, positionMetres: cube.max }),
    );
    expect(seen.at(-1)?.value).toBe(1);
    runtime.removeBody(id);
    expect(seen.at(-1)?.value).toBe(0);
    off();
    off();
    const count = seen.length;
    runtime.advance(1);
    expect(seen).toHaveLength(count);
  });
  it('copies queries/fixtures, supports loading subscriptions and stamps completed simulated time', () => {
    const queue: (() => void)[] = [],
      listener = vi.fn(),
      input = structuredClone(fixture);
    const runtime = createLiquidRuntimeFake({
      schedule: (task) => queue.push(task),
      capabilities: ['objectives'],
      objectiveFixture: input,
    });
    const query = structuredClone(volume);
    runtime.subscribeObjective(query, listener);
    (query.parameters as { materialId: string | null }).materialId = 'huile-olive';
    (input.fluidRegions[0].boundsMetres.max as unknown as number[])[0] = 99;
    expect(runtime.evaluate(volume)).toMatchObject({ code: 'busy' });
    expect(listener).not.toHaveBeenCalled();
    while (queue.length) queue.shift()!();
    expect(listener.mock.calls[0][0].value).toBeCloseTo(1, 12);
    runtime.advance(1);
    expect(listener.mock.calls.at(-1)![0]).toMatchObject({ tick: 120, simSeconds: 1 });
    runtime.dispose();
    const count = listener.mock.calls.length;
    runtime.advance(1);
    expect(listener).toHaveBeenCalledTimes(count);
    expect(runtime.evaluate(volume)).toMatchObject({ code: 'disposed' });
  });
  it('gates objectives and rotation and stores signed finite rad/s without simulating a rotating tank', () => {
    const silent = createLiquidRuntimeFake({ schedule: (task) => task(), capabilities: [] }),
      listener = vi.fn();
    expect(silent.evaluate(volume)).toMatchObject({ code: 'unsupported' });
    silent.subscribeObjective(volume, listener);
    silent.advance(1);
    expect(listener).not.toHaveBeenCalled();
    expect(silent.setRotation(1)).toMatchObject({ code: 'unsupported' });
    const runtime = fake();
    for (const speed of [-2, 0, 2]) {
      expect(runtime.setRotation(speed).ok).toBe(true);
      expect(runtime.rotationRadiansPerSecond).toBe(speed);
    }
    expect(runtime.setRotation(Infinity)).toMatchObject({ code: 'invalid-input' });
    expect(runtime.rotationRadiansPerSecond).toBe(2);
  });
});

describe('API6 grid leases', () => {
  it('publishes four cell-centred 3D fields with explicit formats, strides and SI units', () => {
    const runtime = fake();
    for (const field of GRID_FIELDS) {
      const view = unwrap(runtime.acquireGrid(field));
      const vector = field === 'velocity' || field === 'vorticity';
      expect(view.dimensions).toEqual([2, 2, 2]);
      expect(view.components).toBe(vector ? 4 : 1);
      expect(view.format).toBe(vector ? 'rgba32float' : 'r32float');
      expect(view.unit).toBe({ velocity: 'm/s', vorticity: '1/s', pressure: 'Pa', density: 'kg/m³' }[field]);
      expect(cpu(view)).toEqual(new Float32Array(vector ? 32 : 8));
      view.release();
    }
    expect(runtime.acquireGrid('missing' as never)).toMatchObject({ code: 'invalid-input' });
  });
  it('copies authored x-fastest fields and revokes on publication, release and disposal', () => {
    const grid: GridFixture = {
      boundsMetres: cube,
      dimensions: [2, 1, 1],
      fields: { pressure: [10, 20], velocity: [1, 2, 3, 0, 4, 5, 6, 0] },
    };
    const runtime = createLiquidRuntimeFake({ schedule: (task) => task(), gridFixture: grid });
    (grid.fields.pressure as number[])[0] = 99;
    const pressure = unwrap(runtime.acquireGrid('pressure')),
      velocity = unwrap(runtime.acquireGrid('velocity'));
    expect(cpu(pressure)).toEqual(new Float32Array([10, 20]));
    expect(cpu(velocity)).toEqual(new Float32Array([1, 2, 3, 0, 4, 5, 6, 0]));
    cpu(pressure)[0] = 999;
    expect(cpu(pressure)[0]).toBe(10);
    pressure.release();
    pressure.release();
    expect(pressure.read()).toMatchObject({ code: 'stale' });
    runtime.advance(1 / 120);
    expect(velocity.read()).toMatchObject({ code: 'stale' });
    const latest = unwrap(runtime.acquireGrid('density'));
    expect(latest.tick).toBe(1);
    runtime.dispose();
    expect(latest.read()).toMatchObject({ code: 'disposed' });
    latest.release();
    expect(runtime.acquireGrid('pressure')).toMatchObject({ code: 'disposed' });
  });
  it('rejects invalid authored dimensions, lengths, padding, unknown fields and non-finite f32 data', () => {
    const grid: GridFixture = { boundsMetres: cube, dimensions: [1, 1, 1], fields: {} };
    for (const input of [
      { ...grid, dimensions: [0, 1, 1] },
      { ...grid, fields: { pressure: [NaN] } },
      { ...grid, fields: { pressure: [Number.MAX_VALUE] } },
      { ...grid, fields: { pressure: [] } },
      { ...grid, fields: { other: [0] } },
      { ...grid, fields: { velocity: [1, 2, 3, 1] } },
    ])
      expect(checkGridFixture(input as GridFixture)).toMatchObject({ code: 'invalid-input' });
    expect(checkGridFixture({ ...grid, dimensions: [1001, 1000, 1] })).toMatchObject({ code: 'budget' });
  });
});

describe('API6 real runtime, CPU-only double', () => {
  it('keeps objectives and rotation busy until GPU readiness, and grid views unavailable', () => {
    const getContext = vi.fn(),
      listener = vi.fn();
    const runtime = new LiquidRuntime({
      canvas: { getContext } as unknown as HTMLCanvasElement,
      scene: { fluidMaterials: [] } as unknown as SceneDoc4,
    });
    expect(runtime.apiVersion).toBe(10);
    expect(runtime.evaluate(volume)).toMatchObject({ code: 'busy' });
    const off = runtime.subscribeObjective(volume, listener);
    off();
    off();
    expect(runtime.acquireGrid('pressure')).toMatchObject({ code: 'unsupported' });
    expect(runtime.setRotation(1)).toMatchObject({ code: 'busy' });
    expect(listener).not.toHaveBeenCalled();
    expect(getContext).not.toHaveBeenCalled();
    expect(runtime.status().capabilities).toEqual([
      'bodies',
      'waves',
      'wave-maker',
      'gravity-vector',
      'gravity-fields',
      'shake',
      'rotation',
      'caustics',
      'underwater',
      'dye',
      'salinity',
      'diffuse',
      'audio-events',
      'viscosity',
      'oil',
      'overflow',
      'rewind',
      'surface-tension',
      'objectives',
    ]);
  });
});
