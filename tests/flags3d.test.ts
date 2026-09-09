import { describe, expect, it } from 'vitest';
import { hasExplicitScene3D, parseCameraAngle3D, parseCutaway3D, parseFlags3D } from '../src/flags3d';

describe('flags 3D typés', () => {
  it('ferme le bac par défaut, y compris ?cutaway sans valeur (URLs V25)', () => {
    expect(parseCutaway3D(new URLSearchParams('cutaway'))).toBe('closed');
    expect(parseFlags3D('').cutaway).toBe('closed');
    expect(parseFlags3D('opencutaway').cutaway).toBe('open');
    expect(parseFlags3D('cutaway=open').cutaway).toBe('open');
    expect(parseFlags3D('cutaway=0').cutaway).toBe('open');
  });

  it('le renderer par défaut est l’hybride ; SSFR reste explicite', () => {
    expect(parseFlags3D('').renderer).toBe('hybrid');
    expect(parseFlags3D('renderer=ssfr').renderer).toBe('ssfr');
    expect(parseFlags3D('renderer=hybrid').renderer).toBe('hybrid');
    expect(parseFlags3D('renderer=compose').renderer).toBe('hybrid');
  });

  it('lit les flags booléens et numériques sans qs.has éparpillé', () => {
    const flags = parseFlags3D('ipbf&fast&debug&pcount=6000&ssfrview=wallSheet&duck&prof');
    expect(flags.ipbf).toBe(true);
    expect(flags.fast).toBe(true);
    expect(flags.debug).toBe(true);
    expect(flags.pcount).toBe(6000);
    expect(flags.ssfrView).toBe('wallSheet');
    expect(flags.duck).toBe(true);
    expect(flags.prof).toBe(true);
    expect(flags.ball).toBe(false);
    expect(flags.rendererSwitch).toBeNull();
  });

  it('expose les angles de contrôle du rendu eau', () => {
    for (const angle of ['front', 'oblique', 'close', 'medium', 'grazing', 'far', 'outside', 'underwater']) {
      expect(parseCameraAngle3D(new URLSearchParams(`cameraangle=${angle}`))).toBe(angle);
    }
    expect(parseCameraAngle3D(new URLSearchParams('cameraangle=inconnu'))).toBe('default');
  });

  it('identifie les objets de scène explicitement déclarés dans l’URL', () => {
    expect(hasExplicitScene3D(parseFlags3D('duck'))).toBe(true);
    expect(hasExplicitScene3D(parseFlags3D('ball'))).toBe(true);
    expect(hasExplicitScene3D(parseFlags3D('rock'))).toBe(true);
    expect(hasExplicitScene3D(parseFlags3D('tap'))).toBe(false);
    expect(hasExplicitScene3D(parseFlags3D(''))).toBe(false);
  });
});
