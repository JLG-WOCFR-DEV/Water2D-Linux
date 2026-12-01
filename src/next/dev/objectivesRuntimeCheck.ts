import { LiquidRuntime } from '../liquid/runtime';
import { productBaseScene } from '../liquid/productTank';
import type { ApicTier } from '../liquid/apic/layout';
import type { ObjectiveReading, ObjectiveSpec } from '../liquid/objectives/model';
import { take } from './timeCheck';

/** Real rendered runtime, including loading subscription, single-flight, pause, seek and unsubscribe. */
export async function objectivesRuntimeCheck(tier: ApicTier) {
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  const scene = productBaseScene(),
    runtime = new LiquidRuntime({ canvas, scene, tier });
  runtime.resize(320, 180, 1);
  const q: ObjectiveSpec = {
    kind: 'max-height',
    parameters: { materialId: null, regionMetres: scene.tank.bounds },
  };
  const internal = runtime as unknown as {
    objectiveFrame: number;
    objectiveFlight: boolean;
    objectiveResult: { frame: number } | null;
  };
  const seen: (ObjectiveReading & { frame: number; age: number })[] = [];
  let off = runtime.subscribeObjective(q, (r) =>
    seen.push({
      ...r,
      frame: internal.objectiveFrame,
      age: internal.objectiveFrame - internal.objectiveResult!.frame,
    }),
  );
  const until = async (predicate: () => boolean) => {
    for (let frame = 0; frame < 1800; frame++) {
      if (runtime.status().phase === 'fault') throw new Error(runtime.status().error ?? 'Runtime fault');
      if (predicate()) return;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
    throw new Error('Runtime objective did not settle within 1800 frames');
  };
  try {
    await runtime.start();
    take(runtime.setTime({ paused: true }));
    await until(() => seen.length >= 4);
    const paused = seen.slice();
    take(runtime.setTime({ paused: false }));
    await until(() => runtime.status().tick >= 240);
    take(runtime.setTime({ paused: true }));
    off();
    await until(() => !internal.objectiveFlight);
    // The explicit request below and its immediate retry must both remain nonblocking/busy.
    internal.objectiveResult = null;
    const first = runtime.evaluate(q),
      second = runtime.evaluate(q);
    take(runtime.rewind(1));
    const restoredTick = runtime.status().tick;
    await until(() => !internal.objectiveFlight);
    const seenAtRewind = seen.length;
    off = runtime.subscribeObjective(q, (r) =>
      seen.push({
        ...r,
        frame: internal.objectiveFrame,
        age: internal.objectiveFrame - internal.objectiveResult!.frame,
      }),
    );
    await until(() => seen.length > seenAtRewind);
    const restored = seen.at(-1)!;
    off();
    await until(() => !internal.objectiveFlight);
    const count = seen.length,
      frame = internal.objectiveFrame;
    await until(() => internal.objectiveFrame >= frame + 8);
    const after = runtime.evaluate(q); // expired cache must start a fresh transfer
    const passed =
      !first.ok &&
      first.code === 'busy' &&
      !second.ok &&
      second.code === 'busy' &&
      paused.every((r) => r.tick === 0) &&
      restored.tick === restoredTick &&
      seen.every((r) => r.age <= 1) &&
      seen.length === count &&
      !after.ok &&
      after.code === 'busy';
    await until(() => !internal.objectiveFlight);
    return {
      passed,
      pausedReadings: paused.length,
      maxPublishedFrameAge: Math.max(...seen.map((r) => r.age)),
      restoredTick,
      restored,
      first,
      second,
      seen,
      unsubscribedQuiet: seen.length === count,
      protocol: '320×180 real renderer, 65k; no cadence/cost claim',
    };
  } finally {
    off();
    runtime.dispose();
    canvas.remove();
  }
}
