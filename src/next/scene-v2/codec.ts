import { refusal, success, type Aabb, type Result } from '../contracts/common';
import type { SceneDoc3 } from '../contracts/scene';
import type { ParamRegistry } from '../params/registry';
import { normalizeValue, valuesEqual } from '../params/validation';
import { checkWaveMaker, type WaveMakerSpec } from '../liquid/api';
import type { GravityField, InitialFluidRegion, SceneDoc4, SceneWorld } from './types';

/** Admission limits, not a performance/material qualification or a solver budget. */
export const SCENE_DOCUMENT_LIMITS = Object.freeze({
  maxBytes: 512 * 1024,
  maxItems: 4096,
  maxTrajectoryKeys: 8192,
  maxInitialFluidRegions: 64,
  maxFieldRangeMetres: 1e6,
  maxFieldAccelerationMPerSecond2: 1e4,
  minFieldSofteningMetres: 1e-6,
  maxWaterStateBytes: 64 * 1024 * 1024,
});

type RecordValue = Record<string, unknown>;
type Check = (value: unknown, path: string) => void;
const fail = (path: string, detail: string): never => {
  throw new Error(`${path}: ${detail}`);
};
function record(value: unknown, path: string): RecordValue {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    fail(path, 'expected plain object');
  if (
    Reflect.ownKeys(value as object).some((key) => typeof key !== 'string') ||
    Object.values(Object.getOwnPropertyDescriptors(value)).some(
      (property) => !property.enumerable || !('value' in property),
    )
  )
    fail(path, 'expected plain data properties');
  return value as RecordValue;
}
function shape(value: unknown, path: string, fields: Record<string, Check>): RecordValue {
  const object = record(value, path);
  if (
    Reflect.ownKeys(object).length !== Object.keys(fields).length ||
    Object.keys(fields).some((key) => !Object.hasOwn(object, key))
  ) {
    fail(path, 'missing, extra or accessor properties');
  }
  for (const [key, check] of Object.entries(fields)) check(object[key], `${path}.${key}`);
  return object;
}

/** Reject objects JSON would coerce/drop, cycles and pathological nesting before serialization. */
function checkJsonTree(value: unknown): void {
  const ancestors = new Set<object>();
  let nodes = 0;
  const visit = (value: unknown, depth: number): void => {
    if (++nodes > 100000 || depth > 32) fail('scene', 'JSON structure exceeds admission limit');
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
    if (typeof value === 'number') {
      number(value, 'scene');
      return;
    }
    if (!value || typeof value !== 'object') fail('scene', 'expected JSON data');
    const object = value as object;
    if (ancestors.has(object)) fail('scene', 'cyclic JSON data');
    ancestors.add(object);
    if (Array.isArray(value)) {
      if (
        Object.getPrototypeOf(value) !== Array.prototype ||
        Reflect.ownKeys(value).length !== value.length + 1
      )
        fail('scene', 'expected dense plain array');
      for (let index = 0; index < value.length; index++) {
        const property = Object.getOwnPropertyDescriptor(value, String(index));
        if (property === undefined) throw new Error('scene: expected dense data array');
        if (!property.enumerable || !('value' in property)) fail('scene', 'expected dense data array');
        visit(property.value, depth + 1);
      }
    } else for (const child of Object.values(record(value, 'scene'))) visit(child, depth + 1);
    ancestors.delete(object);
  };
  visit(value, 0);
}
const number: Check = (value, path) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(path, 'expected finite number');
};
const bounded =
  (min: number, max = Number.MAX_VALUE, exclusiveMin = false): Check =>
  (value, path) => {
    number(value, path);
    if ((value as number) > max || (exclusiveMin ? (value as number) <= min : (value as number) < min))
      fail(path, `outside ${exclusiveMin ? '(' : '['}${min}, ${max}]`);
  };
const positive = bounded(0, Number.MAX_VALUE, true),
  nonnegative = bounded(0),
  fraction = bounded(0, 1);
const integer: Check = (value, path) => {
  number(value, path);
  if (!Number.isSafeInteger(value) || (value as number) < 0) fail(path, 'expected nonnegative safe integer');
};
const boolean: Check = (value, path) => {
  if (typeof value !== 'boolean') fail(path, 'expected boolean');
};
const text =
  (max = 1024): Check =>
  (value, path) => {
    if (typeof value !== 'string' || !value.trim() || value.length > max)
      fail(path, 'expected bounded nonempty string');
  };
