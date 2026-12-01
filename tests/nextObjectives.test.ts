import { expect, it, vi } from 'vitest';
import { measureObjectiveParticles } from '../src/next/liquid/objectives/reduction';
import {
  checkObjective,
  type ObjectiveReading,
  type ObjectiveSpec,
} from '../src/next/liquid/objectives/model';
import { LiquidRuntime } from '../src/next/liquid/runtime';
import { productBaseScene } from '../src/next/liquid/productTank';
import type { Result } from '../src/next/contracts/common';

const region = { min: [0, 0, 0], max: [1, 1, 1] } as const;
const volume: ObjectiveSpec = {
  kind: 'volume-in-region',
  parameters: { materialId: null, regionMetres: region },
};
const clock = { tick: 120, simSeconds: 1 };
it('counts live equal-volume samples, filters materials, and excludes inactive and reserve slots', () => {
  const data = new Float32Array(6 * 20),
    codes = new Uint32Array([1, 4, 1, 0, 2, 3]);
  [
    [0, 0, 0, 0],
    [1, 1, 1, 1],
    [2, 0, 0, 1],
    [0, 0, 0, 1],
    [0, 0, 0, -1],
    [0.5, 0.5, 0.5, 1],
  ].forEach((p, i) => data.set(p, i * 20));
  const read = (q: ObjectiveSpec, spill = false) =>
    measureObjectiveParticles(
      q,
      data,
      codes,
      [0, 0, 0],
      1,
      new Uint32Array([2, 3, 4, 5, 99, 0, 0, 0]),
      spill,
      [],
      clock,
    );
  expect(read(volume)).toMatchObject({ value: 375, ...clock });
  expect(read({ ...volume, parameters: { ...volume.parameters, materialId: 'huile-tournesol' } }).value).toBe(
    125,
  );
  const spill: ObjectiveSpec = {
    kind: 'max-spill',
    parameters: { materialId: null, tankBoundsMetres: region },
  };
  expect(read(spill).value).toBe(125);
  expect(read(spill, true).value).toBe(1875);
  expect(read({ ...spill, parameters: { ...spill.parameters, materialId: 'eau' } }, true).value).toBe(375);
  expect(read({ kind: 'max-height', parameters: volume.parameters }).value).toBe(1);
  expect(
    read({ kind: 'max-height', parameters: { materialId: 'eau-salee', regionMetres: region } }).value,
  ).toBeNull();
});
it('has exact integer populations across multiple reduction groups and handles empty data', () => {
  const data = new Float32Array(1025 * 20),
    codes = new Uint32Array(1025).fill(1);
  expect(
    measureObjectiveParticles(volume, data, codes, [0, 0, 0], 0.01, new Uint32Array(8), false, [], clock)
      .value,
  ).toBe(((1025 * 0.01 ** 3) / 8) * 1000);
  expect(
    measureObjectiveParticles(
      volume,
      new Float32Array(),
      codes,
      [0, 0, 0],
      1,
      new Uint32Array(8),
      false,
      [],
      clock,
    ).value,
  ).toBe(0);
});
it('uses body centres in closed bounds and returns false for absent bodies', () => {
  const q: ObjectiveSpec = { kind: 'body-in-region', parameters: { bodyId: 'body-0', regionMetres: region } };
  const read = (bodies: { id: string; positionMetres: readonly [number, number, number] }[]) =>
    measureObjectiveParticles(
      q,
      new Float32Array(),
      new Uint32Array(),
      [0, 0, 0],
      1,
      new Uint32Array(),
      false,
      bodies,
      clock,
    );
  expect(read([{ id: 'body-0', positionMetres: [1, 1, 1] }]).value).toBe(1);
  expect(read([]).value).toBe(0);
});
function setup() {
  const runtime = new LiquidRuntime({ canvas: {} as HTMLCanvasElement, scene: productBaseScene() });
  let resolve!: (r: Result<ObjectiveReading>) => void;
  const readObjective = vi.fn(
    () =>
      new Promise<Result<ObjectiveReading>>((done) => {
        resolve = done;
      }),
  );
  const internal = runtime as unknown as {
    current: { phase: string };
    sim: unknown;
    objectiveFrame: number;
    timeEpoch: number;
    objectiveResult: unknown;
    pollObjectives(): void;
  };
  internal.current = { ...runtime.status(), phase: 'ready' };
  internal.sim = { checkObjective, readObjective };
  const finish = async () => {
    resolve({ ok: true, value: { kind: 'volume-in-region', unit: 'litres', value: 1, ...clock } });
    await Promise.resolve();
    await Promise.resolve();
  };
  return { runtime, internal, readObjective, finish };
}
it('starts only requested work, enforces busy, drops readings older than one frame and retries', async () => {
  const { runtime, internal, readObjective, finish } = setup();
  internal.pollObjectives();
  expect(readObjective).not.toHaveBeenCalled();
  expect(runtime.evaluate(volume)).toMatchObject({ code: 'busy' });
  expect(runtime.evaluate(volume)).toMatchObject({ code: 'busy' });
  expect(readObjective).toHaveBeenCalledTimes(1);
  await finish();
  expect(runtime.evaluate(volume)).toMatchObject({ ok: true, value: { value: 1 } });
  internal.objectiveFrame++;
  expect(runtime.evaluate(volume).ok).toBe(true);
  internal.objectiveFrame++;
  expect(runtime.evaluate(volume)).toMatchObject({ code: 'busy' });
  internal.objectiveFrame += 2;
  await finish();
  expect(runtime.evaluate(volume)).toMatchObject({ code: 'busy' });
  expect(readObjective).toHaveBeenCalledTimes(3);
  await finish();
});
it('invalidates in-flight readings across time travel and stops unsubscribed polling', async () => {
  const { runtime, internal, readObjective, finish } = setup(),
    listener = vi.fn();
  const off = runtime.subscribeObjective(volume, listener);
  internal.timeEpoch++;
  internal.objectiveResult = null;
  await finish();
  expect(listener).not.toHaveBeenCalled();
  internal.pollObjectives();
  await finish();
  expect(listener).toHaveBeenCalledOnce();
  off();
  off();
  internal.objectiveFrame += 3;
  internal.pollObjectives();
  expect(readObjective).toHaveBeenCalledTimes(2);
});

it('can dispose while objective pipelines are compiling without binding destroyed buffers', async () => {
  const { GpuObjectives } = await import('../src/next/liquid/objectives/GpuObjectives');
  vi.stubGlobal('GPUBufferUsage', { UNIFORM: 1, COPY_DST: 2, STORAGE: 4, COPY_SRC: 8, MAP_READ: 16 });
  let finish!: (info: { messages: [] }) => void;
  const createComputePipelineAsync = vi.fn(),
    createBindGroup = vi.fn(),
    destroy = vi.fn();
  const buffer = { destroy, mapState: 'unmapped' } as unknown as GPUBuffer;
  const device = {
    createBuffer: () => buffer,
    createShaderModule: () => ({
      getCompilationInfo: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    }),
    createComputePipelineAsync,
    createBindGroup,
  } as unknown as GPUDevice;
  try {
    const objectives = new GpuObjectives(device, {
      particles: buffer,
      codes: buffer,
      bodies: buffer,
      overflow: buffer,
      capacity: 1,
      origin: [0, 0, 0],
      dx: 1,
      open: false,
    });
    const reading = objectives.read(volume, () => ({ count: 1, ...clock }));
    objectives.dispose();
    finish({ messages: [] });
    await expect(reading).rejects.toThrow('disposed');
    expect(createComputePipelineAsync).not.toHaveBeenCalled();
    expect(createBindGroup).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
