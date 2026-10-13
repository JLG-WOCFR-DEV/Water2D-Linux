export interface GpuConformanceCase {
  readonly id: 'affine' | 'laplacian' | 'histogram';
  readonly input: Int32Array<ArrayBuffer>;
  readonly expected: Int32Array<ArrayBuffer>;
  readonly workgroups: number;
}

/** Independent integer oracles. Fixed sizes keep this a correctness smoke, not a benchmark. */
export function gpuConformanceCases(): readonly GpuConformanceCase[] {
  const affineInput = Int32Array.from({ length: 17 }, (_, index) => index - 8);
  const laplacianInput = Int32Array.from({ length: 17 }, (_, index) => index * index);
  const histogramInput = Int32Array.from({ length: 64 }, (_, index) => index % 7);
  return [
    { id: 'affine', input: affineInput,
      expected: Int32Array.from(affineInput, value => 2 * value + 3), workgroups: 1 },
    { id: 'laplacian', input: laplacianInput,
      expected: Int32Array.from({ length: 17 }, (_, index) => index === 0 || index === 16 ? 0 : 2),
      workgroups: 1 },
    { id: 'histogram', input: histogramInput, expected: Int32Array.from([19, 18, 18, 9]),
      workgroups: 2 },
  ];
}
