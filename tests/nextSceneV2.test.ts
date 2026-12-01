import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Result } from '../src/next/contracts/common';
import { validateSnapshot, PARTICLE_CHANNELS } from '../src/next/contracts/snapshot';
import type { SimBackend, SimSnapshot, SnapshotChannel } from '../src/next/contracts/simulation';
import type { SceneDoc3, Transform } from '../src/next/contracts/scene';
import { createParamRegistry } from '../src/next/params/registry';
import {
  migrateSceneDoc3,
  parseSceneDoc3,
  parseSceneDoc4,
  parseSceneForBackendV1,
  projectSceneDoc4ToV3,
  referenceGravityFieldAcceleration,
  SCENE_DOCUMENT_GPU_SUPPORT,
  SCENE_DOCUMENT_LIMITS,
  serializeSceneDoc4,
  validateSceneDoc4,
  readSceneForBackendV2,
  validateSnapshotV2,
  type SimBackendV2,
  type SimSnapshotV2,
  type GravityField,
  type SceneDoc4,
  type SceneWorld,
} from '../src/next/scene-v2';

const registry = createParamRegistry([
  {
    id: 'test.force',
    kind: 'number',
    default: 1,
    min: 0,
    max: 10,
    step: 1,
    unit: 'm/s²',
    label: { fr: 'Force', en: 'Force' },
    help: { fr: 'Test', en: 'Test' },
    tier: 'lab',
    group: 'test',
    owner: 'test',
  },
]);
const pose: Transform = { position: [0, -0.25, 0], orientation: [0, 0, 0, 1], scale: [1, 1, 1] };
const tankBounds: SceneDoc3['tank']['bounds'] = { min: [0, 0, 0], max: [2, 2, 0] };
const world: SceneWorld = {
  bounds: { min: [-4, -2, 0], max: [4, 5, 0] },
  boundary: 'closed',
  tankTopBoundary: 'open',
  exteriorColliderIds: ['floor'],
};
function v3(): SceneDoc3 {
  return {
    schema: 'water2d.scene',
    version: 3,
    contractVersion: 1,
    units: 'si',
    id: 'fixture',
    title: 'Scène SI',
    dimension: 2,
    seed: 13,
    extrusionDepthMetres: 0.1,
    tank: { bounds: tankBounds, wallThicknessMetres: 0.01 },
    gravityMPerSecond2: [0, -9.81, 0],
    colliders: [
      {
        id: 'floor',
        shape: { kind: 'box', halfExtentMetres: [4, 0.1, 0.1] },
        transform: pose,
        friction: 0.3,
      },
    ],
    bodies: [
      {
        id: 'ball',
        shape: { kind: 'sphere', radiusMetres: 0.1 },
        transform: pose,
        friction: 0.2,
        massKg: 0.5,
        pbrMaterialId: 'plastic',
        velocityMPerSecond: [0, 0, 0],
        angularVelocityRadPerSecond: [0, 0, 0],
      },
    ],
    emitters: [
      {
        id: 'tap',
        bounds: tankBounds,
        fluidMaterialId: 'water',
        massKgPerSecond: 1,
        velocityMPerSecond: [0, -1, 0],
        dyeConcentration: 0.2,
        colorLinear: [0.2, 0.3, 0.4, 1],
        enabled: true,
      },
    ],
    drains: [{ id: 'drain', bounds: tankBounds, enabled: false }],
    lights: [
      { id: 'sun', kind: 'directional', transform: pose, colorLinear: [1, 1, 1], illuminanceLux: 1000 },
    ],
    cameras: [
      {
        id: 'camera',
        position: [1, 1, 3],
        orientation: [0, 0, 0, 1],
        verticalFovRadians: 1,
        nearMetres: 0.01,
        farMetres: 100,
      },
    ],
    activeCameraId: 'camera',
    trajectories: [
      {
        targetId: 'ball',
        keys: [
          { seconds: 0, transform: pose },
          { seconds: 1, transform: pose },
        ],
      },
    ],
    pbrMaterials: [
      {
        id: 'plastic',
        baseColorLinear: [0.2, 0.3, 0.4, 1],
        roughness: 0.5,
        metalness: 0,
        ior: 1.5,
        transmission: 0,
      },
    ],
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
    dyeZones: [{ id: 'dye', bounds: tankBounds, concentration: 0.4, colorLinear: [0.1, 0.2, 0.3, 1] }],
    parameters: { 'test.force': 2 },
    thumbnail: null,
    waterState: {
      format: 'quantized-f16-v1',
      byteLength: 128,
      sha256: 'a'.repeat(64),
      reference: 'local:test-water',
      backendKind: 'pbf',
      approximate: true,
    },
    provenance: { legacyMetresPerWorldUnit: 0.01, sourceVersion: 2 },
  };
}
function accepted<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.detail);
  return result.value;
}
function field(patch: Partial<GravityField> = {}): GravityField {
  return {
    id: 'gravity',
    kind: 'attractor',
    centerMetres: [1, 1, 0],
    rangeMetres: 3,
    softeningMetres: 0.2,
    maxAccelerationMPerSecond2: 10,
    profile: 'softened-quadratic-v1',
    contribution: 'external',
    affectOutsideTank: true,
    affectFluid: true,
    affectBodies: true,
    enabled: true,
    ...patch,
  };
}
function v4(): SceneDoc4 {
  return { ...accepted(migrateSceneDoc3(v3(), registry, world)), gravityFields: [field()] };
}

