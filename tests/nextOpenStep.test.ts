import { describe, expect, it } from 'vitest';
import { sceneById } from '../src/next/content/scenes';
import { TIERS } from '../src/next/liquid/apic/layout';
import { stepsLong, tierForScene } from '../src/next/liquid/apic/openStep';
import { steadyQuanta } from '../src/next/liquid/smoothView';
import { planBatch, type OpeningAction } from '../src/next/play/openings';

describe('1/60 s in open water at Low and Standard', () => {
  it('takes the plain tanks, and leaves the scenes that need a short step', () => {
    for (const id of ['calme', 'vagues', 'grand-splash', 'canard', 'rupture-barrage', 'encre'])
      expect(stepsLong(sceneById(id)!), id).toBe(true);
    for (const id of [
      'vanne',
      'ile',
      'bocal-rond',
      'canard-jet',
      'goutte-apesanteur',
      'marees',
      'seau-newton',
      'miel',
      'eureka',
    ])
      expect(stepsLong(sceneById(id)!), id).toBe(false);
  });
  it('squares the FLIP share with the step, and leaves High as it is', () => {
    const scene = sceneById('vagues')!;
    for (const tier of [TIERS.low, TIERS.default]) {
      const open = tierForScene(tier, scene);
      expect(open.quantumSeconds).toBeCloseTo(1 / 60, 9);
      expect(open.flipRatio).toBeCloseTo((tier.flipRatio ?? 0) ** 2, 9);
      expect(open.surfaceFlipRatio).toBeCloseTo((tier.surfaceFlipRatio ?? 0) ** 2, 9);
    }
    expect(tierForScene(TIERS.high, scene)).toBe(TIERS.high);
    expect(tierForScene(TIERS.default, sceneById('vanne')!)).toBe(TIERS.default);
  });
  it('draws one quantum a refresh however the clock trembles, without gaining or losing time', () => {
    let debt = 0,
      last = 0,
      total = 0;
    const seen: number[] = [];
    for (let i = 0; i < 600; i++) {
      debt += 1 + 0.08 * Math.sin(i * 2.1);
      last = steadyQuanta(debt, last);
      debt -= last;
      total += last;
      seen.push(last);
    }
    expect(seen.slice(2).every((n) => n === 1)).toBe(true);
    expect(Math.abs(total - 600)).toBeLessThanOrEqual(1);
    // 30 pictures a second, then back: it follows.
    expect(steadyQuanta(2.4, 1)).toBe(2);
    expect(steadyQuanta(0.5, 1)).toBe(0);
  });
  it('plays an opening at the same second whatever the quantum', () => {
    const action = { tick: 120 } as OpeningAction;
    expect(planBatch(0, 200, [action]).parts[0].quanta).toBe(120);
    expect(planBatch(0, 200, [action], 1 / 60).parts[0].quanta).toBe(60);
  });
});
