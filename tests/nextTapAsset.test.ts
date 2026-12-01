import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGlb } from '../src/next/render/core/assets/glb';
import { tapPlacement, tapScale, meshBounds, TAP_SCALE } from '../src/next/render/core/tap/Tap';

const glb = readFileSync(new URL('../src/next/render/core/assets/robinet_chrome.glb', import.meta.url));

describe('P7 tap asset', () => {
  const triangles = parseGlb(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength));
  it('parses the chrome tap: thousands of triangles, metres, a spout reaching about 21 cm', () => {
    expect(triangles.length).toBeGreaterThan(10000);
    const { min, max } = meshBounds(triangles);
    expect(max[0] - min[0]).toBeGreaterThan(0.15);
    expect(max[0] - min[0]).toBeLessThan(0.4);
    expect(max[1] - min[1]).toBeGreaterThan(0.15);
    expect(max[1] - min[1]).toBeLessThan(0.4);
  });
  it('stands on the back rim with its outlet inside the tank, above the water', () => {
    const tank = { min: [-0.3, 0, -0.2], max: [0.3, 0.4, 0.2] } as const;
    const placed = tapPlacement(tank, 0.008, 0.5);
    expect(placed.outletMetres[0]).toBeCloseTo(0);
    expect(placed.outletMetres[1]).toBeGreaterThan(tank.max[1]);
    expect(placed.outletMetres[2]).toBeGreaterThan(tank.min[2]);
    expect(placed.outletMetres[2]).toBeLessThan(tank.max[2]);
  });
  it('shrinks with a narrow tank (P8 Goutte, 12 cm) and keeps the product scale otherwise', () => {
    expect(tapScale({ min: [-0.22, 0, -0.1], max: [0.22, 0.3, 0.1] })).toBeCloseTo(TAP_SCALE);
    expect(tapScale({ min: [-0.06, 0, -0.06], max: [0.06, 0.12, 0.06] })).toBeCloseTo(TAP_SCALE * 0.35);
    const small = tapPlacement({ min: [-0.06, 0, -0.06], max: [0.06, 0.12, 0.06] }, 0.003, 0.5);
    expect(small.outletMetres[2]).toBeLessThan(0.06);
  });
});
