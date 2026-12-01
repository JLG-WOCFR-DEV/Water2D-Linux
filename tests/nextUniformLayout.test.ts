import { expect, it } from 'vitest';
import { uniformLayout, type UniformParamDef } from '../src/next/params/uniformLayout';
import { uniformParams } from '../src/next/params';

it('matches portable scalar/vector/matrix offsets, including a scalar in the vec3 tail', () => {
  const layout = uniformLayout('LayoutProbe', uniformParams);
  expect(layout.fields.map((field) => field.offset)).toEqual([0, 8, 16, 28, 32, 48, 112]);
  expect(layout.size).toBe(128);
});
it('pads a scalar uniform struct to 16 bytes and keeps the legacy scan count at byte zero', () => {
  const layout = uniformLayout('GridScanParams', uniformParams);
  const bytes = layout.encode({ 'scan.count': 513 });
  expect([...new Uint32Array(bytes.buffer)]).toEqual([513, 0, 0, 0]);
  expect(layout.wgsl).toContain('@align(16) count: u32');
});
it('refuses truncation, overflow, missing and unknown integer values', () => {
  const layout = uniformLayout('GridScanParams', uniformParams);
  for (const count of [-1, 0.5, 4294967296, NaN])
    expect(() => layout.encode({ 'scan.count': count })).toThrow();
  expect(() => layout.encode({})).toThrow('component');
  expect(() => layout.encode({ 'scan.count': 1, unexpected: 2 })).toThrow('Unknown');
});
it('refuses finite JS numbers that overflow f32 and incorrect vector lengths', () => {
  const layout = uniformLayout('Probe', [
    { id: 'vector', uniform: { struct: 'Probe', field: 'vector', type: 'vec2f' } },
  ]);
  expect(() => layout.encode({ vector: [1, 2, 3] })).toThrow('component');
  expect(() => layout.encode({ vector: [1e100, 2] })).toThrow('float');
  expect(() => layout.encode({ vector: Array<number>(2) })).toThrow('Non-finite');
});
it('refuses duplicate ids and duplicate WGSL fields', () => {
  const base: UniformParamDef = { id: 'x', uniform: { struct: 'Probe', field: 'x', type: 'u32' } };
  expect(() => uniformLayout('Probe', [base, base])).toThrow('duplicate');
  expect(() => uniformLayout('Probe', [base, { ...base, id: 'y' }])).toThrow('duplicate');
});
it('packs signed boundaries and keeps matrix columns in their declared order', () => {
  const layout = uniformLayout('Probe', [
    { id: 'integer', uniform: { struct: 'Probe', field: 'integer', type: 'i32' } },
    { id: 'matrix', uniform: { struct: 'Probe', field: 'matrix', type: 'mat4x4f' } },
  ]);
  const data = layout.encode({ integer: -2147483648, matrix: Array.from({ length: 16 }, (_, i) => i + 0.5) });
  expect(new DataView(data.buffer).getInt32(0, true)).toBe(-2147483648);
  expect([...new Float32Array(data.buffer, 16, 16)]).toEqual(Array.from({ length: 16 }, (_, i) => i + 0.5));
});
