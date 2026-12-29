/**
 * A4: progress of the longest loading stage, the compilation of the solver's and the renderer's pipelines (some 100
 * `create*PipelineAsync` calls). The count of a scene is only known once it has loaded; the previous load of the same
 * scene and tier gives it (browser storage, a convenience that may be absent), else a measured default.
 */

/** Pipelines compiled before the first image, 92 to 107 in five scenes on 29 December 2026; the solver's others follow it. */
export const DEFAULT_PIPELINE_COUNT = 100;
/** Share of the stage reached when the expected count is: the rest creeps towards 1 if a scene compiles more. */
const EXPECTED_SHARE = 0.92;

/** Monotonic in `resolved`, 0 at 0, EXPECTED_SHARE at `expected`, below 1 for any count. */
export function compileFraction(resolved: number, expected: number): number {
  const n = Math.max(0, resolved),
    e = Math.max(1, expected);
  return n <= e ? (EXPECTED_SHARE * n) / e : EXPECTED_SHARE + (1 - EXPECTED_SHARE) * (1 - e / n);
}

type PipelineFactory = 'createComputePipelineAsync' | 'createRenderPipelineAsync';
const FACTORIES: readonly PipelineFactory[] = ['createComputePipelineAsync', 'createRenderPipelineAsync'];

export interface CompileTracker {
  /** Pipelines resolved so far. */
  readonly resolved: number;
  /** Restores the device's own factories; later compilations (objectives, rewind) are not counted. */
  stop(): void;
}

/**
 * Counts the pipelines `device` resolves until `stop`, calling `onResolved` after each. The device's methods are
 * shadowed on the instance only and restored by `stop`; descriptors and results pass through unchanged.
 */
export function trackCompilation(device: GPUDevice, onResolved: (resolved: number) => void): CompileTracker {
  let resolved = 0,
    stopped = false;
  const target = device as unknown as Record<PipelineFactory, (descriptor: never) => Promise<unknown>>;
  const owned = FACTORIES.filter((name) => Object.hasOwn(target, name));
  const originals = FACTORIES.map((name) => target[name]);
  FACTORIES.forEach((name, index) => {
    const original = originals[index];
    target[name] = (descriptor: never) =>
      original.call(device, descriptor).then((pipeline) => {
        if (!stopped) {
          resolved++;
          onResolved(resolved);
        }
        return pipeline;
      });
  });
  return {
    get resolved() {
      return resolved;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      FACTORIES.forEach((name, index) => {
        if (owned.includes(name)) target[name] = originals[index];
        else delete (target as Partial<typeof target>)[name];
      });
    },
  };
}

const storageKey = (sceneId: string, tier: string) => `water2d.pipelines.${tier}.${sceneId}`;

export function readPipelineCount(
  storage: Pick<Storage, 'getItem'> | null,
  sceneId: string,
  tier: string,
): number {
  try {
    const value = Number(storage?.getItem(storageKey(sceneId, tier)));
    return Number.isInteger(value) && value > 0 && value < 10_000 ? value : DEFAULT_PIPELINE_COUNT;
  } catch {
    return DEFAULT_PIPELINE_COUNT;
  }
}

export function writePipelineCount(
  storage: Pick<Storage, 'setItem'> | null,
  sceneId: string,
  tier: string,
  count: number,
): void {
  try {
    if (count > 0) storage?.setItem(storageKey(sceneId, tier), String(count));
  } catch {
    /* private window, blocked storage */
  }
}

export function browserStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
