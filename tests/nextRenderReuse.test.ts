import { describe, expect, it } from 'vitest';
import { byFamily, passFamily, quantile } from '../src/next/liquid/pictureStats';
import { BindGroups, viewOf, type Binding } from '../src/next/render/core/reuse';

const texture = () => ({ createView: () => ({}) }) as unknown as GPUTexture;
const buffer = () => ({}) as GPUBuffer;
function groups() {
  let made = 0;
  const device = { createBindGroup: () => ({ made: ++made }) } as unknown as GPUDevice;
  return { kept: new BindGroups(device), made: () => made };
}
const pipeline = () => ({ getBindGroupLayout: () => ({}) }) as unknown as GPUComputePipeline;

describe('what the renderer keeps from one picture to the next', () => {
  it('sees a texture through one view, and its replacement through another', () => {
    const first = texture();
    expect(viewOf(first)).toBe(viewOf(first));
    expect(viewOf(texture())).not.toBe(viewOf(first));
  });

  it('makes a group again only for another pipeline, resource or part of a buffer', () => {
    const { kept, made } = groups(),
      [one, two] = [pipeline(), pipeline()],
      [a, b] = [buffer(), buffer()],
      view = viewOf(texture());
    const bind = (buffer: GPUBuffer, offset = 0): Binding[] => [
      [0, { buffer, offset, size: 16 }],
      [3, view],
    ];
    const group = kept.get(one, bind(a));
    expect(kept.get(one, bind(a))).toBe(group);
    expect(made()).toBe(1);
    kept.get(one, bind(b));
    kept.get(one, bind(a, 256));
    kept.get(one, [
      [0, { buffer: a, offset: 0, size: 32 }],
      [3, view],
    ]);
    kept.get(one, [
      [0, { buffer: a, offset: 0, size: 16 }],
      [3, viewOf(texture())],
    ]);
    kept.get(one, [
      [0, { buffer: a, offset: 0, size: 16 }],
      [4, view],
    ]);
    kept.get(one, bind(a).slice(0, 1));
    kept.get(two, bind(a));
    expect(made()).toBe(8);
    expect(kept.get(one, bind(a))).toBe(group);
  });

  it('forgets the oldest groups of a pipeline', () => {
    const { kept, made } = groups(),
      one = pipeline(),
      buffers = Array.from({ length: 9 }, buffer);
    for (const each of buffers) kept.get(one, [[0, { buffer: each }]]);
    kept.get(one, [[0, { buffer: buffers[8] }]]);
    expect(made()).toBe(9);
    kept.get(one, [[0, { buffer: buffers[0] }]]);
    expect(made()).toBe(10);
  });
});

describe('the measures of the expert mode', () => {
  it('gives the median and the slow tail', () => {
    const times = Array.from({ length: 100 }, (_, i) => 100 - i);
    expect(quantile(times, 0.5)).toBe(50);
    expect(quantile(times, 0.95)).toBe(95);
    expect(quantile([7], 0.95)).toBe(7);
    expect(quantile([], 0.5)).toBeNull();
    expect(times[0]).toBe(100); // left as given
  });

  it('gathers the passes by what they work for, the longest first', () => {
    expect(passFamily('render.composite')).toBe('picture');
    expect(passFamily('mg.smooth')).toBe('pressure');
    expect(passFamily('g2p')).toBe('transfer');
    const families = byFamily([
      { name: 'g2p', ms: 1 },
      { name: 'mg.smooth', ms: 2 },
      { name: 'p2g', ms: 3 },
    ]);
    expect(families).toEqual([
      { family: 'transfer', ms: 4 },
      { family: 'pressure', ms: 2 },
    ]);
  });
});
