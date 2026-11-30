import { describe, expect, it } from 'vitest';
import {
  BUBBLE_R_MAX, BUBBLE_R_MIN, BUBBLE_TYPE_SURFACE, BUBBLE_TYPE_UNDERWATER, BUBBLE_WGSL,
  bubbleAspect, bubbleJetHeight, bubbleRiseSpeedReal, bubbleRiseSpeedSim, bubbleTimeScale,
  bubbleWobbleAmplitude, decodeBubbleRadius, encodeBubble, sampleBubbleRadius,
} from '../src/bubblePhysics3d';
import { kWwBody3, kWwEmit3, kWwRock3, kWwStep3 } from '../src/wgsl3d';
import { wwBillboardProgram } from '../src/shaders/3d/ssfrPass';

describe('bubble rise speed', () => {
  // Clift, Grace & Weber (1978), terminal velocity of air bubbles in
  // contaminated water: about 0.10, 0.17, 0.21, 0.23, 0.25, 0.32 m/s.
  it.each([
    [1, 0.10], [2, 0.17], [3, 0.21], [5, 0.23], [10, 0.25], [20, 0.32],
  ])('matches the contaminated-water curve at %f mm within 12%%', (d, v) => {
    expect(bubbleRiseSpeedReal(d)).toBeGreaterThan(v * 0.88);
    expect(bubbleRiseSpeedReal(d)).toBeLessThan(v * 1.12);
  });

  it('has no rise without gravity and scales with sqrt(g)', () => {
    expect(bubbleRiseSpeedReal(4, 0)).toBe(0);
    expect(bubbleRiseSpeedReal(4, 4)).toBeCloseTo(2 * bubbleRiseSpeedReal(4, 1), 10);
  });

  it('uses the solver time scale so bubbles stay consistent with the water', () => {
    expect(bubbleTimeScale(9810)).toBeCloseTo(1, 10);
    expect(bubbleTimeScale(1400)).toBeCloseTo(0.3778, 3);
    // A 5 mm bubble rises about 87 units/s in the 1,400 units/s² aquarium.
    expect(bubbleRiseSpeedSim(2.5, 1400)).toBeGreaterThan(80);
    expect(bubbleRiseSpeedSim(2.5, 1400)).toBeLessThan(95);
  });
});

describe('bubble shape and path', () => {
  it('flattens with size like Wellek et al.', () => {
    expect(bubbleAspect(0.5)).toBeGreaterThan(0.95);
    expect(bubbleAspect(1.5)).toBeCloseTo(0.80, 1);
    expect(bubbleAspect(4)).toBeLessThan(0.6);
    expect(bubbleAspect(2, 0)).toBe(1);
  });

  it('rises straight below about 1.6 mm and zigzags above 2.6 mm', () => {
    expect(bubbleWobbleAmplitude(0.7)).toBe(0);
    expect(bubbleWobbleAmplitude(1.5)).toBeCloseTo(0.35, 10);
    expect(bubbleWobbleAmplitude(1.0)).toBeGreaterThan(0);
  });

  it('throws higher jet drops from smaller bubbles', () => {
    expect(bubbleJetHeight(0.5)).toBe(60);
    expect(bubbleJetHeight(1)).toBe(45);
    expect(bubbleJetHeight(6)).toBeCloseTo(7.5, 10);
  });
});

describe('bubble sizes', () => {
  it('samples a bounded power law with mostly small bubbles', () => {
    expect(sampleBubbleRadius(0)).toBeCloseTo(BUBBLE_R_MIN, 10);
    expect(sampleBubbleRadius(1)).toBeCloseTo(BUBBLE_R_MAX, 10);
    const radii = Array.from({ length: 1000 }, (_, i) => sampleBubbleRadius((i + 0.5) / 1000));
    for (let i = 1; i < radii.length; i++) expect(radii[i]).toBeGreaterThan(radii[i - 1]);
    expect(radii[500]).toBeLessThan(1.0);
    expect(radii.filter(r => r > 3).length).toBeLessThan(60);
  });

  it('round-trips the radius through both bubble type codes', () => {
    for (const r of [BUBBLE_R_MIN, 1, 2.75, BUBBLE_R_MAX]) {
      const under = encodeBubble(BUBBLE_TYPE_UNDERWATER, r);
      const surface = encodeBubble(BUBBLE_TYPE_SURFACE, r);
      expect(under).toBeGreaterThan(2.5);
      expect(surface).toBeGreaterThan(2.04);
      expect(surface).toBeLessThan(2.5);
      expect(decodeBubbleRadius(under)).toBeCloseTo(r, 5);
      expect(decodeBubbleRadius(surface)).toBeCloseTo(r, 5);
    }
  });
});

describe('bubble WGSL wiring', () => {
  it('shares one model between the kernels and the renderer', () => {
    for (const code of [kWwEmit3, kWwBody3, kWwRock3, kWwStep3, wwBillboardProgram]) {
      expect(code).toContain(BUBBLE_WGSL);
    }
    expect(kWwStep3).toContain('bubbleRiseSpeedReal(2.0 * size, gRatio)');
    expect(kWwStep3).toContain('bubbleJetHeight(popRadius)');
    expect(kWwEmit3).toContain('bubbleSampleRadius(sizeU');
    expect(kWwBody3).toContain('wwSurfaceEntry(bd.y, r)');
    expect(kWwRock3).toContain('wwSurfaceEntry(o.y, o.w)');
    expect(wwBillboardProgram).toContain('bubbleRadius(typ)');
    expect(wwBillboardProgram).toContain('bubbleAspect(bubbleRad, 1.0)');
  });
});
