import {
  finiteVec,
  refusal,
  success,
  validBounds,
  type Aabb,
  type Lease,
  type Result,
  type Vec3,
} from '../../contracts/common';
import type { OBJECTIVE_KINDS } from '../../content/schema';

export type ObjectiveKind = (typeof OBJECTIVE_KINDS)[number];
type FluidParameters = { readonly materialId: string | null; readonly regionMetres: Aabb };
interface ObjectiveParameters {
  'volume-in-region': FluidParameters;
  'max-height': FluidParameters;
  'max-spill': { readonly materialId: string | null; readonly tankBoundsMetres: Aabb };
  'body-in-region': { readonly bodyId: string; readonly regionMetres: Aabb };
}
export type ObjectiveSpec = {
  [K in ObjectiveKind]: { readonly kind: K; readonly parameters: ObjectiveParameters[K] };
}[ObjectiveKind];
type ReadingClock = { readonly tick: number; readonly simSeconds: number };
export type ObjectiveReading = ReadingClock &
  (
    | { readonly kind: 'volume-in-region' | 'max-spill'; readonly unit: 'litres'; readonly value: number }
    | { readonly kind: 'max-height'; readonly unit: 'metres'; readonly value: number | null }
    | { readonly kind: 'body-in-region'; readonly unit: 'boolean'; readonly value: 0 | 1 }
  );

const identifier = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const keys = (value: unknown, expected: readonly string[]): value is Record<string, unknown> =>
  !!value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === expected.length &&
  expected.every((key) => Object.hasOwn(value, key));
const box = (value: unknown): value is Aabb =>
  keys(value, ['min', 'max']) &&
  validBounds(value as unknown as Aabb, 3) &&
  Number.isFinite(
    (value.max as Vec3).reduce((volume, max, axis) => volume * (max - (value.min as Vec3)[axis]), 1) * 1000,
  );

/** Frozen v2 challenge objective. Unknown fields and implicit units are rejected. */
export function checkObjective(value: unknown): Result<ObjectiveSpec> {
  if (!keys(value, ['kind', 'parameters']))
    return refusal('invalid-input', 'objective: expected kind and parameters only');
  const p = value.parameters;
  if (value.kind === 'body-in-region') {
    if (keys(p, ['bodyId', 'regionMetres']) && identifier(p.bodyId) && box(p.regionMetres))
      return success(value as unknown as ObjectiveSpec);
  } else if (value.kind === 'volume-in-region' || value.kind === 'max-height' || value.kind === 'max-spill') {
    const region = value.kind === 'max-spill' ? 'tankBoundsMetres' : 'regionMetres';
    if (
      keys(p, ['materialId', region]) &&
      (p.materialId === null || identifier(p.materialId)) &&
      box(p[region])
    )
      return success(value as unknown as ObjectiveSpec);
  }
  return refusal(
    'invalid-input',
    'objective: invalid kind, identifier, parameters or non-empty 3D bounds in metres',
  );
}

/** Authored, static CPU fixture: uniform boxes, not a fluid solver or a GPU fallback. */
export interface ObjectiveFixture {
  readonly fluidRegions: readonly { readonly materialId: string; readonly boundsMetres: Aabb }[];
}
export function checkObjectiveFixture(value: ObjectiveFixture): Result<ObjectiveFixture> {
  if (
    !value ||
    !Array.isArray(value.fluidRegions) ||
    !Array.from(value.fluidRegions).every(
      (region) => region && identifier(region.materialId) && box(region.boundsMetres),
    )
  ) {
    return refusal('invalid-input', 'Invalid authored fluid region fixture');
  }
  return Number.isFinite(
    value.fluidRegions.reduce((sum, region) => sum + volume(region.boundsMetres) * 1000, 0),
  )
    ? success(value)
    : refusal('invalid-input', 'Authored total volume must be finite');
}
const volume = (bounds: Aabb) =>
  bounds.max.reduce((product, max, axis) => product * (max - bounds.min[axis]), 1);
function intersect(a: Aabb, b: Aabb): Aabb | null {
  const min = a.min.map((v, axis) => Math.max(v, b.min[axis])) as unknown as Vec3;
  const max = a.max.map((v, axis) => Math.min(v, b.max[axis])) as unknown as Vec3;
  return min.every((v, axis) => v < max[axis]) ? { min, max } : null;
}

