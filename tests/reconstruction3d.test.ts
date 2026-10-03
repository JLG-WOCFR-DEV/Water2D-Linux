import { describe, expect, it } from 'vitest';
import { normalizeReconstruction3D, RECONSTRUCTION_DEFAULTS } from '../src/reconstruction3d';
import { Render3D } from '../src/render3d';

describe('independent SSFR reconstruction controls', () => {
  it('keeps the historical defaults for absent or non-finite inputs', () => {
    expect(normalizeReconstruction3D({})).toEqual(RECONSTRUCTION_DEFAULTS);
    expect(normalizeReconstruction3D({
      depthRadiusScale: NaN, depthMaxRadiusPx: Infinity, thicknessBlurIterations: -Infinity,
    })).toEqual(RECONSTRUCTION_DEFAULTS);
  });

  it('bounds GPU work while allowing thickness filtering to be disabled', () => {
    expect(normalizeReconstruction3D({
      depthRadiusScale: -1, depthMaxRadiusPx: 1000, thicknessBlurIterations: 0,
    })).toEqual({ depthRadiusScale: 0.5, depthMaxRadiusPx: 16, thicknessBlurIterations: 0 });
    expect(normalizeReconstruction3D({
      depthRadiusScale: 2, depthMaxRadiusPx: -2, thicknessBlurIterations: 1000,
    })).toEqual({ depthRadiusScale: 1, depthMaxRadiusPx: 2, thicknessBlurIterations: 3 });
    expect(normalizeReconstruction3D({ thicknessBlurIterations: 2.9 }).thicknessBlurIterations).toBe(2);
  });

  it('writes both depth directions without changing the thickness or curvature kernel', () => {
    const writes: number[][] = [];
    const renderer = Object.assign(Object.create(Render3D.prototype), {
      fw: 480, fh: 270, ptR: 15, flyEye: null, target: [0, 0, 0],
      _camBasis: () => ({ eye: [0, 0, 900] }),
      ssfr: { range: 40 },
      device: { queue: { writeBuffer: (_buffer: unknown, _offset: number, data: Float32Array) => {
        writes.push(Array.from(data));
      } } },
      depthRadiusScale: 1, depthMaxRadiusPx: 16, thicknessBlurIterations: 1,
    });
    Render3D.prototype._writeNrDir.call(renderer as unknown as Render3D);
    const defaults = writes.splice(0);
    renderer.depthRadiusScale = 0.5;
    renderer.depthMaxRadiusPx = 4;
    renderer.thicknessBlurIterations = 0;
    Render3D.prototype._writeNrDir.call(renderer as unknown as Render3D);
    expect(writes).toHaveLength(3);
    for (let i = 0; i < 2; i++) {
      expect(writes[i].slice(0, 6)).toEqual(defaults[i].slice(0, 6));
      expect(writes[i].slice(6)).toEqual([0.5, 4]);
    }
    expect(writes[2]).toEqual(defaults[2]);
    expect(writes[0][0]).toBeCloseTo(1 / 480);
    expect(writes[1][1]).toBeCloseTo(1 / 270);
  });
});
