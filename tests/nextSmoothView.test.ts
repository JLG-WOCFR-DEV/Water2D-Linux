import { describe, expect, test } from 'vitest';
import { deviceThrough, StepQueue, type StepPiece } from '../src/next/liquid/apic/stepQueue';
import { FRAME_BUDGET_MS, SmoothView, SubmissionClock } from '../src/next/liquid/smoothView';

function recorder() {
  const log: string[] = [];
  const queue = {
    submit: (commands: Iterable<GPUCommandBuffer>) => log.push(`submit ${[...commands].join('+')}`),
    writeBuffer: (buffer: unknown, offset: number, data: ArrayBufferView, from = 0, size?: number) => {
      const values = Array.from(data as unknown as ArrayLike<number>);
      log.push(`write ${String(buffer)}@${offset} ${values.slice(from, size && from + size).join()}`);
    },
    writeTexture: () => log.push('texture'),
    onSubmittedWorkDone: () => Promise.resolve(undefined),
  } as unknown as GPUQueue;
  return { log, queue, steps: new StepQueue(queue) };
}
const piece = (name: string, kind = name) =>
  ({ commands: name as unknown as GPUCommandBuffer, kind }) satisfies StepPiece;
const buffer = 'b' as unknown as GPUBuffer;

describe('a batch submitted in pieces', () => {
  test('a write asked while pieces wait lands after the last one, with the values it had then', () => {
    const { log, steps } = recorder();
    steps.writeBuffer(buffer, 0, new Uint8Array([1]));
    steps.hold([piece('p0'), piece('p1'), piece('p2')]);
    steps.advance(1);
    const values = new Uint8Array([7, 8, 9]);
    steps.writeBuffer(buffer, 4, values, 1, 2);
    values.fill(0); // the caller reuses its array
    steps.advance(1);
    expect(log).toEqual(['write b@0 1', 'submit p0', 'submit p1']);
    expect(steps.waiting.map((p) => p.kind)).toEqual(['p2']);
    steps.advance(5);
    expect(log.slice(3)).toEqual(['submit p2', 'write b@4 8,9']);
    steps.writeBuffer(buffer, 0, new Uint8Array([2]));
    expect(log.at(-1)).toBe('write b@0 2');
  });
  test('offset and size count the elements of a typed array', () => {
    const { log, steps } = recorder();
    steps.hold([piece('p')]);
    steps.writeBuffer(buffer, 0, new Uint32Array([1, 2, 3]), 1, 1);
    steps.finish();
    expect(log.at(-1)).toBe('write b@0 2,0,0,0');
  });
  test('any other submission first sends what waits, writes included', () => {
    const { log, steps } = recorder();
    steps.hold([piece('p0'), piece('p1')]);
    steps.writeBuffer(buffer, 0, new Uint8Array([3]));
    steps.submit(['read' as unknown as GPUCommandBuffer]);
    expect(log).toEqual(['submit p0+p1', 'write b@0 3', 'submit read']);
    steps.hold([piece('q')]);
    steps.hold([piece('r')]);
    expect(log.at(-1)).toBe('submit q');
    steps.drop();
    steps.finish();
    expect(log.at(-1)).toBe('submit q');
  });
  test('the solver sees the device it was given, its queue apart', () => {
    const { steps, log } = recorder();
    const device = {
      limits: { maxBufferSize: 5 },
      createBuffer(this: unknown) {
        return this === device ? 'made' : 'illegal invocation';
      },
      queue: null,
    } as unknown as GPUDevice;
    const through = deviceThrough(device, steps);
    expect(through.createBuffer({ size: 4, usage: 0 })).toBe('made');
    expect(through.createBuffer).toBe(through.createBuffer);
    expect(through.limits.maxBufferSize).toBe(5);
    through.queue.submit(['x' as unknown as GPUCommandBuffer]);
    expect(log).toEqual(['submit x']);
  });
});

/** A window of 30 pictures of the given interval and cost. */
const window = (view: SmoothView, interval: number, busy: number, quanta = 2) => {
  for (let i = 0; i < 30; i++) {
    view.observe(['whole'], busy);
    view.sample(interval, quanta);
  }
};
const KINDS = ['transfer', 'pressure 0', 'pressure 1', 'particles'];
function heavy(quantumMs = 12, full = 9, held = 5) {
  const view = new SmoothView();
  window(view, 50, 48);
  view.observe(KINDS, quantumMs);
  for (let i = 0; i < 80; i++) view.observe(KINDS, quantumMs);
  view.noteBatch(KINDS, 1);
  view.observe(['full'], full);
  view.observe(['held'], held);
  return view;
}

