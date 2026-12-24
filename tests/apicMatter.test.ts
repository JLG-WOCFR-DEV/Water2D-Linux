import { describe, expect, it } from 'vitest';
import {
  diffuseReference1d,
  diffusionCoefficients,
  SALT_DIFFUSIVITY,
  MATTER_LANES,
  matterConfig,
  pigments,
  seedMatter,
} from '../src/next/liquid/apic/matter';
import { apicLayout, DEFAULT_TIER, seedParticles } from '../src/next/liquid/apic/layout';
import { parseSceneDoc4, serializeSceneDoc4, validateSceneDoc4 } from '../src/next/scene-v2/codec';
import { params } from '../src/next/params';
import ink from '../src/next/content/scenes/encre.json';
import rayleigh from '../src/next/content/scenes/doigts-rayleigh.json';
import type { SceneDoc4 } from '../src/next/scene-v2/types';
import { sceneById } from '../src/next/content/scenes';

describe('APIC matter: independent finite-volume diffusion reference', () => {
  it.each([60, 120, 240])('integrates all four scalar lanes over one physical second at %i Hz', (hz) => {
    const scene = ink as unknown as SceneDoc4;
    const dx = 0.008;
    const coefficients = diffusionCoefficients(scene, dx, 1 / hz);
    coefficients.forEach((value, i) => {
      const expected = i === 3 ? SALT_DIFFUSIVITY : matterConfig(scene).dyeDiffusivity;
      expect(value * hz * dx ** 2).toBeCloseTo(expected, 17);
    });
  });
  it('exchanges equal and opposite masses for unequal cell masses', () => {
    const mass = [2, 7, 1, 4],
      c = [1, 0.4, 0, 0.8],
      next = diffuseReference1d(c, mass, 0.5);
    [0.7, 0.4 + (0.6 - 0.2) / 7, 0.6, 0.7].forEach((c, i) => expect(next[i]).toBeCloseTo(c, 14));
    const total = (values: number[]) => values.reduce((s, v, i) => s + v * mass[i], 0);
    expect(total(next)).toBeCloseTo(total(c), 14);
    expect(Math.min(...next)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...next)).toBeLessThanOrEqual(1);
  });
  it('has closed boundaries, no exchange across an empty cell, and preserves constants', () => {
    expect(diffuseReference1d([1, 0, 0], [1, 0, 1], 0.5)).toEqual([1, 0, 0]);
    expect(diffuseReference1d([0.3, 0.3, 0.3], [1, 8, 2], 0.5)).toEqual([0.3, 0.3, 0.3]);
    expect(diffuseReference1d([1, 0], [1, 1], 0.5)).toEqual([0.5, 0.5]);
    for (const alpha of [-1, NaN, Infinity, 0.51])
      expect(() => diffuseReference1d([0, 1], [1, 1], alpha)).toThrow();
  });
  it('keeps mass and bounds under repeated maximal stable diffusion', () => {
    const mass = [0.2, 5, 1, 7, 0.4];
    let c = [0, 1, 0.1, 0, 1];
    const initial = c.reduce((s, v, i) => s + v * mass[i], 0);
    for (let step = 0; step < 1000; step++) {
      c = diffuseReference1d(c, mass, 0.5);
      expect(Math.min(...c)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...c)).toBeLessThanOrEqual(1);
    }
    expect(c.reduce((s, v, i) => s + v * mass[i], 0)).toBeCloseTo(initial, 12);
  });
});

