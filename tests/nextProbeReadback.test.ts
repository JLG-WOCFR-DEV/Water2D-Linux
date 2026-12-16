import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiquidRuntime, hydrostaticColumnValid } from '../src/next/liquid/runtime';
import { productBaseScene } from '../src/next/liquid/productTank';
import { sceneById } from '../src/next/content/scenes';
import { clampProbe, probeStart } from '../src/next/ui/probe';
import type { Aabb, Vec3 } from '../src/next/contracts/common';
import type { SceneDoc4 } from '../src/next/scene-v2/types';

function floatToHalf(value: number): number {
  if (value === 0) return 0;
  const sign = value < 0 ? 1 : 0;
  const abs = Math.abs(value);
  const exp = Math.floor(Math.log2(abs));
  if (exp < -14) return (sign << 15) | Math.round(abs / 2 ** -24);
  if (exp > 15) return (sign << 15) | (0x1f << 10);
  const frac = Math.round((abs / 2 ** exp - 1) * 1024);
  if (frac === 1024) return (sign << 15) | ((exp + 16) << 10);
  return (sign << 15) | ((exp + 15) << 10) | frac;
}

function packUniformProbeBuffer(pressurePa: number, liquidShare: number): ArrayBuffer {
  const buf = new ArrayBuffer(1024);
  const view = new Uint16Array(buf);
  const pBits = floatToHalf(pressurePa);
  const sBits = floatToHalf(liquidShare);
  for (let k = 0; k < 2; k++) {
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < 2; i++) {
        const at = (256 * (j + 2 * k) + 8 * i) / 2;
        view[at] = pBits;
        view[at + 1] = sBits;
      }
    }
  }
  return buf;
}

interface MockStagingBuffer {
  mapState: 'unmapped' | 'pending' | 'mapped';
  payload: ArrayBuffer;
  pendingResolve: (() => void) | null;
  pendingReject: ((err: unknown) => void) | null;
  mapAsync: ReturnType<typeof vi.fn>;
  getMappedRange: ReturnType<typeof vi.fn>;
  unmap: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
}

function createMockStaging(): MockStagingBuffer {
  const buffer: MockStagingBuffer = {
    mapState: 'unmapped',
    payload: packUniformProbeBuffer(0, 0),
    pendingResolve: null,
    pendingReject: null,
    mapAsync: vi.fn(() => {
      buffer.mapState = 'pending';
      return new Promise<void>((resolve, reject) => {
        buffer.pendingResolve = () => {
          buffer.mapState = 'mapped';
          buffer.pendingResolve = null;
          buffer.pendingReject = null;
          resolve();
        };
        buffer.pendingReject = (err: unknown) => {
          buffer.mapState = 'unmapped';
          buffer.pendingResolve = null;
          buffer.pendingReject = null;
          reject(err);
        };
      });
    }),
    getMappedRange: vi.fn((offset = 0, size = 1024) => buffer.payload.slice(offset, offset + size)),
    unmap: vi.fn(() => {
      buffer.mapState = 'unmapped';
    }),
    destroy: vi.fn(),
  };
  return buffer;
}

interface RuntimeInternals {
  device: { createBuffer: ReturnType<typeof vi.fn> };
  sim: {
    completedTicks: number;
    quantumSeconds: number;
    materialsActive: boolean;
    tankMotionActive: boolean;
    pressureView: () => {
      texture: unknown;
      dims: [number, number, number];
      originMetres: [number, number, number];
      dxMetres: number;
    };
    rewind: (seconds: number) => { ok: true; value: undefined };
    gravity: () => Vec3;
    gravityFields: () => readonly never[];
    pourState: () => { enabled: boolean; flowedLitres: number };
    bodyStates: () => Promise<readonly never[]>;
    rewindInfo: () => {
      gpuBytes: number;
      gpuMaxBytes: number;
      journalBytes: number;
      snapshotIntervalSeconds: number;
    };
    jet: () => null;
    jets: () => readonly never[];
    waveMaker: () => null;
    overflowOpen: boolean;
  };
  current: ReturnType<LiquidRuntime['status']>;
  surfaceSnapshot: {
    dims: [number, number];
    originMetres: [number, number, number];
    dxMetres: number;
    heights: Float32Array;
  } | null;
  surfaceSnapshotTick: number | null;
  probe: {
    point: Vec3;
    staging: MockStagingBuffer;
    busy: boolean;
    lastAt: number;
    smoothedPa: number | null;
  } | null;
  encodeProbe: (encoder: { copyTextureToBuffer: ReturnType<typeof vi.fn> }, sim: unknown) => unknown;
  readProbe: (read: unknown) => Promise<void>;
}

