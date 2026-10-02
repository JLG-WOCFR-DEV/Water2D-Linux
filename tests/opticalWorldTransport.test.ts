import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OpticalWorldTransport,
  resolveWorldOpticalInterface,
  type WorldOpticsSettings,
} from '../src/opticalWorldTransport';
import {
  OpticalWorldGeometry,
  worldBeerTransmission,
  worldSample,
  type WorldBoundary,
  type WorldRay,
  type WorldTrace,
  type WorldVec3,
} from '../src/opticalWorldGeometry';

const ior = 4 / 3;
const radians = (degrees: number) => (degrees * Math.PI) / 180;
const incident = (degrees: number): WorldVec3 => [Math.sin(radians(degrees)), 0, -Math.cos(radians(degrees))];
const dot = (a: WorldVec3, b: WorldVec3) => a.reduce((sum, value, axis) => sum + value * b[axis], 0);
const expectVector = (actual: WorldVec3, expected: WorldVec3) =>
  actual.forEach((value, axis) => expect(value).toBeCloseTo(expected[axis], 11));

// Analytic plane/layer expectations do not use the transport's Snell expression.
describe('R31-b optical transport: independent plane oracles', () => {
  it.each([0, 30, 45])('obeys the sine law from air at %s degrees', (degrees) => {
    const d = incident(degrees);
    const optical = resolveWorldOpticalInterface(d, [0, 0, 1], 'air', 'water', 1, ior);
    const thetaWater = Math.asin(Math.sin(radians(degrees)) / ior);
    expectVector(optical.direction, [Math.sin(thetaWater), 0, -Math.cos(thetaWater)]);
    expect(optical.tir).toBe(false);
    expect(Math.hypot(...optical.direction)).toBeCloseTo(1, 12);
    expect(dot(optical.normal, d)).toBeLessThan(0);
  });

  it('returns a parallel ray and the analytic displacement through a flat water layer', () => {
    const d = incident(45);
    const enter = resolveWorldOpticalInterface(d, [0, 0, 1], 'air', 'water', 1, ior);
    const leave = resolveWorldOpticalInterface(enter.direction, [0, 0, -1], 'water', 'air', 1, ior);
    const thickness = 24;
    const thetaWater = Math.asin(Math.sin(radians(45)) / ior);
    const length = thickness / Math.cos(thetaWater);
    expectVector(leave.direction, d);
    expect(length * enter.direction[0]).toBeCloseTo(thickness * Math.tan(thetaWater), 11);
    expect(enter.eta ** 2 * leave.eta ** 2).toBeCloseTo(1, 12);
    const beer = worldBeerTransmission([0.01, 0.0048, 0.0022], length);
    expect(beer[0]).toBeCloseTo(Math.exp((-0.01 * thickness) / Math.cos(thetaWater)), 12);
    // The discarded, unrefracted primary path has a different liquid length.
    expect(Math.abs(length - thickness / Math.cos(radians(45)))).toBeGreaterThan(5);
  });

  it('retains the incident medium when orienting the geometric normal toward the ray', () => {
    const a = resolveWorldOpticalInterface(incident(30), [0, 0, 1], 'water', 'air', 1, ior);
    const b = resolveWorldOpticalInterface(incident(30), [0, 0, -1], 'water', 'air', 1, ior);
    expect(a.eta).toBe(ior);
    expectVector(a.direction, b.direction);
    expect(a.fresnel).toBeCloseTo(b.fresnel, 12);
  });

  it.each([50, 80])('follows total internal reflection in water at %s degrees', (degrees) => {
    const d = incident(degrees);
    const optical = resolveWorldOpticalInterface(d, [0, 0, -1], 'water', 'air', 1, ior);
    expect(optical.tir).toBe(true);
    expect(optical.k).toBeLessThan(0);
    expect(optical.fresnel).toBe(1);
    expect(optical.exactFresnel).toBe(1);
    expectVector(optical.direction, [d[0], 0, -d[2]]);
  });

  it('refracts a water ray below the critical angle without falsely reporting TIR', () => {
    const optical = resolveWorldOpticalInterface(incident(40), [0, 0, -1], 'water', 'air', 1, ior);
    const thetaAir = Math.asin(ior * Math.sin(radians(40)));
    expectVector(optical.direction, [Math.sin(thetaAir), 0, -Math.cos(thetaAir)]);
    expect(optical.tir).toBe(false);
  });

  it.each([0, 45, 90])('removes the optical discontinuity for equal indices at %s degrees', (degrees) => {
    const d = incident(degrees);
    const optical = resolveWorldOpticalInterface(d, [0, 0, 1], 'air', 'water', 1, 1);
    expectVector(optical.direction, d);
    expect(optical.fresnel).toBe(0);
    expect(optical.exactFresnel).toBe(0);
    expect(optical.tir).toBe(false);
  });

  it('reports the exact unpolarized Fresnel reference independently from Schlick', () => {
    const thetaI = radians(45);
    const thetaT = Math.asin(Math.sin(thetaI) / ior);
    // Fresnel amplitudes expressed as angle sums/differences, separately from
    // the implementation's index/cosine formula.
    const rs = Math.sin(thetaI - thetaT) / Math.sin(thetaI + thetaT);
    const rp = Math.tan(thetaI - thetaT) / Math.tan(thetaI + thetaT);
    const optical = resolveWorldOpticalInterface(incident(45), [0, 0, 1], 'air', 'water', 1, ior);
    expect(optical.exactFresnel).toBeCloseTo((rs * rs + rp * rp) / 2, 12);
    expect(Math.abs(optical.exactFresnel - optical.fresnel)).toBeGreaterThan(0.004);
  });

  it('has the normal-incidence reference reflectance and radiance index factor', () => {
    const enter = resolveWorldOpticalInterface([0, 0, -1], [0, 0, 1], 'air', 'water', 1, ior);
    expect(enter.fresnel).toBeCloseTo(1 / 49, 12);
    expect(enter.exactFresnel).toBeCloseTo(1 / 49, 12);
    expect((1 - enter.fresnel) * enter.eta ** 2).toBeCloseTo(27 / 49, 12);
  });

  it('composes Beer over water segments without absorbing their intervening air gap', () => {
    const sigma: WorldVec3 = [0.01, 0.0048, 0.0022];
    const a = worldBeerTransmission(sigma, 13);
    const b = worldBeerTransmission(sigma, 21);
    const combined = worldBeerTransmission(sigma, 34);
    expectVector(a.map((value, axis) => value * b[axis]) as unknown as WorldVec3, combined);
    expect(worldBeerTransmission(sigma, 81)[0]).toBeLessThan(combined[0]);
    expectVector(worldBeerTransmission([0, 0, 0], 34), [1, 1, 1]);
  });

  it('rejects undefined geometric directions and optical media before producing a path', () => {
    const invalid: WorldVec3[] = [
      [0, 0, 0],
      [Number.NaN, 0, 1],
      [0, Number.POSITIVE_INFINITY, 1],
    ];
    for (const vector of invalid) {
      expect(() => resolveWorldOpticalInterface(vector, [0, 0, 1], 'air', 'water')).toThrow();
      expect(() => resolveWorldOpticalInterface([0, 0, -1], vector, 'air', 'water')).toThrow();
    }
    expect(() => resolveWorldOpticalInterface([0, 0, -1], [0, 0, 1], 'solid', 'water')).toThrow();
  });
});

