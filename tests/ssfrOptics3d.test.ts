import { describe, expect, it } from 'vitest';
import {
  agxTonemapDisplayRgb,
  agxTonemapLinearRgb,
  aquariumGlassTransmittance,
  capillaryMicroSlope,
  jacobianCausticGain,
  linearToSrgbChannel,
  narrowRangeFilter1D,
  projectiveCurvatureFlowStep,
  snellDispersionDerivative,
  waterDispersionIor,
  type DepthSample3D,
} from '../src/ssfrOptics3d';
import { shade3Program } from '../src/wgsl3d';
import {
  lampCausticRgb3D,
  lampRefractedCausticRgb3D,
  solveFermatSurfaceEntry3D,
  type LampCausticInput3D,
  type LampSurfaceField3D,
} from '../src/lampCaustic3d';

const mkSample = (depth: number, isolation = 0, owner = 0): DepthSample3D => ({
  depth,
  isolation,
  owner,
});

describe('SSFR Truong & Yuksel (i3D 2018) dynamic asymmetric narrow-range filter', () => {
  const cfg = {
    range: 20,
    ptR: 15,
    focal: 600,
    depthRadiusScale: 1,
    depthMaxRadiusPx: 12,
    taps: 8,
  };

  it('preserves a flat depth surface exactly', () => {
    const profile = Array.from({ length: 31 }, () => mkSample(200));
    expect(narrowRangeFilter1D(profile, 15, cfg)).toBeCloseTo(200, 6);
  });

  it('rejects background discontinuities (> upper) without pulling surface backward', () => {
    const profile = Array.from({ length: 31 }, (_, i) => mkSample(i <= 15 ? 180 : 340));
    const filtered = narrowRangeFilter1D(profile, 15, cfg);
    expect(filtered).toBeCloseTo(180, 4);
  });

  it('clamps foreground discontinuities (< lower) instead of smearing across layers', () => {
    const profile = Array.from({ length: 31 }, (_, i) => mkSample(i < 13 ? 110 : 200));
    const filtered = narrowRangeFilter1D(profile, 15, cfg);
    // Clamping pulls gently toward lower bound without collapsing to foreground depth 110
    expect(filtered).toBeGreaterThan(190);
    expect(filtered).toBeLessThanOrEqual(200);
  });

  it('preserves isolated droplets and solid-clipped owners unchanged', () => {
    const noisy = Array.from({ length: 31 }, (_, i) => mkSample(i === 15 ? 190 : 198));
    noisy[15] = mkSample(190, 1, 0);
    expect(narrowRangeFilter1D(noisy, 15, cfg)).toBeCloseTo(190, 6);

    noisy[15] = mkSample(190, 0, 1);
    expect(narrowRangeFilter1D(noisy, 15, cfg)).toBeCloseTo(190, 6);
  });
});

describe('SSFR van der Laan (i3D 2009) projective mean curvature flow', () => {
  const cfg = { range: 40, ptR: 15, focal: 600 };

  it('leaves a flat plane and a tilted plane stationary (zero mean curvature)', () => {
    const flat = {
      c: mkSample(200), r: mkSample(200), l: mkSample(200),
      u: mkSample(200), d: mkSample(200),
      ru: mkSample(200), lu: mkSample(200), rd: mkSample(200), ld: mkSample(200),
    };
    expect(projectiveCurvatureFlowStep(flat, cfg)).toBeCloseTo(200, 6);

    const tilted = {
      c: mkSample(200), r: mkSample(204), l: mkSample(196),
      u: mkSample(202), d: mkSample(198),
      ru: mkSample(206), lu: mkSample(198), rd: mkSample(202), ld: mkSample(194),
    };
    expect(projectiveCurvatureFlowStep(tilted, cfg)).toBeCloseTo(200, 6);
  });

  it('flattens convex particle caps while preserving concave valleys and silhouettes', () => {
    const convexCap = {
      c: mkSample(190), r: mkSample(196), l: mkSample(196),
      u: mkSample(196), d: mkSample(196),
      ru: mkSample(200), lu: mkSample(200), rd: mkSample(200), ld: mkSample(200),
    };
    const nextConvex = projectiveCurvatureFlowStep(convexCap, cfg);
    expect(nextConvex).toBeGreaterThan(190);
    expect(nextConvex).toBeLessThanOrEqual(190 + cfg.ptR * 0.42);

    const concaveValley = {
      c: mkSample(200), r: mkSample(194), l: mkSample(194),
      u: mkSample(194), d: mkSample(194),
      ru: mkSample(190), lu: mkSample(190), rd: mkSample(190), ld: mkSample(190),
    };
    expect(projectiveCurvatureFlowStep(concaveValley, cfg)).toBeCloseTo(200, 6);

    const silhouette = { ...convexCap, r: mkSample(290) };
    expect(projectiveCurvatureFlowStep(silhouette, cfg)).toBeCloseTo(190, 6);
  });
});