describe('initial piston scene document (P11)', () => {
  it('round-trips an opt-in piston and never inserts one into old documents', () => {
    const old = v4(),
      before = JSON.stringify(old);
    expect(
      accepted(parseSceneDoc4(accepted(serializeSceneDoc4(old, registry)), registry)),
    ).not.toHaveProperty('waveMaker');
    expect(JSON.stringify(old)).toBe(before);
    for (const waveMaker of [
      { amplitudeMetres: 0, frequencyHz: 0.2 },
      { amplitudeMetres: 0.03, frequencyHz: 3 },
    ]) {
      const scene = { ...old, waveMaker };
      const decoded = accepted(parseSceneDoc4(accepted(serializeSceneDoc4(scene, registry)), registry));
      expect(decoded).toEqual(scene);
      expect(Object.isFrozen(decoded.waveMaker)).toBe(true);
      expect(projectSceneDoc4ToV3(scene, registry).ok).toBe(false);
    }
    // Projection must also refuse when the piston is the only v4 addition.
    const compatible = accepted(migrateSceneDoc3(v3(), registry));
    expect(
      projectSceneDoc4ToV3({ ...compatible, waveMaker: { amplitudeMetres: 0, frequencyHz: 1 } }, registry).ok,
    ).toBe(false);
  });
  it.each([
    null,
    {},
    { amplitudeMetres: 0.001 },
    { amplitudeMetres: -0.001, frequencyHz: 1 },
    { amplitudeMetres: 0.030001, frequencyHz: 1 },
    { amplitudeMetres: 0.001, frequencyHz: 0.199 },
    { amplitudeMetres: 0.001, frequencyHz: 3.001 },
    { amplitudeMetres: NaN, frequencyHz: 1 },
    { amplitudeMetres: 0.001, frequencyHz: Infinity },
    { amplitudeMetres: '0.001', frequencyHz: 1 },
    { amplitudeMetres: 0.001, frequencyHz: 1, durationSeconds: 0.5 },
  ])('refuses malformed or out-of-API piston data: %j', (waveMaker) => {
    expect(validateSceneDoc4({ ...v4(), waveMaker }, registry).ok).toBe(false);
  });
  it('already preserves four directed emitters and nonzero body velocities without a new format', () => {
    const old = v4(),
      source = {
        ...old,
        bodies: [{ ...old.bodies[0], velocityMPerSecond: [1, 2, 0] as const }],
        emitters: [
          [1, 0, 0],
          [-1, 0, 0],
          [0, 1, 0],
          [0, -1, 0],
        ].map((velocity, i) => ({
          ...old.emitters[0],
          id: `nozzle-${i}`,
          velocityMPerSecond: velocity as [number, number, number],
        })),
      };
    expect(accepted(parseSceneDoc4(accepted(serializeSceneDoc4(source, registry)), registry))).toEqual(
      source,
    );
    expect(
      validateSceneDoc4(
        { ...source, bodies: [{ ...source.bodies[0], velocityMPerSecond: [1, 2, Infinity] }] },
        registry,
      ).ok,
    ).toBe(false);
  });
});

