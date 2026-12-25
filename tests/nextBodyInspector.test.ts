import { expect, it } from 'vitest';
import solidsDocument from '../src/next/content/solids.json';
import type { SolidDef } from '../src/next/content/schema';
import { createLiquidRuntimeFake } from '../src/next/liquid/fake';
import type { BodyInfo, LiquidStatus } from '../src/next/liquid/api';
import {
  attachBodyInspectorSource,
  bodyInspectorView,
  bodyListLabel,
  densityRequest,
  materialChoices,
} from '../src/next/ui/BodyInspector';

const solids = solidsDocument.solids as readonly SolidDef[];
const manualSchedule = () => {
  const tasks: (() => void)[] = [];
  return {
    schedule: (task: () => void) => {
      tasks.push(task);
    },
    ready: () => {
      while (tasks.length) tasks.shift()?.();
    },
  };
};
const statusWith = (bodies: readonly BodyInfo[], phase: LiquidStatus['phase'] = 'ready'): LiquidStatus => ({
  phase,
  backend: 'fake',
  particles: 0,
  bodies,
  simSeconds: 0,
  tick: 0,
  capabilities: ['bodies'],
  liquidDensityKgPerM3: 1000,
});
const body = (id: string, densityKgPerM3: number, massKg = 1, sizeMetres = 0.02): BodyInfo => ({
  id,
  shape: 'sphere',
  sizeMetres,
  massKg,
  densityKgPerM3,
  held: false,
});

it('labels the object list with exact material matches, localized custom density and predictions', () => {
  expect(bodyListLabel(body('pin', 510), 0, 1000, 'fr', solids)).toBe('Balle 1 · Pin sylvestre · Flotte');
  expect(bodyListLabel(body('near-pin', 512.5), 1, 1000, 'fr', solids)).toBe(
    'Balle 2 · Personnalisée (512,5 kg/m³) · Flotte',
  );
  expect(bodyListLabel(body('custom', 1000), 2, 1000, 'en', solids)).toBe(
    'Ball 3 · Custom (1,000 kg/m³) · Neither sinks nor floats',
  );
  expect(bodyListLabel(body('custom', 1500), 3, 1000, 'fr', solids)).toBe(
    'Balle 4 · Personnalisée (1 500 kg/m³) · Coule',
  );
  expect(bodyListLabel({ ...body('duck', 350), kind: 'duck' }, 4, 1000, 'fr', solids)).toBe(
    'Canard 5 · Caoutchouc creux (350 kg/m³) · Flotte',
  );
  expect(bodyListLabel({ ...body('granite', 2700), kind: 'pebble' }, 5, 1000, 'en', solids)).toBe(
    'Pebble 6 · Granite · Sinks',
  );
  const boulder: BodyInfo = {
    ...body('boulder', 2700, 5.8, 0.08),
    kind: 'pebble',
    materialId: 'granite',
    label: { fr: 'Gros rocher', en: 'Boulder' },
  };
  expect(bodyListLabel(boulder, 1, 1000, 'fr', solids)).toBe('Gros rocher 2 · Granit · Coule');
  expect(bodyListLabel(boulder, 1, 1000, 'en', solids)).toBe('Boulder 2 · Granite · Sinks');
});

it('names aluminium as aluminium although granite shares its density (B5)', () => {
  const aluminium: BodyInfo = { ...body('alu', 2700), kind: 'cube', materialId: 'aluminium' };
  expect(bodyListLabel(aluminium, 0, 1000, 'fr', solids)).toBe('Cube 1 · Aluminium · Coule');
  expect(bodyListLabel(aluminium, 0, 1000, 'en', solids)).toBe('Cube 1 · Aluminium · Sinks');
  expect(bodyListLabel({ ...aluminium, materialId: 'granite' }, 0, 1000, 'fr', solids)).toBe(
    'Cube 1 · Granit · Coule',
  );
  expect(bodyListLabel({ ...aluminium, densityKgPerM3: 2710 }, 0, 1000, 'fr', solids)).toBe(
    'Cube 1 · Personnalisée (2\u202f710 kg/m³) · Coule',
  );
  expect(bodyInspectorView(statusWith([aluminium]), 'alu', 'fr', solids).materialId).toBe('aluminium');
});

it('offers glass and ice on solid convex shapes, and excludes multi-part painted/mechanical ones unless already worn', () => {
  const ids = (kind: BodyInfo['kind'], materialId: string | null = null) =>
    materialChoices({ kind }, materialId, solids).map((solid) => solid.id);
  for (const kind of ['ball', 'cube', 'pebble', 'cylinder', 'prism'] as const)
    expect(ids(kind)).toEqual(solids.map((solid) => solid.id));
  for (const kind of ['duck', 'buoy', 'wheel'] as const) {
    expect(ids(kind)).not.toContain('verre');
    expect(ids(kind)).not.toContain('glace');
    expect(ids(kind)).toHaveLength(solids.length - 2);
  }
  expect(ids('wheel', 'verre')).toContain('verre');
  expect(ids(undefined)).toContain('glace');
});

