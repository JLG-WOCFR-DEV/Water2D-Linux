import type { InkFieldBudget3D } from './inkField3d';
import type { InkProxyFrameInputs3D, InkProxyPublication3D } from './inkProxyProducer3d';

export const INK_GEOMETRY_PROFILE_3D = 'published-proxy-volume-v1' as const;
export const INK_GEOMETRY_STATUS_3D = { complete: 1, unsupported: 2, unresolved: 3, invalid: 4, faulted: 5 } as const;
export const INK_GEOMETRY_REASON_3D = { none: 0, budget: 1, matrix: 2, lip: 3, roots: 4, source: 5, publication: 6, stack: 7, input: 8, ordering: 9 } as const;
export const INK_GEOMETRY_ROLES_3D = { proxy: 1, tank: 2, guideRequired: 4, ambiguousWitness: 8, segmentLimit: 16 } as const;
export type InkGeometryReason3D = 'busy' | 'unsupported' | 'source-unavailable' | 'stale' | 'budget' | 'invalid' | 'faulted' | 'aborted';
export class InkGeometryError3D extends Error {
  constructor(readonly reason: InkGeometryReason3D) { super(reason); this.name = 'InkGeometryError3D'; }
}
export interface InkGeometryQuery3D {
  readonly p0: readonly [number, number, number]; readonly p1: readonly [number, number, number];
  readonly lambdaMin?: number; readonly lambdaMax?: number; readonly queryId?: number;
  /** Optional diagnostic quotas, individually bounded by the prepared profile. */
  readonly budgets?: readonly [nodes: number, leaves: number, components: number, roots: number];
}
export interface InkGeometryPlan3D {
  readonly capacity: number; readonly leafCount: number; readonly nodeCount: number; readonly height: number;
  readonly descriptorOffset: number; readonly nodeOffset: number; readonly packageBytes: number; readonly uniformBytes: number;
  readonly queryCapacity: number; readonly componentCapacity: number; readonly budgetScale: 1 | 2;
  readonly queryInputBytes: number; readonly queryOutputBytes: number; readonly queryStrideBytes: number;
  readonly residentBytes: number; readonly queryStageBytes: number;
}
export function inkGeometryResourcePlan3D(capacity: number, options: {queryCapacity?: number; budgetScale?: 1 | 2} = {}, alignment = 256): Readonly<InkGeometryPlan3D> {
  const queryCapacity = options.queryCapacity ?? 0, budgetScale = options.budgetScale ?? 1;
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 100000 || !Number.isSafeInteger(queryCapacity) || queryCapacity < 0 || queryCapacity > 64
    || ![1, 2].includes(budgetScale) || !Number.isSafeInteger(alignment) || alignment < 1) throw new InkGeometryError3D('invalid');
  const height = Math.ceil(Math.log2(capacity)), leafCount = 2 ** height, nodeCount = 2 * leafCount - 1;
  const descriptorOffset = 320, nodeOffset = descriptorOffset + 80 * capacity, packageBytes = nodeOffset + 32 * nodeCount;
  const uniformBytes = Math.ceil(128 / alignment) * alignment, componentCapacity = 512 * budgetScale;
  const queryInputBytes = 64 * queryCapacity, queryStrideBytes = 64 + 32 * componentCapacity, queryOutputBytes = queryStrideBytes * queryCapacity;
  return Object.freeze({capacity, height, leafCount, nodeCount, descriptorOffset, nodeOffset, packageBytes, uniformBytes, queryCapacity, componentCapacity, budgetScale,
    queryInputBytes, queryStrideBytes, queryOutputBytes, residentBytes: packageBytes + uniformBytes + 64 + queryInputBytes + queryOutputBytes, queryStageBytes: queryOutputBytes});
}
/** Caller supplies all other live, candidate and retired owners, including the proxy owner. */
export function checkInkGeometryBudget3D(plan: InkGeometryPlan3D, budget: InkFieldBudget3D, stageBytes = 0): void {
  const values = [budget.materialResidentBytes, budget.materialSimultaneousBytes, budget.otherResidentBytes, budget.otherSimultaneousBytes, stageBytes];
  if (values.some(v => !Number.isSafeInteger(v) || v < 0) || budget.materialSimultaneousBytes < budget.materialResidentBytes
    || budget.otherSimultaneousBytes < budget.otherResidentBytes) throw new InkGeometryError3D('invalid');
  if (budget.materialResidentBytes > 8 * 1024 * 1024 || budget.materialSimultaneousBytes > 16 * 1024 * 1024
    || budget.materialResidentBytes + budget.otherResidentBytes + plan.residentBytes > 32 * 1024 * 1024
    || budget.materialSimultaneousBytes + budget.otherSimultaneousBytes + plan.residentBytes + stageBytes > 64 * 1024 * 1024) throw new InkGeometryError3D('budget');
}
export function packInkGeometryQueries3D(plan: InkGeometryPlan3D, queries: readonly InkGeometryQuery3D[]): Uint32Array {
  if (queries.length < 1 || queries.length > plan.queryCapacity) throw new InkGeometryError3D('invalid');
  const words = new Uint32Array(16 * queries.length), floats = new Float32Array(words.buffer);
  queries.forEach((q, i) => {
    const lo = q.lambdaMin ?? 0, hi = q.lambdaMax ?? 1, id = q.queryId ?? i;
    const maxima = [1048576 * plan.budgetScale, 131072 * plan.budgetScale, plan.componentCapacity, 48];
    const budgets = q.budgets ?? maxima;
    if (q.p0.length !== 3 || q.p1.length !== 3 || ![...q.p0, ...q.p1, lo, hi].every(v => Number.isFinite(Math.fround(v)))
      || lo < 0 || hi > 1 || lo > hi || !Number.isSafeInteger(id) || id < 0 || id > 0xffffffff) throw new InkGeometryError3D('invalid');
    if (budgets.length !== 4 || budgets.some((v, j) => !Number.isSafeInteger(v) || v < 1 || v > maxima[j])) throw new InkGeometryError3D('invalid');
    floats.set([...q.p0, lo, ...q.p1, hi], 16 * i);
    words.set([1, id, 0, 0, ...budgets], 16 * i + 8);
  });
  return words;
}
export interface InkGeometryPublication3D {
  readonly profile: typeof INK_GEOMETRY_PROFILE_3D; readonly ownerGeneration: number; readonly geometryRevision: number;
  readonly packet: Readonly<InkProxyPublication3D>; readonly isCurrent: () => boolean;
  readonly liquidStatus: 'unresolved'; readonly visibilityStatus: 'not-evaluated';
}
export interface InkGeometryFrameHook3D {
  readonly preflight: (inputs: Readonly<InkProxyFrameInputs3D>) => unknown;
  readonly encode: (encoder: GPUCommandEncoder, packet: Readonly<InkProxyPublication3D>) => unknown;
  readonly submitted: (encoder: GPUCommandEncoder) => unknown;
}
export interface InkGeometryDiagnostics3D {
  readonly componentStatus: 'complete' | 'unsupported' | 'unresolved' | 'faulted';
  readonly liquidStatus: 'unresolved'; readonly visibilityStatus: 'not-evaluated'; readonly faultFlags: number;
  readonly words: Uint32Array; readonly publication: Readonly<InkGeometryPublication3D>;
}