describe('the pace of heavy water', () => {
  test('stays off at 60 pictures a second, and when the card is not what is slow', () => {
    const fluid = new SmoothView();
    window(fluid, 16.7, 14);
    expect(fluid.active).toBe(false);
    window(fluid, 33, 6); // a slow page over an idle card
    expect(fluid.active).toBe(false);
    window(fluid, 50, 48);
    expect(fluid.active).toBe(true);
  });
  test('goes back to whole batches once the scene fits in real time, for good measure', () => {
    const view = heavy(12);
    window(view, 16.7, 0);
    expect(view.active).toBe(true); // 60 pictures a second, but in slow motion
    for (let i = 0; i < 80; i++) view.observe(KINDS, 1.2);
    view.noteBatch(KINDS, 1);
    for (let i = 0; i < 3; i++) window(view, 16.7, 0);
    expect(view.active).toBe(true);
    window(view, 16.7, 0);
    expect(view.active).toBe(false);
  });
  test('learns what the pieces cost', () => {
    const view = heavy(12);
    expect(view.cost(KINDS)).toBeCloseTo(12, 3);
    // Two pieces that cost 3 and 9: runs that hold one or the other tell them apart.
    for (let i = 0; i < 200; i++) {
      view.observe(KINDS.slice(0, 1), 3);
      view.observe(KINDS, 12);
    }
    expect(view.cost(KINDS.slice(0, 1))).toBeGreaterThan(2.9);
    expect(view.cost(KINDS.slice(0, 1))).toBeLessThan(3.2);
  });
  test('a still camera waits for two refreshes at most, a moving one gets short batches', () => {
    const view = heavy(12, 9, 5);
    expect(view.batch(4, false)).toBe(2); // 9 + 2 x 12 = 33 ms
    expect(view.batch(4, true)).toBe(2);
    expect(view.batch(1, false)).toBe(1);
    expect(view.batch(0, false)).toBe(0);
    expect(heavy(40).batch(4, false)).toBe(1); // it never stops the water
  });
  test('asks for fewer pixels only when they cost more than their share', () => {
    const view = heavy(30, 9, 9);
    expect(view.pixelIntervalMs(false)).toBeLessThan(1000 / 60); // however late the water is
    expect(view.pixelIntervalMs(true)).toBeGreaterThan(1000 / 55);
  });
  test('sends the pieces that fit, and one at least', () => {
    const view = heavy(12);
    expect(view.fit(KINDS, FRAME_BUDGET_MS)).toBe(4);
    expect(view.fit(KINDS, 6.5)).toBe(2);
    expect(view.fit(KINDS, -3)).toBe(1);
    expect(view.fit([], 10)).toBe(0);
  });
});

describe('a scene that nearly fits in a refresh', () => {
  test('keeps whole batches under a moving camera, and cuts them once it is clearly over', () => {
    const near = heavy(5.6, 5.4);
    window(near, 16.7, 0);
    expect([near.active, near.cuts]).toEqual([true, false]);
    const over = heavy(12);
    window(over, 33, 0);
    expect(over.cuts).toBe(true);
  });
  test('a doubled duration now and then hardly moves what is known', () => {
    const view = heavy(12);
    view.observe(KINDS, 400);
    expect(view.cost(KINDS)).toBeLessThan(15);
  });
});

test('submissions are timed end to end, together when their ends are seen in one look', async () => {
  let time = 0;
  const waiting: (() => void)[] = [],
    seen: [string, number][] = [];
  const clock = new SubmissionClock(
    () => new Promise<void>((resolve) => waiting.push(resolve)),
    (kinds, ms) => seen.push([kinds.join('+'), ms]),
    () => time,
  );
  const end = async (n: number, at: number) => {
    time = at;
    waiting[n]();
    await Promise.resolve();
  };
  clock.measure(['held']);
  time = 1;
  clock.measure(['a', 'b']);
  await end(0, 10);
  await end(1, 14);
  clock.measure(['held']);
  clock.measure(['c']);
  await end(2, 20);
  await end(3, 20.1);
  clock.measure(['full']);
  await end(4, 26);
  expect(seen).toEqual([
    ['held', 10],
    ['a+b', 4],
    ['held+c', expect.closeTo(6.1, 5)],
  ]);
});
