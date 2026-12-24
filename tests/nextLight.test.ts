import { describe, expect, test } from 'vitest';
import { LIGHT_VOLUME, LightVolume, milkInWater } from '../src/next/render/core/lightVolume';
import { WATER_SHADER } from '../src/next/render/core/water';

describe('light in the water', () => {
  test('milk is diluted in proportion of the published whole milk', () => {
    const { scatter, absorb } = milkInWater(1);
    expect(scatter[1]).toBeCloseTo(0.321, 6);
    expect(absorb[2]).toBeCloseTo(0.0014, 6);
    expect(milkInWater(0).scatter).toEqual([0, 0, 0]);
    expect(milkInWater(-3).scatter.every((v) => v === 0)).toBe(true);
  });
  test('cells are about cubic and even, whatever the tank', () => {
    for (const size of [
      [0.6, 0.4, 0.4],
      [0.18, 0.1, 0.18],
      [1.2, 0.3, 0.05],
    ] as const) {
      const dims = LightVolume.dimsFor(size, LIGHT_VOLUME.cells);
      expect(dims.every((d) => d % 2 === 0 && d >= 8)).toBe(true);
      expect(Math.max(...dims)).toBe(LIGHT_VOLUME.cells);
    }
  });
  test('the frame uniform declares the rows the volume writes', () => {
    for (const name of ['lightGrid', 'lightMedium', 'lightRays', 'lightField', 'spotPlace', 'spotAxis', 'spotColour'])
      expect(WATER_SHADER).toMatch(new RegExp(`^  ${name}: vec4f,`, 'm'));
  });
});
