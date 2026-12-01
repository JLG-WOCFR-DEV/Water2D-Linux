import { readFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchBinary, inflateIfGzip, isGzip } from '../src/next/render/core/assets/fetchBinary';
import { isPacked, packRgbe, packSdf, PACK_MAGIC, unpackAsset } from '../src/next/render/core/assets/packing';
import { decodeRgbe } from '../src/next/render/core/environment/hdr';
import {
  compileFraction,
  DEFAULT_PIPELINE_COUNT,
  readPipelineCount,
  trackCompilation,
  writePipelineCount,
} from '../src/next/runtime/compileProgress';
import { GZIP_ASSETS, packBinaryAsset } from '../vite.config';

const bytes = (text: string) => new TextEncoder().encode(text);
const buffer = (view: Uint8Array) =>
  view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;

describe('A4 gzip-compressed binary assets', () => {
  it('gives back the source bytes, compressed by the build or served raw by the development server', async () => {
    const source = new Uint8Array(4096).map((_, i) => (i * 37) % 251);
    const inflated = new Uint8Array(await inflateIfGzip(buffer(gzipSync(source, { level: 9 }))));
    expect(inflated).toEqual(source);
    const raw = buffer(source);
    expect(await inflateIfGzip(raw)).toBe(raw);
  });

  it('recognises none of the raw formats as gzip, and compresses exactly them in the build', () => {
    for (const magic of ['#?RADIANCE\n', 'SDF2', 'glTF']) expect(isGzip(buffer(bytes(magic)))).toBe(false);
    expect(isGzip(buffer(gzipSync(bytes('x'))))).toBe(true);
    expect(isGzip(new ArrayBuffer(1))).toBe(false);
    expect(
      ['atelier-a1.hdr', 'bodies-b2.sdf', 'robinet_chrome-c3.glb'].every((name) => GZIP_ASSETS.test(name)),
    ).toBe(true);
    expect(['table_albedo-d4.jpg', 'App-e5.js', 'calme.jpg'].some((name) => GZIP_ASSETS.test(name))).toBe(
      false,
    );
  });
});

const asset = (path: string) =>
  new Uint8Array(readFileSync(new URL(`../src/next/render/core/${path}`, import.meta.url)));
const floatBytes = (values: Float32Array) =>
  new Uint8Array(values.buffer, values.byteOffset, values.byteLength);

