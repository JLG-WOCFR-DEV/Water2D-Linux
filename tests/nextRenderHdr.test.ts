import { describe, expect, it } from 'vitest';
import {
  decodeRgbe,
  evalIrradianceSh,
  irradianceSh,
  texelDirection,
  toHalf,
  toRgbaHalf,
} from '../src/next/render/core/environment/hdr';

const header = (width: number, height: number) =>
  new TextEncoder().encode(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`);
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

describe('equirectangular HDR environment', () => {
  it('decodes flat RGBE scanlines with the shared exponent', () => {
    // 128 * 2^(129 - 136) = 1; exponent 0 is black.
    const image = decodeRgbe(join(header(2, 1), new Uint8Array([128, 64, 32, 129, 10, 10, 10, 0])));
    expect(image.width).toBe(2);
    expect(image.height).toBe(1);
    expect([...image.rgb]).toEqual([1, 0.5, 0.25, 0, 0, 0]);
  });
  it('decodes new-style run-length scanlines', () => {
    const width = 8,
      run = (value: number) => new Uint8Array([128 + width, value]);
    const image = decodeRgbe(
      join(header(width, 1), new Uint8Array([2, 2, 0, width]), run(128), run(64), run(0), run(129)),
    );
    expect(image.rgb.length).toBe(24);
    for (let x = 0; x < width; x++) expect([...image.rgb.slice(x * 3, x * 3 + 3)]).toEqual([1, 0.5, 0]);
  });
  it('refuses other formats and orientations', () => {
    expect(() => decodeRgbe(new TextEncoder().encode('P6\n'))).toThrow();
    expect(() => decodeRgbe(new TextEncoder().encode('#?RADIANCE\n\n+Y 1 +X 1\n'))).toThrow();
  });
  it('maps the panorama centre to product -Z, a quarter to +X and the top row upwards', () => {
    const centre = texelDirection(1023.5, 511.5, 2048, 1024);
    expect(centre[2]).toBeCloseTo(-1, 5);
    expect(Math.abs(centre[0])).toBeLessThan(1e-5);
    expect(texelDirection(1535.5, 511.5, 2048, 1024)[0]).toBeCloseTo(1, 5);
    expect(texelDirection(1024, 0, 2048, 1024)[1]).toBeGreaterThan(0.999);
  });
  it('gives a white Lambertian surface the radiance of a uniform environment, whatever its normal', () => {
    const width = 64,
      height = 32,
      rgb = new Float32Array(width * height * 3).fill(0.8);
    const sh = irradianceSh({ width, height, rgb }, 1);
    for (const normal of [
      [0, 1, 0],
      [1, 0, 0],
      [0, 0, -1],
      [0.6, -0.8, 0],
    ]) {
      for (const value of evalIrradianceSh(sh, normal)) expect(value).toBeCloseTo(0.8, 2);
    }
  });
  it('sees a bright zenith from above more than from below', () => {
    const width = 64,
      height = 32,
      rgb = new Float32Array(width * height * 3);
    for (let i = 0; i < width * 4 * 3; i++) rgb[i] = 10; // top four rows
    const sh = irradianceSh({ width, height, rgb }, 1);
    expect(evalIrradianceSh(sh, [0, 1, 0])[0]).toBeGreaterThan(evalIrradianceSh(sh, [0, -1, 0])[0] + 0.1);
  });
  it('rounds to binary16 like the GPU expects', () => {
    expect(toHalf(1)).toBe(0x3c00);
    expect(toHalf(0.5)).toBe(0x3800);
    expect(toHalf(-2)).toBe(0xc000);
    expect(toHalf(65504)).toBe(0x7bff);
    expect(toHalf(1e6)).toBe(0x7c00);
    expect(toHalf(1e-9)).toBe(0);
    expect(toHalf(2 ** -24)).toBe(1);
    const texels = toRgbaHalf({ width: 1, height: 1, rgb: new Float32Array([1, 0.5, 0]) });
    expect([...texels]).toEqual([0x3c00, 0x3800, 0, 0x3c00]);
  });
});

import { OrbitCamera } from '../src/next/render/core/math';
describe('orbit camera framing', () => {
  it('keeps the field of view on landscape screens, and gives the longer side of an upright one the 4:3 width', () => {
    const camera = new OrbitCamera();
    expect(camera.fovFor(16 / 9)).toBe(camera.fovY);
    expect(camera.fovFor(4 / 3)).toBe(camera.fovY);
    const portrait = camera.fovFor(375 / 812);
    expect(portrait).toBeGreaterThan(camera.fovY);
    expect(Math.tan(portrait / 2)).toBeCloseTo((Math.tan(camera.fovY / 2) * 4) / 3, 6);
    expect(camera.fovFor(0.05)).toBe(portrait);
    // No jump where the screen is square, nor at 4:3.
    expect(camera.fovFor(0.999)).toBeCloseTo(camera.fovFor(1.001), 2);
    expect(camera.fovFor(1.333)).toBeCloseTo(camera.fovY, 2);
    // Under the water the narrow side keeps the wide view.
    camera.dive([0, 0.1, 0]);
    expect((Math.tan(camera.fovFor(375 / 812) / 2) * 375) / 812).toBeCloseTo(
      (Math.tan(camera.fovY / 2) * 4) / 3,
      6,
    );
  });
});