const id = text(128);
const literal =
  (...allowed: readonly unknown[]): Check =>
  (value, path) => {
    if (!allowed.includes(value)) fail(path, `expected ${allowed.join(' | ')}`);
  };
const nullable =
  (check: Check): Check =>
  (value, path) => {
    if (value !== null) check(value, path);
  };
const vector =
  (components: number, component: Check = number): Check =>
  (value, path) => {
    if (!Array.isArray(value) || value.length !== components) fail(path, `expected vector of ${components}`);
    for (let index = 0; index < components; index++)
      component((value as unknown[])[index], `${path}[${index}]`);
  };
const vec3 = vector(3),
  color3 = vector(3, nonnegative),
  color4 = vector(4, fraction);
const quat: Check = (value, path) => {
  vector(4)(value, path);
  if (Math.abs(Math.hypot(...(value as number[])) - 1) > 1e-6) fail(path, 'expected unit quaternion');
};
const list =
  (check: Check, limit: number = SCENE_DOCUMENT_LIMITS.maxItems): Check =>
  (value, path) => {
    if (!Array.isArray(value) || value.length > limit) fail(path, `expected array with <= ${limit} items`);
    for (let index = 0; index < (value as unknown[]).length; index++)
      check((value as unknown[])[index], `${path}[${index}]`);
  };
const transform: Check = (value, path) => {
  shape(value, path, { position: vec3, orientation: quat, scale: vector(3, positive) });
};
const geometry: Check = (value, path) => {
  const kind = record(value, path).kind;
  if (kind === 'sphere') shape(value, path, { kind: literal('sphere'), radiusMetres: positive });
  else if (kind === 'box')
    shape(value, path, { kind: literal('box'), halfExtentMetres: vector(3, positive) });
  else if (kind === 'asset') shape(value, path, { kind: literal('asset'), assetId: id, colliderAssetId: id });
  else fail(`${path}.kind`, 'unsupported shape');
};

function boundsCheck(dimension: 2 | 3): Check {
  return (value, path) => {
    const bounds = shape(value, path, { min: vec3, max: vec3 }) as unknown as Aabb;
    if (
      !(bounds.min[0] < bounds.max[0] && bounds.min[1] < bounds.max[1]) ||
      (dimension === 2 ? bounds.min[2] !== 0 || bounds.max[2] !== 0 : !(bounds.min[2] < bounds.max[2]))
    )
      fail(path, 'invalid SI bounds for dimension');
  };
}
function contains(outer: Aabb, inner: Aabb): boolean {
  return outer.min.every((minimum, axis) => minimum <= inner.min[axis] && outer.max[axis] >= inner.max[axis]);
}
function fieldCheck(dimension: 2 | 3): Check {
  return (value, path) => {
    const field = shape(value, path, {
      id,
      kind: literal('attractor', 'repulsor'),
      centerMetres: vec3,
      rangeMetres: bounded(0, SCENE_DOCUMENT_LIMITS.maxFieldRangeMetres, true),
      softeningMetres: bounded(
        SCENE_DOCUMENT_LIMITS.minFieldSofteningMetres,
        SCENE_DOCUMENT_LIMITS.maxFieldRangeMetres,
      ),
      maxAccelerationMPerSecond2: bounded(0, SCENE_DOCUMENT_LIMITS.maxFieldAccelerationMPerSecond2),
      profile: literal('softened-quadratic-v1'),
      contribution: literal('external'),
      affectOutsideTank: boolean,
      affectFluid: boolean,
      affectBodies: boolean,
      enabled: boolean,
    }) as unknown as GravityField;
    if (field.softeningMetres > field.rangeMetres) fail(path, 'softening exceeds range');
    if (!field.affectFluid && !field.affectBodies) fail(path, 'field needs at least one target category');
    if (dimension === 2 && field.centerMetres[2] !== 0) fail(path, '2D field center must be on XY');
  };
}