function makeHarness(scene: SceneDoc4 = productBaseScene()) {
  vi.stubGlobal('GPUBufferUsage', { COPY_DST: 8, MAP_READ: 1 });
  vi.stubGlobal('GPUMapMode', { READ: 1 });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());

  const createdBuffers: MockStagingBuffer[] = [];
  const runtime = new LiquidRuntime({
    canvas: { getContext: () => null } as unknown as HTMLCanvasElement,
    scene,
  });

  const internal = runtime as unknown as RuntimeInternals;
  internal.device = {
    createBuffer: vi.fn(() => {
      const b = createMockStaging();
      createdBuffers.push(b);
      return b;
    }),
  };
  const sim = {
    completedTicks: 120,
    quantumSeconds: 1 / 120,
    materialsActive: false,
    tankMotionActive: false,
    pressureView: () => ({
      texture: {},
      dims: [40, 24, 24] as [number, number, number],
      originMetres: [0, 0, 0] as [number, number, number],
      dxMetres: 0.015,
    }),
    rewind: (seconds: number) => {
      sim.completedTicks = Math.max(0, sim.completedTicks - Math.round(seconds / sim.quantumSeconds));
      return { ok: true as const, value: undefined };
    },
    gravity: (): Vec3 => [0, -9.81, 0],
    gravityFields: () => [] as const,
    pourState: () => ({ enabled: false, flowedLitres: 0 }),
    bodyStates: async () => [] as const,
    rewindInfo: () => ({
      gpuBytes: 0,
      gpuMaxBytes: 0,
      journalBytes: 0,
      snapshotIntervalSeconds: 0.5,
    }),
    jet: () => null,
    jets: () => [] as const,
    waveMaker: () => null,
    overflowOpen: false,
  };
  internal.sim = sim;
  internal.current = { ...runtime.status(), phase: 'ready' };

  const heights = new Float32Array(40 * 24).fill(0.18);
  internal.surfaceSnapshot = {
    dims: [40, 24],
    originMetres: [0, 0, 0],
    dxMetres: 0.015,
    heights,
  };
  internal.surfaceSnapshotTick = 120;

  const encoder = { copyTextureToBuffer: vi.fn() };

  function startRead(pressurePa: number, liquidShare: number) {
    const read = internal.encodeProbe(encoder, sim);
    expect(read).not.toBeNull();
    const staging = internal.probe!.staging;
    staging.payload = packUniformProbeBuffer(pressurePa, liquidShare);
    const done = internal.readProbe(read);
    return { staging, done };
  }

  return { runtime, internal, sim, encoder, createdBuffers, startRead };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('N1 pressure probe readback synchronization', () => {
  it('rejects stale point A reading after moving to point B without polluting smoothing', async () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { runtime, internal, startRead } = makeHarness();

    const pointA: Vec3 = [0.2, 0.095, 0.15];
    const pointB: Vec3 = [0.35, 0.05, 0.15];
    runtime.setPressureProbe(pointA);

    const readA = startRead(830, 1);
    expect(internal.probe!.busy).toBe(true);

    // Move probe to B before A resolves.
    runtime.setPressureProbe(pointB);
    expect(internal.probe!.busy).toBe(true);
    expect(internal.probe!.smoothedPa).toBeNull();

    // A resolves late: must be rejected before smoothing or publishing, and must release busy.
    readA.staging.pendingResolve!();
    await readA.done;

    expect(readA.staging.unmap).toHaveBeenCalledTimes(1);
    expect(readA.staging.destroy).not.toHaveBeenCalled();
    expect(internal.probe!.busy).toBe(false);
    expect(internal.probe!.smoothedPa).toBeNull();
    expect(runtime.status().probe ?? null).toBeNull();

    // Next read at B starts immediately (lastAt was reset on move) and publishes clean unsmoothed value.
    now += 16;
    const readB = startRead(1275, 1);
    readB.staging.pendingResolve!();
    await readB.done;

    const reading = runtime.status().probe!;
    expect(reading).not.toBeNull();
    expect(reading.pointMetres).toEqual(pointB);
    expect(reading.inLiquid).toBe(true);
    expect(reading.rawPa).toBeCloseTo(1275, 0);
    expect(reading.pressurePa).toBeCloseTo(1275, 0);
    expect(reading.pointRevision).toBe(2);
    expect(reading.epoch).toBe(0);
    expect(reading.sampleTick).toBe(120);
    expect(reading.sampleSeconds).toBeCloseTo(1, 6);
  });

  it('rejects tick 120 reading after rewind to tick 30 and accepts next tick 30 reading', async () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { runtime, internal, sim, startRead } = makeHarness();

    const point: Vec3 = [0.25, 0.095, 0.15];
    runtime.setPressureProbe(point);

    // First settle a valid reading at tick 120 so status.probe and smoothedPa are populated.
    const initial = startRead(900, 1);
    initial.staging.pendingResolve!();
    await initial.done;
    expect(runtime.status().probe?.sampleTick).toBe(120);

    // Start a second read at tick 120.
    now += 150;
    const stale = startRead(950, 1);
    expect(internal.probe!.busy).toBe(true);

    // Rewind 0.75 s (90 ticks -> tick 30) while the tick-120 read is in flight.
    const rewound = runtime.rewind(0.75);
    expect(rewound.ok).toBe(true);
    expect(sim.completedTicks).toBe(30);
    expect(runtime.status().probe).toBeNull();
    expect(internal.probe!.smoothedPa).toBeNull();
    expect(internal.surfaceSnapshot).toBeNull();
    expect(internal.surfaceSnapshotTick).toBeNull();

    // Tick 120 read arrives late: rejected, buffer unmapped and released.
    stale.staging.pendingResolve!();
    await stale.done;
    expect(stale.staging.unmap).toHaveBeenCalledTimes(2);
    expect(internal.probe!.busy).toBe(false);
    expect(internal.probe!.smoothedPa).toBeNull();
    expect(runtime.status().probe).toBeNull();

    // Next read at tick 30 succeeds immediately with incremented epoch.
    now += 16;
    const afterRewind = startRead(810, 1);
    afterRewind.staging.pendingResolve!();
    await afterRewind.done;

    const reading = runtime.status().probe!;
    expect(reading).not.toBeNull();
    expect(reading.sampleTick).toBe(30);
    expect(reading.sampleSeconds).toBeCloseTo(0.25, 6);
    expect(reading.epoch).toBe(1);
    expect(reading.rawPa).toBeCloseTo(810, 0);
    expect(reading.pressurePa).toBeCloseTo(810, 0);
  });

  it('destroys detached staging buffer after removal mid-mapping and isolates a newly placed probe', async () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { runtime, internal, createdBuffers, startRead } = makeHarness();

    runtime.setPressureProbe([0.2, 0.095, 0.15]);
    const oldRead = startRead(800, 1);
    const oldStaging = createdBuffers[0];

    // Remove while busy: staging must not be destroyed yet.
    runtime.setPressureProbe(null);
    expect(oldStaging.destroy).not.toHaveBeenCalled();
    expect(runtime.status().probe).toBeNull();

    // Place a brand-new probe BEFORE oldRead resolves.
    runtime.setPressureProbe([0.3, 0.095, 0.15]);
    const newStaging = createdBuffers[1];
    expect(newStaging).not.toBe(oldStaging);
    expect(internal.probe!.busy).toBe(false);

    // Now the old read resolves: must NOT publish, must destroy oldStaging, must leave new probe intact.
    oldStaging.pendingResolve!();
    await oldRead.done;

    expect(oldStaging.unmap).toHaveBeenCalledTimes(1);
    expect(oldStaging.destroy).toHaveBeenCalledTimes(1);
    expect(newStaging.destroy).not.toHaveBeenCalled();
    expect(internal.probe!.staging).toBe(newStaging);
    expect(internal.probe!.busy).toBe(false);
    expect(runtime.status().probe).toBeNull();

    // New probe reads cleanly.
    now += 16;
    const freshRead = startRead(640, 1);
    freshRead.staging.pendingResolve!();
    await freshRead.done;
    expect(runtime.status().probe?.rawPa).toBeCloseTo(640, 0);
    expect(runtime.status().probe?.pointRevision).toBe(3);
  });

  it('handles dry -> wet (0 Pa valid) -> dry -> wet transitions and pause smoothing cleanly', async () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { runtime, startRead } = makeHarness();

    runtime.setPressureProbe([0.25, 0.24, 0.15]);

    // Dry (liquid share <= 0.5): rawPa is null, pressurePa is 0.
    const dry1 = startRead(500, 0.25);
    dry1.staging.pendingResolve!();
    await dry1.done;
    expect(runtime.status().probe).toMatchObject({
      inLiquid: false,
      rawPa: null,
      pressurePa: 0,
      depthMetres: null,
      hydrostaticPa: null,
    });

    // Wet at 0 Pa (valid immersed reading, distinct from null).
    now += 150;
    const wetZero = startRead(0, 1);
    wetZero.staging.pendingResolve!();
    await wetZero.done;
    expect(runtime.status().probe).toMatchObject({
      inLiquid: true,
      rawPa: 0,
      pressurePa: 0,
    });

    // Next paused reading at same tick 120: smoothedPa = 0 + (1/3)*(900 - 0) = 300, rawPa = 900.
    now += 150;
    const wetSecond = startRead(900, 1);
    wetSecond.staging.pendingResolve!();
    await wetSecond.done;
    expect(runtime.status().probe?.rawPa).toBeCloseTo(900, 0);
    expect(runtime.status().probe?.pressurePa).toBeCloseTo(300, 0);

    // Go dry again, then re-enter water: smoothing must reset to the fresh wet value (no carry-over from 300).
    now += 150;
    const dry2 = startRead(900, 0.1);
    dry2.staging.pendingResolve!();
    await dry2.done;
    expect(runtime.status().probe?.rawPa).toBeNull();

    now += 150;
    const wetReturn = startRead(750, 1);
    wetReturn.staging.pendingResolve!();
    await wetReturn.done;
    expect(runtime.status().probe?.rawPa).toBeCloseTo(750, 0);
    expect(runtime.status().probe?.pressurePa).toBeCloseTo(750, 0);
  });

  it('marks hydrostaticPa indicative when surface tick differs and disables it when column is invalid', async () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { runtime, internal, sim, startRead } = makeHarness();

    runtime.setPressureProbe([0.25, 0.095, 0.15]);

    // Matching tick (120 === 120): exact hydrostaticPa, not indicative.
    const synced = startRead(830, 1);
    synced.staging.pendingResolve!();
    await synced.done;
    expect(runtime.status().probe?.depthMetres).toBeCloseTo(0.085, 5);
    expect(runtime.status().probe?.hydrostaticPa).toBeCloseTo(998.2 * 9.81 * 0.085, 1);
    expect(runtime.status().probe?.hydrostaticIndicative).toBeUndefined();

    // Advance sim tick while surfaceSnapshotTick stays at 120 -> indicative.
    sim.completedTicks = 122;
    now += 150;
    const lagged = startRead(830, 1);
    lagged.staging.pendingResolve!();
    await lagged.done;
    expect(runtime.status().probe?.hydrostaticPa).toBeCloseTo(998.2 * 9.81 * 0.085, 1);
    expect(runtime.status().probe?.hydrostaticIndicative).toBe(true);

    // Multi-liquid / tank motion disables hydrostaticPa.
    sim.tankMotionActive = true;
    now += 150;
    const moving = startRead(830, 1);
    moving.staging.pendingResolve!();
    await moving.done;
    expect(runtime.status().probe?.depthMetres).toBeNull();
    expect(runtime.status().probe?.hydrostaticPa).toBeNull();
    expect(runtime.status().probe?.hydrostaticIndicative).toBeUndefined();
    expect(internal.probe!.busy).toBe(false);
  });

  it('releases busy and notifies subscribers cleanly even after mapAsync rejection', async () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { runtime, internal, startRead } = makeHarness();
    const seen: Array<ReturnType<LiquidRuntime['status']>['probe']> = [];
    const unsubscribe = runtime.subscribe((status) => seen.push(status.probe ?? null));

    runtime.setPressureProbe([0.25, 0.095, 0.15]);
    const failing = startRead(830, 1);
    failing.staging.pendingReject!(new Error('transient map abort'));
    await failing.done;

    expect(internal.probe!.busy).toBe(false);
    expect(runtime.status().probe ?? null).toBeNull();

    now += 150;
    const ok = startRead(834, 1);
    ok.staging.pendingResolve!();
    await ok.done;

    expect(seen.at(-1)?.rawPa).toBeCloseTo(834, 0);
    unsubscribe();
  });
});