// This exercises the real continuation orchestration and nodal tube proof;
// only GPU readback is replaced. The genuine cell-face witness is recorded
// separately in continuation-diagnostic-result.json.
describe('R31-b source occurrences in a certified monotone tube', () => {
  afterEach(() => vi.restoreAllMocks());

  async function continuationFixture(
    change?: (duplicate: WorldBoundary, delta: number) => void,
    sourceOffset = 0,
  ) {
    const grid = {
      min: [-128, -128, -128] as WorldVec3,
      max: [128, 128, 128] as WorldVec3,
      nodes: 33 as const,
    };
    const field = new Float32Array(33 ** 3);
    for (let z = 0; z < 33; z++)
      for (let y = 0; y < 33; y++)
        for (let x = 0; x < 33; x++) {
          const px = -128 + 8 * x;
          field[x + 33 * (y + 33 * z)] = Math.min(16 - px, px + 16);
        }
    const source: WorldBoundary = {
      t: 1,
      point: [-16 + sourceOffset, -12, 0],
      outwardNormal: [-1, 0, 0],
      kind: 'airWater',
      mediumBefore: 'water',
      mediumAfter: 'air',
    };
    let call = 0;
    const geometry = {
      grid,
      toleranceT: 8e-5,
      injectField: vi.fn(async () => {}),
      destroy: vi.fn(),
      point: (p: WorldVec3) => worldSample(field, grid, p),
      trace: vi.fn(async (rays: readonly WorldRay[]): Promise<WorldTrace[]> => {
        call++;
        return rays.map((ray) => {
          let boundaries: WorldBoundary[] = [],
            waterIntervals: [number, number][] = [];
          const originMedium = worldSample(field, grid, ray.origin).medium;
          if (call === 1) {
            boundaries = [source];
            waterIntervals = [[0, 1]];
          } else if (ray.tMax < 1) {
            const t = (ray.origin[0] + 16) / -ray.direction[0];
            const crossing = { ...source, t, point: [-16, ray.origin[1], 0] as WorldVec3 };
            const duplicate: WorldBoundary = {
              ...crossing,
              t: t + t * 2 ** -23,
              kind: 'tangent',
              mediumBefore: 'air',
              mediumAfter: 'air',
            };
            change?.(duplicate, ray.tMax / 2);
            boundaries = [crossing, duplicate];
            waterIntervals = [[0, t]];
          }
          return {
            status: 'complete',
            originMedium,
            firstBoundary: boundaries[0] ?? null,
            boundaries,
            waterIntervals,
            waterLength: waterIntervals.reduce((sum, [a, b]) => sum + b - a, 0),
            diagnostics: { cells: 2, residual: 0, roots: boundaries.length, end: ray.tMax },
          };
        });
      }),
    };
    vi.spyOn(OpticalWorldGeometry, 'create').mockResolvedValue(geometry as unknown as OpticalWorldGeometry);
    const transport = await OpticalWorldTransport.createFromField(
      {} as GPUDevice,
      grid,
      field,
      'source-cell-face',
    );
    const [path] = await transport.trace([{ origin: [-15, -12, 0], direction: [-1, 0, 0], tMax: 1024 }], {
      nAir: 1,
      nWater: ior,
      sigmaA: [0.01, 0.0048, 0.0022],
      receiver: { min: [-120, -120, -120], max: [120, 120, 120], radiance: [1, 1, 1] },
    });
    transport.destroy();
    return path;
  }

  it('consumes one source crossing with its outgoing rounded tangent and retains Beer once', async () => {
    const path = await continuationFixture();
    expect(path.status).toBe('complete');
    expect(path.events).toHaveLength(1);
    expect(path.continuations).toHaveLength(1);
    expect(path.continuations[0].sourceOccurrences).toBe(2);
    expect(path.continuations[0].derivativeMinimum).toBeGreaterThan(0);
    expect(path.waterLength).toBeCloseTo(1, 10);
    expect(path.radiance![0]).toBeCloseTo(Math.exp(-0.01) * (48 / 49) * ior ** 2, 10);
  });

  it('refuses a GPU hit off the nodal interface before applying Beer or Snell', async () => {
    // The readback advertises residual zero, as the faulty extrapolated DDA
    // cell did. Its point has actual field residual 0.5 on the owned grid.
    const path = await continuationFixture(undefined, 0.5);
    expect(path.status).toBe('unresolvedGeometry');
    expect(path.reason).toBe('air-water hit incompatible with frozen nodal field');
    expect(path.events).toHaveLength(0);
    expect(path.continuations).toHaveLength(0);
    expect(path.waterLength).toBe(0);
    expect(path.distance).toBe(0);
    expect(path.energyTransmission).toBe(1);
    expectVector(path.throughput, [1, 1, 1]);
    expect(path.radiance).toBeNull();
  });

  it.each(['crossing', 'incident tangent', 'wrong normal', 'separate root', 'outside source bracket'])(
    'refuses an extra %s instead of consuming it as the source',
    async (kind) => {
      const path = await continuationFixture((duplicate, delta) => {
        if (kind === 'crossing') {
          duplicate.kind = 'airWater';
          duplicate.mediumAfter = 'water';
        } else if (kind === 'incident tangent') {
          duplicate.mediumBefore = 'water';
          duplicate.mediumAfter = 'water';
        } else if (kind === 'wrong normal') duplicate.outwardNormal = [0, 1, 0];
        else if (kind === 'separate root') duplicate.t += 9e-5;
        else duplicate.t = delta * 1.9;
      });
      expect(path.status).toBe('unresolvedContinuation');
      expect(path.radiance).toBeNull();
      expect(path.events).toHaveLength(1);
      expect(path.continuations).toHaveLength(0);
      expect(path.waterLength).toBe(1);
    },
  );
});

