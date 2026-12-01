import { describe, expect, it } from 'vitest';
import catalog from '../src/next/content/liquids.json' with { type: 'json' };
import { validateLiquids } from '../src/next/content/schema';

const result = validateLiquids(catalog);
if (!result.ok) throw new Error(result.detail);
const liquids = new Map(result.value.map((liquid) => [liquid.id, liquid]));
const get = (id: string) => {
  const liquid = liquids.get(id);
  if (!liquid) throw new Error(`Missing liquid: ${id}`);
  return liquid;
};

describe('sourced liquid catalog (M14 / V2-3A)', () => {
  it('ships all nine requested materials through the frozen content validator', () => {
    expect([...liquids.keys()].sort()).toEqual([
      'eau',
      'eau-salee',
      'ethanol',
      'glycerine',
      'huile-olive',
      'huile-tournesol',
      'miel',
      'saumure',
      'sirop',
    ]);
    expect(result.value).toHaveLength(9);
  });

  it('makes the compositions of ambiguous mixtures explicit in both languages', () => {
    expect(get('sirop').name.fr).toMatch(/saccharose.*55.*masse/);
    expect(get('sirop').name.en).toMatch(/Sucrose.*55.*mass/);
    expect(get('eau-salee').name.fr).toMatch(/3,5.*sels marins/);
    expect(get('eau-salee').name.en).toMatch(/3\.5.*sea salts/);
    expect(get('saumure').name.fr).toContain('saturée (NaCl)');
    expect(get('saumure').name.en).toContain('Saturated brine (NaCl)');
    expect(get('miel').name.fr).toContain('18,8');
    expect(get('miel').name.en).toContain('18.8');
  });

  it('preserves measured temperatures instead of silently relabelling every source as 20°C', () => {
    for (const id of ['eau', 'eau-salee', 'saumure', 'sirop']) {
      expect(get(id).referenceTemperatureCelsius).toBe(20);
    }
    for (const id of ['glycerine', 'ethanol']) {
      expect(get(id).referenceTemperatureCelsius + 273.15).toBe(294);
    }
    expect(get('miel').referenceTemperatureCelsius).toBe(30);
    expect(get('huile-olive').referenceTemperatureCelsius).toBe(25);
    expect(get('huile-tournesol').referenceTemperatureCelsius).toBe(25);
    expect(get('huile-olive').viscosityPaSeconds.source.title).toContain('interpolated');
    expect(get('eau-salee').surfaceTensionNewtonsPerMetre.source.title).toContain('interpolation');
  });

  it('keeps dynamic viscosity, density and surface tension in SI units across different source tables', () => {
    // Independent checks against NBS table 132, EN14805 §4.3.8 and RSC table 2:
    // cP / mPa·s → Pa·s; g/cm³ → kg/m³; mN/m → N/m.
    expect(get('sirop').viscosityPaSeconds.value).toBeCloseTo(28.07 / 1000, 12);
    expect(get('saumure').viscosityPaSeconds.value).toBeCloseTo(1.9 / 1000, 12);
    expect(get('huile-olive').densityKgPerM3.value).toBeCloseTo(0.91 * 1000, 9);
    expect(get('huile-tournesol').surfaceTensionNewtonsPerMetre.value).toBeCloseTo(32.2 / 1000, 12);
    // ThermoML supplies glycerol viscosity directly in Pa·s, not in mPa·s.
    expect(get('glycerine').viscosityPaSeconds.value).toBeGreaterThan(1);
    expect(get('miel').viscosityPaSeconds.value).toBeGreaterThan(get('glycerine').viscosityPaSeconds.value);
  });

  it('distinguishes aqueous mixtures from the two water-immiscible oils', () => {
    expect(
      result.value
        .filter((liquid) => !liquid.miscibleWithWater)
        .map((liquid) => liquid.id)
        .sort(),
    ).toEqual(['huile-olive', 'huile-tournesol']);
    expect(get('eau').densityKgPerM3.value).toBeLessThan(get('eau-salee').densityKgPerM3.value);
    expect(get('eau-salee').densityKgPerM3.value).toBeLessThan(get('saumure').densityKgPerM3.value);
    for (const id of ['huile-olive', 'huile-tournesol']) {
      expect(get(id).densityKgPerM3.value).toBeLessThan(get('eau').densityKgPerM3.value);
    }
  });
});
