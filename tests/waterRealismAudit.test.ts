import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { analyzeWaterFrame, analyzeWaterRegion, analyzeWaterlineMask, waterRuntimeFailures } from '../scripts/waterRealismAuditCore.mjs';

const rgba = (width: number, height: number, pixel: (x: number, y: number) => number[]) => {
  const result = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) result.set(pixel(x, y), (y * width + x) * 4);
  }
  return result;
};

describe('audit du réalisme de l’eau multi-distance', () => {
  it('valide le GPU sans dépendre du journal HUD tronqué par le profil', () => {
    expect(waterRuntimeFailures({ ok: true }, { ready: true, frameCount: 120 })).toEqual([]);
    expect(waterRuntimeFailures({ ok: true }, null)).not.toEqual([]);
    expect(waterRuntimeFailures({ ok: true }, { ready: true, frameCount: 0 })).not.toEqual([]);
    expect(waterRuntimeFailures({ ok: false, error: 'échec shader' }, { ready: true, frameCount: 120 }))
      .toContain('échec shader');
    for (const field of ['fatalGpuError', 'rendererError', 'simulationError']) {
      expect(waterRuntimeFailures({ ok: true }, { ready: true, frameCount: 120, [field]: 'GPU perdu' }))
        .toContain(`${field}: GPU perdu`);
    }
  });

  it('détecte un aplat central sans le confondre avec une image structurée', () => {
    const flat = rgba(20, 12, () => [80, 150, 190, 255]);
    const structured = rgba(20, 12, (x, y) => ((x + y) % 2
      ? [25, 70, 110, 255]
      : [180, 225, 245, 255]));
    expect(analyzeWaterFrame(flat, 20, 12, 'underwater').centerUniformityRisk).toBe(true);
    expect(analyzeWaterFrame(structured, 20, 12, 'underwater').centerUniformityRisk).toBe(false);
  });

  it('mesure contraste, écrêtement et gradient vertical dans des bornes stables', () => {
    const gradient = rgba(16, 16, (_x, y) => {
      const value = Math.round(y / 15 * 255);
      return [value, value, value, 255];
    });
    const frame = analyzeWaterFrame(gradient, 16, 16, 'close');
    expect(frame.verticalLumaSpan).toBeGreaterThan(0.4);
    expect(frame.overall.nearBlackRatio).toBeGreaterThan(0);
    expect(frame.overall.nearWhiteRatio).toBeGreaterThan(0);
    expect(frame.overall.neighborContrastP95).toBeGreaterThan(0);
  });

  it('refuse les buffers dont les dimensions ne correspondent pas', () => {
    expect(() => analyzeWaterRegion(new Uint8Array(4), 2, 2)).toThrow(/incompatible/);
    expect(() => analyzeWaterRegion(new Uint8Array(0), 0, 2)).toThrow(/dimensions/);
  });

  it('mesure 95 % du contour projeté et détecte une colonne manquante', () => {
    const continuous = rgba(20, 10, (x, y) => (
      y === 5 && x >= 2 && x <= 17 ? [255, 255, 255, 255] : [4, 4, 4, 255]
    ));
    const broken = rgba(20, 10, (x, y) => (
      y === 5 && x >= 2 && x <= 17 && x !== 10 ? [255, 255, 255, 255] : [4, 4, 4, 255]
    ));
    expect(analyzeWaterlineMask(continuous, 20, 10)).toMatchObject({
      projectedContourCoverage: 1,
      largestComponentRatio: 1,
      passed: true,
    });
    expect(analyzeWaterlineMask(broken, 20, 10)).toMatchObject({
      projectedContourCoverage: 0.9375,
      passed: false,
    });
  });

  it('rejette un masque vide ou trop petit et conserve exactement le seuil de 95 %', () => {
    const blank = rgba(24, 12, () => [0, 0, 0, 255]);
    const tiny = rgba(24, 12, (x, y) => x === 5 && y === 5
      ? [255, 255, 255, 255] : [0, 0, 0, 255]);
    const boundary = rgba(44, 12, (x, y) => y === 5 && x >= 2 && x <= 41 && x !== 3 && x !== 4
      ? [255, 255, 255, 255] : [0, 0, 0, 255]);
    expect(analyzeWaterlineMask(blank, 24, 12)).toMatchObject({ bounds: null, passed: false });
    expect(analyzeWaterlineMask(tiny, 24, 12).passed).toBe(false);
    expect(analyzeWaterlineMask(boundary, 44, 12)).toMatchObject({
      projectedContourCoverage: 0.95, passed: true,
    });
    expect(() => analyzeWaterlineMask(new Uint8Array(4), 2, 2)).toThrow(/incompatible/);
  });

  it('rejette des fragments déconnectés même quand toutes les colonnes sont couvertes', () => {
    const split = rgba(24, 12, (x, y) => (x < 12 ? y === 3 : y === 8)
      ? [255, 255, 255, 255] : [0, 0, 0, 255]);
    expect(analyzeWaterlineMask(split, 24, 12)).toMatchObject({
      projectedContourCoverage: 1, largestComponentRatio: 0.5, passed: false,
    });
  });

  it('applique aussi exactement 95 % à la composante principale', () => {
    const boundary = rgba(20, 12, (x, y) => (x < 19 ? y === 3 : y === 8)
      ? [255, 255, 255, 255] : [0, 0, 0, 255]);
    const below = rgba(20, 12, (x, y) => (x < 18 ? y === 3 : y === 8)
      ? [255, 255, 255, 255] : [0, 0, 0, 255]);
    expect(analyzeWaterlineMask(boundary, 20, 12)).toMatchObject({
      projectedContourCoverage: 1, largestComponentRatio: 0.95, passed: true,
    });
    expect(analyzeWaterlineMask(below, 20, 12)).toMatchObject({
      projectedContourCoverage: 1, largestComponentRatio: 0.9, passed: false,
    });
  });

  it('exige un flotteur unique avant de démarrer le navigateur pour le gate', () => {
    for (const objects of ['none', 'both']) {
      const result = spawnSync(process.execPath, [
        'scripts/water-realism-audit.mjs', '--ssfr-view', 'bodyContact', '--objects', objects,
      ], { encoding: 'utf8' });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('--ssfr-view bodyContact');
      expect(result.stderr).not.toContain('listen');
    }
  });

  it.each(['0', '301', '1.5', 'NaN'])('refuse une longueur de séquence invalide : %s', value => {
    const result = spawnSync(process.execPath, [
      'scripts/water-realism-audit.mjs', '--ssfr-view', 'bodyContact', '--objects', 'duck',
      '--sequence-frames', value,
    ], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--sequence-frames doit être compris entre 1 et 300');
  });

  it('refuse de mesurer une séquence de contact dans une vue finale en couleurs', () => {
    const result = spawnSync(process.execPath, [
      'scripts/water-realism-audit.mjs', '--objects', 'duck', '--sequence-frames', '64',
    ], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--sequence-frames nécessite --ssfr-view bodyContact');
  });
});