/** Exact box intersections in a fixed input order; values are instantaneous, not temporal peaks. */
export function measureObjectiveFixture(
  objective: ObjectiveSpec,
  fixture: ObjectiveFixture,
  bodies: readonly { readonly id: string; readonly positionMetres: Vec3 }[],
  clock: ReadingClock,
): ObjectiveReading {
  const p = objective.parameters;
  if (objective.kind === 'body-in-region' && 'bodyId' in p) {
    const body = bodies.find((body) => body.id === p.bodyId);
    const inside = body?.positionMetres.every(
      (v, axis) => v >= p.regionMetres.min[axis] && v <= p.regionMetres.max[axis],
    );
    return { ...clock, kind: objective.kind, unit: 'boolean', value: inside ? 1 : 0 }; // Body centre, closed bounds.
  }
  const fluid = p as FluidParameters | Extract<ObjectiveSpec, { kind: 'max-spill' }>['parameters'];
  const regions = fixture.fluidRegions.filter(
    (region) => fluid.materialId === null || region.materialId === fluid.materialId,
  );
  let sum = 0,
    height: number | null = null;
  for (const region of regions) {
    const overlap = intersect(
      region.boundsMetres,
      'tankBoundsMetres' in fluid ? fluid.tankBoundsMetres : fluid.regionMetres,
    );
    if (objective.kind === 'max-height') {
      if (overlap) height = Math.max(height ?? -Infinity, overlap.max[1]);
    } else
      sum +=
        objective.kind === 'max-spill'
          ? volume(region.boundsMetres) - (overlap ? volume(overlap) : 0)
          : overlap
            ? volume(overlap)
            : 0;
  }
  if (objective.kind === 'max-height')
    return { ...clock, kind: objective.kind, unit: 'metres', value: height };
  return {
    ...clock,
    kind: objective.kind as 'volume-in-region' | 'max-spill',
    unit: 'litres',
    value: sum * 1000,
  };
}

export const GRID_FIELDS = ['velocity', 'vorticity', 'pressure', 'density'] as const;
export type GridField = (typeof GRID_FIELDS)[number];
export const isGridField = (value: unknown): value is GridField =>
  (GRID_FIELDS as readonly unknown[]).includes(value);
export const gridComponents = (field: GridField): 1 | 4 =>
  field === 'velocity' || field === 'vorticity' ? 4 : 1;
export type GridPayload =
  | { readonly kind: 'cpu'; readonly values: Float32Array }
  | { readonly kind: 'gpu'; readonly textureView: GPUTextureView };
/** Recheck read() after awaits; release() is idempotent. x is fastest, vector padding w = 0. */
export interface GridView extends Lease<GridPayload> {
  readonly field: GridField;
  readonly tick: number;
  readonly boundsMetres: Aabb;
  readonly dimensions: readonly [number, number, number];
  readonly components: 1 | 4;
  readonly format: 'r32float' | 'rgba32float';
  readonly unit: 'm/s' | '1/s' | 'Pa' | 'kg/m³';
}
/** Synthetic grid channels for interface tests; absent channels contain zero. */
export interface GridFixture {
  readonly boundsMetres: Aabb;
  readonly dimensions: readonly [number, number, number];
  readonly fields: Partial<Readonly<Record<GridField, readonly number[]>>>;
}
export function checkGridFixture(fixture: GridFixture): Result<GridFixture> {
  if (
    !fixture ||
    !box(fixture.boundsMetres) ||
    !finiteVec(fixture.dimensions, 3) ||
    !fixture.dimensions.every((value) => Number.isSafeInteger(value) && value > 0)
  )
    return refusal('invalid-input', 'Invalid grid bounds or dimensions');
  const cells = fixture.dimensions.reduce((product, value) => product * value, 1);
  if (cells > 1e6) return refusal('budget', 'Authored CPU grid fixture exceeds one million cells');
  if (!fixture.fields || typeof fixture.fields !== 'object' || Array.isArray(fixture.fields))
    return refusal('invalid-input', 'Expected authored grid fields');
  for (const [field, values] of Object.entries(fixture.fields)) {
    if (
      !isGridField(field) ||
      !Array.isArray(values) ||
      values.length !== cells * gridComponents(field) ||
      !Array.from(values).every(
        (value) => typeof value === 'number' && Number.isFinite(value) && Number.isFinite(Math.fround(value)),
      )
    ) {
      return refusal('invalid-input', 'Grid fixture field, length or finite f32 values invalid');
    }
    if (gridComponents(field) === 4 && values.some((value, index) => index % 4 === 3 && value !== 0))
      return refusal('invalid-input', 'Grid vector padding must be zero');
  }
  return success(fixture);
}
