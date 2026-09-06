import { describe, expect, it } from 'vitest';
import {
  BODY_CONTACT_ISO_OUTER, BODY_CONTACT_LUMINANCE, bodyContactIso, waterContactCrossing,
} from '../src/waterContact3d';
import { heightfieldSurfaceProgram } from '../src/heightfieldRender3d';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / Math.max(edge1 - edge0, 1e-9)));
  return t * t * (3 - 2 * t);
}

function worldBand(distance: number, radius: number): number {
  const sdfWidth = Math.max(1, radius * 0.055);
  return 1 - smoothstep(sdfWidth, sdfWidth * 2.6, Math.abs(distance));
}

function circleMetrics(mask: (distance: number) => number, size = 256, radius = 64) {
  const cx = size / 2, cy = size / 2;
  let visible = 0, covered = 0, lit = 0, truePositive = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - radius;
    const inTube = Math.abs(distance) <= BODY_CONTACT_ISO_OUTER;
    const value = mask(distance);
    if (inTube) {
      visible++;
      if (value >= BODY_CONTACT_LUMINANCE) covered++;
    }
    if (value >= BODY_CONTACT_LUMINANCE) {
      lit++;
      if (inTube) truePositive++;
    }
  }
  return { recall: covered / visible, precision: truePositive / lit, lit };
}

describe('contact aux discontinuités de profondeur', () => {
  it('couvre le saut GPU observé de +39 à -21 sans exiger un échantillon nul', () => {
    const left = waterContactCrossing(39, -21), right = waterContactCrossing(-21, 39);
    expect(left).toBeGreaterThan(0.18);
    expect(right).toBeGreaterThan(0.18);
    expect(left + right).toBeCloseTo(1);
  });
  it('ne crée aucune ligne pour des surfaces séparées ou des données invalides', () => {
    for (const gaps of [[39, 21], [-39, -21], [NaN, 1], [1, Infinity]]) {
      expect(waterContactCrossing(...gaps as [number, number])).toBe(0);
    }
  });
  it('préserve la couverture quand la frontière glisse entre les pixels', () => {
    for (let i = 1; i < 100; i++) {
      const a = waterContactCrossing(i, i - 100), b = waterContactCrossing(i - 100, i);
      expect(a + b).toBeCloseTo(1);
      expect(Math.max(a, b)).toBeGreaterThanOrEqual(0.5);
    }
  });
});

describe('R4b — iso-contour nappe à 1,5 pixel', () => {
  it('rejette les distances invalides et s’éteint hors du tube', () => {
    expect(bodyContactIso(NaN, 1)).toBe(0);
    expect(bodyContactIso(0, 1)).toBe(1);
    expect(bodyContactIso(1.35, 1)).toBe(1);
    expect(bodyContactIso(1.5, 1)).toBe(0);
    expect(bodyContactIso(1.425, 1)).toBeCloseTo(0.5, 2);
  });

  it('fait passer précision et rappel du cercle au-dessus de 95 %', () => {
    const iso = circleMetrics(distance => bodyContactIso(distance, 1));
    expect(iso.recall).toBeGreaterThanOrEqual(0.95);
    expect(iso.precision).toBeGreaterThanOrEqual(0.95);
    const fat = circleMetrics(distance => worldBand(distance, 64));
    expect(fat.precision).toBeLessThan(0.4);
    expect(iso.lit).toBeLessThan(fat.lit * 0.45);
  });

  it('branche l’iso-contour dans le shade nappe, sans bande monde héritée', () => {
    expect(heightfieldSurfaceProgram).toContain('fn bodyContactIso');
    expect(heightfieldSurfaceProgram).toContain('fn bodyContactIsoPx');
    expect(heightfieldSurfaceProgram).toContain('fn heightfieldPlanarContact');
    expect(heightfieldSurfaceProgram).toContain('bodyContactIsoPx(bodyVisualSdLocal(local, r, body.w > 0.0), contactPixelWorld(planar))');
    expect(heightfieldSurfaceProgram).toContain('bodyContactIsoPx(hit.y - params.grid.y, contactPixelWorld(hit))');
    expect(heightfieldSurfaceProgram).toContain('max(fwidth(distance), 1e-5)');
    expect(heightfieldSurfaceProgram).toContain('smoothstep(1.35 * px, 1.5 * px, abs(distance))');
    const contactFn = heightfieldSurfaceProgram.slice(
      heightfieldSurfaceProgram.indexOf('fn heightfieldBodyContact'),
      heightfieldSurfaceProgram.indexOf('fn bodySurfaceWorldHf'),
    );
    expect(contactFn).not.toContain('sdfWidth');
    expect(contactFn).not.toContain('bodyWaterlineBand');
  });
});
