import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  airToImmersedRadiance3D, cameraUnderwater3D, cameraWaterBlend3D,
  immersedPathLength3D, rayAabbInterval3D,
  waterRadianceLinear3D, waterToAirCriticalCos3D, waterToAirTir3D, waterVolume3D,
  WATER_ABSORPTION_3D, WATER_IOR_3D, WATER_MEDIUM_WGSL, WATER_SCATTER_3D,
} from '../src/waterMedium3d';

const tank = { min: [-220, 0, -220], max: [220, 300, 220] };
const waterY = 150;
const path = (eye: number[], hit: number[]) =>
  immersedPathLength3D(eye, hit, tank.min, tank.max, waterY);

describe('volume d’eau', () => {
  it('s’arrête à la surface libre, pas au bord supérieur du bac', () => {
    const box = waterVolume3D(tank.min, tank.max, waterY);
    expect(box.min[1]).toBe(0);
    expect(box.max[1]).toBe(150);
    expect(box.max[0]).toBe(220);
  });

  it('refuse NaN et une surface sous le fond', () => {
    const box = waterVolume3D(tank.min, tank.max, Number.NaN);
    expect(box.max[1]).toBe(300);
    expect(waterVolume3D(tank.min, tank.max, -10).max[1]).toBeGreaterThan(tank.min[1]);
  });
});

describe('intervalles réellement immergés', () => {
  it('compte le chord à travers une paroi depuis l’extérieur', () => {
    const length = path([400, 80, 0], [0, 80, 0]);
    expect(length).toBeCloseTo(220, 5);
    expect(path([400, 80, 0], [0, 80, 0])).toBeGreaterThan(100);
  });

  it('ne renvoie plus zéro dès que l’œil est hors du domaine XZ', () => {
    expect(path([400, 80, 0], [0, 2, 0])).toBeGreaterThan(200);
  });

  it('sous l’eau jusqu’au fond : presque toute la distance', () => {
    expect(path([0, 80, 0], [0, 2, 0])).toBeCloseTo(78, 5);
  });

  it('sous l’eau vers le ciel : s’arrête à la surface, pas au-delà', () => {
    const length = path([0, 80, 0], [0, 400, 0]);
    expect(length).toBeCloseTo(70, 5);
  });

  it('au-dessus de l’eau vers le fond : de la nappe au sol', () => {
    expect(path([0, 200, 0], [0, 0, 0])).toBeCloseTo(150, 5);
  });

  it('rate le bac : zéro', () => {
    expect(path([400, 80, 400], [500, 80, 500])).toBe(0);
  });

  it('ignore un hit identique à l’œil et les NaN', () => {
    expect(path([0, 80, 0], [0, 80, 0])).toBe(0);
    expect(immersedPathLength3D([NaN, 80, 0], [0, 2, 0], tank.min, tank.max, waterY)).toBe(0);
  });

  it('un rayon parallèle au plan d’eau reste dans la nappe', () => {
    const interval = rayAabbInterval3D([0, 80, -400], [0, 0, 1], waterVolume3D(tank.min, tank.max, waterY));
    expect(interval).not.toBeNull();
    expect(interval!.leave - Math.max(interval!.enter, 0)).toBeCloseTo(440, 5);
  });
});

describe('radiance linéaire', () => {
  it('est l’identité à distance nulle et tend vers la diffusion', () => {
    expect(waterRadianceLinear3D([0.8, 0.7, 0.6], 0)).toEqual([0.8, 0.7, 0.6]);
    const far = waterRadianceLinear3D([1, 1, 1], 1e6);
    far.forEach((v, i) => expect(v).toBeCloseTo(WATER_SCATTER_3D[i], 5));
  });

  it('atténue plus le rouge que le bleu', () => {
    const mid = waterRadianceLinear3D([1, 1, 1], 80);
    expect(mid[0]).toBeLessThan(mid[2]);
  });
});

describe('trajet air → hit immergé', () => {
  const white = [1, 1, 1] as const;
  const compose = (eye: number[], hit: number[]) =>
    airToImmersedRadiance3D(white, eye, hit, tank.min, tank.max, waterY);

  it('laisse intact un rayon qui ne traverse pas l’eau', () => {
    expect(compose([0, 200, 400], [0, 200, 300])).toEqual([...white]);
  });

  it('intègre une seule fois le chord nappe → fond', () => {
    const once = compose([0, 200, 0], [0, 0, 0]);
    expect(once).toEqual(waterRadianceLinear3D(white, 150));
    const twice = waterRadianceLinear3D(once, 150);
    expect(twice[0]).not.toBeCloseTo(once[0], 3);
  });

  it('compte le chord à travers la paroi, pas un trajet hors eau nul', () => {
    const throughWall = compose([400, 80, 0], [0, 2, 0]);
    expect(path([400, 80, 0], [0, 2, 0])).toBeGreaterThan(200);
    expect(throughWall[0]).toBeLessThan(throughWall[2]);
    expect(throughWall).toEqual(
      waterRadianceLinear3D(white, path([400, 80, 0], [0, 2, 0])),
    );
  });
});

