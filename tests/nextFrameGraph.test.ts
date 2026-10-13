import { describe, expect, it, vi } from 'vitest';
import { FrameGraph, type FrameGraphPass, type FrameGraphResource } from '../src/next/runtime/FrameGraph';
import { createFivePassDemoGraph, type FivePassDemoContext } from '../src/next/runtime/FrameGraphDemo';
import type { Result } from '../src/next/contracts/common';

const take = <T>(result: Result<T>): T => { if (!result.ok) throw new Error(result.detail); return result.value; };
const code = <T>(result: Result<T>) => result.ok ? 'success' : result.code;
const descriptor = (overrides: Partial<GPUTextureDescriptor> = {}): GPUTextureDescriptor => ({
  size: [4, 4, 1], format: 'r32float', usage: 13, ...overrides,
});
const texture = (id: string, overrides: Partial<GPUTextureDescriptor> = {}): FrameGraphResource => ({
  id, kind: 'transient-texture', descriptor: descriptor(overrides),
});
const pass = (id: string, reads: string[], writes: string[], encode: FrameGraphPass<string[]>['encode'] =
  (context, info) => { context.push(info.id); }): FrameGraphPass<string[]> => ({ id, reads, writes, profileLabel: `next.${id}`, encode });
const graph = (resources: FrameGraphResource[], passes: FrameGraphPass<string[]>[]) => new FrameGraph({ resources, passes });

