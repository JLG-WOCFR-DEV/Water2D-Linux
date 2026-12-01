import {
  finiteVec,
  refusal,
  sameRevision,
  success,
  validBounds,
  type Aabb,
  type Dimension,
  type Lease,
  type OperationOptions,
  type Result,
  type Revision,
  type Vec3,
} from './common';
import type { BufferView, ParticleViews, SubmissionTicket } from './simulation';

export type FieldStorage =
  | { readonly kind: 'texture'; readonly format: 'r32float' | 'r16float'; readonly texture: GPUTexture }
  | { readonly kind: 'buffer'; readonly format: 'f32'; readonly view: BufferView };
export interface FieldCertificate {
  readonly reference: 'declared-reconstruction'; // no implicit bound to the continuous fluid/particle union
  readonly quantity: 'signed-distance-metres' | 'signed-potential';
  readonly sign: 'negative-inside';
  readonly zero: 'boundary';
  readonly quantizationError: number;
  readonly interpolationError: number;
  readonly evaluationError: number;
  readonly lipschitzUpper: number | null; // field-value units/metre over the entire admitted support region
  readonly outside: 'unknown' | 'certified-air-margin';
}
export interface SurfaceViews {
  readonly revision: Revision;
  readonly sourceRevision: Revision;
  readonly publication: 'encoded' | 'published';
  readonly dimension: Dimension;
  readonly storage: FieldStorage;
  readonly bounds: Aabb;
  readonly velocity: BufferView | null; // metres/second, same source revision; null = no motion-vector support
  readonly nodeCount: readonly [number, number, number];
  readonly voxelSizeMetres: Vec3;
  readonly validity:
    | { readonly kind: 'whole-domain' }
    | { readonly kind: 'mask'; readonly nodeMask: BufferView };
  readonly certificate: FieldCertificate;
  readonly logicalBytes: number;
}
export interface SurfaceTransaction {
  acquireEncodedField(): Result<Lease<SurfaceViews>>;
  submit(ticket: SubmissionTicket): Promise<Result<Revision>>;
  cancel(): Result<void>;
}
export interface SurfaceField {
  encodeBuild(encoder: GPUCommandEncoder, source: Lease<ParticleViews>): Result<SurfaceTransaction>;
  acquire(options?: OperationOptions): Result<Lease<SurfaceViews>>;
  dispose(): void;
}
export interface FieldSample {
  readonly fieldRevision: Revision;
  readonly sourceRevision: Revision;
  readonly pointMetres: Vec3;
  readonly value: number;
  readonly valid: boolean; // validity mask/cell support, not inferred from sign
  readonly supportBounds: Aabb; // producer certifies this entire box, including the Lipschitz bound
}
export interface StepBound {
  readonly medium: 'inside' | 'outside';
  readonly distanceLowerBoundMetres: number;
}

/** Bound for the declared reconstruction only; a valid Lipschitz certificate is a producer obligation. */
export function conservativeFieldStep(
  field: Pick<SurfaceViews, 'revision' | 'sourceRevision' | 'bounds' | 'dimension' | 'certificate'>,
  sample: FieldSample,
): Result<StepBound> {
  if (
    !sameRevision(field.revision, sample.fieldRevision) ||
    !sameRevision(field.sourceRevision, sample.sourceRevision)
  )
    return refusal('stale', 'Field and source generations differ');
  const certificate = field.certificate;
  const errors = [certificate.quantizationError, certificate.interpolationError, certificate.evaluationError];
  if (
    !validBounds(field.bounds, field.dimension) ||
    !validBounds(sample.supportBounds, field.dimension) ||
    !finiteVec(sample.pointMetres, 3) ||
    !Number.isFinite(sample.value) ||
    certificate.reference !== 'declared-reconstruction' ||
    certificate.sign !== 'negative-inside' ||
    certificate.zero !== 'boundary' ||
    !errors.every((value) => Number.isFinite(value) && value >= 0)
  )
    return refusal('invalid-input', 'Invalid field certificate or sample');
  if (
    !sample.valid ||
    sample.pointMetres.some(
      (value, axis) =>
        sample.supportBounds.min[axis] < field.bounds.min[axis] ||
        sample.supportBounds.max[axis] > field.bounds.max[axis] ||
        value < sample.supportBounds.min[axis] ||
        value > sample.supportBounds.max[axis],
    )
  )
    return refusal('unresolved', 'Outside admitted field support');
  const error = errors.reduce((sum, value) => sum + value, 0);
  const margin = Math.abs(sample.value) - error;
  if (!Number.isFinite(error) || margin <= 0)
    return refusal('unresolved', 'Value interval includes zero; boundary must be resolved explicitly');
  const lipschitz = certificate.lipschitzUpper;
  if (lipschitz === null || !Number.isFinite(lipschitz) || lipschitz <= 0)
    return refusal('unresolved', 'No finite positive Lipschitz bound');
  // Deliberate safety factor covers host arithmetic, not unaccounted shader/quantization error.
  const axes = field.dimension === 2 ? [0, 1] : [0, 1, 2];
  const domainMargin = Math.min(
    ...axes.flatMap((axis) => [
      sample.pointMetres[axis] - sample.supportBounds.min[axis],
      sample.supportBounds.max[axis] - sample.pointMetres[axis],
    ]),
  );
  const distance = Math.min((margin / lipschitz) * 0.5, domainMargin * 0.5);
  if (!Number.isFinite(distance) || distance <= 0)
    return refusal('unresolved', 'Unrepresentable distance bound');
  return success({ medium: sample.value < 0 ? 'inside' : 'outside', distanceLowerBoundMetres: distance });
}

