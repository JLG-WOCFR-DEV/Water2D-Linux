import { describe, expect, it } from 'vitest';
import { DUCK_PROXY_VOLUME_RATIO } from '../src/duckProxy3d';
import {
  displacementCeiling, estimateWaterSurfaceYDown, floatReadout, verticalImmersion,
} from '../src/floatReadout';
import { playbackScale, PLAYBACK_SLOW_SCALE } from '../src/playbackRate';

describe('lecture de flottaison', () => {
  it('estime la surface 2D depuis le volume posé sur le fond', () => {
    expect(estimateWaterSurfaceYDown(100, 10, 0, 100, 200)).toBe(100);
  });

  it('place la ligne d’eau au milieu d’un corps centré sur la surface', () => {
    expect(verticalImmersion(50, 10, 50, false)).toBeCloseTo(0.5);
    expect(verticalImmersion(50, 10, 50, true)).toBeCloseTo(0.5);
  });

  it('dit qu’un canard léger flotte et qu’un corps trop dense coule', () => {
    expect(DUCK_PROXY_VOLUME_RATIO).toBeLessThan(0.8);
    const floating = floatReadout({
      ratio: 0.34,
      centerY: 80,
      radius: 20,
      waterY: 70,
      yDown: false,
      maxDisplacement: displacementCeiling('3d', true, DUCK_PROXY_VOLUME_RATIO),
    });
    expect(floating?.tendency).toBe('flotte');
    expect(floating?.immersion).toBeCloseTo(0.25);
    expect(floating?.label).toContain('hauteur immergée ≈ 25 %');
    const sinking = floatReadout({
      ratio: 0.9,
      centerY: 20,
      radius: 20,
      waterY: 70,
      yDown: false,
      maxDisplacement: displacementCeiling('3d', true, DUCK_PROXY_VOLUME_RATIO),
    });
    expect(sinking?.tendency).toBe('coule');
    expect(sinking?.label).toContain('sous l’eau');
  });

  it('en 2D, un corps au-dessus de la surface est hors de l’eau', () => {
    const above = floatReadout({
      ratio: 0.68,
      centerY: 10,
      radius: 10,
      waterY: 40,
      yDown: true,
      maxDisplacement: displacementCeiling('2d', true),
    });
    expect(above?.label).toBe('Flotte · hors de l’eau');
    expect(floatReadout({
      ratio: 0, centerY: 0, radius: 10, waterY: 0, yDown: false, maxDisplacement: 1,
    })).toBeNull();
  });

  it('joue au quart de la vitesse, ou à vitesse normale', () => {
    expect(playbackScale(false)).toBe(1);
    expect(playbackScale(true)).toBe(PLAYBACK_SLOW_SCALE);
  });
});