/** A small Radiance file: run-length scanlines (literals and runs) on even rows, flat scanlines on odd rows. */
function radiance(width: number, height: number, first?: readonly number[]): Uint8Array {
  const out: number[] = [...bytes(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`)];
  const pixel = (x: number, y: number) =>
    x === 0 && y === 0 && first
      ? [...first]
      : [(x * 7 + y) % 256, (x * 3) % 200, y % 2 ? 9 : (x >> 3) % 256, 120 + ((x + y) % 20)];
  for (let y = 0; y < height; y++) {
    if (y % 2) {
      for (let x = 0; x < width; x++) out.push(...pixel(x, y));
      continue;
    }
    out.push(2, 2, width >> 8, width & 255);
    for (let channel = 0; channel < 4; channel++) {
      const row = Array.from({ length: width }, (_, x) => pixel(x, y)[channel]);
      for (let x = 0; x < width;) {
        let run = 1;
        while (x + run < width && run < 127 && row[x + run] === row[x]) run++;
        if (run > 2) {
          out.push(128 + run, row[x]);
          x += run;
          continue;
        }
        const n = Math.min(128, width - x);
        out.push(n, ...row.slice(x, x + n));
        x += n;
      }
    }
  }
  return new Uint8Array(out);
}

describe('A4 lossless packing of the panorama and the baked shapes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('decodes a packed panorama to the same values as its source, run-length and flat scanlines alike', () => {
    const source = radiance(300, 12),
      packed = packRgbe(source);
    expect(isPacked(packed)).toBe(true);
    const original = decodeRgbe(source),
      unpacked = decodeRgbe(unpackAsset(packed));
    expect([unpacked.width, unpacked.height]).toEqual([300, 12]);
    expect(Buffer.compare(floatBytes(unpacked.rgb), floatBytes(original.rgb))).toBe(0);
  });

  it('gives back the baked shapes byte for byte, in fewer bytes once compressed', () => {
    const source = asset('bodies/assets/bodies.sdf'),
      packed = packSdf(source);
    expect(Buffer.compare(unpackAsset(packed), source)).toBe(0);
    expect(gzipSync(packed, { level: 6 }).length).toBeLessThan(0.7 * gzipSync(source, { level: 6 }).length);
  });

  it('builds what the browser reads back: packed then gzip, the tap gzip only, through fetchBinary', async () => {
    const files = {
      'atelier-x.hdr': radiance(64, 6),
      'bodies-y.sdf': asset('bodies/assets/bodies.sdf'),
      'robinet_chrome-z.glb': bytes('glTF and some mesh'),
    };
    for (const [name, source] of Object.entries(files)) {
      const built = packBinaryAsset(name, source);
      expect(isGzip(buffer(built))).toBe(true);
      expect(isPacked(gunzipSync(built))).toBe(!name.endsWith('.glb'));
      vi.stubGlobal('fetch', async () => new Response(new Uint8Array(built)));
      const read = new Uint8Array(await fetchBinary(name));
      if (name.endsWith('.hdr'))
        expect(Buffer.compare(floatBytes(decodeRgbe(read).rgb), floatBytes(decodeRgbe(source).rgb))).toBe(0);
      else expect(Buffer.compare(read, source)).toBe(0);
    }
  });

  it('keeps plain gzip when a scanline would read back as a run-length marker, and refuses an unknown kind', () => {
    const marker = radiance(8, 2, [2, 2, 0, 8]); // a run-length row whose first pixel, written flat, reads as a marker
    expect(() => packRgbe(marker)).toThrow(/run-length/);
    expect(isPacked(gunzipSync(packBinaryAsset('a.hdr', marker)))).toBe(false);
    const raw = bytes('SDF2 not packed');
    expect(unpackAsset(raw)).toBe(raw);
    expect(() => unpackAsset(new Uint8Array([...bytes(PACK_MAGIC), 9, 0]))).toThrow(/kind 9/);
  });
});

describe('A4 pipeline compilation progress', () => {
  it('grows with each pipeline, reaches the expected share at the expected count and stays below 1', () => {
    const values = Array.from({ length: 600 }, (_, n) => compileFraction(n, 240));
    expect(values[0]).toBe(0);
    expect(values.every((value, i) => i === 0 || value > values[i - 1])).toBe(true);
    expect(compileFraction(240, 240)).toBeCloseTo(0.92, 12);
    expect(Math.max(...values)).toBeLessThan(1);
  });

  it('counts the pipelines a device resolves until stopped, then restores the device', async () => {
    const seen: number[] = [];
    const prototype = {
      createComputePipelineAsync: (descriptor: unknown) => Promise.resolve({ compute: descriptor }),
      createRenderPipelineAsync: (descriptor: unknown) => Promise.resolve({ render: descriptor }),
    };
    const device = Object.create(prototype) as GPUDevice;
    const tracker = trackCompilation(device, (n) => seen.push(n));
    const compute = await device.createComputePipelineAsync({ label: 'a' } as GPUComputePipelineDescriptor);
    await Promise.all([
      device.createRenderPipelineAsync({ label: 'b' } as GPURenderPipelineDescriptor),
      device.createComputePipelineAsync({ label: 'c' } as GPUComputePipelineDescriptor),
    ]);
    expect(compute).toEqual({ compute: { label: 'a' } });
    expect(seen).toEqual([1, 2, 3]);
    expect(tracker.resolved).toBe(3);
    tracker.stop();
    expect(Object.hasOwn(device, 'createComputePipelineAsync')).toBe(false);
    expect(Object.hasOwn(device, 'createRenderPipelineAsync')).toBe(false);
    await device.createComputePipelineAsync({ label: 'd' } as GPUComputePipelineDescriptor);
    expect(tracker.resolved).toBe(3);
  });

  it('remembers the count of a scene and tier, and falls back to the measured default without storage', () => {
    const store = new Map<string, string>(),
      storage = {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
      };
    expect(readPipelineCount(storage, 'miel', 'standard')).toBe(DEFAULT_PIPELINE_COUNT);
    writePipelineCount(storage, 'miel', 'standard', 262);
    expect(readPipelineCount(storage, 'miel', 'standard')).toBe(262);
    expect(readPipelineCount(storage, 'miel', 'light')).toBe(DEFAULT_PIPELINE_COUNT);
    expect(readPipelineCount(null, 'miel', 'standard')).toBe(DEFAULT_PIPELINE_COUNT);
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readPipelineCount(throwing, 'miel', 'standard')).toBe(DEFAULT_PIPELINE_COUNT);
    expect(() => writePipelineCount(throwing, 'miel', 'standard', 3)).not.toThrow();
  });
});