describe('P6 SceneDoc4 scalar encoding', () => {
  for (const json of [ink, rayleigh])
    it(`validates and seeds ${json.id} with bounded scalar lanes`, () => {
      expect(validateSceneDoc4(json, params).ok).toBe(true);
      const scene = json as unknown as SceneDoc4,
        result = apicLayout(scene, DEFAULT_TIER);
      expect(sceneById(json.id)).toEqual(scene);
      const encoded = serializeSceneDoc4(scene, params);
      if (!encoded.ok) throw new Error(encoded.detail);
      expect(parseSceneDoc4(encoded.value, params)).toEqual({ ok: true, value: scene });
      if (!result.ok) throw new Error(result.detail);
      const seed = seedParticles(scene, result.value),
        records = new Float32Array((seed.length / 3) * 20);
      expect(seedMatter(scene, result.value, seed, records)).toBe(true);
      const config = matterConfig(scene);
      let salt = 0,
        cyan = 0,
        magenta = 0,
        yellow = 0,
        min = Infinity,
        max = -Infinity,
        expectedSalt = 0;
      for (let i = 0; i < seed.length / 3; i++) {
        for (const lane of MATTER_LANES) {
          min = Math.min(min, records[i * 20 + lane]);
          max = Math.max(max, records[i * 20 + lane]);
        }
        const point = [0, 1, 2].map(
          (a) => result.value.originMetres[a] + seed[i * 3 + a] * result.value.dxMetres,
        );
        const h =
          0.15 +
          0.003 *
            Math.sin((2 * Math.PI * (point[0] + 0.3)) / 0.12) *
            Math.sin((2 * Math.PI * (point[2] + 0.2)) / 0.12);
        if (point[1] >= h) expectedSalt++;
        cyan += records[i * 20 + 7];
        magenta += records[i * 20 + 11];
        yellow += records[i * 20 + 15];
        salt += records[i * 20 + 19];
      }
      expect(min).toBeGreaterThanOrEqual(0);
      expect(max).toBeLessThanOrEqual(1);
      // The ink scene carries cyan and yellow; the salt layer of the Rayleigh scene is dyed magenta (P6 interface).
      if (json.id === 'encre') {
        expect(cyan).toBeGreaterThan(0);
        expect(yellow).toBeGreaterThan(0);
        expect(salt).toBe(0);
        expect(config.salinity).toBe(false);
      } else {
        expect(magenta).toBeGreaterThan(0);
        expect(cyan).toBe(0);
        expect(salt).toBe(expectedSalt);
        expect(config.referenceDensity).toBe(998.2);
        expect(config.saltDensity).toBe(1024.9);
      }
    });
  it('encodes subtractive pigments, clips additions and keeps the unchanged particle lanes', () => {
    expect(pigments(0.6, [0, 1, 1, 1])).toEqual([0.6, 0, 0]);
    expect(pigments(0.8, [1, 0, 1, 1])).toEqual([0, 0.8, 0]);
    expect(pigments(1, [1, 1, 0, 1])).toEqual([0, 0, 1]);
    expect(MATTER_LANES).toEqual([7, 11, 15, 19]);
  });
  it('rejects malformed or unpaired interface perturbations', () => {
    const scene = structuredClone(rayleigh);
    for (const perturbation of [
      { amplitudeMetres: -0.001, wavelengthMetres: 0.12 },
      { amplitudeMetres: 0.006, wavelengthMetres: 0.12 },
      { amplitudeMetres: 0.003, wavelengthMetres: 0 },
      { amplitudeMetres: NaN, wavelengthMetres: 0.12 },
      { amplitudeMetres: 0.003 },
    ]) {
      const invalid = {
        ...scene,
        initialFluidRegions: [
          { ...scene.initialFluidRegions[0] },
          { ...scene.initialFluidRegions[1], interfacePerturbation: perturbation },
        ],
      };
      expect(validateSceneDoc4(invalid, params).ok).toBe(false);
    }
    scene.initialFluidRegions[0].bounds.max[1] = 0.14;
    expect(validateSceneDoc4(scene, params).ok).toBe(false);
  });
  it('adds overlapping dye zones with saturation and leaves a clean scene inactive', () => {
    const scene = ink as unknown as SceneDoc4,
      result = apicLayout(scene, DEFAULT_TIER);
    if (!result.ok) throw new Error(result.detail);
    const seed = seedParticles(scene, result.value),
      clean = { ...scene, dyeZones: [] },
      a = new Float32Array((seed.length / 3) * 20);
    expect(seedMatter(clean, result.value, seed, a)).toBe(false);
    expect(a.every((v) => v === 0)).toBe(true);
    const zone = { ...scene.dyeZones[0], bounds: scene.tank.bounds, concentration: 0.75 };
    const dyed = { ...scene, dyeZones: [zone, { ...zone, id: 'second' }] };
    expect(seedMatter(dyed, result.value, seed, a)).toBe(true);
    for (let p = 0; p < a.length; p += 20)
      if (a[p + 7] !== 1 || a[p + 11] !== 0 || a[p + 15] !== 0 || a[p + 19] !== 0)
        throw new Error('Incorrect saturation');
  });
});
