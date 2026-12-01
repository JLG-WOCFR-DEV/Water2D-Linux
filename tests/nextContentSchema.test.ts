import { describe, expect, it } from 'vitest';
import shippedExperiences from '../src/next/content/experiences.json' with { type: 'json' };
import shippedSolids from '../src/next/content/solids.json' with { type: 'json' };
import {
  validateChallenges,
  validateExperiences,
  validateLiquids,
  validateSolids,
} from '../src/next/content/schema';

const source = {
  title: 'CRC Handbook of Chemistry and Physics, 104th ed.',
  publisher: 'CRC Press',
  year: 2023,
  url: 'https://hbcp.chemnetbase.com/',
};
const experience = {
  id: 'lacher-balle',
  tranche: 'T1',
  title: { fr: 'Lâcher une balle', en: 'Drop a ball' },
  summary: {
    fr: 'Bois ou pierre : qui flotte, qui coule ?',
    en: 'Wood or stone: which floats, which sinks?',
  },
  scene: 'lacher-balle',
  tools: ['grab', 'ball'],
  requires: ['bodies'],
  science: {
    text: {
      fr: 'Un corps flotte si sa densité est inférieure à celle du liquide.',
      en: 'A body floats when it is less dense than the liquid.',
    },
    sources: [source],
  },
};
const experiences = (items: unknown[]) => ({ schema: 'water2d.experiences', version: 1, experiences: items });
const detail = (result: { ok: boolean; detail?: string }) => (result.ok ? '' : result.detail);
const authoredScenes = import.meta.glob<{ readonly id: string }>('../src/next/content/scenes/*.json', {
  eager: true,
  import: 'default',
});
const authoredSceneIds = new Set(Object.values(authoredScenes).map((scene) => scene.id));

