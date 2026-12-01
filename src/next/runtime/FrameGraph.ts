import { refusal, success, type Result } from '../contracts/common';

export type FrameGraphResource =
  | { readonly id: string; readonly kind: 'imported' }
  | { readonly id: string; readonly kind: 'buffer' }
  | { readonly id: string; readonly kind: 'transient-texture'; readonly descriptor: GPUTextureDescriptor };
export interface FrameGraphPassInfo {
  readonly id: string;
  readonly profileLabel: string;
  readonly reads: readonly string[];
  readonly writes: readonly string[];
}
export interface FrameGraphPass<Context> extends FrameGraphPassInfo {
  /** Synchronous encoding only. All declared reads must already be initialized. */
  readonly encode: (context: Context, pass: FrameGraphPassInfo) => void;
}
export interface TransientTextureLifetime {
  readonly resourceId: string;
  readonly slot: number;
  readonly firstPass: number;
  /** Inclusive; an exported output remains live at passes.length. */
  readonly lastPass: number;
}
export interface TransientTextureSlot {
  readonly slot: number;
  readonly descriptor: GPUTextureDescriptor;
  readonly resourceIds: readonly string[];
}
export interface FrameGraphPlan<Context> {
  readonly passes: readonly FrameGraphPassInfo[];
  readonly outputs: readonly string[];
  readonly culledPassIds: readonly string[];
  readonly textureLifetimes: readonly TransientTextureLifetime[];
  readonly textureSlots: readonly TransientTextureSlot[];
  /** Encodes, never submits, publishes or releases leases. Failure cannot undo encoded commands. */
  encode(context: Context): Result<void>;
}

type TexturePlan = { descriptor: GPUTextureDescriptor; signature: string };
const validId = (id: string): boolean => typeof id === 'string' && id.length > 0 && id.trim() === id;
const positiveInteger = (value: number): boolean => Number.isSafeInteger(value) && value > 0;

function texturePlan(descriptor: GPUTextureDescriptor): Result<TexturePlan> {
  if (!descriptor || !descriptor.size || typeof descriptor.size !== 'object') {
    return refusal('invalid-input', 'Missing transient texture descriptor or extent');
  }
  const extent = descriptor.size;
  const size = Array.isArray(extent)
    ? [extent[0], extent[1] ?? 1, extent[2] ?? 1]
    : [extent.width, extent.height ?? 1, extent.depthOrArrayLayers ?? 1];
  const dimension = descriptor.dimension ?? '2d';
  const mipLevelCount = descriptor.mipLevelCount ?? 1;
  const sampleCount = descriptor.sampleCount ?? 1;
  const viewFormats = Array.from(descriptor.viewFormats ?? []);
  if (
    !size.every(positiveInteger) ||
    !positiveInteger(descriptor.usage) ||
    !positiveInteger(mipLevelCount) ||
    !positiveInteger(sampleCount) ||
    !['1d', '2d', '3d'].includes(dimension) ||
    !validId(descriptor.format) ||
    viewFormats.some((format) => !validId(format)) ||
    (dimension === '1d' && (size[1] !== 1 || size[2] !== 1 || sampleCount !== 1)) ||
    (dimension === '3d' && sampleCount !== 1) ||
    mipLevelCount > Math.floor(Math.log2(Math.max(size[0], size[1], dimension === '3d' ? size[2] : 1))) + 1
  ) {
    return refusal('invalid-input', 'Invalid transient texture shape, usage, format, mips or samples');
  }
  // Exact compatibility is deliberately conservative: no usage widening or format reinterpretation.
  const frozenDescriptor = Object.freeze({
    size: Object.freeze({ width: size[0], height: size[1], depthOrArrayLayers: size[2] }),
    dimension,
    mipLevelCount,
    sampleCount,
    // WebGPU's declaration uses a mutable array although its descriptor is input-only.
    format: descriptor.format,
    usage: descriptor.usage,
    viewFormats: Object.freeze(viewFormats) as GPUTextureFormat[],
  });
  return success({
    descriptor: frozenDescriptor,
    signature: JSON.stringify([
      dimension,
      ...size,
      mipLevelCount,
      sampleCount,
      descriptor.format,
      descriptor.usage,
      viewFormats,
    ]),
  });
}

