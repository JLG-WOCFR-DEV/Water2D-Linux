import { expect, it } from 'vitest';
import {
  PublicationOwner,
  conservativeFieldStep,
  planTime,
  sameRevision,
  toolBatchIsCurrent,
  validateRayPath,
  validateSnapshot,
  validateTimePlan,
} from '../src/next/contracts';
import type {
  FieldSample,
  RayPath,
  Result,
  Revision,
  SceneDoc3,
  SimSnapshot,
  SnapshotAdmission,
  SurfaceViews,
  ToolResult,
} from '../src/next/contracts';

const revision: Revision = {
  ownerId: 'fixture',
  deviceGeneration: 1,
  epoch: 1,
  revision: 0,
  allocationGeneration: 1,
};
const take = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(`${result.code}: ${result.detail}`);
  return result.value;
};
const code = <T>(result: Result<T>) => (result.ok ? 'success' : result.code);

it('balances requested, encoded and returned time and obeys a physics-derived substep budget', () => {
  const plan = take(planTime(0.125, 0.03125, 3));
  expect(plan).toEqual({
    requestedSeconds: 0.125,
    encodedSeconds: 0.09375,
    returnedSeconds: 0.03125,
    substepSeconds: 0.03125,
    substeps: 3,
  });
  expect(validateTimePlan(plan).ok).toBe(true);
  expect(take(planTime(0, 0.03125, 3)).substeps).toBe(0);
});
it('reports the exact f32 timestep encoded on GPU rather than claiming the requested double was consumed', () => {
  const plan = take(planTime(1 / 60, 1 / 120, 2));
  expect(plan.substepSeconds).toBe(Math.fround(plan.substepSeconds));
  expect(plan.substepSeconds).toBeLessThanOrEqual(1 / 120);
  expect(plan.encodedSeconds).toBeLessThanOrEqual(plan.requestedSeconds);
  expect(plan.returnedSeconds).toBeGreaterThan(0);
  expect(plan.encodedSeconds + plan.returnedSeconds).toBe(plan.requestedSeconds);
  expect(validateTimePlan(plan).ok).toBe(true);
});
it('refuses nonfinite/negative requests, unrepresentable GPU steps and reports that silently discard time', () => {
  for (const seconds of [NaN, Infinity, -1]) expect(code(planTime(seconds, 0.01, 4))).toBe('invalid-input');
  expect(code(planTime(0.01, Number.MIN_VALUE, 4))).toBe('invalid-input');
  for (const limit of [0, 1.5, Infinity]) expect(code(planTime(0.01, 0.01, limit))).toBe('invalid-input');
  expect(code(planTime(0.01, 0, 4))).toBe('invalid-input');
  const plan = take(planTime(0.125, 0.03125, 2));
  expect(code(validateTimePlan({ ...plan, returnedSeconds: 0 }))).toBe('invalid-input');
  expect(code(validateTimePlan({ ...plan, substepSeconds: 0.02 }))).toBe('invalid-input');
});
it('returns short requests intact and keeps physical timesteps identical across display frame partitions', () => {
  const short = take(planTime(0.005, 0.0078125, 100));
  expect(short.substeps).toBe(0);
  expect(short.returnedSeconds).toBe(0.005);
  expect(validateTimePlan(short).ok).toBe(true);
  const run = (requests: readonly number[]) => {
    let carry = 0,
      encoded = 0;
    const timesteps = new Set<number>();
    for (const request of requests) {
      const plan = take(planTime(request + carry, 0.0078125, 100));
      carry = plan.returnedSeconds;
      encoded += plan.encodedSeconds;
      if (plan.substeps) timesteps.add(plan.substepSeconds);
    }
    return { carry, encoded, timesteps };
  };
  expect(run([0.005, 0.0575])).toEqual(run([0.0625]));
  expect(run([0.015625, 0.015625, 0.015625, 0.015625])).toEqual(run([0.0625]));
});
it('does not publish time/data on encode or submission; completion publishes exactly once', () => {
  const owner = new PublicationOwner(revision, { completedSeconds: 0 });
  const step = take(owner.begin('step'));
  expect(code(step.complete({ completedSeconds: 1 }))).toBe('invalid-input');
  take(step.markSubmitted());
  expect(owner.revision).toEqual(revision);
  expect(code(owner.acquire())).toBe('busy');
  const completed = take(step.complete({ completedSeconds: 1 }));
  expect(completed.revision).toBe(1);
  expect(completed.epoch).toBe(1);
  expect(completed.allocationGeneration).toBe(1);
  const lease = take(owner.acquire());
  expect(take(lease.read()).completedSeconds).toBe(1);
  lease.release();
  expect(code(step.complete({ completedSeconds: 2 }))).toBe('stale');
});
it('holds a source lease across an await, refuses growth while borrowed, and rejects stale generations', async () => {
  const owner = new PublicationOwner(revision, { capacity: 2 });
  const lease = take(owner.acquire());
  await Promise.resolve();
  expect(take(lease.read()).capacity).toBe(2);
  expect(code(owner.begin('capacity'))).toBe('busy');
  lease.release();
  lease.release();
  expect(owner.outstandingLeases).toBe(0);
  const grow = take(owner.begin('capacity'));
  take(grow.markSubmitted());
  const next = take(grow.complete({ capacity: 4 }));
  expect(next.epoch).toBe(revision.epoch);
  expect(next.allocationGeneration).toBe(2);
  expect(code(owner.acquire({ expected: revision }))).toBe('stale');
  expect(code(lease.read())).toBe('stale');
});
it('reset revokes existing reads immediately and keeps their cleanup possible after successful publication', async () => {
  const owner = new PublicationOwner(revision, 1),
    old = take(owner.acquire());
  const reset = take(owner.begin('reset'));
  await Promise.resolve();
  expect(code(old.read())).toBe('stale');
  expect(owner.outstandingLeases).toBe(1);
  take(reset.markSubmitted());
  const next = take(reset.complete(2));
  expect(next.epoch).toBe(2);
  expect(next.allocationGeneration).toBe(2);
  expect(code(old.read())).toBe('stale');
  old.release();
  expect(owner.outstandingLeases).toBe(0);
});
it('supersedes a submitted old transaction on reset and rejects its late completion', () => {
  const owner = new PublicationOwner(revision, 0),
    old = take(owner.begin('step'));
  take(old.markSubmitted());
  const reset = take(owner.begin('reset'));
  expect(code(old.complete(9))).toBe('stale');
  take(reset.markSubmitted());
  take(reset.complete(1));
  const lease = take(owner.acquire());
  expect(take(lease.read())).toBe(1);
  lease.release();
});
it('allows a pre-submission cancellation without publication, but cannot roll back submitted work', () => {
  const owner = new PublicationOwner(revision, 0),
    first = take(owner.begin('step'));
  take(first.cancel());
  expect(owner.revision).toEqual(revision);
  const submitted = take(owner.begin('step'));
  take(submitted.markSubmitted());
  expect(code(submitted.cancel())).toBe('unsupported');
  expect(code(submitted.failAfterSubmission('controlled failure'))).toBe('faulted');
  expect(code(owner.acquire())).toBe('faulted');
  expect(code(owner.begin('step'))).toBe('faulted');
  const reset = take(owner.begin('reset'));
  take(reset.markSubmitted());
  take(reset.complete(0));
  const lease = take(owner.acquire());
  expect(lease.read().ok).toBe(true);
  lease.release();
});
it('does not make an old submitted source healthy by cancelling the reset which superseded it', () => {
  const owner = new PublicationOwner(revision, 0),
    step = take(owner.begin('step'));
  take(step.markSubmitted());
  const reset = take(owner.begin('reset'));
  take(reset.cancel());
  expect(code(owner.acquire())).toBe('faulted');
  expect(code(step.complete(1))).toBe('faulted');
});
it('handles abort before and after submission differently and makes device loss/disposal terminal', () => {
  const owner = new PublicationOwner(revision, 0),
    controller = new AbortController();
  const first = take(owner.begin('step', { signal: controller.signal }));
  controller.abort();
  expect(code(first.markSubmitted())).toBe('aborted');
  expect(owner.revision).toEqual(revision);
  const late = new AbortController(),
    second = take(owner.begin('step', { signal: late.signal }));
  take(second.markSubmitted());
  late.abort();
  expect(code(second.complete(1))).toBe('aborted');
  expect(code(owner.acquire())).toBe('faulted');
  const reset = take(owner.begin('restore'));
  take(reset.markSubmitted());
  take(reset.complete(2));
  const lease = take(owner.acquire());
  owner.deviceLost();
  expect(code(lease.read())).toBe('device-lost');
  expect(code(owner.begin('reset'))).toBe('device-lost');
  lease.release();
  owner.dispose();
  owner.dispose();
  expect(code(owner.acquire())).toBe('disposed');
  expect(owner.outstandingLeases).toBe(0);
  const fresh = new PublicationOwner({ ...revision, deviceGeneration: 2 }, 0);
  expect(code(fresh.acquire({ expected: revision }))).toBe('stale');
});
it('refuses invalid revision counters and faults instead of wrapping an exhausted publication counter', () => {
  expect(() => new PublicationOwner({ ...revision, epoch: 1.5 }, 0)).toThrow();
  const owner = new PublicationOwner({ ...revision, revision: Number.MAX_SAFE_INTEGER }, 0),
    step = take(owner.begin('step'));
  take(step.markSubmitted());
  expect(code(step.complete(1))).toBe('faulted');
  expect(sameRevision(revision, { ...revision, allocationGeneration: 2 })).toBe(false);
});