/** Every inherited SceneDoc3 member is checked; no silent stripping/coercion/defaults. */
function checkDocument(value: unknown, registry: ParamRegistry, version: 3 | 4): void {
  checkJsonTree(value);
  const envelope = record(value, 'scene');
  literal(2, 3)(envelope.dimension, 'scene.dimension');
  const dimension = envelope.dimension as 2 | 3,
    bounds = boundsCheck(dimension);
  const planeVector: Check = (value, path) => {
    vec3(value, path);
    if (dimension === 2 && (value as number[])[2] !== 0) fail(path, '2D physical vector must lie in XY');
  };
  const planeAngularVelocity: Check = (value, path) => {
    vec3(value, path);
    if (dimension === 2 && ((value as number[])[0] !== 0 || (value as number[])[1] !== 0))
      fail(path, '2D angular velocity must rotate about Z');
  };
  const physicalTransform: Check = (value, path) => {
    transform(value, path);
    if (dimension === 2) {
      const pose = value as { position: number[]; orientation: number[] };
      if (pose.position[2] !== 0 || pose.orientation[0] !== 0 || pose.orientation[1] !== 0)
        fail(path, '2D physical transform must lie in XY');
    }
  };
  const colliderFields = { id, shape: geometry, transform: physicalTransform, friction: nonnegative };
  const camera: Check = (value, path) => {
    if (version === 4 && record(value, path).projection === 'orthographic-xy') {
      if (dimension !== 2) fail(path, 'XY orthographic camera requires a 2D scene');
      const view = shape(value, path, {
        id,
        projection: literal('orthographic-xy'),
        centerMetres: vec3,
        verticalSpanMetres: positive,
      });
      if ((view.centerMetres as number[])[2] !== 0) fail(path, 'XY camera center must lie in its plane');
      return;
    }
    const view = shape(value, path, {
      id,
      position: vec3,
      orientation: quat,
      verticalFovRadians: bounded(0, Math.PI, true),
      nearMetres: positive,
      farMetres: positive,
    });
    if (view.verticalFovRadians === Math.PI || (view.nearMetres as number) >= (view.farMetres as number))
      fail(path, 'invalid frustum');
  };
  const light: Check = (value, path) => {
    const base = { id, transform, colorLinear: color3 };
    const kind = record(value, path).kind;
    if (kind === 'directional')
      shape(value, path, { ...base, kind: literal(kind), illuminanceLux: nonnegative });
    else if (kind === 'point')
      shape(value, path, { ...base, kind: literal(kind), intensityCandela: nonnegative });
    else if (kind === 'spot') {
      const light = shape(value, path, {
        ...base,
        kind: literal(kind),
        intensityCandela: nonnegative,
        innerConeRadians: bounded(0, Math.PI / 2),
        outerConeRadians: bounded(0, Math.PI / 2, true),
      });
      if ((light.innerConeRadians as number) > (light.outerConeRadians as number))
        fail(path, 'inner cone exceeds outer cone');
    } else fail(`${path}.kind`, 'unsupported light');
  };
  const trajectory: Check = (value, path) => {
    const trajectory = shape(value, path, {
      targetId: id,
      keys: list((value, path) => {
        shape(value, path, { seconds: nonnegative, transform });
      }, SCENE_DOCUMENT_LIMITS.maxTrajectoryKeys),
    });
    const keys = trajectory.keys as { seconds: number }[];
    if (!keys.length || keys.some((key, index) => index > 0 && key.seconds <= keys[index - 1].seconds))
      fail(path, 'keys must be nonempty and strictly chronological');
  };
  const parameters: Check = (value, path) => {
    const entries = record(value, path);
    for (const [key, input] of Object.entries(entries)) {
      const def = registry.get(key),
        normalized = normalizeValue(def, input);
      if (!valuesEqual(input, normalized))
        fail(`${path}.${key}`, 'value requires normalization; import must be explicit');
    }
  };
  const fields: Record<string, Check> = {
    schema: literal('water2d.scene'),
    version: literal(version),
    contractVersion: literal(version === 3 ? 1 : 2),
    units: literal('si'),
    id,
    title: text(),
    dimension: literal(2, 3),
    seed: integer,
    extrusionDepthMetres: dimension === 2 ? positive : literal(null),
    tank: (value, path) => {
      shape(value, path, { bounds, wallThicknessMetres: positive });
    },
    gravityMPerSecond2: vec3,
    colliders: list((value, path) => {
      shape(value, path, colliderFields);
    }),
    bodies: list((value, path) => {
      shape(value, path, {
        ...colliderFields,
        massKg: positive,
        pbrMaterialId: id,
        velocityMPerSecond: planeVector,
        angularVelocityRadPerSecond: planeAngularVelocity,
      });
    }),
    emitters: list((value, path) => {
      shape(value, path, {
        id,
        bounds,
        fluidMaterialId: id,
        massKgPerSecond: nonnegative,
        velocityMPerSecond: planeVector,
        dyeConcentration: fraction,
        colorLinear: color4,
        enabled: boolean,
      });
    }),
    drains: list((value, path) => {
      shape(value, path, { id, bounds, enabled: boolean });
    }),
    lights: list(light),
    cameras: list(camera),
    activeCameraId: id,
    trajectories: list(trajectory),
    pbrMaterials: list((value, path) => {
      shape(value, path, {
        id,
        baseColorLinear: color4,
        roughness: fraction,
        metalness: fraction,
        ior: bounded(1),
        transmission: fraction,
      });
    }),
    fluidMaterials: list((value, path) => {
      shape(value, path, {
        id,
        model: literal('liquid', 'viscous', 'granular'),
        densityKgPerM3: positive,
        viscosityPaSeconds: nonnegative,
        surfaceTensionNewtonsPerMetre: nonnegative,
        ior: bounded(1),
        absorptionPerMetre: color3,
        dyeDiffusivityM2PerSecond: nonnegative,
      });
    }),
    dyeZones: list((value, path) => {
      shape(value, path, { id, bounds, concentration: fraction, colorLinear: color4 });
    }),
    parameters,
    thumbnail: nullable(text(64 * 1024)),
    waterState: nullable((value, path) => {
      const state = shape(value, path, {
        format: literal('quantized-f16-v1'),
        byteLength: integer,
        sha256: text(64),
        reference: text(4096),
        backendKind: literal('mpm', 'pbf'),
        approximate: literal(true),
      });
      if (
        !/^[0-9a-f]{64}$/i.test(state.sha256 as string) ||
        (state.byteLength as number) > SCENE_DOCUMENT_LIMITS.maxWaterStateBytes
      )
        fail(path, 'invalid attachment hash/size');
    }),
    provenance: (value, path) => {
      shape(value, path, { legacyMetresPerWorldUnit: nullable(positive), sourceVersion: nullable(integer) });
    },
  };
  if (version === 4) {
    if (Object.hasOwn(envelope, 'waveMaker'))
      fields.waveMaker = (value, path) => {
        shape(value, path, {
          amplitudeMetres: number,
          frequencyHz: number,
          ...(Object.hasOwn(Object(value), 'pushSeconds') ? { pushSeconds: number } : {}),
        });
        const checked = checkWaveMaker(value as WaveMakerSpec);
        if (!checked.ok) fail(path, checked.detail);
      };
    if (Object.hasOwn(envelope, 'surfaceTension')) fields.surfaceTension = boolean;
    if (Object.hasOwn(envelope, 'tankMotion'))
      fields.tankMotion = (value, path) => {
        shape(value, path, {
          shake: nullable((shake, p) => {
            shape(shake, p, {
              axis: literal('x', 'y'),
              amplitudeMetres: bounded(0, 0.02),
              frequencyHz: bounded(0.2, 20),
            });
          }),
          rotationRadiansPerSecond: bounded(-2 * Math.PI, 2 * Math.PI),
        });
      };
    fields.world = (value, path) => {
      const world = shape(value, path, {
        bounds,
        boundary: literal('closed'),
        tankTopBoundary: literal('open', 'closed'),
        exteriorColliderIds: list(id),
        ...(Object.hasOwn(record(value, path), 'overflow') ? { overflow: boolean } : {}),
        ...(Object.hasOwn(record(value, path), 'tankShape')
          ? { tankShape: literal('sphere', 'cylinder') }
          : {}),
        ...(Object.hasOwn(record(value, path), 'footMetres') ? { footMetres: bounded(0.001, 0.05) } : {}),
        ...(Object.hasOwn(record(value, path), 'pouredLitres') ? { pouredLitres: bounded(0.001, 100) } : {}),
        ...(Object.hasOwn(record(value, path), 'glow') ? { glow: literal('plankton') } : {}),
        ...(Object.hasOwn(record(value, path), 'levelMarks')
          ? {
              levelMarks: (marks: unknown, p: string) => {
                const checked = shape(marks, p, {
                  stepMetres: bounded(0.002, 0.1),
                  majorEvery: bounded(1, 20),
                  scales: list((scale, q) => {
                    shape(scale, q, { xMetres: bounded(-10, 10), labelSide: literal('left', 'right') });
                  }, 4),
                });
                if (!Number.isInteger(checked.majorEvery)) fail(`${p}.majorEvery`, 'expected an integer');
              },
            }
          : {}),
        ...(Object.hasOwn(record(value, path), 'rock')
          ? {
              rock: (rock: unknown, p: string) => {
                const metres =
                    (min: number, max: number): Check =>
                    (v, q) => {
                      vec3(v, q);
                      for (const part of v as readonly number[]) bounded(min, max)(part, q);
                    },
                  fields: Record<string, Check> = {
                    seed: bounded(0, 65535),
                    blendMetres: bounded(0.001, 0.2),
                    roughnessMetres: bounded(0, 0.03),
                    blocks: list((block, q) => {
                      shape(block, q, {
                        centerMetres: metres(-10, 10),
                        halfExtentMetres: metres(0.005, 10),
                        yawRadians: bounded(-Math.PI, Math.PI),
                        tiltRadians: bounded(-Math.PI, Math.PI),
                        cornerMetres: bounded(0, 0.2),
                      });
                    }, 24),
                  };
                if (Object.hasOwn(record(rock, p), 'pools'))
                  fields.pools = list((pool, q) => {
                    shape(pool, q, { centerMetres: metres(-10, 10), radiusMetres: metres(0.005, 1) });
                  }, 8);
                for (const flag of ['painted', 'gauge'])
                  if (Object.hasOwn(record(rock, p), flag)) fields[flag] = literal(true);
                const checked = shape(rock, p, fields);
                if (!(checked.blocks as readonly unknown[]).length) fail(`${p}.blocks`, 'expected a block');
              },
            }
          : {}),
        ...(Object.hasOwn(record(value, path), 'valves')
          ? {
              valves: list((valve: unknown, p: string) => {
                const checked = shape(valve, p, {
                  colliderId: id,
                  openingsMetres: list(bounded(0, 0.5), 17),
                  startStop: bounded(0, 16),
                });
                const openings = checked.openingsMetres as readonly number[];
                if (
                  openings.length < 2 ||
                  openings[0] !== 0 ||
                  openings.some((v, i) => i && v <= openings[i - 1])
                )
                  fail(`${p}.openingsMetres`, 'expected heights that grow from 0');
                if (!Number.isInteger(checked.startStop) || Number(checked.startStop) >= openings.length)
                  fail(`${p}.startStop`, 'expected one of the stops');
              }, 2),
            }
          : {}),
        ...(Object.hasOwn(record(value, path), 'sealedAir') ? { sealedAir: literal(true) } : {}),
        ...(Object.hasOwn(record(value, path), 'surface') ? { surface: literal('desk') } : {}),
        ...(Object.hasOwn(record(value, path), 'glassColliderIds') ? { glassColliderIds: list(id) } : {}),
      });
      if (world.overflow === true && world.tankTopBoundary !== 'open')
        fail(path, 'overflow requires an open tank top');
      if (world.tankShape === 'sphere' && world.tankTopBoundary !== 'closed')
        fail(path, 'a spherical tank is closed');
      if (world.tankShape === 'cylinder' && world.tankTopBoundary !== 'open')
        fail(path, 'a round vessel is open');
      if (world.footMetres !== undefined && world.tankShape !== 'cylinder')
        fail(path, 'only a round vessel stands on a foot');
    };
    fields.gravityFields = list(fieldCheck(dimension));
    if (Object.hasOwn(envelope, 'initialFluidRegions'))
      fields.initialFluidRegions = list((value, path) => {
        const fields: Record<string, Check> = {
          id,
          bounds,
          fluidMaterialId: id,
          velocityMPerSecond: planeVector,
          dyeConcentration: fraction,
          colorLinear: color4,
        };
        if (Object.hasOwn(record(value, path), 'interfacePerturbation'))
          fields.interfacePerturbation = (v, p) => {
            shape(v, p, { amplitudeMetres: bounded(0, 0.005), wavelengthMetres: bounded(0.01, 1) });
          };
        shape(value, path, fields);
      }, SCENE_DOCUMENT_LIMITS.maxInitialFluidRegions);
  }
  const document = shape(value, 'scene', fields) as unknown as SceneDoc4;
  const globalIds = new Set<string>();
  const collections = [
    document.colliders,
    document.bodies,
    document.emitters,
    document.drains,
    document.lights,
    document.cameras,
    document.pbrMaterials,
    document.fluidMaterials,
    document.dyeZones,
    ...(version === 4 ? [document.gravityFields, document.initialFluidRegions ?? []] : []),
  ];
  for (const collection of collections)
    for (const item of collection) {
      if (globalIds.has(item.id)) fail('scene', `duplicate id ${item.id}`);
      globalIds.add(item.id);
    }
  const requireReference = (reference: string, ids: ReadonlySet<string>, path: string) => {
    if (!ids.has(reference)) fail(path, `unresolved reference ${reference}`);
  };
  const cameraIds = new Set(document.cameras.map((item) => item.id));
  requireReference(document.activeCameraId, cameraIds, 'scene.activeCameraId');
  const pbrIds = new Set(document.pbrMaterials.map((item) => item.id)),
    fluidIds = new Set(document.fluidMaterials.map((item) => item.id));
  for (const body of document.bodies)
    requireReference(body.pbrMaterialId, pbrIds, `scene.bodies.${body.id}.pbrMaterialId`);
  for (const emitter of document.emitters)
    requireReference(emitter.fluidMaterialId, fluidIds, `scene.emitters.${emitter.id}.fluidMaterialId`);
  if (version === 4)
    for (const region of document.initialFluidRegions ?? [])
      requireReference(
        region.fluidMaterialId,
        fluidIds,
        `scene.initialFluidRegions.${region.id}.fluidMaterialId`,
      );
  const transformIds = new Set(
      [...document.colliders, ...document.bodies, ...document.lights, ...document.cameras].map(
        (item) => item.id,
      ),
    ),
    trajectoryIds = new Set<string>();
  const physicalIds = new Set([...document.colliders, ...document.bodies].map((item) => item.id));
  for (const trajectory of document.trajectories) {
    requireReference(trajectory.targetId, transformIds, 'scene.trajectories.targetId');
    if (trajectoryIds.has(trajectory.targetId)) fail('scene.trajectories', 'duplicate target');
    if (physicalIds.has(trajectory.targetId))
      for (const key of trajectory.keys) physicalTransform(key.transform, 'scene.trajectories.transform');
    trajectoryIds.add(trajectory.targetId);
  }
  if (dimension === 2 && document.gravityMPerSecond2[2] !== 0)
    fail('scene.gravityMPerSecond2', '2D gravity must be on XY');
  if (version === 4) {
    if (!contains(document.world.bounds, document.tank.bounds))
      fail('scene.world.bounds', 'world must contain tank');
    const colliderIds = new Set(document.colliders.map((item) => item.id)),
      exteriorIds = new Set<string>();
    for (const exteriorId of document.world.exteriorColliderIds) {
      requireReference(exteriorId, colliderIds, 'scene.world.exteriorColliderIds');
      if (exteriorIds.has(exteriorId)) fail('scene.world.exteriorColliderIds', 'duplicate exterior collider');
      exteriorIds.add(exteriorId);
    }
    for (const glassId of document.world.glassColliderIds ?? [])
      requireReference(glassId, colliderIds, 'scene.world.glassColliderIds');
    for (const [index, { colliderId }] of (document.world.valves ?? []).entries()) {
      const path = `scene.world.valves[${index}].colliderId`,
        gate = document.colliders.find((item) => item.id === colliderId);
      requireReference(colliderId, colliderIds, path);
      if (gate?.shape.kind !== 'box' || Math.abs(gate.transform.orientation[3]) < 0.99999)
        fail(path, 'the gate is an upright box');
      if (document.world.glassColliderIds?.includes(colliderId))
        fail(path, 'the gate is not a pane of glass');
      if (document.world.valves!.findIndex((v) => v.colliderId === colliderId) !== index)
        fail(path, 'duplicate gate');
    }
    const regions: readonly InitialFluidRegion[] = document.initialFluidRegions ?? [];
    for (const [index, region] of regions.entries()) {
      if (region.interfacePerturbation) {
        const lower = regions.find(
          (r) =>
            r.bounds.max[1] === region.bounds.min[1] &&
            [0, 2].every(
              (a) => r.bounds.min[a] === region.bounds.min[a] && r.bounds.max[a] === region.bounds.max[a],
            ),
        );
        if (
          !lower ||
          region.interfacePerturbation.amplitudeMetres >=
            Math.min(region.bounds.max[1] - region.bounds.min[1], lower.bounds.max[1] - lower.bounds.min[1])
        ) {
          fail(
            `scene.initialFluidRegions.${region.id}.interfacePerturbation`,
            'requires adjacent layers with matching horizontal bounds and thickness above amplitude',
          );
        }
      }
      if (!contains(document.world.bounds, region.bounds))
        fail(`scene.initialFluidRegions.${region.id}.bounds`, 'initial fluid must fit inside world');
      for (let prior = 0; prior < index; prior++) {
        const other = regions[prior];
        if (
          [0, 1, ...(dimension === 3 ? [2] : [])].every(
            (axis) =>
              region.bounds.min[axis] < other.bounds.max[axis] &&
              other.bounds.min[axis] < region.bounds.max[axis],
          )
        ) {
          fail(`scene.initialFluidRegions.${region.id}.bounds`, `overlaps ${other.id}`);
        }
      }
    }
    for (const field of document.gravityFields) {
      if (!contains(document.world.bounds, { min: field.centerMetres, max: field.centerMetres }))
        fail(`scene.gravityFields.${field.id}`, 'center outside world');
    }
  }
}

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
function checkPacket(text: string): void {
  if (new TextEncoder().encode(text).byteLength > SCENE_DOCUMENT_LIMITS.maxBytes)
    fail('scene', 'document exceeds 512 KiB');
}
function attempt<T>(operation: () => T): Result<T> {
  try {
    return success(operation());
  } catch (error) {
    return refusal('invalid-input', error instanceof Error ? error.message : String(error));
  }
}