/** Single-assignment logical resources: version a resource ID to express another write.
 * This planner performs no GPU allocation. An alias slot is private to ONE execution/encoder;
 * its owner must remain leased through submitted-work completion and all external borrows.
 * Outputs are pinned; imported/publication resources never alias. Overlapping frames must
 * acquire distinct owners until their submission fences and leases have completed. */
export class FrameGraph<Context> {
  constructor(
    private readonly definition: {
      readonly resources: readonly FrameGraphResource[];
      readonly passes: readonly FrameGraphPass<Context>[];
    },
  ) {}

  compile(outputs: readonly string[]): Result<FrameGraphPlan<Context>> {
    if (
      !this.definition ||
      !Array.isArray(this.definition.resources) ||
      !Array.isArray(this.definition.passes) ||
      !Array.isArray(outputs) ||
      outputs.length === 0 ||
      new Set(outputs).size !== outputs.length
    ) {
      return refusal('invalid-input', 'Graph requires resource/pass arrays and distinct nonempty outputs');
    }
    const resources = new Map<string, FrameGraphResource>();
    const textures = new Map<string, TexturePlan>();
    for (const resource of this.definition.resources) {
      if (!resource || !validId(resource.id) || resources.has(resource.id)) {
        return refusal('invalid-input', 'Resource IDs must be distinct and nonempty');
      }
      if (resource.kind === 'transient-texture') {
        const plan = texturePlan(resource.descriptor);
        if (!plan.ok) return plan;
        textures.set(resource.id, plan.value);
      } else if (resource.kind !== 'imported' && resource.kind !== 'buffer')
        return refusal('invalid-input', 'Unknown resource kind');
      resources.set(resource.id, resource);
    }
    const passes: FrameGraphPass<Context>[] = [];
    const passIds = new Set<string>();
    const writers = new Map<string, number>();
    for (const pass of this.definition.passes) {
      if (
        !pass ||
        !validId(pass.id) ||
        !validId(pass.profileLabel) ||
        passIds.has(pass.id) ||
        typeof pass.encode !== 'function' ||
        !Array.isArray(pass.reads) ||
        !Array.isArray(pass.writes) ||
        new Set(pass.reads).size !== pass.reads.length ||
        new Set(pass.writes).size !== pass.writes.length
      ) {
        return refusal(
          'invalid-input',
          'Pass requires distinct ID, profiling label, reads/writes and encoder',
        );
      }
      passIds.add(pass.id);
      for (const id of [...pass.reads, ...pass.writes]) {
        if (!validId(id) || !resources.has(id))
          return refusal('invalid-input', `Undeclared resource ${id} in ${pass.id}`);
      }
      for (const id of pass.writes) {
        if (resources.get(id)!.kind === 'imported' || writers.has(id)) {
          return refusal(
            'invalid-input',
            `Ambiguous write to ${id}; imported inputs are read-only and resources have one writer`,
          );
        }
        writers.set(id, passes.length);
      }
      passes.push(
        Object.freeze({
          id: pass.id,
          profileLabel: pass.profileLabel,
          reads: Object.freeze([...pass.reads]),
          writes: Object.freeze([...pass.writes]),
          encode: pass.encode,
        }),
      );
    }
    const dependencies = passes.map(() => new Set<number>());
    const dependents = passes.map(() => new Set<number>());
    for (let index = 0; index < passes.length; index++) {
      for (const id of passes[index].reads) {
        const writer = writers.get(id);
        if (writer === undefined) {
          if (resources.get(id)!.kind !== 'imported')
            return refusal('invalid-input', `Undefined read of ${id} in ${passes[index].id}`);
        } else {
          dependencies[index].add(writer);
          dependents[writer].add(index);
        }
      }
    }
    // Validate the full graph, including culled branches. Ties follow declaration order.
    const incoming = dependencies.map((edges) => edges.size);
    const order: number[] = [];
    const ready = incoming.flatMap((count, index) => (count === 0 ? [index] : []));
    while (ready.length) {
      const index = ready.shift()!;
      order.push(index);
      for (const next of dependents[index]) {
        if (--incoming[next] === 0) {
          ready.push(next);
          ready.sort((a, b) => a - b);
        }
      }
    }
    if (order.length !== passes.length)
      return refusal('invalid-input', 'Frame graph contains a dependency cycle');
    const needed = new Set<number>();
    const pending: number[] = [];
    for (const id of outputs) {
      if (!validId(id) || !resources.has(id)) return refusal('invalid-input', `Undeclared output ${id}`);
      const writer = writers.get(id);
      if (writer === undefined && resources.get(id)!.kind !== 'imported') {
        return refusal('invalid-input', `Output ${id} is uninitialized`);
      }
      if (writer !== undefined) pending.push(writer);
    }
    while (pending.length) {
      const index = pending.pop()!;
      if (needed.has(index)) continue;
      needed.add(index);
      pending.push(...dependencies[index]);
    }
    const ordered = order.filter((index) => needed.has(index)).map((index) => passes[index]);
    const live = new Map<string, { firstPass: number; lastPass: number }>();
    ordered.forEach((pass, index) => {
      for (const id of [...pass.reads, ...pass.writes]) {
        if (!textures.has(id)) continue;
        const lifetime = live.get(id);
        if (lifetime) lifetime.lastPass = index;
        else live.set(id, { firstPass: index, lastPass: index });
      }
    });
    for (const id of outputs) {
      const lifetime = live.get(id);
      if (lifetime) lifetime.lastPass = ordered.length;
    }
    const slots: {
      slot: number;
      descriptor: GPUTextureDescriptor;
      signature: string;
      lastPass: number;
      resourceIds: string[];
    }[] = [];
    const textureLifetimes: TransientTextureLifetime[] = [];
    for (const [resourceId, lifetime] of [...live].sort((a, b) => a[1].firstPass - b[1].firstPass)) {
      const texture = textures.get(resourceId)!;
      let slot = slots.find(
        (candidate) => candidate.signature === texture.signature && candidate.lastPass < lifetime.firstPass,
      );
      if (!slot) {
        slot = {
          slot: slots.length,
          descriptor: texture.descriptor,
          signature: texture.signature,
          lastPass: lifetime.lastPass,
          resourceIds: [],
        };
        slots.push(slot);
      }
      slot.lastPass = lifetime.lastPass;
      slot.resourceIds.push(resourceId);
      textureLifetimes.push(Object.freeze({ resourceId, slot: slot.slot, ...lifetime }));
    }
    const info = ordered.map((pass) =>
      Object.freeze({ id: pass.id, profileLabel: pass.profileLabel, reads: pass.reads, writes: pass.writes }),
    );
    return success(
      Object.freeze({
        passes: Object.freeze(info),
        outputs: Object.freeze([...outputs]),
        culledPassIds: Object.freeze(
          passes.filter((_pass, index) => !needed.has(index)).map((pass) => pass.id),
        ),
        textureLifetimes: Object.freeze(textureLifetimes),
        textureSlots: Object.freeze(
          slots.map((slot) =>
            Object.freeze({
              slot: slot.slot,
              descriptor: slot.descriptor,
              resourceIds: Object.freeze(slot.resourceIds),
            }),
          ),
        ),
        encode: (context: Context): Result<void> => {
          for (let index = 0; index < ordered.length; index++) {
            try {
              const value: unknown = ordered[index].encode(context, info[index]);
              if (value && typeof value === 'object' && 'then' in value) {
                // A contract-violating async callback may reject after this synchronous
                // Result is returned. Observe it so it cannot become an unhandled rejection.
                void Promise.resolve(value).catch(() => undefined);
                return refusal('faulted', `Pass ${ordered[index].id} returned an asynchronous encoder`);
              }
            } catch (error) {
              return refusal(
                'faulted',
                `Pass ${ordered[index].id} failed: ${error instanceof Error ? error.message : String(error)}`,
              );
            }
          }
          return success(undefined);
        },
      }),
    );
  }
}