describe('scene v2 preparatory document and migration', () => {
  it('preserves all v3 values and exterior floor geometry without mutating source/world', () => {
    const source = v3(),
      original = structuredClone(source),
      worldBefore = structuredClone(world);
    const migrated = accepted(migrateSceneDoc3(source, registry, world));
    const {
      version: _version,
      contractVersion: _contract,
      world: _world,
      gravityFields: _fields,
      ...kept
    } = migrated;
    const { version: _oldVersion, contractVersion: _oldContract, ...expected } = original;
    expect(kept).toEqual(expected);
    expect(source).toEqual(original);
    expect(world).toEqual(worldBefore);
    expect(migrated.world).toEqual(world);
    expect(migrated.world.exteriorColliderIds).toEqual(['floor']);
    expect(migrated.colliders[0]).toEqual(original.colliders[0]);
    expect(migrated.gravityFields).toEqual([]);
    expect(migrated.world).not.toBe(world);
    expect(migrated.colliders[0]).not.toBe(source.colliders[0]);
    expect(Object.isFrozen(migrated)).toBe(true);
    expect(Object.isFrozen(migrated.colliders[0].transform.position)).toBe(true);
    expect(Object.isFrozen(source)).toBe(false);
    expect(Object.isFrozen(world)).toBe(false);
  });
  it('defaults migration to the original bounded domain/free surface without inventing a lid or exterior geometry', () => {
    expect(accepted(migrateSceneDoc3(v3(), registry)).world).toEqual({
      bounds: tankBounds,
      boundary: 'closed',
      tankTopBoundary: 'open',
      exteriorColliderIds: [],
    });
  });
  it('round-trips the lossless v4 subset through the frozen v1 scene contract', () => {
    const source = v3();
    const next = accepted(migrateSceneDoc3(source, registry));
    const projected = accepted(projectSceneDoc4ToV3(next, registry));
    expect(projected).toEqual(source);
    expect(projected).not.toBe(source);
    expect(Object.isFrozen(projected.bodies[0].transform.position)).toBe(true);
    expect(accepted(parseSceneDoc3(JSON.stringify(source), registry))).toEqual(source);
    expect(accepted(parseSceneForBackendV1(JSON.stringify(source), registry))).toEqual(source);
    expect(accepted(parseSceneForBackendV1(JSON.stringify(next), registry))).toEqual(source);
    expect(next.version).toBe(4);
  });
  it('round-trips a v4-only XY orthographic camera without projecting it into v1', () => {
    const base = accepted(migrateSceneDoc3(v3(), registry));
    const scene: SceneDoc4 = {
      ...base,
      cameras: [
        { id: 'camera', projection: 'orthographic-xy', centerMetres: [1, 1, 0], verticalSpanMetres: 2 },
      ],
    };
    const serialized = accepted(serializeSceneDoc4(scene, registry));
    expect(accepted(parseSceneDoc4(serialized, registry))).toEqual(scene);
    expect(projectSceneDoc4ToV3(scene, registry)).toEqual(
      expect.objectContaining({ ok: false, code: 'unsupported' }),
    );
    const wrongDimension = { ...scene, dimension: 3, extrusionDepthMetres: null };
    expect(validateSceneDoc4(wrongDimension, registry).ok).toBe(false);
    const wrongPlane = { ...scene, cameras: [{ ...scene.cameras[0], centerMetres: [1, 1, 1] }] };
    expect(validateSceneDoc4(wrongPlane, registry).ok).toBe(false);
  });
  it('refuses v4 semantics that a v1 backend would silently lose', () => {
    const simple = accepted(migrateSceneDoc3(v3(), registry));
    const variants: SceneDoc4[] = [
      { ...simple, gravityFields: [field({ enabled: false })] },
      { ...simple, world: { ...simple.world, bounds: world.bounds } },
      { ...simple, world: { ...simple.world, tankTopBoundary: 'closed' } },
      { ...simple, world: { ...simple.world, exteriorColliderIds: ['floor'] } },
    ];
    for (const scene of variants) {
      const projected = projectSceneDoc4ToV3(scene, registry);
      expect(projected.ok).toBe(false);
      if (!projected.ok) expect(projected.code).toBe('unsupported');
      const parsed = parseSceneForBackendV1(JSON.stringify(scene), registry);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) expect(parsed.code).toBe('unsupported');
    }
    const legacy = { schema: 'water2d.scene', version: 1, units: 'world' };
    expect(parseSceneForBackendV1(JSON.stringify(legacy), registry)).toEqual(
      expect.objectContaining({ ok: false, code: 'unsupported' }),
    );
  });
  it('preserves signed-zero values during detached migration and rejects cyclic input', () => {
    const source = { ...v3(), gravityMPerSecond2: [-0, -9.81, 0] as const };
    const migrated = accepted(migrateSceneDoc3(source, registry));
    expect(Object.is(migrated.gravityMPerSecond2[0], -0)).toBe(true);
    expect(Object.is(source.gravityMPerSecond2[0], -0)).toBe(true);
    const cyclic: any = structuredClone(v4());
    cyclic.parameters.circular = cyclic;
    expect(validateSceneDoc4(cyclic, registry).ok).toBe(false);
  });
  it('round-trips SI geometry/materials/trajectories/attachment and independent attractor/repulsor scopes', () => {
    const source: SceneDoc4 = {
      ...v4(),
      gravityFields: [
        field(),
        field({
          id: 'repel',
          kind: 'repulsor',
          centerMetres: [-1, 1, 0],
          affectOutsideTank: false,
          affectBodies: false,
        }),
      ],
    };
    const serialized = accepted(serializeSceneDoc4(source, registry));
    const parsed = accepted(parseSceneDoc4(serialized, registry));
    expect(parsed).toEqual(source);
    expect(accepted(serializeSceneDoc4(parsed, registry))).toBe(serialized);
    expect(new TextEncoder().encode(serialized).byteLength).toBeLessThan(50 * 1024);
    expect(SCENE_DOCUMENT_GPU_SUPPORT).toBe('not-connected');
  });
  it('migrates a camera trajectory without imposing body-plane constraints on the view', () => {
    const source = v3();
    const withCamera = {
      ...source,
      trajectories: [
        {
          targetId: 'camera',
          keys: [
            { seconds: 0, transform: { position: [1, 1, 3], orientation: [0, 0, 0, 1], scale: [1, 1, 1] } },
          ],
        },
      ],
    } as SceneDoc3;
    expect(accepted(migrateSceneDoc3(withCamera, registry)).trajectories).toEqual(withCamera.trajectories);
  });
  it('admits 3D world and fields without applying a 2D extrusion', () => {
    const scene = v4(),
      bounds = { min: [-4, -2, -2], max: [4, 5, 2] } as const;
    const threeD = {
      ...scene,
      dimension: 3,
      extrusionDepthMetres: null,
      tank: { ...scene.tank, bounds },
      world: { ...scene.world, bounds },
      emitters: scene.emitters.map((item) => ({ ...item, bounds })),
      drains: scene.drains.map((item) => ({ ...item, bounds })),
      dyeZones: scene.dyeZones.map((item) => ({ ...item, bounds })),
      gravityFields: [field({ centerMetres: [0, 0, 1] })],
    };
    expect(validateSceneDoc4(threeD, registry).ok).toBe(true);
  });
  it.each([
    [
      'unknown root member',
      (scene: any) => {
        scene.extra = true;
      },
    ],
    [
      'future version',
      (scene: any) => {
        scene.version = 5;
      },
    ],
    [
      'wrong contract',
      (scene: any) => {
        scene.contractVersion = 1;
      },
    ],
    [
      'wrong units',
      (scene: any) => {
        scene.units = 'legacy';
      },
    ],
    [
      'world excluding tank',
      (scene: any) => {
        scene.world.bounds.max[0] = 1;
      },
    ],
    [
      'missing tank lid policy',
      (scene: any) => {
        delete scene.world.tankTopBoundary;
      },
    ],
    [
      'unknown exterior collider',
      (scene: any) => {
        scene.world.exteriorColliderIds = ['absent'];
      },
    ],
    [
      'body classified as collider',
      (scene: any) => {
        scene.world.exteriorColliderIds = ['ball'];
      },
    ],
    [
      'duplicate exterior collider',
      (scene: any) => {
        scene.world.exteriorColliderIds = ['floor', 'floor'];
      },
    ],
    [
      'wrong 2D plane',
      (scene: any) => {
        scene.world.bounds.max[2] = 1;
      },
    ],
    [
      '2D body outside plane',
      (scene: any) => {
        scene.bodies[0].transform.position[2] = 1;
      },
    ],
    [
      '2D body velocity outside plane',
      (scene: any) => {
        scene.bodies[0].velocityMPerSecond[2] = 1;
      },
    ],
    [
      '2D emitter velocity outside plane',
      (scene: any) => {
        scene.emitters[0].velocityMPerSecond[2] = 1;
      },
    ],
    [
      '2D body trajectory outside plane',
      (scene: any) => {
        scene.trajectories[0].keys[1].transform.position[2] = 1;
      },
    ],
    [
      'nonfinite geometry',
      (scene: any) => {
        scene.bodies[0].shape.radiusMetres = Infinity;
      },
    ],
    [
      'negative mass',
      (scene: any) => {
        scene.bodies[0].massKg = -1;
      },
    ],
    [
      'invalid quaternion',
      (scene: any) => {
        scene.bodies[0].transform.orientation = [0, 0, 0, 2];
      },
    ],
    [
      'unknown shape member',
      (scene: any) => {
        scene.colliders[0].shape.fudge = 2;
      },
    ],
    [
      'unknown PBR material',
      (scene: any) => {
        scene.bodies[0].pbrMaterialId = 'absent';
      },
    ],
    [
      'unknown fluid material',
      (scene: any) => {
        scene.emitters[0].fluidMaterialId = 'absent';
      },
    ],
    [
      'unknown active camera',
      (scene: any) => {
        scene.activeCameraId = 'absent';
      },
    ],
    [
      'invalid camera frustum',
      (scene: any) => {
        scene.cameras[0].farMetres = 0.001;
      },
    ],
    [
      'negative density',
      (scene: any) => {
        scene.fluidMaterials[0].densityKgPerM3 = -1;
      },
    ],
    [
      'duplicate IDs across categories',
      (scene: any) => {
        scene.gravityFields[0].id = 'floor';
      },
    ],
    [
      'unresolved trajectory',
      (scene: any) => {
        scene.trajectories[0].targetId = 'absent';
      },
    ],
    [
      'trajectory time reversal',
      (scene: any) => {
        scene.trajectories[0].keys[1].seconds = 0;
      },
    ],
    [
      'duplicate trajectory target',
      (scene: any) => {
        scene.trajectories.push(scene.trajectories[0]);
      },
    ],
    [
      'unknown parameter',
      (scene: any) => {
        scene.parameters['test.missing'] = 1;
      },
    ],
    [
      'parameter needing normalization',
      (scene: any) => {
        scene.parameters['test.force'] = 2.2;
      },
    ],
    [
      'out of range parameter',
      (scene: any) => {
        scene.parameters['test.force'] = 100;
      },
    ],
    [
      'malformed water hash',
      (scene: any) => {
        scene.waterState.sha256 = 'bad';
      },
    ],
    [
      'water allocation budget',
      (scene: any) => {
        scene.waterState.byteLength = SCENE_DOCUMENT_LIMITS.maxWaterStateBytes + 1;
      },
    ],
    [
      'unknown field profile',
      (scene: any) => {
        scene.gravityFields[0].profile = 'inverse-square';
      },
    ],
    [
      'field singularity',
      (scene: any) => {
        scene.gravityFields[0].softeningMetres = 0;
      },
    ],
    [
      'softening exceeding range',
      (scene: any) => {
        scene.gravityFields[0].softeningMetres = 4;
      },
    ],
    [
      'nonfinite field',
      (scene: any) => {
        scene.gravityFields[0].maxAccelerationMPerSecond2 = NaN;
      },
    ],
    [
      'field bound exceeded',
      (scene: any) => {
        scene.gravityFields[0].maxAccelerationMPerSecond2 = 10001;
      },
    ],
    [
      'field range exceeded',
      (scene: any) => {
        scene.gravityFields[0].rangeMetres = 1e6 + 1;
      },
    ],
    [
      'field outside world',
      (scene: any) => {
        scene.gravityFields[0].centerMetres = [50, 0, 0];
      },
    ],
    [
      'field wrong plane',
      (scene: any) => {
        scene.gravityFields[0].centerMetres[2] = 1;
      },
    ],
    [
      'implicit exterior field scope',
      (scene: any) => {
        delete scene.gravityFields[0].affectOutsideTank;
      },
    ],
    [
      'no field targets',
      (scene: any) => {
        scene.gravityFields[0].affectFluid = false;
        scene.gravityFields[0].affectBodies = false;
      },
    ],
    [
      'sparse arrays',
      (scene: any) => {
        delete scene.gravityFields[0].centerMetres[1];
      },
    ],
    [
      'extra array properties',
      (scene: any) => {
        scene.gravityFields.extra = 1;
      },
    ],
    [
      'accessor data',
      (scene: any) => {
        Object.defineProperty(scene.gravityFields[0], 'enabled', {
          get() {
            throw new Error('must not invoke');
          },
          enumerable: true,
        });
      },
    ],
  ])('refuses %s atomically', (_label, mutate) => {
    const source = structuredClone(v4());
    mutate(source);
    const result = validateSceneDoc4(source, registry);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('invalid-input');
    expect(Object.isFrozen(source)).toBe(false);
  });
  it('refuses oversized packets and malformed/legacy versions without implicit migration', () => {
    expect(parseSceneDoc4(' '.repeat(SCENE_DOCUMENT_LIMITS.maxBytes + 1), registry).ok).toBe(false);
    expect(parseSceneDoc4('{broken', registry).ok).toBe(false);
    expect(parseSceneDoc4(JSON.stringify(v3()), registry).ok).toBe(false);
    const source = { ...v3(), units: 'legacy' } as unknown as SceneDoc3;
    expect(migrateSceneDoc3(source, registry).ok).toBe(false);
    expect(source.units).toBe('legacy');
  });
});