/** Same admission as scene fields, for atomic replacement while a solver is running. */
export function validateGravityFields(value: unknown, scene: SceneDoc4): Result<readonly GravityField[]> {
  return attempt(() => {
    checkJsonTree(value);
    list(fieldCheck(scene.dimension))(value, 'scene.gravityFields');
    const fields = value as readonly GravityField[];
    const ids = new Set(
      [
        scene.colliders,
        scene.bodies,
        scene.emitters,
        scene.drains,
        scene.lights,
        scene.cameras,
        scene.pbrMaterials,
        scene.fluidMaterials,
        scene.dyeZones,
        scene.initialFluidRegions ?? [],
      ].flatMap((items) => items.map((item) => item.id)),
    );
    for (const field of fields) {
      if (ids.has(field.id)) fail('scene.gravityFields', `duplicate id ${field.id}`);
      ids.add(field.id);
      if (!contains(scene.world.bounds, { min: field.centerMetres, max: field.centerMetres }))
        fail(`scene.gravityFields.${field.id}`, 'center outside world');
    }
    return freeze(structuredClone(fields));
  });
}

/** Frozen v1-backend scene admission, separate from the v4 extension. */
export function validateSceneDoc3(value: unknown, registry: ParamRegistry): Result<SceneDoc3> {
  return attempt(() => {
    checkDocument(value, registry, 3);
    checkPacket(JSON.stringify(value));
    return freeze(structuredClone(value) as SceneDoc3);
  });
}
export function parseSceneDoc3(text: string, registry: ParamRegistry): Result<SceneDoc3> {
  return attempt(() => {
    checkPacket(text);
    const value: unknown = JSON.parse(text);
    checkDocument(value, registry, 3);
    return freeze(value as SceneDoc3);
  });
}

