import { describe, expect, it } from 'vitest';
import { alignNumeric, formatNumeric, numericBounds, parseNumericCommit } from '../src/numericField';
import { publishQuality, type QualitySnapshot } from '../src/visualQuality';

describe('saisie numérique G3', () => {
  it('refuse NaN et hors bornes sans proposer une valeur de repli', () => {
    expect(parseNumericCommit('', 0, 10)).toEqual({ status: 'empty' });
    expect(parseNumericCommit('abc', 0, 10).status).toBe('invalid');
    expect(parseNumericCommit('99', 0, 10)).toEqual({
      status: 'invalid',
      message: 'Saisissez une valeur entre 0 et 10',
    });
    expect(parseNumericCommit('4,5', 0, 10)).toEqual({ status: 'ok', value: 4.5 });
    expect(parseNumericCommit('8', 1, 4)).toEqual({
      status: 'invalid',
      message: 'Saisissez une valeur entre 1 et 4',
    });
  });

  it('suit le pas du curseur pour l affichage', () => {
    expect(numericBounds('300', '3000', '50')).toEqual({ min: 300, max: 3000, step: 50 });
    expect(formatNumeric(1500, 50)).toBe('1500');
    expect(formatNumeric(0.88, 0.01)).toBe('0.88');
  });

  it('aligne Volume 41 au pas 5 vers 40, sans changer le domaine', () => {
    expect(alignNumeric(41, 10, 100, 5)).toBe(40);
    expect(alignNumeric(10, 10, 100, 5)).toBe(10);
    expect(alignNumeric(100, 10, 100, 5)).toBe(100);
    expect(alignNumeric(12, 10, 100, 5)).toBe(10);
    expect(alignNumeric(13, 10, 100, 5)).toBe(15);
    expect(alignNumeric(0.07, 0, 1, 0.05)).toBe(0.05);
    expect(alignNumeric(0.88, 0.35, 1.15, 0.01)).toBe(0.88);
    expect(alignNumeric(1.151, 0.35, 1.15, 0.01)).toBe(1.15);
  });
});

describe('qualité demandée et effective', () => {
  it('nomme le preset et isole le détail d adaptation', () => {
    const snapshot: QualitySnapshot = {
      mode: '3d',
      preset: 'med',
      automatic: true,
      automaticScale: 0.7,
      pending: false,
      limited: false,
      targetFps: 30,
      requested: { scale: 1, dprCap: 2, blur: 2, cf: 3 },
      effective: { scale: 0.7, dpr: 1, blur: 1, cf: 2, width: 896, height: 504 },
    };
    const status = { id: 'qualityStatus', textContent: '' };
    const detail = { id: 'qualityEffective', hidden: true, textContent: '' };
    const prev = globalThis.document;
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        getElementById(id: string) {
          if (id === 'qualityStatus') return status;
          if (id === 'qualityEffective') return detail;
          return null;
        },
      },
    });
    try {
      publishQuality(snapshot);
      expect(status.textContent).toBe('Équilibré · adapté automatiquement');
      expect(detail.hidden).toBe(false);
      expect(detail.textContent).toBe('Résolution 70 % de la demande ; lissage 1/2');
      publishQuality({ ...snapshot, automatic: false, automaticScale: 1, effective: { ...snapshot.effective, scale: 1, blur: 2, cf: 3 } });
      expect(status.textContent).toBe('Équilibré');
      expect(detail.hidden).toBe(true);
    } finally {
      if (prev) Object.defineProperty(globalThis, 'document', { configurable: true, value: prev });
      else delete (globalThis as { document?: unknown }).document;
    }
  });
});
