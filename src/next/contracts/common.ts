export const NEXT_CONTRACT_VERSION = 1 as const;
export type Dimension = 2 | 3;
export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];
export type Vec4 = readonly [number, number, number, number];
export type Quat = Vec4; // xyzw, unit quaternion
export interface Aabb {
  readonly min: Vec3;
  readonly max: Vec3;
}
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };
export type RefusalCode =
  | 'invalid-input'
  | 'unsupported'
  | 'busy'
  | 'stale'
  | 'aborted'
  | 'device-lost'
  | 'disposed'
  | 'budget'
  | 'faulted'
  | 'unresolved'
  | 'overflow';
export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: RefusalCode; readonly detail: string };
export const success = <T>(value: T): Result<T> => ({ ok: true, value });
export const refusal = (code: RefusalCode, detail: string): Result<never> => ({ ok: false, code, detail });
export interface Revision {
  readonly ownerId: string;
  readonly deviceGeneration: number;
  readonly epoch: number; // reset/restore; capacity growth preserves epoch
  readonly revision: number; // any successful publication
  readonly allocationGeneration: number; // buffer replacement, never an index permutation
}
export type Epoch = Pick<Revision, 'ownerId' | 'deviceGeneration' | 'epoch'>;
export const sameEpoch = (a: Epoch, b: Epoch): boolean =>
  a.ownerId === b.ownerId && a.deviceGeneration === b.deviceGeneration && a.epoch === b.epoch;
export interface Lease<T> {
  readonly revision: Revision;
  read(): Result<T>; // recheck after every await; no use of a retained raw view after invalidation
  release(): void; // idempotent, including stale/lost/disposed leases
}
export interface OperationOptions {
  readonly signal?: AbortSignal;
  readonly expected?: Revision;
}
export function sameRevision(a: Revision, b: Revision): boolean {
  return (
    validRevision(a) &&
    validRevision(b) &&
    a.ownerId === b.ownerId &&
    a.deviceGeneration === b.deviceGeneration &&
    a.epoch === b.epoch &&
    a.revision === b.revision &&
    a.allocationGeneration === b.allocationGeneration
  );
}
export function validRevision(value: Revision): boolean {
  return (
    !!value &&
    typeof value.ownerId === 'string' &&
    !!value.ownerId.trim() &&
    [value.deviceGeneration, value.epoch, value.revision, value.allocationGeneration].every(
      (number) => Number.isSafeInteger(number) && number >= 0,
    )
  );
}
export const finiteVec = (value: unknown, components: number): value is readonly number[] =>
  Array.isArray(value) &&
  value.length === components &&
  Array.from(value).every((component) => typeof component === 'number' && Number.isFinite(component));
export function validBounds(bounds: Aabb, dim: Dimension): boolean {
  return (
    finiteVec(bounds.min, 3) &&
    finiteVec(bounds.max, 3) &&
    bounds.min[0] < bounds.max[0] &&
    bounds.min[1] < bounds.max[1] &&
    (dim === 2 ? bounds.min[2] === 0 && bounds.max[2] === 0 : bounds.min[2] < bounds.max[2])
  );
}