describe('hydrostaticColumnValid', () => {
  const base = {
    gravity: [0, -9.81, 0] as Vec3,
    fields: [] as const,
    materialsActive: false,
    fluidMaterialCount: 1,
    salinity: false,
    tankMotionActive: false,
  };

  it('accepts uniform vertical downward gravity in a single static homogeneous liquid', () => {
    expect(hydrostaticColumnValid(base)).toBe(true);
  });

  it('rejects tilted or zero gravity, active fluid gravity fields, multi-liquid, salinity, or tank motion', () => {
    expect(hydrostaticColumnValid({ ...base, gravity: [2, -9.81, 0] })).toBe(false);
    expect(hydrostaticColumnValid({ ...base, gravity: [0, 0, 0] })).toBe(false);
    expect(
      hydrostaticColumnValid({
        ...base,
        fields: [
          {
            id: 'f1',
            kind: 'attractor',
            enabled: true,
            affectFluid: true,
            affectBodies: true,
            affectOutsideTank: false,
            centerMetres: [0.2, 0.2, 0.2],
            rangeMetres: 0.3,
            softeningMetres: 0.05,
            maxAccelerationMPerSecond2: 12,
            profile: 'softened-quadratic-v1',
            contribution: 'external',
          },
        ],
      }),
    ).toBe(false);
    expect(hydrostaticColumnValid({ ...base, materialsActive: true })).toBe(false);
    expect(hydrostaticColumnValid({ ...base, fluidMaterialCount: 2 })).toBe(false);
    expect(hydrostaticColumnValid({ ...base, salinity: true })).toBe(false);
    expect(hydrostaticColumnValid({ ...base, tankMotionActive: true })).toBe(false);
  });
});

