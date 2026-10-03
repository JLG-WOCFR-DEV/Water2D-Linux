import { describe, expect, it } from 'vitest';
import { InkAppearancePublication3D, hasUsefulInkCoverage3D, admitInkAppearance3D,
  type InkImageIdentity3D, type InkImageCoverage3D } from '../src/inkAppearance3d';

const image: InkImageIdentity3D = {
  sessionGeneration: 1, ownerGeneration: 2, materialEpoch: 3, submittedMaterialRevision: 4,
  physicalRevision: 5, geometryRevision: 6, renderProducerRevision: 7, capacity: 12000,
  renderer: 'ssfr', width: 640, height: 360, cameraRevision: 8, optionsRevision: 9, visualRevision: 10,
  heightfieldRevision: 11,
};
const coverage: InkImageCoverage3D = {
  concernedPixels: 1000, completePixels: 1000, concernedRadiance: 20, completeRadiance: 20,
  plumePixels: 100, completePlumePixels: 100, failedPaths: 0,
};

describe('admission du profil optique M5', () => {
  const options = Object.freeze({ materialEnabled: true, materialFaulted: false, pbf: true,
    anisotropic: true, diffusionPerSecond: 0, renderer: 'ssfr', view: 0, lampCount: 0,
    causticWeight: 0, whitewaterScale: 0, unsupportedObjects: 0 });

  it('arrêt de l’émetteur WW ne certifie pas la disparition des anciennes particules', () => {
    expect(admitInkAppearance3D(options, image, null)).toMatchObject({ ok: false, detail: 'whitewater-census' });
    expect(admitInkAppearance3D(options, image, { identity: image, livingSlots: 1 }))
      .toMatchObject({ ok: false, detail: 'living-whitewater' });
    expect(admitInkAppearance3D(options, image, { identity: { ...image, physicalRevision: 4 }, livingSlots: 0 }))
      .toMatchObject({ ok: false, reason: 'source-stale' });
    expect(admitInkAppearance3D(options, image, { identity: image, livingSlots: 0 })).toEqual({ ok: true });
  });

  it('refuse les options incompatibles sans les modifier pour obtenir une admission', () => {
    for (const changed of [{ renderer: 'heightfield' }, { renderer: 'billboard' }, { lampCount: 1 },
      { causticWeight: 0.5 }, { whitewaterScale: 1 }, { unsupportedObjects: 1 }, { diffusionPerSecond: 0.1 }]) {
      const requested = Object.freeze({ ...options, ...changed });
      expect(admitInkAppearance3D(requested, image, { identity: image, livingSlots: 0 })).toMatchObject({ ok: false });
      expect(requested).toEqual({ ...options, ...changed });
    }
  });
});

describe('publication des images M5', () => {
  it('ne livre aucune image au submit ni après une validation de source périmée', () => {
    const owner = new InkAppearancePublication3D();
    expect(owner.state.requested).toBe(false);
    owner.request();
    const first = owner.begin(image)!;
    expect(owner.canDeliver(first, image)).toBe(false);
    const current = { ...image, materialEpoch: 4, submittedMaterialRevision: 0 };
    owner.invalidate();
    const second = owner.begin(current)!;
    expect(owner.validate(first, image, coverage)).toBe(false);
    expect(owner.state.phase).toBe('pending');
    expect(owner.validate(second, current, coverage)).toBe(true);
    expect(owner.canDeliver(second, current)).toBe(true);
  });

  it('revérifie dimensions, vue, renderer et toute publication après map', () => {
    const owner = new InkAppearancePublication3D(); owner.request();
    const token = owner.begin(image)!; owner.validate(token, image, coverage);
    const changed: InkImageIdentity3D[] = [
      { ...image, width: 800 }, { ...image, cameraRevision: 9 }, { ...image, renderer: 'hybrid' },
      { ...image, physicalRevision: 6 }, { ...image, capacity: 36096 },
      { ...image, geometryRevision: 7 }, { ...image, renderProducerRevision: 8 },
      { ...image, ownerGeneration: 3 }, { ...image, sessionGeneration: 2 },
      { ...image, optionsRevision: 10 }, { ...image, visualRevision: 11 },
      { ...image, heightfieldRevision: 12 },
    ];
    for (const candidate of changed) expect(owner.canDeliver(token, candidate)).toBe(false);
    owner.begin(image); // same source, newer rendered image; old map cannot publish it
    expect(owner.canDeliver(token, image)).toBe(false);
    expect(owner.validate(token, image, coverage)).toBe(false);
  });

  it('compte les replis dans le dénominateur et distingue image partial de complete', () => {
    const owner = new InkAppearancePublication3D(); owner.request();
    const token = owner.begin(image)!;
    owner.validate(token, image, { ...coverage, completePixels: 995, completeRadiance: 19.95, failedPaths: 5 });
    expect(owner.state.phase).toBe('partial');
    expect(owner.canDeliver(token, image)).toBe(false);
    expect(owner.canDeliver(token, image, false)).toBe(true);
    expect(hasUsefulInkCoverage3D(owner.state.coverage!, image)).toBe(true);
    expect(hasUsefulInkCoverage3D({ ...coverage, completeRadiance: 0.5 }, image)).toBe(false);
    expect(hasUsefulInkCoverage3D({ ...coverage, completePlumePixels: 99 }, image)).toBe(false);
    expect(hasUsefulInkCoverage3D(coverage, { width: -640, height: -360 })).toBe(false);
    expect(hasUsefulInkCoverage3D({ ...coverage, concernedPixels: 0, completePixels: 0,
      concernedRadiance: 0, completeRadiance: 0, plumePixels: 0, completePlumePixels: 0 }, image)).toBe(false);
  });

  it('une faute persiste aux nouveaux encodes et lectures positives', () => {
    const owner = new InkAppearancePublication3D(); owner.request();
    const token = owner.begin(image)!;
    owner.fault(); owner.invalidate(); owner.request();
    expect(owner.begin(image)).toBeNull();
    expect(owner.validate(token, image, coverage)).toBe(false);
    expect(owner.state.phase).toBe('faulted');
    owner.disable(); owner.request();
    expect(owner.begin({ ...image, ownerGeneration: 3 })).not.toBeNull();
  });

  it('reset/disable/fermeture pendant map invalident la livraison retenue', () => {
    for (const action of ['invalidate', 'disable', 'close'] as const) {
      const owner = new InkAppearancePublication3D(); owner.request();
      const token = owner.begin(image)!; owner.validate(token, image, coverage);
      owner[action]();
      expect(owner.canDeliver(token, image)).toBe(false);
      expect(owner.validate(token, image, coverage)).toBe(false);
    }
    const closed = new InkAppearancePublication3D(); closed.close();
    expect(() => closed.request()).toThrow('fermée');
  });

  it('rejette un diagnostic impossible au lieu de réparer ses compteurs', () => {
    const invalid = [{ ...coverage, completePixels: 1001 },
      { ...coverage, completePlumePixels: 99 },
      { ...coverage, completePixels: 0 }, { ...coverage, concernedRadiance: NaN },
      { ...coverage, concernedPixels: image.width * image.height + 1,
        completePixels: image.width * image.height + 1 }];
    for (const counters of invalid) {
      const owner = new InkAppearancePublication3D(); owner.request();
      const token = owner.begin(image)!;
      expect(owner.validate(token, image, counters)).toBe(false);
      expect(owner.state.phase).toBe('faulted');
    }
  });
});
