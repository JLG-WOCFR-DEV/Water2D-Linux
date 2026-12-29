import { expect, it } from 'vitest';
import { createLiquidRuntimeFake } from '../src/next/liquid/fake';
import type { LiquidStatus } from '../src/next/liquid/api';
import { attachLoadingSource, loadingView, type LoadingView } from '../src/next/ui/Loading';

const manualSchedule = () => {
  const tasks: (() => void)[] = [];
  return {
    schedule: (task: () => void) => {
      tasks.push(task);
    },
    run: () => {
      tasks.shift()?.();
    },
  };
};

it('reports the fake loading stages in order, with monotone progress and one announcement per later stage', () => {
  const queue = manualSchedule(),
    source = createLiquidRuntimeFake({ schedule: queue.schedule });
  const views: LoadingView[] = [];
  let previous: LoadingView | null = null;
  const detach = attachLoadingSource(source, (status, progress) => {
    const view = loadingView(status, progress, previous, true);
    previous = view;
    views.push(view);
  });
  for (let index = 0; index < 5; index++) queue.run();
  detach();
  const progress = views.filter(
    (view): view is Extract<LoadingView, { kind: 'progress' }> => view.kind === 'progress',
  );
  const stages = progress.filter(
    (view, index) => index === 0 || view.stageText !== progress[index - 1].stageText,
  );
  expect(stages.map((view) => view.percent)).toEqual([0, 25, 50, 75, 100]);
  expect(stages.map((view) => view.announce)).toEqual([false, true, true, true, true]);
});

it('detaches both loading source subscriptions', () => {
  let progressDetached = 0,
    statusDetached = 0;
  const source = {
    status: () => ({ phase: 'loading' as const }) as LiquidStatus,
    onProgress: () => () => {
      progressDetached++;
    },
    subscribe: () => () => {
      statusDetached++;
    },
  };
  attachLoadingSource(source, () => {})();
  expect(progressDetached).toBe(1);
  expect(statusDetached).toBe(1);
});

it('shows the fault view when the pipelines stage fails', () => {
  const queue = manualSchedule(),
    source = createLiquidRuntimeFake({ schedule: queue.schedule, failAt: 'pipelines' });
  queue.run();
  queue.run();
  expect(loadingView(source.status(), null, null, true)).toEqual({ kind: 'fault' });
});

it('tells a scene that never opened from one that stopped', () => {
  const fault = { phase: 'fault', errorCode: 'gpu-error' } as LiquidStatus;
  expect(loadingView(fault, { stage: 'pipelines', fraction: 0.4 }, null, true)).toEqual({
    kind: 'fault',
    starting: true,
  });
  expect(loadingView(fault, { stage: 'ready', fraction: 1 }, null, true)).toEqual({ kind: 'fault' });
});

it('shows GPU-unavailable before loading and hides after ready', () => {
  const queue = manualSchedule(),
    source = createLiquidRuntimeFake({ schedule: queue.schedule });
  expect(loadingView(source.status(), null, null, false)).toEqual({ kind: 'gpu-unavailable' });
  for (let index = 0; index < 5; index++) queue.run();
  expect(loadingView(source.status(), null, null, true)).toEqual({ kind: 'hidden' });
});

import { describe as describeFault, it as itFault, expect as expectFault } from 'vitest';
describeFault('P15 typed GPU faults', () => {
  itFault('tells a browser without WebGPU from a card that refuses, and sends a lost device to retry', () => {
    const fault = (errorCode: string) => ({ phase: 'fault', errorCode }) as never;
    for (const code of ['adapter-unavailable', 'device-request-failed', 'context-unavailable'])
      expectFault(loadingView(fault(code), null, null, true)).toEqual({ kind: 'gpu-refused' });
    expectFault(loadingView(fault('webgpu-unavailable'), null, null, true)).toEqual({
      kind: 'gpu-unavailable',
    });
    for (const code of ['device-lost', 'gpu-error', 'initialization-failed'])
      expectFault(loadingView(fault(code), null, null, true)).toEqual({ kind: 'fault' });
  });
});