describe('AgX tonemapping, sRGB OETF, glass slab optics, and Jacobian dispersion', () => {
  it('AgX is monotonic, maps 0 -> 0, and preserves cyan hue on bright water highlights', () => {
    expect(agxTonemapDisplayRgb([0, 0, 0])).toEqual([0, 0, 0]);
    const mid = agxTonemapDisplayRgb([0.18, 0.18, 0.18]);
    const bright = agxTonemapDisplayRgb([4, 4, 4]);
    expect(mid[0]).toBeGreaterThan(0.4);
    expect(mid[0]).toBeLessThan(0.55);
    expect(bright[0]).toBeGreaterThan(mid[0]);
    expect(bright[0]).toBeLessThanOrEqual(1);

    // Saturated HDR cyan highlight stays cyan (G & B dominate R, no purple shift where R > G)
    const cyanHdr = agxTonemapDisplayRgb([0.08, 3.2, 4.0]);
    expect(cyanHdr[1]).toBeGreaterThan(cyanHdr[0]);
    expect(cyanHdr[2]).toBeGreaterThan(cyanHdr[0]);

    const linear = agxTonemapLinearRgb([0.18, 0.18, 0.18]);
    expect(linear[0]).toBeLessThan(mid[0]);
    expect(linearToSrgbChannel(0)).toBe(0);
    expect(linearToSrgbChannel(1)).toBeCloseTo(1, 5);
  });

  it('aquarium glass transmittance is clear head-on and emerald-tinted at grazing edges', () => {
    const headOn = aquariumGlassTransmittance(1.0, 8.0, 0.0);
    const grazingEdge = aquariumGlassTransmittance(0.25, 8.0, 1.0);
    // Clear head-on (> 92 % across channels)
    expect(headOn[0]).toBeGreaterThan(0.92);
    expect(headOn[1]).toBeGreaterThan(0.97);
    // Stronger absorption at grazing bevel, with green channel transmitting most (emerald tint)
    expect(grazingEdge[0]).toBeLessThan(headOn[0]);
    expect(grazingEdge[1]).toBeGreaterThan(grazingEdge[0]);
    expect(grazingEdge[1]).toBeGreaterThan(grazingEdge[2]);
  });

  it('water dispersion IOR orders nR < nG < nB and Jacobian focuses converging rays', () => {
    const [nR, nG, nB] = waterDispersionIor(1.333);
    expect(nR).toBeLessThan(nG);
    expect(nB).toBeGreaterThan(nG);

    // Flat mapping -> gain = 1
    expect(jacobianCausticGain([2, 0], [-2, 0], [0, 2], [0, -2], 2, 2)).toBeCloseTo(1, 5);
    // Converging rays (smaller floor footprint) -> gain > 1
    expect(jacobianCausticGain([1, 0], [-1, 0], [0, 1], [0, -1], 2, 2)).toBeCloseTo(2.6, 5);
    // Diverging rays (larger floor footprint) -> gain < 1
    expect(jacobianCausticGain([4, 0], [-4, 0], [0, 4], [0, -4], 2, 2)).toBeCloseTo(0.38, 5);
  });
});

