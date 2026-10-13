import { expect, it } from 'vitest';
import { gpuConformanceCases } from '../src/next/dev/gpuConformanceCases';

it('defines three distinct, bounded GPU cases with independently checked oracle values', () => {
  const cases = gpuConformanceCases();
  expect(cases.map(fixture => fixture.id)).toEqual(['affine', 'laplacian', 'histogram']);
  const affine = cases[0];
  expect([...affine.expected]).toEqual([...affine.input].map(value => 2 * value + 3));
  expect(affine.expected[0]).toBe(-13);
  expect(affine.expected[16]).toBe(19);
  const laplacian = cases[1];
  expect([...laplacian.expected]).toEqual([...laplacian.input].map((value, index, input) =>
    index === 0 || index === input.length - 1 ? 0 : input[index - 1] - 2 * value + input[index + 1]));
  const histogram = cases[2];
  const counted = Array.from({ length: 4 }, (_, bucket) =>
    [...histogram.input].filter(value => value % 4 === bucket).length);
  expect([...histogram.expected]).toEqual(counted);
  expect(counted.reduce((sum, count) => sum + count, 0)).toBe(64);
  expect(cases.every(fixture => fixture.input.length <= fixture.workgroups * 32)).toBe(true);
});