describe('next minimal frame graph', () => {
  it('orders producers before consumers regardless of declaration order and encodes only output dependencies', () => {
    const unused = vi.fn();
    const plan = take(graph([{ id: 'input', kind: 'imported' }, texture('a'), texture('b'), texture('unused')], [
      pass('finish', ['a'], ['b']), pass('dead', ['input'], ['unused'], unused), pass('start', ['input'], ['a']),
    ]).compile(['b']));
    expect(plan.passes.map(pass => pass.id)).toEqual(['start', 'finish']);
    expect(plan.culledPassIds).toEqual(['dead']);
    expect(plan.textureLifetimes.map(lifetime => lifetime.resourceId)).toEqual(['a', 'b']);
    const encoded: string[] = [];
    expect(code(plan.encode(encoded))).toBe('success');
    expect(encoded).toEqual(['start', 'finish']);
    expect(unused).not.toHaveBeenCalled();
  });

  it('uses declaration order to break ties deterministically across repeated compilations', () => {
    const definition = graph([texture('a'), texture('b'), texture('out')], [
      pass('second-name', [], ['b']), pass('first-name', [], ['a']), pass('combine', ['a', 'b'], ['out']),
    ]);
    for (let i = 0; i < 4; i++) {
      expect(take(definition.compile(['out'])).passes.map(pass => pass.id)).toEqual(['second-name', 'first-name', 'combine']);
    }
  });

  it('schedules produced buffers without planning texture aliases for them', () => {
    const plan = take(graph([{ id: 'buffer', kind: 'buffer' }, texture('out')], [
      pass('consume', ['buffer'], ['out']), pass('produce', [], ['buffer']),
    ]).compile(['out']));
    expect(plan.passes.map(pass => pass.id)).toEqual(['produce', 'consume']);
    expect(plan.textureLifetimes.map(lifetime => lifetime.resourceId)).toEqual(['out']);
  });

  it('retains every producer of multiple outputs and permits an imported output with no passes', () => {
    const definition = graph([{ id: 'input', kind: 'imported' }, texture('a'), texture('b')], [
      pass('a', [], ['a']), pass('b', [], ['b']),
    ]);
    expect(take(definition.compile(['a', 'b'])).passes).toHaveLength(2);
    const imported = take(definition.compile(['input']));
    expect(imported.passes).toHaveLength(0);
    expect(imported.textureSlots).toHaveLength(0);
    expect(imported.culledPassIds).toEqual(['a', 'b']);
  });

  it('rejects undefined reads and undeclared reads even on branches that would be culled', () => {
    expect(code(graph([texture('a'), texture('out')], [
      pass('dead', ['a'], []), pass('keep', [], ['out']),
    ]).compile(['out']))).toBe('invalid-input');
    expect(code(graph([texture('out')], [pass('keep', ['unknown'], ['out'])]).compile(['out']))).toBe('invalid-input');
  });

  it('rejects multiple writers, writes to imported resources and in-place read/write cycles', () => {
    expect(code(graph([texture('a')], [pass('one', [], ['a']), pass('two', [], ['a'])]).compile(['a']))).toBe('invalid-input');
    expect(code(graph([{ id: 'input', kind: 'imported' }], [pass('write', [], ['input'])]).compile(['input']))).toBe('invalid-input');
    expect(code(graph([texture('a')], [pass('self', ['a'], ['a'])]).compile(['a']))).toBe('invalid-input');
  });

  it('rejects multi-pass cycles including a cycle outside the requested output branch', () => {
    const result = graph([texture('a'), texture('b'), texture('out')], [
      pass('one', ['b'], ['a']), pass('two', ['a'], ['b']), pass('keep', [], ['out']),
    ]).compile(['out']);
    expect(result).toMatchObject({ ok: false, code: 'invalid-input', detail: expect.stringContaining('cycle') });
  });

  it('rejects missing, duplicate or uninitialized outputs and malformed declarations', () => {
    const definition = graph([texture('a')], [pass('one', [], ['a'])]);
    for (const outputs of [[], ['missing'], ['a', 'a']]) expect(code(definition.compile(outputs))).toBe('invalid-input');
    expect(code(graph([texture('a')], []).compile(['a']))).toBe('invalid-input');
    expect(code(graph([texture('a'), texture('a')], []).compile(['a']))).toBe('invalid-input');
    expect(code(graph([texture(' a ')], []).compile([' a ']))).toBe('invalid-input');
    expect(code(graph([texture('a')], [pass('one', [], ['a', 'a'])]).compile(['a']))).toBe('invalid-input');
    expect(code(graph([texture('a')], [pass('same', [], ['a']), pass('same', ['a'], [])]).compile(['a']))).toBe('invalid-input');
    expect(code(graph([texture('a')], [{ ...pass('one', [], ['a']), profileLabel: '' }]).compile(['a']))).toBe('invalid-input');
  });

  it('aliases only identical textures with strictly separated inclusive lifetimes', () => {
    const plan = take(graph(['a', 'b', 'c', 'out'].map(id => texture(id)), [
      pass('one', [], ['a']), pass('two', ['a'], ['b']), pass('three', ['b'], ['c']), pass('four', ['c'], ['out']),
    ]).compile(['out']));
    expect(plan.textureLifetimes).toEqual([
      { resourceId: 'a', slot: 0, firstPass: 0, lastPass: 1 },
      { resourceId: 'b', slot: 1, firstPass: 1, lastPass: 2 },
      { resourceId: 'c', slot: 0, firstPass: 2, lastPass: 3 },
      { resourceId: 'out', slot: 1, firstPass: 3, lastPass: 4 },
    ]);
    expect(plan.textureSlots.map(slot => slot.resourceIds)).toEqual([['a', 'c'], ['b', 'out']]);
  });

  it('pins an early output so a later texture cannot overwrite it', () => {
    const definition = graph(['a', 'b', 'c', 'out'].map(id => texture(id)), [
      pass('one', [], ['a']), pass('two', ['a'], ['b']), pass('three', ['b'], ['c']), pass('four', ['c'], ['out']),
    ]);
    const plan = take(definition.compile(['a', 'out']));
    expect(plan.textureLifetimes.find(lifetime => lifetime.resourceId === 'a')).toMatchObject({ lastPass: 4 });
    expect(plan.textureSlots.find(slot => slot.resourceIds.includes('a'))!.resourceIds).toEqual(['a']);
    expect(plan.textureSlots).toHaveLength(3);
  });

  it('checks size, format, usage, dimension, sample count, mip count and view formats for alias compatibility', () => {
    const alternatives: Partial<GPUTextureDescriptor>[] = [
      { size: [8, 4, 1] }, { format: 'rgba8unorm' }, { usage: 4 }, { dimension: '3d' },
      { sampleCount: 4 }, { mipLevelCount: 2 }, { viewFormats: ['r32float'] },
    ];
    for (const override of alternatives) {
      const plan = take(graph([texture('a'), texture('b'), texture('c', override)], [
        pass('one', [], ['a']), pass('two', ['a'], ['b']), pass('three', ['b'], ['c']),
      ]).compile(['c']));
      expect(plan.textureSlots).toHaveLength(3);
    }
    const normalized = take(graph([texture('a'), texture('b'), texture('c', {
      size: { width: 4, height: 4 }, dimension: '2d', mipLevelCount: 1, sampleCount: 1, viewFormats: [],
    })], [pass('one', [], ['a']), pass('two', ['a'], ['b']), pass('three', ['b'], ['c'])]).compile(['c']));
    expect(normalized.textureSlots).toHaveLength(2);
  });

  it('rejects malformed texture extents and mip chains before execution', () => {
    for (const override of [{ size: [0, 4] }, { size: [NaN, 4] }, { usage: 0 }, { mipLevelCount: 9 },
      { dimension: '1d', size: [4, 4] }, { dimension: '3d', sampleCount: 4 }] as Partial<GPUTextureDescriptor>[]) {
      expect(code(graph([texture('a', override)], [pass('one', [], ['a'])]).compile(['a']))).toBe('invalid-input');
    }
  });

  it('snapshots declarations and exposes immutable profile labels, descriptors and lifetime plans', () => {
    const reads: string[] = [], writes = ['a'], size = [4, 4, 1];
    const definition = graph([texture('a', { size })], [pass('one', reads, writes)]);
    const plan = take(definition.compile(['a']));
    writes.push('missing'); size[0] = 128;
    expect(plan.passes[0].profileLabel).toBe('next.one');
    expect(plan.passes[0].writes).toEqual(['a']);
    expect(plan.textureSlots[0].descriptor.size).toEqual({ width: 4, height: 4, depthOrArrayLayers: 1 });
    expect(Object.isFrozen(plan.passes[0].writes)).toBe(true);
    expect(Object.isFrozen(plan.textureSlots[0].descriptor.size)).toBe(true);
    expect(Object.isFrozen(plan.textureLifetimes[0])).toBe(true);
  });

  it('stops encoding after a pass fails and never presents the partial encoder as successful', () => {
    const later = vi.fn();
    const plan = take(graph([texture('a'), texture('b')], [
      pass('one', [], ['a'], () => { throw new Error('lost owner'); }), pass('two', ['a'], ['b'], later),
    ]).compile(['b']));
    expect(plan.encode([])).toMatchObject({ ok: false, code: 'faulted', detail: expect.stringContaining('lost owner') });
    expect(later).not.toHaveBeenCalled();
  });

  it('rejects asynchronous encoding without beginning another pass or leaking a rejection', async () => {
    const later = vi.fn();
    const plan = take(graph([texture('a'), texture('b')], [
      pass('one', [], ['a'], () => Promise.reject(new Error('late failure'))), pass('two', ['a'], ['b'], later),
    ]).compile(['b']));
    expect(plan.encode([])).toMatchObject({ ok: false, code: 'faulted' });
    expect(later).not.toHaveBeenCalled();
    await new Promise(resolve => setTimeout(resolve, 0));
  });

  it('builds an executable five-pass GPU demo using two alias owners and profiler descriptors', () => {
    const pipeline = { getBindGroupLayout: vi.fn(() => ({})) } as unknown as GPUComputePipeline;
    const plan = take(createFivePassDemoGraph(pipeline));
    expect(plan.passes).toHaveLength(5);
    expect(plan.textureSlots.map(slot => slot.resourceIds)).toEqual([['a', 'c', 'output'], ['b', 'd']]);
    const computePass = { setPipeline: vi.fn(), setBindGroup: vi.fn(), dispatchWorkgroups: vi.fn(), end: vi.fn() };
    const beginComputePass = vi.fn(() => computePass);
    const profiling = vi.fn((_name: string) => undefined);
    const textures = new Map(['input', 'a', 'b', 'c', 'd', 'output'].map(id =>
      [id, { createView: vi.fn(() => ({})) } as unknown as GPUTexture]));
    const context = { device: { createBindGroup: vi.fn(() => ({})) }, encoder: { beginComputePass },
      textures, profiler: { computePassDescriptor: profiling } } as unknown as FivePassDemoContext;
    expect(code(plan.encode(context))).toBe('success');
    expect(profiling.mock.calls.map(call => call[0])).toEqual(plan.passes.map(pass => pass.profileLabel));
    expect(beginComputePass).toHaveBeenCalledTimes(5);
    expect(computePass.dispatchWorkgroups).toHaveBeenCalledTimes(5);
    expect(computePass.end).toHaveBeenCalledTimes(5);
    textures.delete('b');
    expect(code(plan.encode(context))).toBe('faulted');
  });
});
