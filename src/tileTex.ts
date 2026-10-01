/** Carrelage PBR généré une fois (albedo+roughness, normales). Répété en world. */
export const TILE_TEX_SIZE = 512;
export const TILE_WORLD = 96;

function hash21(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash21(ix, iy), b = hash21(ix + 1, iy);
  const c = hash21(ix, iy + 1), d = hash21(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export interface TileMaps {
  albedo: Uint8Array<ArrayBuffer>;
  normal: Uint8Array<ArrayBuffer>;
  size: number;
}

export interface Rgba8Mip {
  data: Uint8Array<ArrayBuffer>;
  size: number;
}

/** Préfiltre CPU : évite que le grain texel du carrelage scintille à distance. */
export function buildRgba8MipChain(
  base: Uint8Array<ArrayBuffer>,
  size: number,
  normalMap = false,
): Rgba8Mip[] {
  const n = Math.max(1, size | 0);
  if (base.length !== n * n * 4) throw new Error('texture RGBA8 invalide');
  const levels: Rgba8Mip[] = [{ data: base, size: n }];
  let prev = base;
  let prevSize = n;
  while (prevSize > 1) {
    const nextSize = Math.max(1, prevSize >> 1);
    const next = new Uint8Array(new ArrayBuffer(nextSize * nextSize * 4));
    for (let y = 0; y < nextSize; y++) {
      for (let x = 0; x < nextSize; x++) {
        let r = 0, g = 0, b = 0, a = 0;
        for (let oy = 0; oy < 2; oy++) {
          for (let ox = 0; ox < 2; ox++) {
            const sx = Math.min(prevSize - 1, x * 2 + ox);
            const sy = Math.min(prevSize - 1, y * 2 + oy);
            const si = (sy * prevSize + sx) * 4;
            r += prev[si]; g += prev[si + 1]; b += prev[si + 2]; a += prev[si + 3];
          }
        }
        const di = (y * nextSize + x) * 4;
        if (normalMap) {
          let nx = r * 0.25 / 127.5 - 1;
          let ny = g * 0.25 / 127.5 - 1;
          let nz = b * 0.25 / 127.5 - 1;
          const len = Math.hypot(nx, ny, nz) || 1;
          nx /= len; ny /= len; nz /= len;
          next[di] = Math.round((nx * 0.5 + 0.5) * 255);
          next[di + 1] = Math.round((ny * 0.5 + 0.5) * 255);
          next[di + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        } else {
          next[di] = Math.round(r * 0.25);
          next[di + 1] = Math.round(g * 0.25);
          next[di + 2] = Math.round(b * 0.25);
        }
        next[di + 3] = Math.round(a * 0.25);
      }
    }
    levels.push({ data: next, size: nextSize });
    prev = next;
    prevSize = nextSize;
  }
  return levels;
}

export function generateTileMaps(size = TILE_TEX_SIZE): TileMaps {
  const n = Math.max(32, size | 0);
  const height = new Float32Array(n * n);
  const albedo = new Uint8Array(new ArrayBuffer(n * n * 4));
  const normal = new Uint8Array(new ArrayBuffer(n * n * 4));
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n;
      const v = (y + 0.5) / n;
      const edge = Math.min(u, v, 1 - u, 1 - v);
      const grout = smoothstep(0.018, 0.052, edge);
      // Bruit continu : les anciens hashes par texel fabriquaient un grain
      // statique très visible à travers la réfraction et du moiré au loin.
      const n0 = valueNoise(x * 0.018, y * 0.018);
      const n1 = valueNoise(x * 0.052 + 2.1, y * 0.049);
      const speckle = valueNoise(x * 0.13 + 7.4, y * 0.12 + 1.8);
      const large = 0.5 + 0.5 * Math.sin(u * Math.PI * 2) * Math.sin(v * Math.PI * 2);
      const vein = 0.5 + 0.5 * Math.sin(x * 0.021 + valueNoise(x * 0.01, y * 0.01) * 4.2 + y * 0.008);
      height[y * n + x] = grout * (0.86 + 0.045 * n0 + 0.025 * n1 + 0.018 * large) + (1 - grout) * 0.10;
      const r = (0.72 + 0.035 * n0 + 0.012 * speckle + 0.025 * vein) * grout + 0.16 * (1 - grout);
      const g = (0.74 + 0.030 * n0 + 0.020 * large) * grout + 0.15 * (1 - grout);
      const b = (0.75 + 0.030 * n1 + 0.022 * vein) * grout + 0.14 * (1 - grout);
      const i = (y * n + x) * 4;
      albedo[i] = Math.round(Math.min(1, r) * 255);
      albedo[i + 1] = Math.round(Math.min(1, g) * 255);
      albedo[i + 2] = Math.round(Math.min(1, b) * 255);
      albedo[i + 3] = Math.round((0.22 * grout + 0.82 * (1 - grout)) * 255);
    }
  }
  const at = (x: number, y: number) => height[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const hx = at(x + 1, y) - at(x - 1, y);
      const hy = at(x, y + 1) - at(x, y - 1);
      const nx = -hx * 4.2;
      const ny = -hy * 4.2;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      const i = (y * n + x) * 4;
      normal[i] = Math.round((nx / len * 0.5 + 0.5) * 255);
      normal[i + 1] = Math.round((ny / len * 0.5 + 0.5) * 255);
      normal[i + 2] = Math.round((nz / len * 0.5 + 0.5) * 255);
      normal[i + 3] = 255;
    }
  }
  return { albedo, normal, size: n };
}

export function uploadTileTexture(
  device: GPUDevice,
  data: Uint8Array<ArrayBuffer>,
  size: number,
  format: GPUTextureFormat = 'rgba8unorm',
  normalMap = false,
): GPUTexture {
  const mips = buildRgba8MipChain(data, size, normalMap);
  const tex = device.createTexture({
    size: [size, size],
    format,
    mipLevelCount: mips.length,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
  });
  try {
    for (let level = 0; level < mips.length; level++) {
      const mip = mips[level];
      device.queue.writeTexture(
        { texture: tex, mipLevel: level },
        mip.data,
        { bytesPerRow: mip.size * 4 },
        [mip.size, mip.size]
      );
    }
  } catch (error) {
    tex.destroy();
    throw error;
  }
  return tex;
}