it('labels the buoy and pinned paddlewheel appropriately', () => {
  const buoy: BodyInfo = { ...body('b', 460), kind: 'buoy', materialId: 'bouee' };
  const wheel: BodyInfo = { ...body('w', 720), kind: 'wheel', materialId: 'chene' };
  const prism: BodyInfo = { ...body('p', 2500), kind: 'prism', materialId: 'verre' };
  expect(bodyListLabel(buoy, 0, 1000, 'fr', solids)).toBe('Bouée 1 · Coque lestée (460 kg/m³) · Flotte');
  expect(bodyListLabel(wheel, 1, 1000, 'fr', solids)).toBe('Roue 2 · Chêne · Sur axe fixe');
  expect(bodyListLabel(wheel, 1, 1000, 'en', solids)).toBe('Wheel 2 · Oak · Pinned on axle');
  expect(bodyListLabel(prism, 2, 1000, 'en', solids)).toBe('Prism 3 · Glass · Sinks');
});

it('recognizes materials within 0.5% and keeps a custom density distinct', () => {
  expect(bodyInspectorView(statusWith([body('pin', 510)]), 'pin', 'fr', solids).materialId).toBe('pin');
  expect(bodyInspectorView(statusWith([body('near-pin', 512.5)]), 'near-pin', 'fr', solids).materialId).toBe(
    'pin',
  );
  expect(bodyInspectorView(statusWith([body('custom', 600)]), 'custom', 'fr', solids).materialId).toBeNull();
});

it('predicts cork and pine floating and steel sinking in water with the fake runtime', () => {
  const queue = manualSchedule();
  const runtime = createLiquidRuntimeFake({ schedule: queue.schedule, liquidDensityKgPerM3: 1000 });
  queue.ready();
  const predictions = ['liege', 'pin', 'acier'].map((materialId) => {
    const material = solids.find((candidate) => candidate.id === materialId)!;
    const added = runtime.addBody({
      shape: 'sphere',
      sizeMetres: 0.02,
      densityKgPerM3: material.densityKgPerM3.value,
    });
    expect(added.ok).toBe(true);
    return added.ok ? bodyInspectorView(runtime.status(), added.value, 'fr', solids).prediction : null;
  });
  expect(predictions).toEqual(['floats', 'floats', 'sinks']);
});

it('only allows adding while ready and below the eight-body limit', () => {
  expect(bodyInspectorView(statusWith([]), null, 'fr', solids).canAdd).toBe(true);
  expect(bodyInspectorView(statusWith([], 'loading'), null, 'fr', solids).canAdd).toBe(false);
  expect(
    bodyInspectorView(
      statusWith(Array.from({ length: 8 }, (_, index) => body(`b${index}`, 510))),
      null,
      'fr',
      solids,
    ).canAdd,
  ).toBe(false);
});

it('formats density, mass and diameter for French and English', () => {
  const selected = body('formatted', 916.7, 12.345, 0.02);
  const french = bodyInspectorView(statusWith([selected]), selected.id, 'fr', solids);
  const english = bodyInspectorView(statusWith([selected]), selected.id, 'en', solids);
  expect(french).toMatchObject({ densityText: '916,7', massText: '12,3', sizeText: '4,0' });
  expect(english).toMatchObject({ densityText: '916.7', massText: '12.3', sizeText: '4.0' });
});

it('accepts a French scientific decimal and returns runtime refusal codes for invalid densities', () => {
  expect(densityRequest('1,5e3', 'fr')).toEqual({ ok: true, value: 1500 });
  for (const draft of ['abc', '10', '30000']) {
    const result = densityRequest(draft, 'fr');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('invalid-input');
  }
});

it('replays current status, follows updates and detaches cleanly', () => {
  const queue = manualSchedule();
  const runtime = createLiquidRuntimeFake({ schedule: queue.schedule });
  queue.ready();
  const bodyCounts: number[] = [];
  const detach = attachBodyInspectorSource(runtime, (status) => bodyCounts.push(status.bodies.length));
  runtime.addBody({ shape: 'sphere', sizeMetres: 0.02, densityKgPerM3: 510 });
  detach();
  runtime.addBody({ shape: 'sphere', sizeMetres: 0.02, densityKgPerM3: 510 });
  expect(bodyCounts).toEqual([0, 1]);
});