describe('content schemas (V2-01)', () => {
  it('accepts a valid experience list', () => {
    const result = validateExperiences(
      experiences([experience, { ...experience, id: 'vagues', scene: null, science: null, requires: [] }]),
    );
    expect(result.ok).toBe(true);
  });

  it('refuses unknown keys, missing locales, invented capabilities and duplicates with a precise path', () => {
    expect(detail(validateExperiences(experiences([{ ...experience, difficulty: 2 }])))).toContain(
      '$.experiences[0].difficulty: unknown key',
    );
    expect(detail(validateExperiences(experiences([{ ...experience, title: { fr: 'Lâcher' } }])))).toContain(
      'title.en: missing key',
    );
    expect(
      detail(validateExperiences(experiences([{ ...experience, requires: ['teleportation'] }]))),
    ).toContain('unknown capability');
    expect(detail(validateExperiences(experiences([{ ...experience, tools: ['grab', 'grab'] }])))).toContain(
      'duplicate',
    );
    expect(detail(validateExperiences(experiences([experience, experience])))).toContain(
      'duplicate "lacher-balle"',
    );
    expect(detail(validateExperiences(experiences([{ ...experience, id: 'Lacher_Balle' }])))).toContain(
      'kebab-case',
    );
    expect(
      validateExperiences({ schema: 'water2d.experiences', version: 3, experiences: [experience] }).ok,
    ).toBe(false);
    expect(validateExperiences(experiences([])).ok).toBe(false);
  });

  it('enforces text limits and sourced science', () => {
    expect(
      detail(
        validateExperiences(
          experiences([{ ...experience, summary: { ...experience.summary, fr: 'x'.repeat(91) } }]),
        ),
      ),
    ).toContain('longer than 90');
    const long = Array.from({ length: 121 }, () => 'mot').join(' ');
    expect(
      detail(
        validateExperiences(
          experiences([{ ...experience, science: { ...experience.science, text: { fr: long, en: 'ok' } } }]),
        ),
      ),
    ).toContain('more than 120 words');
    expect(
      detail(
        validateExperiences(
          experiences([{ ...experience, science: { ...experience.science, sources: [] } }]),
        ),
      ),
    ).toContain('at least 1');
    expect(
      detail(
        validateExperiences(
          experiences([
            {
              ...experience,
              science: { ...experience.science, sources: [{ ...source, url: 'http://example.org' }] },
            },
          ]),
        ),
      ),
    ).toContain('https');
  });

  it('requires a source for every physical value of liquids and solids', () => {
    const value = (number: number) => ({ value: number, source });
    const water = {
      id: 'eau',
      name: { fr: 'Eau douce', en: 'Fresh water' },
      referenceTemperatureCelsius: 20,
      densityKgPerM3: value(998.2),
      viscosityPaSeconds: value(0.001002),
      surfaceTensionNewtonsPerMetre: value(0.0728),
      refractiveIndex: value(1.333),
      miscibleWithWater: true,
      colorSrgb: '#e8f4f8',
    };
    expect(validateLiquids({ schema: 'water2d.liquids', version: 1, liquids: [water] }).ok).toBe(true);
    expect(
      detail(
        validateLiquids({
          schema: 'water2d.liquids',
          version: 1,
          liquids: [{ ...water, densityKgPerM3: 998.2 }],
        }),
      ),
    ).toContain('densityKgPerM3: expected an object');
    expect(
      detail(
        validateLiquids({
          schema: 'water2d.liquids',
          version: 1,
          liquids: [{ ...water, refractiveIndex: { value: 1.333 } }],
        }),
      ),
    ).toContain('source: missing key');
    expect(
      detail(
        validateLiquids({
          schema: 'water2d.liquids',
          version: 1,
          liquids: [{ ...water, colorSrgb: '#FFF' }],
        }),
      ),
    ).toContain('#rrggbb');
    const cork = {
      id: 'liege',
      name: { fr: 'Liège', en: 'Cork' },
      densityKgPerM3: value(240),
      colorSrgb: '#b08a5a',
      appearance: {
        roughness: 0.85,
        metallic: 0,
        ior: 1.5,
        transmission: 0,
        pattern: 'cork',
        porosity: 0.6,
        source: null,
      },
    };
    expect(validateSolids({ schema: 'water2d.solids', version: 1, solids: [cork] }).ok).toBe(true);
    expect(
      validateSolids({
        schema: 'water2d.solids',
        version: 1,
        solids: [{ ...cork, appearance: { ...cork.appearance, pattern: 'marble' } }],
      }).ok,
    ).toBe(false);
    expect(
      validateSolids({
        schema: 'water2d.solids',
        version: 1,
        solids: [{ ...cork, appearance: { ...cork.appearance, roughness: 2 } }],
      }).ok,
    ).toBe(false);
    expect(
      validateSolids({
        schema: 'water2d.solids',
        version: 1,
        solids: [{ ...cork, densityKgPerM3: value(5) }],
      }).ok,
    ).toBe(false);
  });

  it('validates frozen v2 challenges with typed regions and ascending at-least thresholds', () => {
    const challenge = {
      id: 'verre-plein',
      title: { fr: 'Verre plein', en: 'Full glass' },
      brief: { fr: 'Remplis le verre sans renverser.', en: 'Fill the glass without spilling.' },
      scene: 'verre',
      objective: {
        kind: 'volume-in-region',
        parameters: { materialId: null, regionMetres: { min: [0, 0, 0], max: [0.1, 0.1, 0.1] } },
      },
      comparison: 'at-least',
      stars: [0.5, 0.75, 0.95],
    };
    expect(validateChallenges({ schema: 'water2d.challenges', version: 2, challenges: [challenge] }).ok).toBe(
      true,
    );
    expect(
      validateChallenges({
        schema: 'water2d.challenges',
        version: 2,
        challenges: [{ ...challenge, stars: [0.9, 0.5, 1] }],
      }).ok,
    ).toBe(false);
    expect(
      validateChallenges({
        schema: 'water2d.challenges',
        version: 2,
        challenges: [{ ...challenge, objective: { kind: 'teleport', parameters: {} } }],
      }).ok,
    ).toBe(false);
  });

  it('validates the shipped experience inventory (V2-05) and keeps T1 within bodies/waves', () => {
    const result = validateExperiences(shippedExperiences);
    if (!result.ok) throw new Error(result.detail);
    expect(result.value.length).toBeGreaterThanOrEqual(12);
    const t1Scenes = new Set(['calme', 'lacher-balle', 'bois-pierre', 'vagues', 'grand-splash', 'canard']);
    for (const experience of result.value) {
      if (experience.tranche === 'T1') {
        expect(
          experience.requires.every((capability) => capability === 'bodies' || capability === 'waves'),
        ).toBe(true);
        if (experience.scene !== null) expect(t1Scenes.has(experience.scene)).toBe(true);
      }
      if (experience.scene !== null) expect(authoredSceneIds.has(experience.scene)).toBe(true);
    }
  });

  it('keeps authored scene ids unique and consistent with their JSON filenames across tranches', () => {
    expect(authoredSceneIds.size).toBe(Object.keys(authoredScenes).length);
    for (const [file, scene] of Object.entries(authoredScenes))
      expect(file.endsWith(`/${scene.id}.json`)).toBe(true);
  });

  it('validates the shipped solids (V2-1C) and orders them light to heavy', () => {
    const result = validateSolids(shippedSolids);
    if (!result.ok) throw new Error(result.detail);
    expect(result.value.length).toBeGreaterThanOrEqual(10);
    const densities = result.value.map((solid) => solid.densityKgPerM3.value);
    expect(densities).toEqual([...densities].sort((a, b) => a - b));
    expect(
      result.value.some((solid) => solid.densityKgPerM3.value < 1000) &&
        result.value.some((solid) => solid.densityKgPerM3.value > 1000),
    ).toBe(true);
  });
});