/** Validates then returns a detached immutable copy. Does not touch storage or GPU. */
export function validateSceneDoc4(value: unknown, registry: ParamRegistry): Result<SceneDoc4> {
  return attempt(() => {
    checkDocument(value, registry, 4);
    const text = JSON.stringify(value);
    checkPacket(text);
    return freeze(structuredClone(value) as SceneDoc4);
  });
}
export function serializeSceneDoc4(value: SceneDoc4, registry: ParamRegistry): Result<string> {
  const checked = validateSceneDoc4(value, registry);
  return checked.ok ? success(JSON.stringify(checked.value)) : checked;
}
/** Explicit v4 parser. Unsupported/future/legacy versions are refused rather than reinterpreted. */
export function parseSceneDoc4(text: string, registry: ParamRegistry): Result<SceneDoc4> {
  return attempt(() => {
    checkPacket(text);
    const value: unknown = JSON.parse(text);
    checkDocument(value, registry, 4);
    return freeze(value as SceneDoc4);
  });
}

/** Copies v3 member values; default domain equals the tank, preserving prior spatial scope. */
export function migrateSceneDoc3(
  value: SceneDoc3,
  registry: ParamRegistry,
  world?: SceneWorld,
): Result<SceneDoc4> {
  return attempt(() => {
    checkDocument(value, registry, 3);
    const copy = structuredClone(value);
    const migrated: SceneDoc4 = {
      ...copy,
      version: 4,
      contractVersion: 2,
      world: world ?? {
        bounds: copy.tank.bounds,
        boundary: 'closed',
        tankTopBoundary: 'open',
        exteriorColliderIds: [],
      },
      gravityFields: [],
    };
    checkDocument(migrated, registry, 4);
    const text = JSON.stringify(migrated);
    checkPacket(text);
    return freeze(structuredClone(migrated));
  });
}