describe('TIR eau → air', () => {
  it('place le seuil à arcsin(1/1,33)', () => {
    const critical = waterToAirCriticalCos3D();
    expect(critical).toBeCloseTo(Math.sqrt(1 - 1 / (1.33 * 1.33)), 6);
    expect(waterToAirTir3D(1)).toBe(false);
    expect(waterToAirTir3D(0)).toBe(true);
    expect(waterToAirTir3D(critical + 0.01)).toBe(false);
    expect(waterToAirTir3D(critical - 0.01)).toBe(true);
  });

  it('n’existe pas à IOR 1', () => {
    expect(waterToAirTir3D(0.1, 1)).toBe(false);
    expect(waterToAirTir3D(1, 1)).toBe(false);
  });
});

describe('caméra qui franchit la nappe', () => {
  const eye = (y: number, x = 0, z = 0) => [x, y, z];

  it('retourne la nappe sous le plan, pas 0,25 en dessous', () => {
    expect(cameraUnderwater3D(eye(200), tank.min, tank.max, waterY)).toBe(false);
    expect(cameraUnderwater3D(eye(150), tank.min, tank.max, waterY)).toBe(false);
    expect(cameraUnderwater3D(eye(149.9), tank.min, tank.max, waterY)).toBe(true);
    expect(cameraUnderwater3D(eye(80), tank.min, tank.max, waterY)).toBe(true);
  });

  it('reste dans l’air hors du bac, même sous la nappe', () => {
    expect(cameraUnderwater3D(eye(80, 400, 0), tank.min, tank.max, waterY)).toBe(false);
    expect(cameraWaterBlend3D(eye(80, 400, 0), tank.min, tank.max, waterY)).toBe(0);
  });

  it('fondu des parois seulement, sur 10 unités', () => {
    expect(cameraWaterBlend3D(eye(200), tank.min, tank.max, waterY)).toBe(0);
    expect(cameraWaterBlend3D(eye(80), tank.min, tank.max, waterY)).toBe(1);
    expect(cameraWaterBlend3D(eye(150), tank.min, tank.max, waterY)).toBeCloseTo(0.352, 3);
  });
});

describe('contrat shader', () => {
  it('exporte IOR 1.33 et les mêmes coefficients que le WGSL', () => {
    expect(WATER_IOR_3D).toBeCloseTo(1.33);
    expect(WATER_MEDIUM_WGSL).toContain('fn immersedPathLength');
    expect(WATER_MEDIUM_WGSL).toContain('fn rayAabbInterval');
    expect(WATER_MEDIUM_WGSL).toContain('fn waterRadianceLinear');
    expect(WATER_MEDIUM_WGSL).toContain('fn waterToAirTir');
    expect(WATER_ABSORPTION_3D[0]).toBeCloseTo(0.01);
    const hf = readFileSync(new URL('../src/heightfieldRender3d.ts', import.meta.url), 'utf8');
    const shade = readFileSync(new URL('../src/shaders/3d/shade.ts', import.meta.url), 'utf8');
    expect(hf).toContain('WATER_MEDIUM_WGSL');
    expect(hf).toContain('immersedPathLength(');
    expect(hf).toContain('let refraction = refractedScene;');
    expect(hf).not.toContain('vec3f(0.0080, 0.0036, 0.0015)');
    expect(hf).toContain('waterToAirTir(cosI, params.optics.x)');
    expect(hf).toContain('in.world - faceN * 0.08, normalize(exitDir), 1e6, throughSurface, false');
    expect(hf).toContain('fn heightfieldCameraUnderwater');
    expect(hf).not.toContain('params.grid.y - 0.25');
    expect(shade).toContain('WATER_MEDIUM_WGSL');
    expect(shade).toContain('immersedPathLength(');
    expect(shade).toContain('waterRadianceLinear(');
    expect(hf).not.toContain('if (!inside || eye.y >= waterY)');
  });
});
