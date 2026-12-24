import { describe, expect, test } from 'vitest';
import { LIGHT_VOLUME, LightVolume, milkInWater } from '../src/next/render/core/lightVolume';
import { DEFAULT_LIGHT, LIQUID_LIMITS, checkLight, lampLightSpec } from '../src/next/liquid/api';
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
  test('a lamp hangs over the rim in the dark, and leaves the lights in the water alone', () => {
    const tank = { min: [-0.3, 0, -0.2], max: [0.3, 0.4, 0.2] } as const;
    const lit = lampLightSpec({ ...DEFAULT_LIGHT, waterLights: [], milk: 1 }, tank);
    expect(checkLight(lit).ok).toBe(true);
    expect(lit).toMatchObject({ ambiance: 'night', roomLamp: false, milk: 1, waterLights: [] });
    expect(lit.sun.intensity).toBe(0);
    expect(lit.spot!.positionMetres[1]).toBeGreaterThan(tank.max[1]);
    expect(lit.spot!.targetMetres[1]).toBe(0);
  });
  test('milk stays within its limits, and is none unless asked for', () => {
    const { max } = LIQUID_LIMITS.light.milk;
    expect(DEFAULT_LIGHT.milk).toBeUndefined();
    for (const [milk, ok] of [
      [0, true],
      [max, true],
      [max + 0.1, false],
      [-0.1, false],
      [Number.NaN, false],
    ] as const)
      expect(checkLight({ ...DEFAULT_LIGHT, milk }).ok).toBe(ok);
  });
  test('LEDs and neons light the water once: the volume or their earlier halo, never both', () => {
    expect(WATER_SHADER).toContain('if (waterLightCount() > 0u && !lightOn()) { colour += throughput * waterLightVolumeGlow(');
    expect(WATER_SHADER.match(/if \(inWater && emittersOn\(\)\) \{ \w+ = emittersOnSurface\(/g)).toHaveLength(2);
  });
  test('the light of a neon is that of a line of points', () => {
    // emitterLight's closed form against a sum of 4000 points, beside the middle and past an end.
    for (const [along, height] of [
      [0, 0.03],
      [0.05, 0.1],
      [0.2, 0.05],
    ]) {
      const half = 0.11,
        points = 4000;
      let sum = 0;
      for (let i = 0; i < points; i++) {
        const x = -half + ((i + 0.5) / points) * 2 * half;
        sum += 1 / points / ((along - x) ** 2 + height ** 2);
      }
      const closed = (Math.atan((half - along) / height) + Math.atan((half + along) / height)) / height / (2 * half);
      expect(closed / sum).toBeCloseTo(1, 4);
    }
  });
});
