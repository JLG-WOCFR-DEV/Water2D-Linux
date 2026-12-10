import { describe, expect, it } from 'vitest';
import {
  CALM_AFTER_SECONDS,
  CALM_RAMP_SECONDS,
  CALM_RATE_PER_SECOND,
  calmFactors,
  LIVE,
} from '../src/next/liquid/apic/calm';
import { sceneById } from '../src/next/content/scenes';
import { VASES_LEVELS } from '../src/next/content/scenes/vasesScene';
import { params } from '../src/next/params';
import { validateSceneDoc4 } from '../src/next/scene-v2/codec';
import { levelMarksFor } from '../src/next/liquid/runtime';

const QUANTUM = 1 / 120,
  SUBSTEP = QUANTUM / 2,
  ticks = (seconds: number) => Math.round(seconds / QUANTUM);

describe('calm (O3: water left alone settles)', () => {
  it('leaves the water live until the idle delay', () => {
    expect(calmFactors(0, QUANTUM, SUBSTEP)).toBe(LIVE);
    expect(calmFactors(ticks(CALM_AFTER_SECONDS), QUANTUM, SUBSTEP)).toBe(LIVE);
  });

  it('ramps the damping in and the FLIP share out', () => {
    const mid = calmFactors(ticks(CALM_AFTER_SECONDS + CALM_RAMP_SECONDS / 2), QUANTUM, SUBSTEP);
    expect(mid.amount).toBeCloseTo(0.5, 6);
    expect(mid.flipScale).toBeCloseTo(0.5, 6);
    expect(mid.keep).toBeCloseTo(Math.exp(-CALM_RATE_PER_SECOND * 0.5 * SUBSTEP), 9);
    const full = calmFactors(ticks(CALM_AFTER_SECONDS + CALM_RAMP_SECONDS + 30), QUANTUM, SUBSTEP);
    expect(full).toEqual({ keep: Math.exp(-CALM_RATE_PER_SECOND * SUBSTEP), flipScale: 0, amount: 1 });
  });

  it('never stops the water outright: a second of full calm keeps e^-2 of a velocity', () => {
    const full = calmFactors(ticks(60), QUANTUM, SUBSTEP);
    expect(full.keep ** (1 / SUBSTEP)).toBeCloseTo(Math.exp(-CALM_RATE_PER_SECOND), 9);
  });
});

describe('level marks (O3)', () => {
  it('puts one scale on each side of the vases partition, numbers away from it', () => {
    const marks = sceneById('vases-communicants')!.world.levelMarks!;
    expect(marks.stepMetres).toBe(0.01);
    expect(marks.majorEvery).toBe(5);
    expect(marks.scales.map((s) => [Math.sign(s.xMetres), s.labelSide])).toEqual([
      [-1, 'left'],
      [1, 'right'],
    ]);
  });

  it('widens the vases hole to 3.2 x 1.6 cm so the branches level out in about ten seconds', () => {
    expect(VASES_LEVELS.hole).toBeCloseTo(0.016, 9);
    expect(VASES_LEVELS.holeWidth).toBeCloseTo(0.032, 9);
  });

  it('shows Torricelli its scale on the reservoir and the other tanks one at each end', () => {
    expect(sceneById('jets-torricelli')!.world.levelMarks!.scales).toHaveLength(1);
    const calme = sceneById('calme')!;
    expect(calme.world.levelMarks).toBeUndefined();
    const marks = levelMarksFor(calme);
    expect(marks.scales.map((s) => s.labelSide)).toEqual(['right', 'left']);
    expect(marks.scales[0].xMetres).toBeCloseTo(calme.tank.bounds.min[0] + 0.03, 9);
  });

  it('rejects a fractional major step and more than four scales', () => {
    const scene = sceneById('vases-communicants')!;
    const withMarks = (levelMarks: unknown) =>
      validateSceneDoc4({ ...scene, world: { ...scene.world, levelMarks } }, params);
    expect(withMarks(scene.world.levelMarks).ok).toBe(true);
    expect(withMarks({ ...scene.world.levelMarks, majorEvery: 2.5 }).ok).toBe(false);
    const scale = { xMetres: 0, labelSide: 'left' };
    expect(
      withMarks({ stepMetres: 0.01, majorEvery: 5, scales: [scale, scale, scale, scale, scale] }).ok,
    ).toBe(false);
  });
});