export type Medium =
  | { readonly kind: 'air' }
  | { readonly kind: 'glass' | 'fluid' | 'opaque'; readonly materialId: string };
export interface OpticalInterface {
  readonly tMetres: number;
  readonly outwardNormal: Vec3;
  readonly before: Medium;
  readonly after: Medium;
}
export interface RayPath {
  readonly initialMedium: Medium;
  readonly interfaces: readonly OpticalInterface[];
  readonly endMetres: number;
  readonly endKind: 'range-end' | 'opaque';
}
/** Consumer shape/order check; does not manufacture geometric root/normal certificates (RF-32/RF-33). */
export function validateRayPath(
  path: RayPath,
  maxInterfaces: number,
  separationMetres: number,
): Result<void> {
  if (!Number.isSafeInteger(maxInterfaces) || maxInterfaces < 4)
    return refusal('unsupported', 'At least four interfaces are required for a glass tank');
  if (
    !Number.isFinite(separationMetres) ||
    separationMetres < 0 ||
    !Number.isFinite(path.endMetres) ||
    path.endMetres < 0
  )
    return refusal('invalid-input', 'Invalid ray range/tolerance');
  if (path.interfaces.length > maxInterfaces)
    return refusal('overflow', 'Interface budget exceeded; do not shade a truncated path');
  const equal = (a: Medium, b: Medium) =>
    a.kind === b.kind && (a.kind === 'air' || (b.kind !== 'air' && a.materialId === b.materialId));
  const validMedium = (medium: Medium) =>
    ['air', 'glass', 'fluid', 'opaque'].includes(medium.kind) &&
    (medium.kind === 'air' || !!medium.materialId);
  let current = path.initialMedium,
    previous = -Infinity;
  if (!validMedium(current) || current.kind === 'opaque')
    return refusal('unresolved', 'Ray starts in an opaque medium');
  for (const hit of path.interfaces) {
    if (
      !Number.isFinite(hit.tMetres) ||
      hit.tMetres < 0 ||
      hit.tMetres > path.endMetres ||
      !finiteVec(hit.outwardNormal, 3) ||
      Math.abs(Math.hypot(...hit.outwardNormal) - 1) > 1e-6 ||
      !validMedium(hit.before) ||
      !validMedium(hit.after)
    )
      return refusal('invalid-input', 'Invalid optical interface');
    if (
      hit.tMetres - previous <= separationMetres ||
      !equal(current, hit.before) ||
      equal(hit.before, hit.after) ||
      current.kind === 'opaque'
    )
      return refusal('unresolved', 'Ambiguous ordering or medium transition');
    current = hit.after;
    previous = hit.tMetres;
  }
  if (
    path.endKind === 'opaque'
      ? current.kind !== 'opaque' || previous !== path.endMetres
      : current.kind === 'opaque'
  )
    return refusal('unresolved', 'Opaque endpoint mismatch');
  return success(undefined);
}
