import type { Aabb, Vec3 } from '../contracts/common';

/** WebGPU texture copies align each four-byte pixel row to 256 bytes, including small/odd widths. */
export function textureCopyLayout(width: number, height: number) {
  if (![width, height].every((value) => Number.isSafeInteger(value) && value > 0))
    throw new Error('Positive integer image dimensions required');
  const rowBytes = width * 4,
    bytesPerRow = Math.ceil(rowBytes / 256) * 256,
    size = bytesPerRow * height;
  if (!Number.isSafeInteger(size)) throw new Error('Image byte size exceeds the integer range');
  return { rowBytes, bytesPerRow, size };
}

function compactRows(bytes: Uint8Array, width: number, height: number): Uint8Array<ArrayBuffer> {
  const layout = textureCopyLayout(width, height);
  if (bytes.byteLength < (height - 1) * layout.bytesPerRow + layout.rowBytes)
    throw new Error('Truncated texture rows');
  const result = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++)
    result.set(
      bytes.subarray(row * layout.bytesPerRow, row * layout.bytesPerRow + layout.rowBytes),
      row * layout.rowBytes,
    );
  return result;
}

/** Fresh, top-to-bottom RGBA bytes, without padding. The source and its alpha channel are preserved. */
export function unpackRgba(
  bytes: Uint8Array,
  width: number,
  height: number,
  format: 'rgba8unorm' | 'bgra8unorm',
): Uint8ClampedArray<ArrayBuffer> {
  if (format !== 'rgba8unorm' && format !== 'bgra8unorm') throw new Error('Unsupported capture format');
  const result = new Uint8ClampedArray(compactRows(bytes, width, height).buffer);
  if (format === 'bgra8unorm')
    for (let i = 0; i < result.length; i += 4) [result[i], result[i + 2]] = [result[i + 2], result[i]];
  return result;
}

export interface HeightSnapshot {
  readonly dims: readonly [number, number];
  readonly originMetres: Vec3;
  readonly dxMetres: number;
  readonly heights: Float32Array;
}
/** The r32float producer uses the same padded four-byte texel layout as PNG read-back. */
export function unpackHeights(bytes: Uint8Array, width: number, height: number): Float32Array {
  return new Float32Array(compactRows(bytes, width, height).buffer);
}

/** Match the renderer's cell-centred bilinear field, ignoring empty (-1) columns. No rest-level substitution. */
export function surfaceHeightAt(surface: HeightSnapshot, x: number, z: number): number | null {
  const [nx, nz] = surface.dims,
    dx = surface.dxMetres;
  if (
    x < surface.originMetres[0] ||
    z < surface.originMetres[2] ||
    x > surface.originMetres[0] + nx * dx ||
    z > surface.originMetres[2] + nz * dx
  )
    return null;
  const gx = (x - surface.originMetres[0]) / dx - 0.5,
    gz = (z - surface.originMetres[2]) / dx - 0.5;
  const ix = Math.floor(gx),
    iz = Math.floor(gz),
    fx = gx - ix,
    fz = gz - iz;
  let weight = 0,
    height = 0;
  for (let dz = 0; dz < 2; dz++)
    for (let dx = 0; dx < 2; dx++) {
      const cx = Math.min(nx - 1, Math.max(0, ix + dx)),
        cz = Math.min(nz - 1, Math.max(0, iz + dz));
      const h = surface.heights[cx + cz * nx],
        w = (dx ? fx : 1 - fx) * (dz ? fz : 1 - fz);
      if (!Number.isFinite(h) || h < 0 || w <= 0) continue;
      height += h * w;
      weight += w;
    }
  return weight > 0 ? height / weight : null;
}

/** Nearest ray/height crossing, at half a cell per march, then the tank floor, otherwise a miss. */
export function pickSurfaceOrFloor(
  origin: Vec3,
  direction: Vec3,
  tank: Aabb,
  surface: HeightSnapshot | null,
): Vec3 | null {
  if (![...origin, ...direction].every(Number.isFinite) || Math.hypot(...direction) === 0) return null;
  const length = Math.hypot(...direction),
    ray = direction.map((value) => value / length);
  let near = 0,
    far = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(ray[axis]) < 1e-12) {
      if (origin[axis] < tank.min[axis] || origin[axis] > tank.max[axis]) return null;
      continue;
    }
    const a = (tank.min[axis] - origin[axis]) / ray[axis],
      b = (tank.max[axis] - origin[axis]) / ray[axis];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  if (!(far >= near && far > 0)) return null;
  const point = (t: number): Vec3 => [origin[0] + ray[0] * t, origin[1] + ray[1] * t, origin[2] + ray[2] * t];
  if (surface && surface.dxMetres > 0 && Number.isFinite(surface.dxMetres)) {
    const difference = (t: number) => {
      const p = point(t),
        h = surfaceHeightAt(surface, p[0], p[2]);
      return h === null ? null : p[1] - h;
    };
    let previousT = near,
      previous = difference(near);
    for (let t = near; t <= far;) {
      const value = difference(t);
      if (value !== null && Math.abs(value) < 1e-10) return point(t);
      if (value !== null && previous !== null && value * previous < 0) {
        let lo = previousT,
          hi = t,
          sign = previous;
        for (let iteration = 0; iteration < 10; iteration++) {
          const mid = (lo + hi) / 2,
            v = difference(mid);
          if (v === null) break;
          if (v * sign <= 0) hi = mid;
          else {
            lo = mid;
            sign = v;
          }
        }
        return point((lo + hi) / 2);
      }
      previousT = t;
      previous = value;
      if (t === far) break;
      t = Math.min(far, t + surface.dxMetres * 0.5);
    }
  }
  if (Math.abs(ray[1]) < 1e-12) return null;
  const t = (tank.min[1] - origin[1]) / ray[1];
  if (t < near || t > far) return null;
  return point(t);
}
