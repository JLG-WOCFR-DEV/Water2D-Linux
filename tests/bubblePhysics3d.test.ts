import { describe, expect, it } from 'vitest';
import {
  BUBBLE_FLOAT_SPEED, BUBBLE_R_MAX, BUBBLE_R_MIN, BUBBLE_SURFACE_CAP, BUBBLE_TYPE_SURFACE,
  BUBBLE_TYPE_UNDERWATER, BUBBLE_WGSL,
  bubbleAspect, bubbleFloatLift, bubbleJetHeight, bubbleLocalSurface, bubbleReachesSurface,
  bubbleRiseSpeedReal, bubbleRiseSpeedSim, bubbleSurfaceCapDrop, bubbleTimeScale,
  bubbleWobbleAmplitude, decodeBubbleRadius, encodeBubble, sampleBubbleRadius,
} from '../src/bubblePhysics3d';
import { CAP_WW_MAX } from '../src/renderSafety';
import { kWwBody3, kWwEmit3, kWwRock3, kWwStep3 } from '../src/wgsl3d';
import { whitewaterBillboardProgram as whitewaterBillboardProgramSync, wwBillboardProgram } from '../src/shaders/3d/ssfrPass';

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

describe('bubbles at the free surface', () => {
  it('places the local surface half a spacing above the top neighbour, like the measured level', () => {
    expect(bubbleLocalSurface(90, 16)).toBe(98);
  });

  it('discounts neighbours by their horizontal offset with a spherical cap', () => {
    expect(BUBBLE_SURFACE_CAP).toBe(40);
    expect(bubbleSurfaceCapDrop(0)).toBe(0);
    // A top-layer neighbour half a grid diagonal away costs under 2 units.
    expect(bubbleSurfaceCapDrop(11.3 ** 2)).toBeGreaterThan(1.5);
    expect(bubbleSurfaceCapDrop(11.3 ** 2)).toBeLessThan(1.7);
    // One 28 units away (the kernel radius) costs about 11.4 units.
    expect(bubbleSurfaceCapDrop(28 ** 2)).toBeCloseTo(40 - Math.sqrt(40 ** 2 - 28 ** 2), 10);
    expect(bubbleSurfaceCapDrop(50 ** 2)).toBe(40);
    for (let d = 1; d < 40; d++) expect(bubbleSurfaceCapDrop(d * d)).toBeGreaterThan(bubbleSurfaceCapDrop((d - 1) ** 2));
  });

  it('floats a bubble once its top reaches the surface and holds its centre there', () => {
    expect(bubbleReachesSurface(95, 2, 98)).toBe(false);
    expect(bubbleReachesSurface(96, 2, 98)).toBe(true);
    expect(bubbleFloatLift(98, 98)).toBe(0);
    expect(bubbleFloatLift(97, 98)).toBeGreaterThan(0);
    expect(bubbleFloatLift(100, 98)).toBeLessThan(0);
    expect(bubbleFloatLift(0, 98)).toBe(BUBBLE_FLOAT_SPEED);
    expect(bubbleFloatLift(200, 98)).toBe(-BUBBLE_FLOAT_SPEED);
  });

  it('uses the capped estimate for bubbles and keeps the plain top for the board wake', () => {
    expect(BUBBLE_WGSL).toContain('fn bubbleSurfaceCapDrop(across2 : f32) -> f32');
    expect(BUBBLE_WGSL).toContain('return 40.0 - sqrt(max(1600.0 - across2, 0.0));');
    expect(kWwStep3).toContain('capTop = max(capTop, rise - bubbleSurfaceCapDrop(across2));');
    expect(kWwStep3).toContain('let surfUp = bubbleLocalSurface(capTop, S);');
    expect(kWwStep3).toContain('bubbleReachesSurface(heightUp, bubbleRadius(typ), surfUp)');
    expect(kWwStep3).toContain('vel = vF + up * select(0.0, bubbleFloatLift(heightUp, surfUp), hasUp);');
    expect(kWwStep3).not.toContain('clamp(f32(n) - 5.0, -3.0, 3.0)');
    expect(kWwStep3).toContain('min(localTop + 0.5 * S, P.surfaceY + S)');
  });
});