describe('prescribed external radial field reference (CPU, no GPU integration)', () => {
  it('has opposite attraction/repulsion signs and an acceleration bound independent of mass', () => {
    const scene = v4();
    const attraction = referenceGravityFieldAcceleration(field(), scene, [2, 1, 0], 'fluid');
    expect(attraction[0]).toBeCloseTo(-10 * (1 - 1 / 3) ** 2, 12);
    const repulsion = referenceGravityFieldAcceleration(
      field({ kind: 'repulsor' }),
      scene,
      [2, 1, 0],
      'body',
    );
    expect(repulsion[0]).toBeCloseTo(-attraction[0], 12);
    expect(repulsion[1]).toBe(0);
    expect(repulsion[2]).toBe(0);
    for (let index = 0; index <= 300; index++) {
      const acceleration = referenceGravityFieldAcceleration(
        field(),
        scene,
        [1 + index / 100, 1, 0],
        'fluid',
      );
      expect(Math.hypot(...acceleration)).toBeLessThanOrEqual(10);
    }
  });
  it('vanishes at center/range and is finite and continuous around core/range', () => {
    const scene = v4();
    expect(referenceGravityFieldAcceleration(field(), scene, [1, 1, 0], 'fluid')).toEqual([0, 0, 0]);
    expect(referenceGravityFieldAcceleration(field(), scene, [4, 1, 0], 'fluid')).toEqual([0, 0, 0]);
    const tiny = referenceGravityFieldAcceleration(field(), scene, [1 + 1e-12, 1, 0], 'fluid');
    expect(Math.hypot(...tiny)).toBeLessThan(1e-9);
    expect(tiny.every(Number.isFinite)).toBe(true);
    for (const radius of [0.2, 3]) {
      const before = referenceGravityFieldAcceleration(field(), scene, [1 + radius - 1e-8, 1, 0], 'fluid');
      const after = referenceGravityFieldAcceleration(field(), scene, [1 + radius + 1e-8, 1, 0], 'fluid');
      expect(Math.abs(before[0] - after[0])).toBeLessThan(1e-5);
    }
  });
  it('honors explicit world/tank/target/enabled scopes and requires finite positions', () => {
    const scene = v4(),
      outsideTank = [-1, 1, 0] as const;
    expect(referenceGravityFieldAcceleration(field(), scene, outsideTank, 'fluid')[0]).toBeGreaterThan(0);
    expect(
      referenceGravityFieldAcceleration(field({ affectOutsideTank: false }), scene, outsideTank, 'fluid'),
    ).toEqual([0, 0, 0]);
    expect(
      referenceGravityFieldAcceleration(field({ affectBodies: false }), scene, [2, 1, 0], 'body'),
    ).toEqual([0, 0, 0]);
    expect(referenceGravityFieldAcceleration(field({ enabled: false }), scene, [2, 1, 0], 'fluid')).toEqual([
      0, 0, 0,
    ]);
    expect(
      referenceGravityFieldAcceleration(field({ centerMetres: [3.9, 1, 0] }), scene, [4.1, 1, 0], 'fluid'),
    ).toEqual([0, 0, 0]);
    expect(() => referenceGravityFieldAcceleration(field(), scene, [NaN, 1, 0], 'fluid')).toThrow();
    expect(() => referenceGravityFieldAcceleration(field(), scene, [1, 1, 1], 'fluid')).toThrow();
  });
  it('fades tank-only acceleration continuously at the tank boundary', () => {
    const scene = v4(),
      local = field({ affectOutsideTank: false });
    const atWall = referenceGravityFieldAcceleration(local, scene, [1, 2, 0], 'fluid');
    const justInside = referenceGravityFieldAcceleration(local, scene, [1, 2 - 1e-8, 0], 'fluid');
    const justOutside = referenceGravityFieldAcceleration(local, scene, [1, 2 + 1e-8, 0], 'fluid');
    expect(atWall).toEqual([0, 0, 0]);
    expect(justOutside).toEqual([0, 0, 0]);
    expect(Math.hypot(...justInside)).toBeLessThan(1e-5);
  });
});