// These tests isolate orchestration/lifecycle from intersection accuracy. Real
// field intersections and secondary paths have separate GPU/oracle witnesses.
describe('R31-b bounded transport orchestration', () => {
  afterEach(() => vi.restoreAllMocks());
  const settings = (): WorldOpticsSettings => ({
    nAir: 1,
    nWater: ior,
    sigmaA: [0.01, 0.0048, 0.0022],
    receiver: { min: [-10, -10, -10], max: [10, 10, 10], radiance: [1, 0.5, 0.25] },
  });
  const ray = (tMax = 100): WorldRay => ({ origin: [0, 0, 0], direction: [1, 0, 0], tMax });

  async function fixture() {
    const geometry = {
      injectField: vi.fn(async () => {}),
      destroy: vi.fn(),
      resourceBytes: 584552,
      trace: vi.fn(async (rays: readonly WorldRay[]): Promise<WorldTrace[]> =>
        rays.map((r) => ({
          status: 'complete' as const,
          originMedium: 'air' as const,
          firstBoundary: null,
          boundaries: [],
          waterIntervals: [],
          waterLength: 0,
          diagnostics: { cells: 0, residual: 0, roots: 0, end: r.tMax },
        })),
      ),
    };
    vi.spyOn(OpticalWorldGeometry, 'create').mockResolvedValue(geometry as unknown as OpticalWorldGeometry);
    const transport = await OpticalWorldTransport.createFromField(
      {} as GPUDevice,
      { min: [-10, -10, -10], max: [10, 10, 10], nodes: 33 },
      new Float32Array(33 ** 3).fill(-0.5),
      'cpu-lifecycle-fixture',
    );
    return { geometry, transport };
  }

  it('does not expose a receiver beyond the caller ray distance', async () => {
    const { geometry, transport } = await fixture();
    const [path] = await transport.trace([ray(0.5)], settings());
    expect(path.status).toBe('pathLimit');
    expect(path.radiance).toBeNull();
    expect(path.distance).toBe(0.5);
    expect(geometry.trace.mock.calls[0][0][0].tMax).toBe(0.5);
    transport.destroy();
  });

  it('normalizes an accepted approximate unit direction so t measures world distance', async () => {
    const { geometry, transport } = await fixture();
    const [path] = await transport.trace([{ ...ray(), direction: [0.99999, 0, 0] }], settings());
    expect(path.status).toBe('complete');
    expect(path.distance).toBe(10);
    expectVector(geometry.trace.mock.calls[0][0][0].direction, [1, 0, 0]);
    transport.destroy();
  });

  it('keeps a receiver beyond the distance limit unresolved even when f32 rounds toward it', async () => {
    const { transport } = await fixture();
    const limit = 10 - 3e-7;
    expect(Math.fround(limit)).toBe(10);
    const [path] = await transport.trace([ray(limit)], settings());
    expect(path.status).toBe('pathLimit');
    expect(path.radiance).toBeNull();
    transport.destroy();
  });

  it('queries the whole terminal segment when the receiver distance rounds down in f32', async () => {
    const { geometry, transport } = await fixture();
    const input = settings();
    const receiverX = 10 - 6e-7;
    expect(Math.fround(receiverX)).toBeLessThan(receiverX);
    input.receiver.max = [receiverX, 10, 10];
    const [path] = await transport.trace([ray()], input);
    expect(path.status).toBe('complete');
    expect(geometry.trace.mock.calls[0][0][0].tMax).toBeGreaterThanOrEqual(receiverX);
    expectVector(path.terminalPoint!, [receiverX, 0, 0]);
    expect(path.distance).toBe(receiverX);
    transport.destroy();
  });

  it('does not certify an opaque hit beyond the exact distance limit after f32 rounding', async () => {
    const { geometry, transport } = await fixture();
    geometry.trace.mockImplementation(async () => {
      const hit = {
        t: 10,
        point: [10, 0, 0] as WorldVec3,
        outwardNormal: null,
        kind: 'solid' as const,
        mediumBefore: 'air' as const,
        mediumAfter: 'solid' as const,
      };
      return [
        {
          status: 'complete',
          originMedium: 'air',
          firstBoundary: hit,
          boundaries: [hit],
          waterIntervals: [],
          waterLength: 0,
          diagnostics: { cells: 0, residual: 0, roots: 0, end: 10 },
        },
      ];
    });
    const [path] = await transport.trace([ray(10 - 3e-7)], settings());
    expect(path.status).toBe('pathLimit');
    expect(path.radiance).toBeNull();
    transport.destroy();
  });

  it('rejects invalid ray distances before submitting them to the geometry owner', async () => {
    const { geometry, transport } = await fixture();
    const paths = await transport.trace(
      [ray(Number.NaN), ray(-1), ray(Number.POSITIVE_INFINITY)],
      settings(),
    );
    expect(paths.map((path) => path.status)).toEqual(['invalidInput', 'invalidInput', 'invalidInput']);
    expect(geometry.trace).not.toHaveBeenCalled();
    transport.destroy();
  });

  it('copies receiver and absorption inputs before its first asynchronous query', async () => {
    const { transport } = await fixture();
    const input = settings();
    const promise = transport.trace([ray()], input);
    input.receiver.radiance = [99, 99, 99];
    input.receiver.max = [1, 1, 1];
    input.sigmaA = [99, 99, 99];
    const [path] = await promise;
    expect(path.status).toBe('complete');
    expectVector(path.radiance!, [1, 0.5, 0.25]);
    expectVector(path.terminalPoint!, [10, 0, 0]);
    transport.destroy();
  });

  it('enforces terminal destruction and refuses fractional or unbounded event counts', async () => {
    const { geometry, transport } = await fixture();
    for (const maxEvents of [1.5, 9, Number.NaN])
      await expect(transport.trace([ray()], { ...settings(), maxEvents })).rejects.toThrow();
    expect(geometry.trace).not.toHaveBeenCalled();
    transport.destroy();
    await expect(transport.trace([ray()], settings())).rejects.toThrow();
    expect(geometry.destroy).toHaveBeenCalled();
  });

  it('refuses overlap and prevents publication after destruction during readback', async () => {
    const { geometry, transport } = await fixture();
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    geometry.trace.mockImplementation(async (rays) => {
      await barrier;
      return rays.map((r) => ({
        status: 'complete' as const,
        originMedium: 'air' as const,
        firstBoundary: null,
        boundaries: [],
        waterIntervals: [],
        waterLength: 0,
        diagnostics: { cells: 0, residual: 0, roots: 0, end: r.tMax },
      }));
    });
    const pending = transport.trace([ray()], settings());
    await expect(transport.trace([ray()], settings())).rejects.toThrow(/already|tracing/i);
    transport.destroy();
    release();
    await expect(pending).rejects.toThrow(/destroy|closed|abort/i);
  });

  it('refuses grids whose CPU and GPU world coordinates disagree before allocating', async () => {
    const create = vi.spyOn(OpticalWorldGeometry, 'create');
    await expect(
      OpticalWorldTransport.createFromField(
        {} as GPUDevice,
        { min: [-0.1, -10, -10], max: [10, 10, 10], nodes: 33 },
        new Float32Array(33 ** 3).fill(-0.5),
        'nonrepresentable-grid',
      ),
    ).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });
});