describe('air under a plunging board rail', () => {
  it('keeps shedding bubbles while a tilted rail sinks, after the first contact', () => {
    expect(kWwBody3).toContain('const RAIL_BUBBLE_RATE : f32 = 1500.0;');
    expect(kWwBody3).toContain('fn emitRailBubbles(count : u32, seedBase : f32,');
    expect(kWwBody3).toContain('if (board && !entering && tilt > 0.09 && penetration > 0.0) {');
    expect(kWwBody3).toContain('RAIL_BUBBLE_RATE * smoothstep(0.09, 0.55, tilt) * smoothstep(25.0, 200.0, impact)');
    expect(kWwBody3).toContain('let count = u32(min(floor(expected + hash11(h * 71.3 + 5.0)), 12.0));');
    expect(kWwBody3).toContain('emitRailBubbles(count, h * 517.0, bd, q, normal, extents, lowArm, waterNormal, v, omega, 0.6);');
  });

  it('keeps the first-contact burst and starts every bubble below the lowest support point', () => {
    expect(kWwBody3).toContain('let bubbles = u32(round(clamp((2.0 + 5.0 * amount) * WP.scale, 0.0, 9.0)));');
    expect(kWwBody3).toContain('emitRailBubbles(bubbles, h * 293.0, bd, q, normal, extents, lowArm, waterNormal, v, omega, 0.22);');
    expect(kWwBody3).toContain('let pos = bd.xyz + arm - waterNormal * (dot(arm - lowArm, waterNormal) + clearance);');
    expect(kWwBody3).toContain('ww[slot * 2u + 1u] = vec4f(carry * motion, bubbleEncode(BUBBLE_TYPE_UNDERWATER, radius));');
    // Only the board branch sheds rail bubbles; the call sites are the two above.
    expect(kWwBody3.match(/emitRailBubbles\(/g)).toHaveLength(3);
  });
});

describe('crown drops and film drawing', () => {
  // Mirror of crownDropDrawRadius for the six thickness classes (tags 1/16..6/16).
  const drawRadius = (tag: number) => {
    const size = Math.min(1, Math.max(0, (16 * tag - 1) / 5));
    return 0.5 + 1.7 * size * size;
  };

  it('draws drops at 0.5 to 2.2 units in six sizes, apart from their drag radius', () => {
    expect(BUBBLE_WGSL).toContain('return 0.5 + 1.7 * size * size;');
    expect(BUBBLE_WGSL).toContain('return 0.65 + 3.85 * size * size;');
    const radii = [1, 2, 3, 4, 5, 6].map(k => drawRadius(k / 16));
    expect(radii[0]).toBeCloseTo(0.5, 10);
    expect(radii[5]).toBeCloseTo(2.2, 10);
    expect(new Set(radii.map(r => r.toFixed(3))).size).toBe(6);
    expect(wwBillboardProgram).toContain('rad = crownDropDrawRadius(typ);');
    expect(wwBillboardProgram).toContain('rad = crownDropDrawRadius(drawKind);');
    expect(wwBillboardProgram).not.toContain('rad = crownDropRadius(');
  });

  it('stretches fast drops up to twice their length and shades them as water beads', () => {
    expect(wwBillboardProgram).toContain('let stretch = 1.0 + smoothstep(60.0, 400.0, speed);');
    expect(wwBillboardProgram).toContain('density = (0.9 + 1.2 * nz + 2.4 * glint) * (1.0 - smoothstep(0.80, 1.0, r2))');
  });

  it('softens the crown rim and rounds its torn pieces', () => {
    expect(wwBillboardProgram).toContain('let lipA = 0.5 * (rec.xyz + neighbour.xyz);');
    expect(wwBillboardProgram).toContain('let lipB = select(neighbour.xyz, 0.5 * (neighbour.xyz + ww[after * 2u].xyz), afterLive);');
    expect(wwBillboardProgram).toContain('depth * mix(0.22, 1.0, intact)');
    expect(wwBillboardProgram).toContain('let edge = 1.0 - smoothstep(0.80 + 0.12 * cells, 1.0, height);');
    expect(wwBillboardProgram).toContain('density *= mix(piece, edge, intact);');
  });
});

describe('bubble WGSL wiring', () => {
  it('keeps every whitewater slot addressable by a 12-bit crown link', () => {
    expect(CAP_WW_MAX - 1).toBeLessThanOrEqual(0xfff);
  });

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

describe('whitewater in the billboard and heightfield renderers', () => {
  it('builds a depth-tested variant without SSFR water textures', async () => {
    const { whitewaterBillboardProgram } = await import('../src/shaders/3d/ssfrPass');
    const depth = whitewaterBillboardProgram('depth');
    expect(whitewaterBillboardProgram('ssfr')).toBe(wwBillboardProgram);
    expect(wwBillboardProgram).toContain('var texSm : texture_2d<f32>');
    expect(depth).not.toContain('texSm');
    expect(depth).not.toContain('texBack');
    expect(depth).toContain('override WW_LAYER : u32 = 0u;');
    expect(depth).toContain('(WW_LAYER == 1u && typ <= 2.5) || (WW_LAYER == 2u && typ > 2.5)');
    expect(depth).toContain('bubbleRadius(typ)');
  });

  it('keeps heightfield bubbles under the displayed waves', () => {
    const surface = whitewaterBillboardProgramSync('heightfield');
    const depth = whitewaterBillboardProgramSync('depth');
    expect(depth).not.toContain('wwDisplayedSurfaceY');
    expect(surface).toContain('override WW_LAYER : u32 = 0u;');
    expect(surface).toContain('@group(0) @binding(3) var<storage, read> hsWave : array<vec2f>;');
    expect(surface).toContain('wp.y = min(wp.y, surfY - halfHeight);');
    expect(surface).toContain('surfaceBubble || (foam && abs(motion.y) < 150.0 && wp.y < surfY + 12.0)');
    // Same grid mapping as the surface mesh: x over grid.zw, z over domain.xy, base grid.y.
    expect(surface).toContain('(xz.x - HS.grid.z) / max(HS.grid.w - HS.grid.z, 1e-3)');
    expect(surface).toContain('(xz.y - HS.domain.x) / max(HS.domain.y - HS.domain.x, 1e-3)');
    expect(surface).toContain('return HS.grid.y + mix(h0, h1, f.y);');
  });

  it('turns falling jet foam toward the camera instead of drawing it flat', () => {
    for (const code of [wwBillboardProgram, whitewaterBillboardProgramSync('depth')]) {
      expect(code).toContain('mix(flat, facing, smoothstep(150.0, 350.0, abs(motion.y)))');
    }
  });

  it('draws bubbles in both renderers', async () => {
    const { readFileSync } = await import('node:fs');
    const billboard = readFileSync('src/billboardRender3d.ts', 'utf8');
    const heightfield = readFileSync('src/heightfieldRender3d.ts', 'utf8');
    expect(billboard).toContain("layer: 'all', depthFormat: 'depth24plus'");
    expect(billboard).toContain('this.whitewaterOverlay()?.draw(pass)');
    // Underwater bubbles go into the refracted scene capture, the rest after the water.
    expect(heightfield).toContain("this.whitewaterOverlay('underwater')?.draw(scenePass)");
    expect(heightfield).toContain("this.whitewaterOverlay('aboveWater')?.draw(pass)");
    expect(heightfield).not.toContain('attachWhitewater(_buffer: GPUBuffer): void {}');
    expect(heightfield).toContain("depthFormat: 'depth24plus', surface: true");
    expect(heightfield).toContain('{ params: this.paramsBuffer, state: this.source.stateBuffer }');
  });
});
