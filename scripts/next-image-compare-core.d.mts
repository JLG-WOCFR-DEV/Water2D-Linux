export interface ImageTolerance {
  minSsim: number;
  maxMeanDeltaE: number;
  maxP95DeltaE: number;
  maxChangedRatio: number;
  changedDeltaE: number;
}
export interface ImageMetrics {
  ssim: number;
  meanDeltaE: number;
  p95DeltaE: number;
  changedRatio: number | null;
  includedPixels: number;
  totalPixels: number;
}
export function compareRgbaImages(input: {
  width: number;
  height: number;
  reference: ArrayLike<number>;
  candidate: ArrayLike<number>;
  mask?: ArrayLike<number>;
  background?: [number, number, number];
  tolerance?: ImageTolerance;
}):
  | { status: 'pass' | 'fail'; metrics: ImageMetrics; failures: string[] }
  | {
      status: 'unassessed';
      reason: string;
      metrics?: ImageMetrics;
      includedPixels?: number;
      totalPixels?: number;
    };
