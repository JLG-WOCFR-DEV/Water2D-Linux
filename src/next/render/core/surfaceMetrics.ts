import type { Vec3 } from '../../contracts/common';

/**
 * Highest ghost-fluid interface of the last solved substep, published after the completed quantum.
 * r32float nx×nz in SI metres, -1 for empty columns (also after restore until a new quantum).
 * The source owns the texture lifetime; consumers never destroy it. Downward-gravity use only.
 */
export interface SurfaceHeightView {
  readonly texture: GPUTexture;
  /**
   * O3, rg32float: each column's water level at rest density from its particle count (−1 where unknown) and the open
   * area of its top cell (weight); read for calm water only.
   */
  readonly massTexture?: GPUTexture;
  readonly dims: readonly [number, number];
  readonly originMetres: Vec3;
  readonly dxMetres: number;
}
export interface SurfaceHeightSource {
  surfaceView(): SurfaceHeightView;
}

/** CPU contract double: the caller supplies an opaque texture token; this function allocates no GPU resource. */
export function createSurfaceHeightSourceFake(view: SurfaceHeightView): SurfaceHeightSource {
  if (
    !view.dims.every((value) => Number.isSafeInteger(value) && value > 0) ||
    !view.originMetres.every(Number.isFinite) ||
    !Number.isFinite(view.dxMetres) ||
    view.dxMetres <= 0
  )
    throw new Error('Invalid surface height metadata');
  const dims = [...view.dims] as const,
    originMetres = [...view.originMetres] as const,
    dxMetres = view.dxMetres,
    texture = view.texture;
  return { surfaceView: () => ({ texture, dims: [...dims], originMetres: [...originMetres], dxMetres }) };
}

export type PixelPoint = readonly [number, number];
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: ArrayLike<number>;
}

/** A gravity-aligned height field is meaningful only for a non-negligible downward vertical vector. */
export function heightSurfaceSupported(gravity: Vec3): boolean {
  return gravity.every(Number.isFinite) && gravity[1] <= -0.5 && gravity[0] === 0 && gravity[2] === 0;
}

/** Shrinks a convex visible-surface polygon to exactly half its projected area, before inspecting pixels. */
export function centralHalfPolygon(polygon: readonly PixelPoint[]): PixelPoint[] {
  if (polygon.length < 3 || polygon.some((point) => !point.every(Number.isFinite)))
    throw new Error('A finite surface polygon is required');
  const center = polygon.reduce(
    (sum, p) => [sum[0] + p[0] / polygon.length, sum[1] + p[1] / polygon.length],
    [0, 0],
  );
  return polygon.map((p) => [
    center[0] + (p[0] - center[0]) * Math.SQRT1_2,
    center[1] + (p[1] - center[1]) * Math.SQRT1_2,
  ]);
}

function inPolygon(x: number, y: number, polygon: readonly PixelPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i],
      b = polygon[j];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Debug 3 stores signed world normals as RGB = (n + 1) / 2, without tone mapping; black means no surface. */
export function normalAngleMetrics(image: RgbaImage, polygon: readonly PixelPoint[]) {
  if (
    !Number.isSafeInteger(image.width) ||
    !Number.isSafeInteger(image.height) ||
    image.width <= 0 ||
    image.height <= 0 ||
    image.data.length !== image.width * image.height * 4 ||
    polygon.length < 3
  )
    throw new Error('Invalid image or region');
  let samples = 0,
    excluded = 0,
    total = 0,
    maximum = 0;
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      if (!inPolygon(x + 0.5, y + 0.5, polygon)) continue;
      const offset = 4 * (x + image.width * y);
      const nx = image.data[offset] / 127.5 - 1,
        ny = image.data[offset + 1] / 127.5 - 1,
        nz = image.data[offset + 2] / 127.5 - 1;
      const length = Math.hypot(nx, ny, nz);
      // The validity check rejects background and malformed colours, never a normal based on its angle.
      if (!Number.isFinite(length) || Math.abs(length - 1) > 0.02 || image.data[offset + 3] !== 255) {
        excluded++;
        continue;
      }
      const degrees = (Math.acos(Math.max(-1, Math.min(1, ny / length))) * 180) / Math.PI;
      samples++;
      total += degrees;
      maximum = Math.max(maximum, degrees);
    }
  if (!samples) throw new Error('No valid normal in the prescribed region');
  return { samples, excluded, meanDegrees: total / samples, maxDegrees: maximum };
}