const field: Pick<SurfaceViews, 'revision' | 'sourceRevision' | 'bounds' | 'dimension' | 'certificate'> = {
  revision,
  sourceRevision: { ...revision, ownerId: 'particles' },
  dimension: 3,
  bounds: { min: [-10, -10, -10], max: [10, 10, 10] },
  certificate: {
    reference: 'declared-reconstruction',
    quantity: 'signed-potential',
    sign: 'negative-inside',
    zero: 'boundary',
    quantizationError: 0.01,
    interpolationError: 0.02,
    evaluationError: 0.01,
    lipschitzUpper: 2,
    outside: 'unknown',
  },
};
const sample: FieldSample = {
  fieldRevision: revision,
  sourceRevision: field.sourceRevision,
  pointMetres: [0, 0, 0],
  value: -1,
  valid: true,
  supportBounds: field.bounds,
};
it('converts a potential margin to a conservative distance using the declared Lipschitz bound, not abs(phi)', () => {
  const bound = take(conservativeFieldStep(field, sample));
  expect(bound.medium).toBe('inside');
  expect(bound.distanceLowerBoundMetres).toBeCloseTo(0.24, 14);
  // Independent affine field phi(x)=2*x-1: its zero is at x=.5, so this step cannot cross it.
  expect(bound.distanceLowerBoundMetres).toBeLessThan(0.5);
  expect(take(conservativeFieldStep(field, { ...sample, value: 1 })).medium).toBe('outside');
});
it('refuses zero/boundary intervals, unknown support/Lipschitz and stale particle or field generations', () => {
  for (const value of [0, 0.03, -0.03])
    expect(code(conservativeFieldStep(field, { ...sample, value }))).toBe('unresolved');
  expect(code(conservativeFieldStep(field, { ...sample, valid: false }))).toBe('unresolved');
  expect(code(conservativeFieldStep(field, { ...sample, pointMetres: [11, 0, 0] }))).toBe('unresolved');
  expect(
    code(
      conservativeFieldStep(
        { ...field, certificate: { ...field.certificate, lipschitzUpper: null } },
        sample,
      ),
    ),
  ).toBe('unresolved');
  expect(
    code(
      conservativeFieldStep(field, { ...sample, sourceRevision: { ...sample.sourceRevision, revision: 2 } }),
    ),
  ).toBe('stale');
  expect(code(conservativeFieldStep(field, { ...sample, fieldRevision: { ...revision, epoch: 2 } }))).toBe(
    'stale',
  );
});
it('bounds travel by the field domain, handles the 2D plane, and refuses underflow/overflow and invalid samples', () => {
  expect(
    take(conservativeFieldStep(field, { ...sample, pointMetres: [9.9, 0, 0] })).distanceLowerBoundMetres,
  ).toBeCloseTo(0.05, 14);
  expect(code(conservativeFieldStep(field, { ...sample, pointMetres: [10, 0, 0] }))).toBe('unresolved');
  const plane = {
    ...field,
    dimension: 2 as const,
    bounds: { min: [-10, -10, 0] as const, max: [10, 10, 0] as const },
  };
  expect(conservativeFieldStep(plane, { ...sample, supportBounds: plane.bounds }).ok).toBe(true);
  expect(code(conservativeFieldStep(field, { ...sample, value: NaN }))).toBe('invalid-input');
  expect(
    code(
      conservativeFieldStep(
        { ...field, certificate: { ...field.certificate, quantizationError: -1 } },
        sample,
      ),
    ),
  ).toBe('invalid-input');
  expect(
    code(
      conservativeFieldStep(
        {
          ...field,
          certificate: {
            ...field.certificate,
            quantizationError: 0,
            interpolationError: 0,
            evaluationError: 0,
            lipschitzUpper: Number.MAX_VALUE,
          },
        },
        { ...sample, value: Number.MIN_VALUE },
      ),
    ),
  ).toBe('unresolved');
  expect(
    code(
      conservativeFieldStep(
        {
          ...field,
          certificate: {
            ...field.certificate,
            quantizationError: Number.MAX_VALUE,
            interpolationError: Number.MAX_VALUE,
          },
        },
        sample,
      ),
    ),
  ).toBe('unresolved');
});
it('never steps beyond a certified cell into an unknown part of the field', () => {
  const cell = { min: [-0.1, -0.1, -0.1] as const, max: [0.1, 0.1, 0.1] as const };
  expect(
    take(conservativeFieldStep(field, { ...sample, supportBounds: cell })).distanceLowerBoundMetres,
  ).toBe(0.05);
  expect(
    code(conservativeFieldStep(field, { ...sample, pointMetres: [0.1, 0, 0], supportBounds: cell })),
  ).toBe('unresolved');
  expect(
    code(conservativeFieldStep(field, { ...sample, supportBounds: { ...cell, min: [-11, -0.1, -0.1] } })),
  ).toBe('unresolved');
});
const air = { kind: 'air' as const },
  glass = { kind: 'glass' as const, materialId: 'glass' },
  water = { kind: 'fluid' as const, materialId: 'water' };