/** Only the v4 subset exactly expressible by the frozen backend v1 may project to v3. */
export function projectSceneDoc4ToV3(value: SceneDoc4, registry: ParamRegistry): Result<SceneDoc3> {
  const checked = validateSceneDoc4(value, registry);
  if (!checked.ok) return checked;
  const scene = checked.value;
  if (
    scene.cameras.some((camera) => 'projection' in camera) ||
    scene.gravityFields.length ||
    scene.initialFluidRegions !== undefined ||
    scene.tankMotion !== undefined ||
    scene.surfaceTension !== undefined ||
    scene.waveMaker !== undefined ||
    scene.world.exteriorColliderIds.length ||
    scene.world.boundary !== 'closed' ||
    scene.world.tankTopBoundary !== 'open' ||
    scene.world.overflow !== undefined ||
    scene.world.bounds.min.some((component, axis) => component !== scene.tank.bounds.min[axis]) ||
    scene.world.bounds.max.some((component, axis) => component !== scene.tank.bounds.max[axis])
  ) {
    return refusal('unsupported', 'Scene v4 uses camera, world or gravity semantics absent from backend v1');
  }
  return attempt(() => {
    const cameras = scene.cameras.filter(
      (camera): camera is SceneDoc3['cameras'][number] => !('projection' in camera),
    );
    if (cameras.length !== scene.cameras.length)
      fail('scene.cameras', 'orthographic camera cannot project to v1');
    const {
      world: _world,
      gravityFields: _fields,
      initialFluidRegions: _regions,
      cameras: _cameras,
      ...members
    } = scene;
    const projected: SceneDoc3 = { ...members, cameras, version: 3, contractVersion: 1 };
    checkDocument(projected, registry, 3);
    checkPacket(JSON.stringify(projected));
    return freeze(projected);
  });
}

/** Reads v3 and the lossless v4 subset for SimBackend v1; earlier formats need RF-14 migration. */
export function parseSceneForBackendV1(text: string, registry: ParamRegistry): Result<SceneDoc3> {
  const packet = attempt(() => {
    checkPacket(text);
    return JSON.parse(text) as unknown;
  });
  if (!packet.ok) return packet;
  const value = packet.value;
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return refusal('invalid-input', 'Scene root must be an object');
  const version = (value as Record<string, unknown>).version;
  if (version === 3) return validateSceneDoc3(value, registry);
  if (version === 4) return projectSceneDoc4ToV3(value as SceneDoc4, registry);
  return refusal('unsupported', 'Scene version needs an explicit RF-14 migration');
}
