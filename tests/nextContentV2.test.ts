import { describe, expect, it } from 'vitest';
import experiences from '../src/next/content/experiences.json' with { type: 'json' };
import liquids from '../src/next/content/liquids.json' with { type: 'json' };
import solids from '../src/next/content/solids.json' with { type: 'json' };
import { CONTENT_SCHEMA_VERSION, OBJECTIVE_KINDS, migrateContentDocument } from '../src/next/content/schema';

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
  it('refuses unknown versions and schemas, the retired challenge catalogue included', () => {
    expect(migrateContentDocument({ ...liquids, version: 3 })).toMatchObject({ ok: false });
    for (const schema of ['__proto__', 'toString', 'water2d.unknown', 'water2d.challenges']) {
      expect(migrateContentDocument({ schema, version: 1 })).toMatchObject({ code: 'invalid-input' });
    }
    expect(migrateContentDocument(null)).toMatchObject({ code: 'invalid-input' });
  });
});
