import { describe, expect, it } from 'vitest';
import experiences from '../src/next/content/experiences.json' with { type: 'json' };
import liquids from '../src/next/content/liquids.json' with { type: 'json' };
import solids from '../src/next/content/solids.json' with { type: 'json' };
import {
  CONTENT_SCHEMA_VERSION,
  OBJECTIVE_KINDS,
  migrateContentDocument,
  validateChallenges,
} from '../src/next/content/schema';

const regionMetres = { min: [0, 0, 0], max: [0.1, 0.1, 0.1] };
const challenge = {
  id: 'verre-plein',
  title: { fr: 'Verre plein', en: 'Full glass' },
  brief: { fr: 'Remplissez le verre.', en: 'Fill the glass.' },
  scene: 'calme',
  objective: { kind: 'volume-in-region', parameters: { materialId: 'eau', regionMetres } },
  comparison: 'at-least',
  stars: [0.5, 0.75, 0.95],
};
const document = (item = challenge) => ({ schema: 'water2d.challenges', version: 2, challenges: [item] });

describe('content v2 publication and migration (M23 / API6)', () => {
  it('freezes the four objective kinds and migrates every shipped v1 catalog without changing its data', () => {
    expect(CONTENT_SCHEMA_VERSION).toBe(2);
    expect(OBJECTIVE_KINDS).toEqual(['volume-in-region', 'body-in-region', 'max-spill', 'max-height']);
    for (const catalog of [experiences, liquids, solids]) {
      const before = structuredClone(catalog);
      const migrated = migrateContentDocument(catalog);
      expect(migrated).toEqual({ ok: true, value: { ...catalog, version: 2 } });
      expect(catalog).toEqual(before);
      if (!migrated.ok) throw new Error(migrated.detail);
      expect(migrateContentDocument(migrated.value)).toEqual(migrated);
    }
  });
  it('validates a typed challenge and exports a canonical v2 copy', () => {
    expect(validateChallenges(document()).ok).toBe(true);
    expect(migrateContentDocument(document())).toEqual({ ok: true, value: document() });
  });
  it('supports decreasing at-most thresholds for spill limits and rejects inconsistent scoring', () => {
    const spill = {
      ...challenge,
      comparison: 'at-most',
      stars: [1, 0.5, 0.1],
      objective: { kind: 'max-spill', parameters: { materialId: null, tankBoundsMetres: regionMetres } },
    };
    const doc = { schema: 'water2d.challenges', version: 2, challenges: [spill] };
    expect(validateChallenges(doc).ok).toBe(true);
    expect(validateChallenges({ ...doc, challenges: [{ ...spill, comparison: 'at-least' }] }).ok).toBe(false);
    expect(validateChallenges({ ...doc, challenges: [{ ...spill, stars: [1, 0.5, -0.1] }] }).ok).toBe(false);
    expect(validateChallenges(document({ ...challenge, comparison: 'wrong' })).ok).toBe(false);
  });
  it('requires bounded binary thresholds for body presence and explicit typed regions', () => {
    const body = {
      ...challenge,
      stars: [0.1, 0.5, 0.9],
      objective: { kind: 'body-in-region', parameters: { bodyId: 'body-1', regionMetres } },
    };
    expect(validateChallenges({ schema: 'water2d.challenges', version: 2, challenges: [body] }).ok).toBe(
      true,
    );
    expect(
      validateChallenges({
        schema: 'water2d.challenges',
        version: 2,
        challenges: [{ ...body, stars: [0.1, 0.5, 1.1] }],
      }).ok,
    ).toBe(false);
    expect(
      validateChallenges(
        document({
          ...challenge,
          objective: {
            kind: 'volume-in-region',
            parameters: { materialId: 'eau', regionMetres: { ...regionMetres, max: [NaN, 0.1, 0.1] } },
          },
        }),
      ).ok,
    ).toBe(false);
    expect(
      validateChallenges({
        ...document(),
        challenges: [{ ...challenge, objective: { kind: 'volume-in-region', parameters: { litres: 1 } } }],
      }).ok,
    ).toBe(false);
  });
  it('refuses ambiguous provisional challenges and unknown versions instead of inventing missing geometry', () => {
    const legacy = {
      schema: 'water2d.challenges',
      version: 1,
      challenges: [{ ...challenge, objective: { kind: 'volume-in-region', parameters: { litres: 1 } } }],
    };
    expect(migrateContentDocument(legacy)).toMatchObject({
      ok: false,
      detail: expect.stringContaining('explicit regions and comparison'),
    });
    expect(migrateContentDocument({ ...liquids, version: 3 })).toMatchObject({ ok: false });
    for (const schema of ['__proto__', 'toString', 'water2d.unknown']) {
      expect(migrateContentDocument({ schema, version: 1 })).toMatchObject({ code: 'invalid-input' });
    }
    expect(migrateContentDocument(null)).toMatchObject({ code: 'invalid-input' });
  });
});