describe('backend v2 scene and checkpoint contract (preparatory, no GPU backend)', () => {
  it('admits v3 without changing semantics and retains exterior world and fields in v4', () => {
    const migrated = accepted(readSceneForBackendV2(JSON.stringify(v3()), registry));
    expect(migrated.version).toBe(4);
    expect(migrated.world.bounds).toEqual(v3().tank.bounds);
    expect(migrated.gravityFields).toEqual([]);
    const exterior = v4();
    const admitted = accepted(readSceneForBackendV2(JSON.stringify(exterior), registry));
    expect(admitted).toEqual(exterior);
    expect(admitted.world.exteriorColliderIds).toEqual(['floor']);
    expect(admitted.gravityFields[0].contribution).toBe('external');
    expect(readSceneForBackendV2(JSON.stringify({ ...exterior, version: 5 }), registry)).toEqual(
      expect.objectContaining({ ok: false, code: 'unsupported' }),
    );
    expect(readSceneForBackendV2('{broken', registry).ok).toBe(false);
  });
  it('accepts a full v2 checkpoint with v4-only data, rejects wrong versions and invalid particles', () => {
    const scene = v4();
    const channels: Record<string, SnapshotChannel> = {};
    for (const [name, [format, components]] of Object.entries(PARTICLE_CHANNELS)) {
      channels[name] = { format, components, strideBytes: components * 4, bytes: new ArrayBuffer(0) };
    }
    for (const name of ['affine', 'deformation']) {
      channels[name] = { format: 'f32', components: 12, strideBytes: 48, bytes: new ArrayBuffer(0) };
    }
    const snapshot: SimSnapshotV2 = {
      schema: 'water2d.sim-snapshot',
      version: 2,
      contractVersion: 2,
      backendKind: 'mpm',
      dimension: 2,
      units: 'si',
      revision: { ownerId: 'test', deviceGeneration: 1, epoch: 0, revision: 0, allocationGeneration: 0 },
      capacity: 0,
      liveCount: 0,
      completedSeconds: 0,
      tick: 0,
      scene,
      channels,
      backendState: { schema: 'test.mpm', version: 1, values: { rng: 1 } },
      bodyStates: scene.bodies.map((body) => ({
        id: body.id,
        transform: body.transform,
        velocityMPerSecond: body.velocityMPerSecond,
        angularVelocityRadPerSecond: body.angularVelocityRadPerSecond,
      })),
      emitterStates: scene.emitters.map((emitter) => ({
        id: emitter.id,
        unspentMassKg: 0,
        randomState: [1],
      })),
    };
    const admission = {
      kind: 'mpm' as const,
      dimension: 2 as const,
      maxChannelBytes: 1024,
      backendSchema: 'test.mpm',
      backendVersion: 1,
      requiredBackendKeys: ['rng'],
      additionalChannels: [],
    };
    expect(validateSnapshotV2(snapshot, admission, registry)).toEqual({ ok: true, value: undefined });
    const orthographicScene: SceneDoc4 = {
      ...scene,
      cameras: [
        { id: 'camera', projection: 'orthographic-xy', centerMetres: [1, 1, 0], verticalSpanMetres: 2 },
      ],
    };
    expect(validateSnapshotV2({ ...snapshot, scene: orthographicScene }, admission, registry)).toEqual({
      ok: true,
      value: undefined,
    });
    const initiallyWetScene: SceneDoc4 = {
      ...scene,
      initialFluidRegions: [
        {
          id: 'initial-water',
          bounds: { min: [0, 0, 0], max: [1, 1, 0] },
          fluidMaterialId: 'water',
          velocityMPerSecond: [0, 0, 0],
          dyeConcentration: 0,
          colorLinear: [1, 1, 1, 1],
        },
      ],
    };
    expect(validateSnapshotV2({ ...snapshot, scene: initiallyWetScene }, admission, registry)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(validateSnapshot(snapshot as unknown as SimSnapshot, admission)).toEqual(
      expect.objectContaining({ ok: false, code: 'invalid-input' }),
    );
    expect(
      validateSnapshotV2({ ...snapshot, version: 1 } as unknown as SimSnapshotV2, admission, registry),
    ).toEqual(expect.objectContaining({ ok: false, code: 'invalid-input' }));
    expect(
      validateSnapshotV2(
        { ...snapshot, channels: { ...channels, mass: undefined } } as unknown as SimSnapshotV2,
        admission,
        registry,
      ),
    ).toEqual(expect.objectContaining({ ok: false, code: 'invalid-input' }));
    expect(
      validateSnapshotV2(
        {
          ...snapshot,
          scene: { ...scene, gravityFields: [field({ maxAccelerationMPerSecond2: Infinity })] },
        },
        admission,
        registry,
      ),
    ).toEqual(expect.objectContaining({ ok: false, code: 'invalid-input' }));
    expect(snapshot.scene).toEqual(scene);
    expectTypeOf<SimSnapshotV2>().not.toExtend<SimSnapshot>();
    expectTypeOf<SimBackendV2>().not.toExtend<SimBackend>();
  });
});