describe('probeStart & clampProbe', () => {
  const inside = (p: Vec3, box: Aabb) =>
    p[0] > box.min[0] &&
    p[0] < box.max[0] &&
    p[1] > box.min[1] &&
    p[1] < box.max[1] &&
    p[2] > box.min[2] &&
    p[2] < box.max[2];

  it('starts inside the tall left branch on Vases communicants (not inside the central partition)', () => {
    const scene = sceneById('vases-communicants')!;
    const p = probeStart(scene.tank.bounds, scene.initialFluidRegions);
    const leftBranch = scene.initialFluidRegions!.find((r) => r.id === 'branche-gauche')!;
    expect(inside(p, leftBranch.bounds)).toBe(true);
    expect(p[0]).toBeLessThan(-0.02);
  });

  it('starts inside the left reservoir on Jets de Torricelli (not in the empty right basin)', () => {
    const scene = sceneById('jets-torricelli')!;
    const p = probeStart(scene.tank.bounds, scene.initialFluidRegions);
    const reservoir = scene.initialFluidRegions![0];
    expect(inside(p, reservoir.bounds)).toBe(true);
    expect(p[0]).toBeLessThan(reservoir.bounds.max[0] - 0.01);
  });

  it('falls back to tank centre at 25% height when no fluid regions are passed', () => {
    const tank: Aabb = { min: [-0.2, 0, -0.1], max: [0.2, 0.4, 0.1] };
    expect(probeStart(tank)).toEqual([0, 0.1, 0]);
  });

  it('clamps to 1 cm inside live bounds and centres if a bound is narrower than 2 cm', () => {
    const shrunk: Aabb = { min: [-0.2, 0, -0.05], max: [0.05, 0.24, 0.05] };
    expect(clampProbe([0.18, 0.1, 0.09], shrunk)).toEqual([0.04, 0.1, 0.04]);
    const tiny: Aabb = { min: [0, 0, 0], max: [0.01, 0.1, 0.1] };
    expect(clampProbe([0.008, 0.05, 0.05], tiny)[0]).toBeCloseTo(0.005, 9);
  });
});