const linear = (byte: number) => {
  const value = byte / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
export function pixelLuminance(image: RgbaImage, point: PixelPoint): number {
  const x = Math.round(point[0]),
    y = Math.round(point[1]);
  if (x < 0 || y < 0 || x >= image.width || y >= image.height)
    throw new Error('Profile lies outside the capture');
  const offset = 4 * (x + image.width * y);
  return (
    0.2126 * linear(image.data[offset]) +
    0.7152 * linear(image.data[offset + 1]) +
    0.0722 * linear(image.data[offset + 2])
  );
}

/** Integer-pixel samples perpendicular to an independently specified waterline; keep the raw profile in the proof. */
export function luminanceProfile(
  image: RgbaImage,
  center: PixelPoint,
  normal: PixelPoint,
  radiusPixels: number,
): number[] {
  const length = Math.hypot(...normal);
  if (!(length > 0) || !Number.isSafeInteger(radiusPixels) || radiusPixels < 2)
    throw new Error('Invalid profile direction or extent');
  return Array.from({ length: 2 * radiusPixels + 1 }, (_, index) => {
    const offset = index - radiusPixels;
    return pixelLuminance(image, [
      center[0] + (normal[0] / length) * offset,
      center[1] + (normal[1] / length) * offset,
    ]);
  });
}

const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};
/** Linear crossing interpolation, using fixed endpoint plateaus. Flat/unbracketed profiles cannot pass. */
export function luminanceTransition(profile: readonly number[], lower = 0.05, upper = 0.95) {
  if (
    profile.length < 5 ||
    profile.some((value) => !Number.isFinite(value)) ||
    !(0 < lower && lower < upper && upper < 1)
  )
    throw new Error('Invalid luminance profile');
  const count = Math.max(2, Math.floor(profile.length / 5));
  const start = median(profile.slice(0, count)),
    end = median(profile.slice(-count));
  if (Math.abs(end - start) < 1 / 255) throw new Error('Insufficient waterline contrast');
  const normalized = profile.map((value) => (value - start) / (end - start));
  const crossing = (level: number) => {
    for (let i = 1; i < normalized.length; i++)
      if (normalized[i - 1] < level && normalized[i] >= level) {
        return i - 1 + (level - normalized[i - 1]) / (normalized[i] - normalized[i - 1]);
      }
    throw new Error('Waterline transition is not bracketed');
  };
  const first = crossing(lower),
    last = crossing(upper);
  if (last < first) throw new Error('Inconsistent waterline crossings');
  return { widthPixels: last - first, first, last, startLuminance: start, endLuminance: end, lower, upper };
}

/** A glass profile can also cross a refracted grout line: select the band nearest the geometric waterline. */
export function waterlineTransition(profile: readonly number[], expectedIndex: number) {
  if (
    !Number.isSafeInteger(expectedIndex) ||
    expectedIndex < 4 ||
    expectedIndex + 4 >= profile.length ||
    profile.some((value) => !Number.isFinite(value))
  )
    throw new Error('Invalid waterline profile');
  const start = median(profile.slice(expectedIndex - 4, expectedIndex - 1));
  const end = median(profile.slice(expectedIndex + 2, expectedIndex + 5));
  if (Math.abs(end - start) < 1 / 255) throw new Error('No measurable contrast at the geometric waterline');
  const normalized = profile.map((value) => (value - start) / (end - start));
  const crossings = (level: number) =>
    normalized
      .slice(1)
      .flatMap((value, index) =>
        normalized[index] < level && value >= level
          ? [index + (level - normalized[index]) / (value - normalized[index])]
          : [],
      );
  const upper = crossings(0.95);
  const bands = crossings(0.05)
    .flatMap((first) => {
      const last = upper.find((value) => value >= first);
      return last === undefined
        ? []
        : [
            {
              first,
              last,
              widthPixels: last - first,
              distanceFromExpected: Math.abs((first + last) / 2 - expectedIndex),
            },
          ];
    })
    .sort((a, b) => a.distanceFromExpected - b.distanceFromExpected);
  if (!bands.length || bands[0].distanceFromExpected > 4)
    throw new Error('No bracketed transition near the geometric waterline');
  return { ...bands[0], lower: 0.05, upper: 0.95, startLuminance: start, endLuminance: end, expectedIndex };
}
