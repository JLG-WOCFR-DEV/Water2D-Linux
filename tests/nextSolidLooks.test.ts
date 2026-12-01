import { describe, expect, it } from 'vitest';
import solidsDocument from '../src/next/content/solids.json';
import { SOLID_PATTERNS, type SolidDef } from '../src/next/content/schema';
import { createLiquidRuntimeFake } from '../src/next/liquid/fake';
import { bodyLook, LOOK_FLOATS, packBodyLooks, PLAIN_LOOK } from '../src/next/liquid/solidLooks';
import { bodyInspectorView } from '../src/next/ui/BodyInspector';

const solids = solidsDocument.solids as readonly SolidDef[];

describe('M1 material looks', () => {
  it('gives every catalogue solid a look, metals metallic and glass and ice transparent', () => {
    for (const solid of solids)
      expect(bodyLook(solid.id)).toEqual(
        expect.objectContaining({ roughness: solid.appearance.roughness, ior: solid.appearance.ior }),
      );
    expect(solids.filter((solid) => solid.appearance.metallic === 1).map((solid) => solid.id)).toEqual([
      'aluminium',
      'acier',
    ]);
    expect(solids.filter((solid) => solid.appearance.transmission === 1).map((solid) => solid.id)).toEqual([
      'glace',
      'verre',
    ]);
    // Measured F0 and IOR carry their source; the common dielectric 1.5 does not pretend to one.
    for (const solid of solids)
      expect(solid.appearance.source === null).toBe(
        solid.appearance.ior === 1.5 && solid.appearance.metallic === 0,
      );
  });

  it('draws the duck in rubber, a scene material by its PBR values, anything else as a plastic', () => {
    expect(bodyLook('canard')).toEqual(bodyLook('caoutchouc'));
    const scene = [
      {
        id: 'verre-teinte',
        baseColorLinear: [0.2, 0.5, 0.3, 1] as const,
        roughness: 0.1,
        metalness: 0,
        ior: 1.6,
        transmission: 1,
      },
    ];
    expect(bodyLook('verre-teinte', scene)).toEqual({
      ...PLAIN_LOOK,
      roughness: 0.1,
      ior: 1.6,
      transmission: 1,
    });
    expect(bodyLook('inconnu')).toEqual(PLAIN_LOOK);
    expect(bodyLook(null)).toEqual(PLAIN_LOOK);
  });

  it('packs two vec4 per slot with the pattern index, empty slots plain', () => {
    const data = packBodyLooks([bodyLook('chene'), null], 2);
    expect(data.length).toBe(2 * LOOK_FLOATS);
    expect(Array.from(data.subarray(0, 8))).toEqual([
      0.5,
      0,
      0,
      SOLID_PATTERNS.indexOf('oak'),
      1.5,
      expect.closeTo(0.6, 6),
      0,
      0,
    ]);
    expect(Array.from(data.subarray(8, 16))).toEqual([0.5, 0, 0, 0, 1.5, 0, 0, 0]);
  });

  it('changes an object to a catalogue material: density and material together; unknown materials refused', () => {
    const tasks: (() => void)[] = [];
    const runtime = createLiquidRuntimeFake({
      schedule: (task) => {
        tasks.push(task);
      },
      liquidDensityKgPerM3: 1000,
    });
    while (tasks.length) tasks.shift()?.();
    const added = runtime.addBody({
      shape: 'sphere',
      sizeMetres: 0.02,
      densityKgPerM3: 2700,
      materialId: 'granite',
    });
    if (!added.ok) throw new Error(added.detail);
    // Granite and aluminium share 2 700 kg/m³: the object's own material tells them apart.
    expect(runtime.setBody(added.value, { materialId: 'aluminium' }).ok).toBe(true);
    expect(runtime.status().bodies[0]).toEqual(
      expect.objectContaining({ materialId: 'aluminium', densityKgPerM3: 2700 }),
    );
    expect(bodyInspectorView(runtime.status(), added.value, 'fr', solids).materialId).toBe('aluminium');
    expect(runtime.setBody(added.value, { materialId: 'acier' }).ok).toBe(true);
    expect(runtime.status().bodies[0].densityKgPerM3).toBe(7900);
    expect(runtime.setBody(added.value, { materialId: 'marbre' })).toEqual(
      expect.objectContaining({ ok: false, code: 'invalid-input' }),
    );
  });
});
