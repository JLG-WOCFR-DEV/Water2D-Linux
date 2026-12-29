import { describe, expect, it } from 'vitest';
import {
  bodyChanges,
  forcesChange,
  isUntouched,
  lightChange,
  sceneBodies,
  type BodyPlacement,
} from '../src/next/ui/composition';
import { defaultNozzle, NO_FORCES, type ForcesState } from '../src/next/ui/forces';
import { DEFAULT_WATER_STYLE, styledWater } from '../src/next/liquid/waterStyle';
import type { SceneDoc4 } from '../src/next/scene-v2/types';

const sphere = (radiusMetres: number, density: number, pbrMaterialId?: string) => ({
  shape: { kind: 'sphere', radiusMetres },
  massKg: density * (4 / 3) * Math.PI * radiusMetres ** 3,
  ...(pbrMaterialId ? { pbrMaterialId } : {}),
});
const authored = sceneBodies({
  bodies: [sphere(0.03, 600, 'bois'), sphere(0.02, 2700)],
} as unknown as Pick<SceneDoc4, 'bodies'>);
/** As read back from the card: 32-bit floats, moved by the water. */
const placed = (id: string, size: number, density: number, materialId?: string): BodyPlacement => ({
  id,
  centerMetres: [0.05, 0.1, -0.02],
  kind: 'ball',
  sizeMetres: Math.fround(size),
  densityKgPerM3: Math.fround(density),
  ...(materialId ? { materialId } : {}),
});
const own = [placed('body-0', 0.03, 600, 'bois'), placed('body-1', 0.02, 2700)];

describe('U4: what the visitor made of an experience', () => {
  it('sees no change when the objects have only moved', () => {
    expect(bodyChanges(authored, own)).toEqual({ objects: [], edits: [], removed: [] });
  });
  it('keeps an added object as it is, where it is', () => {
    const { objects, edits, removed } = bodyChanges(authored, [...own, placed('body-2', 0.04, 900, 'glace')]);
    expect({ edits, removed }).toEqual({ edits: [], removed: [] });
    expect(objects).toEqual([
      {
        kind: 'ball',
        position: [0.05, 0.1, -0.02],
        sizeMetres: Math.fround(0.04),
        densityKgPerM3: 900,
        materialId: 'glace',
      },
    ]);
  });
  it('tells an object added in the slot of a removed one from the experience’s own', () => {
    const change = bodyChanges(authored, [placed('body-0', 0.05, 2700, 'granit'), own[1]]);
    expect(change.removed).toEqual(['body-0']);
    expect(change.objects.map((object) => object.materialId)).toEqual(['granit']);
  });
  it('keeps the material and the density changed on an object of the experience', () => {
    expect(
      bodyChanges(authored, [placed('body-0', 0.03, 7850, 'acier'), placed('body-1', 0.02, 800)]).edits,
    ).toEqual([
      { id: 'body-0', densityKgPerM3: 7850, materialId: 'acier' },
      { id: 'body-1', densityKgPerM3: 800 },
    ]);
  });

  const nozzle = defaultNozzle({ min: [-0.3, 0, -0.2], max: [0.3, 0.4, 0.2] }),
    jet = (key: number) => ({ key, label: key, emitterId: `e${key}`, nozzle, rate: 'medium' as const });
  it('keeps only the forces that were touched, a stopped one included', () => {
    const start: ForcesState = { ...NO_FORCES, waves: { rhythm: 'resonance', height: 'medium' } };
    expect(forcesChange(start, start)).toEqual({});
    expect(forcesChange(start, { ...start, waves: null })).toEqual({ waves: null });
    const gravity = { strength: 'moon', angleDeg: 0 } as const;
    expect(forcesChange(start, { ...start, gravity })).toEqual({ gravity });
  });
  it('leaves the experience’s own nozzles flowing and adds the others', () => {
    const start: ForcesState = { ...NO_FORCES, jets: [jet(1), jet(2)] };
    expect(forcesChange(start, { ...start, jets: [...start.jets] })).toEqual({});
    expect(forcesChange(start, { ...start, jets: [start.jets[1], jet(3)] }).jets).toEqual({
      authored: [1],
      added: [{ nozzle, rate: 'medium' }],
    });
  });
  it('knows an untouched experience', () => {
    const light = {
      sun: { azimuthDeg: 1, elevationDeg: 2, colorTemperatureK: 5000, intensity: 1 },
      spot: null,
    };
    expect(lightChange(light, structuredClone(light))).toBeNull();
    const none = {
      light: null,
      forces: {},
      overflowOpen: null,
      repeat: null,
      valves: null,
      objects: [],
      edits: [],
      removed: [],
    };
    expect(isUntouched(none)).toBe(true);
    expect(isUntouched({ ...none, forces: { waves: null } })).toBe(false);
    expect(isUntouched({ ...none, light: { ...light, milk: 2 } })).toBe(false);
    expect(isUntouched({ ...none, obstacleMaterial: 'slate' })).toBe(false);
    expect(isUntouched({ ...none, obstacleMaterial: null })).toBe(true);
    expect(isUntouched({ ...none, waterStyle: DEFAULT_WATER_STYLE, dayCycle: false })).toBe(true);
    expect(isUntouched({ ...none, waterStyle: styledWater(DEFAULT_WATER_STYLE, { foam: 2 }) })).toBe(false);
    expect(isUntouched({ ...none, dayCycle: true })).toBe(false);
  });
});
