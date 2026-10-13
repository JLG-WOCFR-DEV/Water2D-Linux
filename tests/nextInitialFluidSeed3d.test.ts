import { describe, expect, it } from 'vitest';
import { params } from '../src/next/params';
import { projectSceneDoc4ToV3, serializeSceneDoc4, parseSceneDoc4,
  validateSceneDoc4, type SceneDoc4 } from '../src/next/scene-v2';
import { seedInitialFluidRegions3d } from '../src/next/mpm/initialFluidSeed3d';
import { freshPreviewGravityScene, readPreviewGravityScene } from '../src/next/water/previewGravityScene';

const bounds = (min: [number, number, number], max: [number, number, number]) => ({ min, max });
const water = { id: 'initial-water', bounds: bounds([0, 0.2, 0], [0.2, 0.4, 0.2]),
  fluidMaterialId: 'water', velocityMPerSecond: [0.5, 0, 0] as const,
  dyeConcentration: 0.25, colorLinear: [0.1, 0.2, 0.3, 1] as const };
const oil = { id: 'initial-oil', bounds: bounds([0.2, 0.2, 0], [0.4, 0.4, 0.2]),
  fluidMaterialId: 'oil', velocityMPerSecond: [0, 0, 0] as const,
  dyeConcentration: 0, colorLinear: [1, 1, 1, 1] as const };
const scene = (): SceneDoc4 => {
  const base = freshPreviewGravityScene();
  return { ...base, fluidMaterials: [...base.fluidMaterials, { ...base.fluidMaterials[0], id: 'oil',
    densityKgPerM3: 850, viscosityPaSeconds: 0.1 }], initialFluidRegions: [water, oil] };
};

function accepted<T>(result: { ok: true; value: T } | { ok: false; detail: string }): T {
  if (!result.ok) throw Error(result.detail);
  return result.value;
}

describe('RF-14 physical initial fluid regions', () => {
  it('seeds water and oil at two resolutions without changing their continuum mass', () => {
    const coarse = accepted(seedInitialFluidRegions3d(scene(), params,
      { targetSpacingMetres: 0.2, particleCapacity: 16 }));
    const fine = accepted(seedInitialFluidRegions3d(scene(), params,
      { targetSpacingMetres: 0.1, particleCapacity: 16 }));
    expect(coarse.particles).toHaveLength(2);
    expect(fine.particles).toHaveLength(16);
    expect(coarse.prescribedVolumeCubicMetres).toBeCloseTo(0.016, 12);
    expect(coarse.prescribedMassKg).toBeCloseTo(14.8, 12);
    for (const seed of [coarse, fine]) {
      expect(seed.representedVolumeCubicMetres).toBeCloseTo(seed.prescribedVolumeCubicMetres, 6);
      expect(seed.representedMassKg).toBeCloseTo(seed.prescribedMassKg, 5);
      expect(seed.particles.reduce((sum, particle) => sum + particle.massKg, 0))
        .toBeCloseTo(seed.representedMassKg, 12);
      expect(seed.identities.map(identity => identity.material)).toEqual([
        ...Array(seed.particles.length / 2).fill(0), ...Array(seed.particles.length / 2).fill(1),
      ]);
      expect(seed.identities[0].dye).toBeCloseTo(0.25, 6);
      expect(seed.identities.at(-1)?.dye).toBe(0);
      expect(seed.nextParticleId).toBe(seed.particles.length + 1);
    }
    expect(accepted(seedInitialFluidRegions3d(scene(), params,
      { targetSpacingMetres: 0.1, particleCapacity: 16 }))).toEqual(fine);
  });

  it('round-trips the new continuum source while old v4 remains readable and v1 refuses loss', () => {
    const source = scene();
    const text = accepted(serializeSceneDoc4(source, params));
    expect(accepted(parseSceneDoc4(text, params))).toEqual(source);
    expect(projectSceneDoc4ToV3(source, params)).toEqual(
      expect.objectContaining({ ok: false, code: 'unsupported' }));
    const old = freshPreviewGravityScene();
    expect(accepted(parseSceneDoc4(JSON.stringify(old), params))).toEqual(old);
    expect(accepted(validateSceneDoc4({ ...old, initialFluidRegions: [] }, params)).initialFluidRegions)
      .toEqual([]);
    expect(projectSceneDoc4ToV3({ ...old, initialFluidRegions: [] }, params)).toEqual(
      expect.objectContaining({ ok: false, code: 'unsupported' }));
    expect(readPreviewGravityScene({ getItem: () => text })).toEqual(
      expect.objectContaining({ ok: false, code: 'unsupported' }));
  });

  it('rejects overlapping or out-of-world sources and insufficient backend capacity', () => {
    const base = scene();
    expect(validateSceneDoc4({ ...base, initialFluidRegions: [water,
      { ...oil, bounds: bounds([0.1, 0.2, 0], [0.3, 0.4, 0.2]) }] }, params).ok).toBe(false);
    expect(validateSceneDoc4({ ...base, initialFluidRegions: [
      { ...water, bounds: bounds([-3, 0.2, 0], [0.2, 0.4, 0.2]) }] }, params).ok).toBe(false);
    expect(validateSceneDoc4({ ...base, initialFluidRegions: [
      { ...water, fluidMaterialId: 'missing' }] }, params).ok).toBe(false);
    expect(seedInitialFluidRegions3d(base, params,
      { targetSpacingMetres: 0.1, particleCapacity: 15 })).toEqual(
      expect.objectContaining({ ok: false, code: 'budget' }));
    expect(seedInitialFluidRegions3d(base, params,
      { targetSpacingMetres: 0, particleCapacity: 16 }).ok).toBe(false);
    expect(seedInitialFluidRegions3d({ ...base, waterState: { format: 'quantized-f16-v1',
      byteLength: 16, sha256: 'a'.repeat(64), reference: 'local:water', backendKind: 'mpm',
      approximate: true } }, params, { targetSpacingMetres: 0.1, particleCapacity: 16 }))
      .toEqual(expect.objectContaining({ ok: false, code: 'unsupported' }));
  });
});
