import { describe, expect, it } from 'vitest';
import { DUCK_PROXY_VOLUME_RATIO, duckProxyExtent, duckProxySubmergedRatio, insideDuckProxy } from '../src/duckProxy3d';

describe('proxy composé du canard', () => {
  it('occupe un volume plausible sans doubler les intersections entre pièces', () => {
    expect(DUCK_PROXY_VOLUME_RATIO).toBeGreaterThan(0.50);
    expect(DUCK_PROXY_VOLUME_RATIO).toBeLessThan(0.66);
    expect(duckProxySubmergedRatio(-2)).toBe(0);
    expect(duckProxySubmergedRatio(2)).toBeCloseTo(DUCK_PROXY_VOLUME_RATIO, 5);
    expect(insideDuckProxy([0, -0.60, -0.08])).toBe(true);
    expect(insideDuckProxy([0, -0.85, 0])).toBe(false);
    expect(insideDuckProxy([0, 0.9, 0.42])).toBe(true);
  });

  it('approche une intégration indépendante plus fine à moins de 2 %', () => {
    let inside = 0;
    for (let x = 0; x < 40; x++) for (let y = 0; y < 32; y++) for (let z = 0; z < 44; z++) {
      if (insideDuckProxy([-1.1 + (x + 0.5) * 2.2 / 40,
        -0.62 + (y + 0.5) * 1.66 / 32, -1.42 + (z + 0.5) * 2.42 / 44])) inside++;
    }
    const reference = inside * 2.2 * 1.66 * 2.42 / (40 * 32 * 44) / (4 * Math.PI / 3);
    expect(Math.abs(DUCK_PROXY_VOLUME_RATIO / reference - 1)).toBeLessThan(0.02);
  });

  it('fait émerger tête et dos à masse historique constante', () => {
    let lower = -1, upper = 1;
    for (let i = 0; i < 40; i++) {
      const middle = (lower + upper) * 0.5;
      if (duckProxySubmergedRatio(middle) < 0.34) lower = middle;
      else upper = middle;
    }
    expect((lower + upper) * 0.5).toBeGreaterThan(-0.2);
    expect((lower + upper) * 0.5).toBeLessThan(0.2);
  });

  it('utilise des appuis ellipsoïdaux et conserve le volume après retournement', () => {
    expect(duckProxyExtent([0, -1, 0], 30)).toBeCloseTo(18.6);
    expect(duckProxyExtent([0, 1, 0], 30)).toBeCloseTo(31.2);
    expect(duckProxyExtent([0, 0, -1], 30)).toBeCloseTo(42.6);
    const normal = [0.6, 0.8, 0];
    expect(duckProxySubmergedRatio(0.12, normal)
      + duckProxySubmergedRatio(-0.12, normal.map(value => -value)))
      .toBeCloseTo(DUCK_PROXY_VOLUME_RATIO, 5);
  });

  it.each([100, 1400])('amortit une chute pendant 60 secondes à gravité %i sans traverser le fond', gravity => {
    const radius = 30, waterY = 102, dt = 1 / 120;
    let y = 180, velocity = 0, minY = y;
    for (let step = 0; step < 7200; step++) {
      const displacement = duckProxySubmergedRatio((waterY - y) / radius);
      velocity += gravity * (displacement / 0.34 - 1) * dt;
      velocity *= Math.exp(-7 * displacement * dt);
      y += velocity * dt;
      minY = Math.min(minY, y);
    }
    expect(minY).toBeGreaterThan(radius);
    expect(Math.abs(velocity)).toBeLessThan(0.01);
    expect(y).toBeGreaterThan(96);
    expect(y).toBeLessThan(108);
  });
});