describe('AQ25-2 wave-refracted lamp caustics with Fermat entry and occlusion', () => {
  const spot: LampCausticInput3D = {
    x: 0, y: 180, z: 0, intensity: 1.5,
    r: 1.0, g: 0.92, b: 0.78, ax: 0, ay: -1, az: 0, cone: 40, kind: 'spot',
  };

  it('solves exact Snell/Fermat surface entry between air lamp and underwater floor point', () => {
    const [sx, sz] = solveFermatSurfaceEntry3D([0, 180, 0], [60, 0, 0], 100, 1.333);
    expect(sz).toBeCloseTo(0, 6);
    // Snell's law: sin(theta_air) = n * sin(theta_water)
    const sinAir = sx / Math.hypot(sx, 80);
    const sinWater = (60 - sx) / Math.hypot(60 - sx, 100);
    expect(sinAir).toBeCloseTo(1.333 * sinWater, 4);
  });

  it('focuses light under a convex wave crest and attenuates behind an occluder', () => {
    const flatField: LampSurfaceField3D = {
      waterY: 100,
      cellSize: 4,
      heightAt: () => 0,
      normalAt: () => [0, 1, 0],
    };
    // Convex dome crest acts as a converging lens focusing light onto (0, 0, 0)
    const lensField: LampSurfaceField3D = {
      waterY: 100,
      cellSize: 4,
      heightAt: (x, z) => 6 * Math.exp(-(x * x + z * z) / 600),
      normalAt: (x, z) => {
        const g = 6 * Math.exp(-(x * x + z * z) / 600);
        const hx = g * (-2 * x / 600);
        const hz = g * (-2 * z / 600);
        const len = Math.hypot(-hx, 1, -hz);
        return [-hx / len, 1 / len, -hz / len];
      },
    };
    const occludedField: LampSurfaceField3D = {
      ...flatField,
      blockedAt: () => 1.0,
    };

    const flatRgb = lampRefractedCausticRgb3D([0, 0, 0], [spot], flatField);
    const lensRgb = lampRefractedCausticRgb3D([0, 0, 0], [spot], lensField);
    const occRgb = lampRefractedCausticRgb3D([0, 0, 0], [spot], occludedField);

    expect(lensRgb[1]).toBeGreaterThan(flatRgb[1]);
    expect(occRgb[1]).toBeLessThan(flatRgb[1]);
    expect(lampRefractedCausticRgb3D([0, 0, 0], [], flatField)).toEqual([1, 1, 1]);
  });

  const flat: LampSurfaceField3D = {
    waterY: 100,
    cellSize: 4,
    heightAt: () => 0,
    normalAt: () => [0, 1, 0],
  };
  const tint = (rgb: readonly number[], lamp: LampCausticInput3D) =>
    [(rgb[0] - 1) / lamp.r, (rgb[1] - 1) / lamp.g, (rgb[2] - 1) / lamp.b];

  it('keeps flat water neutral: every channel uses its own flat footprint', () => {
    const t = tint(lampRefractedCausticRgb3D([20, 0, 10], [spot], flat), spot);
    expect(t[0]).toBeGreaterThan(0);
    expect(t[0]).toBeCloseTo(t[1], 6);
    expect(t[2]).toBeCloseTo(t[1], 6);
  });

  it('limits a point lamp to a pool around its landing point', () => {
    const point: LampCausticInput3D = { ...spot, kind: 'point', intensity: 2 };
    const under = lampRefractedCausticRgb3D([0, 0, 0], [point], flat);
    const far = lampRefractedCausticRgb3D([400, 0, 0], [point], flat);
    expect(under[1]).toBeGreaterThan(1.3);
    expect(far[1]).toBeCloseTo(1, 3);
  });

  it('falls back to the analytic pool outside the tank, like the shader inTankXZ gate', () => {
    const tank = { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
    const outside = lampRefractedCausticRgb3D([80, 0, 0], [spot], { ...flat, tank });
    expect(outside[1]).toBeGreaterThan(1);
    expect(outside).toEqual(lampCausticRgb3D([80, 0, 0], [spot]));
  });
});

describe('Analytical Snell dispersion derivative & spectral capillary micro-ripples', () => {
  it('snellDispersionDerivative matches centered finite differences of Snell refraction', () => {
    const inc: [number, number, number] = [0.42, 0.907524, 0]; // underwater ray aiming up at angle
    const n: [number, number, number] = [0, -1, 0]; // normal toward incident water medium
    const eta = 1.333;
    const res = snellDispersionDerivative(inc, n, eta);
    expect(res).not.toBeNull();
    const h = 1e-4;
    const plus = snellDispersionDerivative(inc, n, eta + h)!;
    const minus = snellDispersionDerivative(inc, n, eta - h)!;
    for (let k = 0; k < 3; k++) {
      const fd = (plus.direction[k] - minus.direction[k]) / (2 * h);
      expect(res!.dT_dEta[k]).toBeCloseTo(fd, 3);
    }
    // Past critical angle (TIR): returns null
    expect(snellDispersionDerivative([0.92, 0.39, 0], n, 1.333)).toBeNull();
  });

  it('capillaryMicroSlope attenuates with camera distance while increasing Toksvig roughness', () => {
    const near = capillaryMicroSlope(10, 20, 1.5, 40);
    const far = capillaryMicroSlope(10, 20, 1.5, 900);
    expect(Math.hypot(near.sx, near.sz)).toBeGreaterThan(Math.hypot(far.sx, far.sz));
    expect(far.extraRoughness).toBeGreaterThan(near.extraRoughness);
    expect(shade3Program).toContain('fn snellDispersionShift');
    expect(shade3Program).toContain('fn capillaryMicroSlope');
  });
});