const path: RayPath = {
  initialMedium: air,
  endMetres: 5,
  endKind: 'range-end',
  interfaces: [
    { tMetres: 1, before: air, after: glass, outwardNormal: [0, 0, 1] },
    { tMetres: 2, before: glass, after: water, outwardNormal: [0, 0, 1] },
    { tMetres: 3, before: water, after: glass, outwardNormal: [0, 0, -1] },
    { tMetres: 4, before: glass, after: air, outwardNormal: [0, 0, -1] },
  ],
};
it('admits four glass/water interfaces, while rejecting a reduced budget or a truncated success', () => {
  expect(validateRayPath(path, 4, 1e-5).ok).toBe(true);
  expect(code(validateRayPath(path, 3, 1e-5))).toBe('unsupported');
  expect(
    code(validateRayPath({ ...path, interfaces: [...path.interfaces, path.interfaces[0]] }, 4, 1e-5)),
  ).toBe('overflow');
});
it('refuses ambiguous roots, invalid normals and discontinuous or opaque medium paths', () => {
  expect(
    code(
      validateRayPath({ ...path, interfaces: [{ ...path.interfaces[0], outwardNormal: [0, 0, 0] }] }, 4, 0),
    ),
  ).toBe('invalid-input');
  expect(
    code(
      validateRayPath(
        { ...path, interfaces: [{ ...path.interfaces[0], tMetres: 2 }, path.interfaces[1]] },
        4,
        0,
      ),
    ),
  ).toBe('unresolved');
  expect(code(validateRayPath({ ...path, interfaces: [path.interfaces[1]] }, 4, 0))).toBe('unresolved');
  expect(code(validateRayPath({ ...path, endKind: 'opaque' }, 4, 0))).toBe('unresolved');
  expect(
    validateRayPath(
      {
        initialMedium: air,
        endKind: 'opaque',
        endMetres: 1,
        interfaces: [{ ...path.interfaces[0], after: { kind: 'opaque', materialId: 'rock' } }],
      },
      4,
      0,
    ).ok,
  ).toBe(true);
});
it('keeps boundary-at-zero explicit and rejects close interfaces rather than changing their medium order', () => {
  expect(
    validateRayPath(
      { ...path, interfaces: path.interfaces.map((hit, index) => ({ ...hit, tMetres: index })) },
      4,
      0,
    ).ok,
  ).toBe(true);
  expect(code(validateRayPath(path, 4, 1))).toBe('unresolved');
});

