import { describe, expect, it } from 'vitest';
import { TIERS, type ApicLayout } from '../src/next/liquid/apic/layout';
import { emittedParticles, PourClock } from '../src/next/liquid/apic/materials';
import {
  BOX_FILL_LIMIT,
  BOX_MAX_STEP_CELLS,
  clampBoxFractions,
  DEFAULT_BOX_FRACTIONS,
  fitBoxToWater,
  stepResizableBox,
} from '../src/next/liquid/apic/resizableBox';
import { TankMotionClock } from '../src/next/liquid/apic/tankMotion';
import { WaveMakerClock } from '../src/next/liquid/apic/waveMaker';

const sampleLayout: ApicLayout = {
  dxMetres: 0.015,
  dims: [40, 26, 28],
  lo: [3, 3, 3],
  hi: [37, 23, 25],
  originMetres: [-0.3, -0.045, -0.21],
  tank: {
    min: [-0.255, 0, -0.165],
    max: [0.255, 0.3, 0.165],
  },
};

describe('high tier 1/60 s quantum timing', () => {
  it('uses 1/60 s on high tier while leaving low and default untouched', () => {
    expect(TIERS.high.quantumSeconds).toBeCloseTo(1 / 60, 8);
    expect(TIERS.default.quantumSeconds).toBeUndefined();
    expect(TIERS.low.quantumSeconds).toBeUndefined();
  });

  it('emits the same number of particles per simulated second at 1/60 s and 1/120 s', () => {
    const p120 = emittedParticles(0.08, 120, 0.015, 1 / 120);
    const p60 = emittedParticles(0.08, 60, 0.015, 1 / 60);
    expect(p60).toBe(p120);

    const clock60 = new PourClock(10_000, 0.015, 0, false, 1 / 60);
    const started = clock60.start(
      { materialId: 'eau', positionMetres: [0, 0.15, 0], rateLitresPerSecond: 0.08 },
      0,
      sampleLayout.tank,
    );
    expect(started.ok).toBe(true);
    let total = 0;
    for (let tick = 0; tick < 60; tick++) total += clock60.next(tick)?.count ?? 0;
    expect(total).toBe(p120);
  });

  it('keeps wave-maker and tank rotation clocks synchronized to simulated seconds at 1/60 s', () => {
    const wm120 = new WaveMakerClock(1 / 120);
    const wm60 = new WaveMakerClock(1 / 60);
    wm120.set({ amplitudeMetres: 0.02, frequencyHz: 1.2 }, 0);
    wm60.set({ amplitudeMetres: 0.02, frequencyHz: 1.2 }, 0);
    expect(wm60.at(30)!.positionMetres).toBeCloseTo(wm120.at(60)!.positionMetres, 6);

    const tm120 = new TankMotionClock(1 / 120);
    const tm60 = new TankMotionClock(1 / 60);
    tm120.setRotation(2.5, 0);
    tm60.setRotation(2.5, 0);
    expect(tm60.at(30).angleRadians).toBeCloseTo(tm120.at(60).angleRadians, 6);
  });
});

describe('resizableBox (shuya-tamaru piston width & symmetric depth)', () => {
  it('returns exact original bounds and zero wall velocity at default 100% x 100%', () => {
    const out = stepResizableBox(sampleLayout, DEFAULT_BOX_FRACTIONS, DEFAULT_BOX_FRACTIONS, 1 / 60);
    expect(out.active).toBe(false);
    expect(out.lo).toEqual(sampleLayout.lo);
    expect(out.hi).toEqual(sampleLayout.hi);
    expect(out.wallVel).toEqual([0, 0, 0, 0]);
    expect(out.tankBounds).toEqual(sampleLayout.tank);
  });

  it('moves only the right wall inward with capped negative piston velocity when width decreases', () => {
    const target = clampBoxFractions({ widthFraction: 0.5, depthFraction: 1 });
    const out = stepResizableBox(sampleLayout, DEFAULT_BOX_FRACTIONS, target, 1 / 60);
    expect(out.active).toBe(true);
    // Left wall fixed
    expect(out.lo[0]).toBe(sampleLayout.lo[0]);
    // Right wall moved left, capped by BOX_MAX_STEP_CELLS
    const deltaX = sampleLayout.hi[0] - out.hi[0];
    expect(deltaX).toBeGreaterThan(0);
    expect(deltaX).toBeLessThanOrEqual(BOX_MAX_STEP_CELLS + 1e-6);
    // Negative piston velocity (pushing fluid left)
    expect(out.wallVel[0]).toBeLessThan(0);
    expect(out.wallVel[1]).toBe(0);
    expect(out.wallVel[2]).toBe(0);
    expect(out.wallVel[3]).toBe(1);
    expect(out.tankBounds.min[0]).toBeCloseTo(sampleLayout.tank.min[0], 6);
    expect(out.tankBounds.max[0]).toBeLessThan(sampleLayout.tank.max[0]);
  });

  it('moves front and back walls symmetrically when depth decreases and settles to target', () => {
    const target = clampBoxFractions({ widthFraction: 1, depthFraction: 0.6 });
    let cur = DEFAULT_BOX_FRACTIONS;
    let out = stepResizableBox(sampleLayout, cur, target, 1 / 60);
    // Symmetric inward Z motion
    expect(out.wallVel[1]).toBeGreaterThan(0);
    expect(out.wallVel[2]).toBeCloseTo(-out.wallVel[1], 6);
    for (let i = 0; i < 60; i++) {
      out = stepResizableBox(sampleLayout, cur, target, 1 / 60);
      cur = out.current;
    }
    expect(cur.depthFraction).toBeCloseTo(0.6, 5);
    expect(out.wallVel[1]).toBeCloseTo(0, 6);
    expect(out.wallVel[2]).toBeCloseTo(0, 6);
    const centerZ = 0.5 * (sampleLayout.tank.min[2] + sampleLayout.tank.max[2]);
    expect(0.5 * (out.tankBounds.min[2] + out.tankBounds.max[2])).toBeCloseTo(centerZ, 6);
  });
});

describe('fitBoxToWater (O1: a closed box never gets smaller than its water)', () => {
  // 34 x 20 x 22 interior cells; water 9 cells deep fills 45 % of the height.
  const waterCells = 34 * 22 * 9;
  const minArea = waterCells / (BOX_FILL_LIMIT * 20 * 34 * 22);

  it('keeps a request the water fits in', () => {
    const frac = { widthFraction: 0.75, depthFraction: 0.85 };
    expect(fitBoxToWater(sampleLayout, frac, waterCells, false)).toEqual(frac);
  });

  it('raises both fractions in proportion to the water floor area, on a closed top', () => {
    const fitted = fitBoxToWater(
      sampleLayout,
      { widthFraction: 0.42, depthFraction: 0.42 },
      waterCells,
      false,
    );
    expect(fitted.widthFraction * fitted.depthFraction).toBeCloseTo(minArea, 6);
    expect(fitted.widthFraction).toBeCloseTo(fitted.depthFraction, 6);
  });

  it('raises the other fraction alone once one reaches 1', () => {
    const fitted = fitBoxToWater(
      sampleLayout,
      { widthFraction: 0.95, depthFraction: 0.42 },
      waterCells,
      false,
    );
    expect(fitted.widthFraction).toBe(1);
    expect(fitted.depthFraction).toBeCloseTo(minArea, 6);
  });

  it('lets an open top squeeze the water over the rim', () => {
    const frac = { widthFraction: 0.42, depthFraction: 0.42 };
    expect(fitBoxToWater(sampleLayout, frac, waterCells, true)).toEqual(frac);
  });
});
