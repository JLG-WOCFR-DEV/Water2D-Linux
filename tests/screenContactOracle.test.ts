import { describe, expect, it } from 'vitest';
import {
  traceScreenInterface,
  compareScreenContactOracle,
  buildScreenContactOracle,
} from '../scripts/screenContactOracle.mjs';
import { buildPlaneContactOracle } from '../scripts/waterContactOracle.mjs';

describe('oracle du contact projeté, plusieurs composantes valides', () => {
  const width = 96,
    height = 64;
  const distance = (x: number, y: number) =>
    Math.min(Math.hypot(x - 25.2, y - 31.7) - 13, Math.hypot(x - 70.3, y - 29.2) - 9);
  const reference = traceScreenInterface({ width, height, sampleGap: distance });
  const mask = (shift = 0, radius = 1.45) => {
    const rgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        if (Math.abs(distance(x + 0.5 - shift, y + 0.5)) <= radius)
          rgba.fill(255, (y * width + x) * 4, (y * width + x) * 4 + 4);
      }
    return rgba;
  };
  it('mesure les deux cercles analytiques sans imposer une seule composante', () => {
    expect(reference.visibleLength).toBeCloseTo(2 * Math.PI * 22, 0);
    expect(reference.unresolvedLength).toBe(0);
    const result = compareScreenContactOracle(reference, mask(), width, height);
    expect(result.visibleCoverage).toBeGreaterThanOrEqual(0.95);
    expect(result.precision).toBeGreaterThanOrEqual(0.95);
    expect(result.passed).toBe(true);
  });
  it('rejette vide, tout blanc, décalage et bande épaisse sur le canvas entier', () => {
    for (const pixels of [
      new Uint8Array(width * height * 4),
      new Uint8Array(width * height * 4).fill(255),
      mask(4),
      mask(0, 8),
    ]) {
      expect(compareScreenContactOracle(reference, pixels, width, height).passed).toBe(false);
    }
  });
  it('ne valide pas une selle ambiguë ni une référence absente', () => {
    const saddle = traceScreenInterface({
      width: 2,
      height: 2,
      sampleGap: (x: number, y: number) => (x - 0.25) * (y - 0.25),
    });
    expect(saddle.unresolvedLength).toBeGreaterThan(0);
    const empty = traceScreenInterface({ width, height, sampleGap: () => NaN });
    expect(compareScreenContactOracle(empty, mask(), width, height).passed).toBe(false);
  });

  it('retrouve la coupe analytique sphère/plan depuis une texture de profondeur quantifiée', async () => {
    const norm = Math.hypot(80, 180);
    const camera = {
      eye: [0, 80, 180],
      fwd: [0, -80 / norm, -180 / norm],
      right: [1, 0, 0],
      up: [0, 180 / norm, -80 / norm],
    };
    const tanF = Math.tan((25 * Math.PI) / 180),
      halfDepth: number[] = [];
    const half = (v: number) => {
      if (!(v > 0)) return 0;
      let e = Math.floor(Math.log2(v)),
        mantissa = Math.round((v / 2 ** e - 1) * 1024);
      if (mantissa === 1024) {
        e++;
        mantissa = 0;
      }
      return ((e + 15) << 10) | mantissa;
    };
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const ray = camera.fwd.map(
          (v, k) =>
            v +
            (camera.right[k] * ((2 * (x + 0.5)) / width - 1) * tanF * width) / height +
            camera.up[k] * (1 - (2 * (y + 0.5)) / height) * tanF,
        );
        halfDepth.push(half((-80 * Math.hypot(...ray)) / ray[1]));
      }
    const analytic = buildPlaneContactOracle({
      width,
      height,
      camera,
      tanF,
      waterLevel: 0,
      body: { type: 'ball', radius: 30, position: [0, 0, 0], quaternion: [0, 0, 0, 1] },
    });
    const exactMask = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        if (
          analytic.samples.some(
            (s) =>
              s.visibility === 'visible' && Math.hypot(s.pixel[0] - x - 0.5, s.pixel[1] - y - 0.5) <= 1.45,
          )
        ) {
          exactMask.fill(255, (y * width + x) * 4, (y * width + x) * 4 + 4);
        }
      }
    const measured = await buildScreenContactOracle({
      width,
      height,
      camera,
      tanF,
      body: { type: 0, r: 30, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
      field: { width, height, halfDepth, range: 40 },
      bounds: { min: [-10000, -10000, -10000], max: [10000, 10000, 10000] },
    });
    const result = compareScreenContactOracle(measured, exactMask, width, height);
    expect(
      result.passed,
      JSON.stringify({
        recall: result.visibleCoverage,
        precision: result.precision,
        length: result.visibleLength,
        unresolved: result.unresolvedLength,
      }),
    ).toBe(true);
    const sheetReference = await buildScreenContactOracle({
      width,
      height,
      camera,
      tanF,
      body: { type: 0, r: 30, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
      field: { width, height, halfDepth: halfDepth.map(() => half(500)), range: 40 },
      bounds: { min: [-10000, -10000, -10000], max: [10000, 10000, 10000] },
      sheet: {
        resolution: 4,
        heights: new Array(16).fill(0),
        waterLevel: 0,
        minX: -1000,
        maxX: 1000,
        minZ: -1000,
        maxZ: 1000,
        particleRadius: 15,
      },
    });
    expect(compareScreenContactOracle(sheetReference, exactMask, width, height).passed).toBe(true);
    const sheetWithoutParticles = await buildScreenContactOracle({
      width,
      height,
      camera,
      tanF,
      body: { type: 0, r: 30, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
      field: { width, height, halfDepth: halfDepth.map(() => 0), range: 40 },
      bounds: { min: [-10000, -10000, -10000], max: [10000, 10000, 10000] },
      sheet: {
        resolution: 4,
        heights: new Array(16).fill(0),
        waterLevel: 0,
        minX: -1000,
        maxX: 1000,
        minZ: -1000,
        maxZ: 1000,
        particleRadius: 15,
      },
    });
    expect(compareScreenContactOracle(sheetWithoutParticles, exactMask, width, height).passed).toBe(true);
  });
});