function checkpoint(): SimSnapshot {
  const scene: SceneDoc3 = {
    schema: 'water2d.scene',
    version: 3,
    contractVersion: 1,
    units: 'si',
    id: 'test',
    title: 'Test',
    dimension: 2,
    seed: 1,
    extrusionDepthMetres: 1,
    tank: { bounds: { min: [0, 0, 0], max: [1, 1, 0] }, wallThicknessMetres: 0.01 },
    gravityMPerSecond2: [0, -9.81, 0],
    colliders: [],
    bodies: [],
    emitters: [],
    drains: [],
    lights: [],
    cameras: [
      {
        id: 'camera',
        position: [0.5, 0.5, 2],
        orientation: [0, 0, 0, 1],
        verticalFovRadians: 1,
        nearMetres: 0.01,
        farMetres: 10,
      },
    ],
    activeCameraId: 'camera',
    trajectories: [],
    pbrMaterials: [],
    dyeZones: [],
    fluidMaterials: [
      {
        id: 'water',
        model: 'liquid',
        densityKgPerM3: 1000,
        viscosityPaSeconds: 0.001,
        surfaceTensionNewtonsPerMetre: 0.072,
        ior: 1.33,
        absorptionPerMetre: [0, 0, 0],
        dyeDiffusivityM2PerSecond: 0,
      },
    ],
    parameters: {},
    thumbnail: null,
    waterState: null,
    provenance: { legacyMetresPerWorldUnit: null, sourceVersion: null },
  };
  const channels: Record<string, SimSnapshot['channels'][string]> = {};
  for (const [name, format, components] of [
    ['position', 'f32', 4],
    ['velocity', 'f32', 4],
    ['alive', 'u32', 1],
    ['id', 'u32', 1],
    ['material', 'u32', 1],
    ['mass', 'f32', 1],
    ['restVolume', 'f32', 1],
    ['dye', 'f32', 1],
    ['color', 'f32', 4],
    ['affine', 'f32', 12],
    ['deformation', 'f32', 12],
  ] as const)
    channels[name] = {
      format,
      components,
      strideBytes: components * 4,
      bytes: new ArrayBuffer(3 * components * 4),
    };
  new Uint32Array(channels.alive.bytes).set([1, 0, 1]);
  new Uint32Array(channels.id.bytes).set([10, 0, 20]);
  new Float32Array(channels.mass.bytes).set([1, 0, 1]);
  new Float32Array(channels.restVolume.bytes).set([0.001, 0, 0.001]);
  const deformation = new Float32Array(channels.deformation.bytes);
  for (const slot of [0, 2]) for (const component of [0, 5, 10]) deformation[slot * 12 + component] = 1;
  return {
    schema: 'water2d.sim-snapshot',
    version: 1,
    contractVersion: 1,
    backendKind: 'mpm',
    dimension: 2,
    units: 'si',
    revision,
    capacity: 3,
    liveCount: 2,
    completedSeconds: 1,
    tick: 32,
    scene,
    channels,
    backendState: { schema: 'test.mpm', version: 1, values: { rng: [1, 2] } },
    bodyStates: [],
    emitterStates: [],
  };
}
const admission: SnapshotAdmission = {
  kind: 'mpm',
  dimension: 2,
  maxChannelBytes: 1024,
  backendSchema: 'test.mpm',
  backendVersion: 1,
  requiredBackendKeys: ['rng'],
  additionalChannels: [],
};
it('admits a full CAP checkpoint with an alive tail beyond liveCount; empty snapshots are also valid', () => {
  const snapshot = checkpoint();
  expect(validateSnapshot(snapshot, admission).ok).toBe(true);
  const empty = {
    ...snapshot,
    capacity: 0,
    liveCount: 0,
    channels: Object.fromEntries(
      Object.entries(snapshot.channels).map(([name, channel]) => [
        name,
        { ...channel, bytes: new ArrayBuffer(0) },
      ]),
    ),
  };
  expect(validateSnapshot(empty, admission).ok).toBe(true);
});
it('refuses prefix-only copies, missing APIC state, byte-budget overflow and incompatible backend/unit/version', () => {
  const original = checkpoint();
  expect(
    code(
      validateSnapshot(
        {
          ...original,
          channels: {
            ...original.channels,
            position: { ...original.channels.position, bytes: new ArrayBuffer(2 * 16) },
          },
        },
        admission,
      ),
    ),
  ).toBe('invalid-input');
  const missing = checkpoint();
  delete (missing.channels as Record<string, unknown>).affine;
  expect(code(validateSnapshot(missing, admission))).toBe('invalid-input');
  expect(code(validateSnapshot(original, { ...admission, maxChannelBytes: 1 }))).toBe('budget');
  expect(code(validateSnapshot(original, { ...admission, kind: 'pbf' }))).toBe('invalid-input');
  for (const patch of [{ units: 'legacy' }, { version: 2 }, { contractVersion: 2 }, { dimension: 3 }])
    expect(code(validateSnapshot({ ...original, ...patch } as unknown as SimSnapshot, admission))).toBe(
      'invalid-input',
    );
  expect(
    code(validateSnapshot({ ...original, scene: { ...original.scene, extrusionDepthMetres: 0 } }, admission)),
  ).toBe('invalid-input');
  expect(
    code(
      validateSnapshot(
        { ...original, backendState: { schema: 'test.mpm', version: 2, values: { rng: [] } } },
        admission,
      ),
    ),
  ).toBe('unsupported');
  expect(
    code(
      validateSnapshot(
        { ...original, backendState: { schema: 'test.mpm', version: 1, values: {} } },
        admission,
      ),
    ),
  ).toBe('unsupported');
});
it('detects duplicate/zero IDs, wrong census, nonfinite live data and nonzero inactive/tail state', () => {
  const attacks: ((snapshot: SimSnapshot) => void)[] = [
    (snapshot) => {
      new Uint32Array(snapshot.channels.id.bytes)[2] = 10;
    },
    (snapshot) => {
      new Uint32Array(snapshot.channels.id.bytes)[2] = 0;
    },
    (snapshot) => {
      new Float32Array(snapshot.channels.velocity.bytes)[8] = NaN;
    },
    (snapshot) => {
      new Float32Array(snapshot.channels.mass.bytes)[1] = 1;
    },
    (snapshot) => {
      new Float32Array(snapshot.channels.position.bytes)[10] = 1;
    },
    (snapshot) => {
      new Float32Array(snapshot.channels.affine.bytes)[27] = 1;
    },
    (snapshot) => {
      new Uint32Array(snapshot.channels.material.bytes)[2] = 100;
    },
  ];
  for (const attack of attacks) {
    const snapshot = checkpoint();
    attack(snapshot);
    expect(code(validateSnapshot(snapshot, admission))).toBe('invalid-input');
  }
  expect(code(validateSnapshot({ ...checkpoint(), liveCount: 1 }, admission))).toBe('invalid-input');
});
it('requires dynamic body/emitter state and finite non-derivable state, not just position/velocity buffers', () => {
  const snapshot = checkpoint();
  expect(
    code(
      validateSnapshot(
        { ...snapshot, backendState: { ...snapshot.backendState, values: { rng: [NaN] } } },
        admission,
      ),
    ),
  ).toBe('unsupported');
  expect(
    code(
      validateSnapshot(
        {
          ...snapshot,
          bodyStates: [
            {
              id: 'missing',
              transform: { position: [0, 0, 0], orientation: [0, 0, 0, 1], scale: [1, 1, 1] },
              velocityMPerSecond: [0, 0, 0],
              angularVelocityRadPerSecond: [0, 0, 0],
            },
          ],
        },
        admission,
      ),
    ),
  ).toBe('invalid-input');
});
it('admits complete dynamic state and rejects lost emission carry/RNG or invalid body orientation', () => {
  const original = checkpoint(),
    transform = {
      position: [0, 0, 0] as const,
      orientation: [0, 0, 0, 1] as const,
      scale: [1, 1, 1] as const,
    };
  const bodyState = {
    id: 'body',
    transform,
    velocityMPerSecond: [0, 0, 0] as const,
    angularVelocityRadPerSecond: [0, 0, 0] as const,
  };
  const snapshot: SimSnapshot = {
    ...original,
    scene: {
      ...original.scene,
      bodies: [
        {
          ...bodyState,
          shape: { kind: 'sphere', radiusMetres: 0.1 },
          friction: 0.5,
          massKg: 1,
          pbrMaterialId: 'wood',
        },
      ],
      pbrMaterials: [
        {
          id: 'wood',
          baseColorLinear: [0.5, 0.2, 0.1, 1],
          roughness: 0.5,
          metalness: 0,
          ior: 1.5,
          transmission: 0,
        },
      ],
      emitters: [
        {
          id: 'tap',
          bounds: original.scene.tank.bounds,
          fluidMaterialId: 'water',
          massKgPerSecond: 1,
          velocityMPerSecond: [0, -1, 0],
          dyeConcentration: 0,
          colorLinear: [0, 0, 0, 1],
          enabled: true,
        },
      ],
    },
    bodyStates: [bodyState],
    emitterStates: [{ id: 'tap', unspentMassKg: 0.125, randomState: [0, 4294967295] }],
  };
  expect(validateSnapshot(snapshot, admission).ok).toBe(true);
  for (const patch of [
    { bodyStates: [] },
    { emitterStates: [] },
    { emitterStates: [{ ...snapshot.emitterStates[0], randomState: [] }] },
    { emitterStates: [{ ...snapshot.emitterStates[0], randomState: [4294967296] }] },
    { emitterStates: [{ ...snapshot.emitterStates[0], unspentMassKg: NaN }] },
    { bodyStates: [{ ...bodyState, transform: { ...transform, orientation: [0, 0, 0, 0] as const } }] },
  ])
    expect(code(validateSnapshot({ ...snapshot, ...patch }, admission))).toBe('invalid-input');
});
it('requires the current scene revision and a nonempty atomic command batch', () => {
  const result: ToolResult = {
    kind: 'commands',
    expectedSceneRevision: 3,
    expectedSimulationEpoch: null,
    commands: [
      {
        id: 'edit',
        targetId: 'body',
        domain: 'scene',
        operation: 'replace',
        path: ['transform'],
        before: null,
        after: null,
      },
    ],
  };
  expect(toolBatchIsCurrent(result, 3)).toBe(true);
  expect(toolBatchIsCurrent(result, 4)).toBe(false);
  expect(toolBatchIsCurrent({ ...result, commands: [] }, 3)).toBe(false);
  expect(toolBatchIsCurrent({ kind: 'noop' }, 3)).toBe(true);
  const gesture: ToolResult = {
    ...result,
    expectedSimulationEpoch: revision,
    commands: [{ ...result.commands[0], domain: 'simulation' }],
  };
  expect(toolBatchIsCurrent(gesture, 3, { ...revision, revision: 10 })).toBe(true);
  expect(toolBatchIsCurrent(gesture, 3, { ...revision, epoch: 2 })).toBe(false);
  expect(toolBatchIsCurrent({ ...gesture, expectedSimulationEpoch: null }, 3, revision)).toBe(false);
});
