import { describe, expect, it } from 'vitest';
import {
  applyProjectionJitter,
  bloomFieldSize,
  cameraPointerMode3D,
  camBasis,
  clampFlyEye,
  flyStep,
  ssfrCfStepPx,
  ssfrFieldSize,
  ssfrFilterStepPx,
  ssfrParticleLod,
  ssfrOffscreenTextureUsage3D,
  ssfrWorldKernelPx,
  SSFR_FULL_RES_PIXEL_BUDGET,
  taaJitterPx,
  temporalReprojectionUsable,
  WALL_ADHESION_DEFAULT,
  writeR3P,
  writeRenderSceneCounts
} from '../src/render3d';
import { liquidBlurRange2D, liquidPointRadius2D, screenToSim2D, simToScreen2D } from '../src/renderer';

describe('uniforme caméra 3D', () => {
  it('conserve la matrice et place les vec4 après ses 16 floats', () => {
    const out = new Float32Array(32);
    const vp = new Float32Array(Array.from({ length: 16 }, (_, i) => i + 1));

    writeR3P(out, vp, {
      eye: [101, 102, 103],
      right: [201, 202, 203],
      up: [301, 302, 303],
      fwd: [401, 402, 403]
    }, 0.75, 1.6);

    expect(Array.from(out.slice(0, 16))).toEqual(Array.from(vp));
    expect(Array.from(out.slice(16, 20))).toEqual([101, 102, 103, 0.75]);
    expect(Array.from(out.slice(20, 23))).toEqual([201, 202, 203]);
    expect(out[23]).toBeCloseTo(1.6);
    expect(Array.from(out.slice(24, 28))).toEqual([301, 302, 303, 0]);
    expect(Array.from(out.slice(28, 32))).toEqual([401, 402, 403, 0]);

    writeR3P(out, vp, {
      eye: [101, 102, 103],
      right: [201, 202, 203],
      up: [301, 302, 303],
      fwd: [401, 402, 403]
    }, 0.75, 1.6, 1920, 1080, [0.25, -0.25]);
    expect(out[27]).toBeCloseTo(1920.25);
    expect(out[31]).toBeCloseTo(1079.75);
  });
});

describe('filtre SSFR', () => {
  it('conserve TEXTURE_BINDING après un resize offscreen pour le bloom', () => {
    const usage = ssfrOffscreenTextureUsage3D({
      RENDER_ATTACHMENT: 0x10,
      COPY_SRC: 0x01,
      TEXTURE_BINDING: 0x04,
    });
    expect(usage & 0x10).toBe(0x10);
    expect(usage & 0x01).toBe(0x01);
    expect(usage & 0x04).toBe(0x04);
  });

  it('élargit le pas en pixels quand la résolution monte', () => {
    const tanF = Math.tan(50 * Math.PI / 360);
    const low = ssfrFilterStepPx(30, 900, 540, tanF);
    const high = ssfrFilterStepPx(30, 900, 1080, tanF);
    expect(high).toBeGreaterThan(low);
    expect(high).toBeGreaterThan(1.2);
  });

  it('ne crée pas de pas géant en gros plan (quadrillage)', () => {
    const tanF = Math.tan(50 * Math.PI / 360);
    const close = ssfrFilterStepPx(45, 70, 2118, tanF);
    expect(close).toBeLessThanOrEqual(7.0);
  });

  it('curvature flow : le pas suit le rayon projeté, pas 1 texel', () => {
    const tanF = Math.tan(50 * Math.PI / 360);
    const far = ssfrCfStepPx(30, 900, 540, tanF);
    const close = ssfrCfStepPx(45, 70, 1080, tanF);
    expect(far).toBeGreaterThan(2.2);
    expect(close).toBeGreaterThan(far);
    expect(close).toBeLessThanOrEqual(10);
  });

  it('noyau NR monde : la profondeur du pixel, pas la cible orbitale', () => {
    const tanF = Math.tan(50 * Math.PI / 360);
    const near = ssfrWorldKernelPx(400, 15, 360, tanF);
    const far = ssfrWorldKernelPx(800, 15, 360, tanF);
    expect(near).toBeCloseTo(far * 2, 5);
    expect(ssfrWorldKernelPx(70, 15, 360, tanF)).toBe(16);
    expect(ssfrWorldKernelPx(4000, 15, 360, tanF)).toBe(2);
    expect(ssfrWorldKernelPx(400, 15, 720, tanF)).toBeGreaterThan(near);
  });

  it('passe les champs SSFR en demi-résolution au-delà de 500 kpx', () => {
    expect(SSFR_FULL_RES_PIXEL_BUDGET).toBe(500_000);
    const full = ssfrFieldSize(800, 600);
    expect(full.half).toBe(false);
    expect(full.fw).toBe(800);
    const hi = ssfrFieldSize(960, 540);
    expect(hi.half).toBe(true);
    expect(hi.fw).toBe(480);
    expect(ssfrFieldSize(960, 540, Number.POSITIVE_INFINITY).half).toBe(false);
  });

  it('bloom 3D : quart de résolution, plancher 8 px', () => {
    const q = bloomFieldSize(1920, 1080);
    expect(q.bw).toBe(480);
    expect(q.bh).toBe(270);
    const tiny = bloomFieldSize(16, 16);
    expect(tiny.bw).toBe(8);
    expect(tiny.bh).toBe(8);
  });

  it('réduit seulement les billboards aux grandes capacités', () => {
    expect(ssfrParticleLod(6_000)).toMatchObject({ sourceCount: 6_000, renderedCount: 6_000, stride: 1 });
    expect(ssfrParticleLod(40_000)).toMatchObject({ renderedCount: 20_000, stride: 2 });
    const large = ssfrParticleLod(100_000);
    expect(large).toMatchObject({ sourceCount: 100_000, renderedCount: 25_000, stride: 4 });
    expect(large.radiusScale).toBeLessThanOrEqual(1.15);
    expect(large.radiusScale ** 3 * large.thicknessScale).toBeCloseTo(4);
  });

  it('permet de forcer la référence exacte et les variantes A/B', () => {
    expect(ssfrParticleLod(100_000, 1).renderedCount).toBe(100_000);
    expect(ssfrParticleLod(100_000, 8).renderedCount).toBe(12_500);
    expect(ssfrParticleLod(Number.NaN, 3)).toMatchObject({ sourceCount: 0, stride: 1 });
  });

  it('conserve toute la surface et pondère seulement l intérieur', () => {
    const lod = ssfrParticleLod(100_000, 0, {
      selectedCount: 17_250,
      surfaceCount: 11_500,
      interiorStride: 32,
    });
    expect(lod).toMatchObject({
      mode: 'surface',
      sourceCount: 100_000,
      renderedCount: 17_250,
      surfaceCount: 11_500,
      stride: 32,
    });
    expect(ssfrParticleLod(100_000, 1, {
      selectedCount: 17_250,
      surfaceCount: 11_500,
      interiorStride: 32,
    }).mode).toBe('uniform');
  });
});

describe('compteurs de scène 3D', () => {
  it('borne les boucles du shader aux éléments actifs', () => {
    const env = new Float32Array(32);
    writeRenderSceneCounts(env, 3.9, 999, Number.NaN, -4);
    expect(Array.from(env.slice(20, 24))).toEqual([3, 24, 0, 0]);
  });

  it('nappes : adhérence paroi défaut sous 0.5', () => {
    expect(WALL_ADHESION_DEFAULT).toBeCloseTo(0.45);
  });
});

describe('caméra 3D', () => {
  it('conserve l historique lors d un mouvement reprojetable et rejette les sauts', () => {
    const a = new Float32Array(32).fill(1);
    const b = new Float32Array(a);
    expect(temporalReprojectionUsable(a, b)).toBe(true);
    b[16] += 0.01;
    expect(temporalReprojectionUsable(a, b)).toBe(true);
    b[16] += 300;
    expect(temporalReprojectionUsable(a, b)).toBe(false);
    b[4] = Number.NaN;
    expect(temporalReprojectionUsable(a, b)).toBe(false);
    expect(temporalReprojectionUsable(a, null)).toBe(false);
  });

  it('jitter TAA : huit phases sous-pixel bornées et projection décalée', () => {
    const phases = Array.from({ length: 8 }, (_, i) => taaJitterPx(i));
    expect(new Set(phases.map(v => v.join(','))).size).toBe(8);
    for (const [x, y] of phases) {
      expect(Math.abs(x)).toBeLessThan(0.5);
      expect(Math.abs(y)).toBeLessThan(0.5);
    }

    const vp = new Float32Array(Array.from({ length: 16 }, (_, i) => i + 1));
    const before = new Float32Array(vp);
    applyProjectionJitter(vp, [0.25, -0.25], 100, 50);
    for (let col = 0; col < 4; col++) {
      expect(vp[col * 4]).toBeCloseTo(before[col * 4] + 0.005 * before[col * 4 + 3]);
      expect(vp[col * 4 + 1]).toBeCloseTo(before[col * 4 + 1] - 0.01 * before[col * 4 + 3]);
      expect(vp[col * 4 + 2]).toBe(before[col * 4 + 2]);
      expect(vp[col * 4 + 3]).toBe(before[col * 4 + 3]);
    }
  });

  it('réserve toujours le clic droit à l orbite', () => {
    expect(cameraPointerMode3D(2, false)).toBe('orbit');
    expect(cameraPointerMode3D(2, true)).toBe('orbit');
    expect(cameraPointerMode3D(1, false)).toBe('pan');
    expect(cameraPointerMode3D(0, true)).toBe('pan');
    expect(cameraPointerMode3D(0, false)).toBeNull();
  });

  it('orbite : yaw 0 pitch 0 place l œil sur +Z et regarde le centre', () => {
    const cam = camBasis(0, 0, 100, [0, 0, 0], null);
    expect(cam.eye[0]).toBeCloseTo(0);
    expect(cam.eye[1]).toBeCloseTo(0);
    expect(cam.eye[2]).toBeCloseTo(100);
    expect(cam.fwd[0]).toBeCloseTo(0);
    expect(cam.fwd[1]).toBeCloseTo(0);
    expect(cam.fwd[2]).toBeCloseTo(-1);
  });

  it('fly : l œil est la position libre, le regard suit yaw/pitch', () => {
    const cam = camBasis(0, 0, 900, [0, 110, 0], [10, 40, 80]);
    expect(cam.eye).toEqual([10, 40, 80]);
    expect(cam.fwd[2]).toBeCloseTo(-1);
  });

  it('autorise l exploration hors du bac, borne le monde et ignore les NaN', () => {
    expect(clampFlyEye([999, -20, 999])).toEqual([999, 8, 999]);
    expect(clampFlyEye([9999, 9999, -9999])).toEqual([2800, 2800, -2800]);
    expect(clampFlyEye([NaN, NaN, NaN])[1]).toBe(48);
  });

  it('avancer en regardant vers le bas descend (nager)', () => {
    const cam = camBasis(0, -0.6, 1, [0, 0, 0], [0, 80, 0]);
    expect(cam.fwd[1]).toBeLessThan(0);
    const next = flyStep(cam.eye, cam, { x: 0, y: 0, z: 1 }, 1, 40);
    expect(next[1]).toBeLessThan(cam.eye[1]);
  });
});

describe('vue 2D (zoom + pan main)', () => {
  it('fusionne les noyaux sans supprimer le mode particules historique', () => {
    expect(liquidBlurRange2D(2, 0)).toBeCloseTo(2);
    expect(liquidBlurRange2D(2, 1)).toBeCloseTo(0.24);
    expect(liquidBlurRange2D(2, 99)).toBeCloseTo(0.24);
    expect(liquidPointRadius2D(27, 0)).toBeCloseTo(27);
    expect(liquidPointRadius2D(27, 1)).toBeCloseTo(30.24);
  });

  it('l inverse du pan+zoom retrouve le point simulé', () => {
    const [sx, sy] = simToScreen2D(400, 250, 120, 80, 1.8, 40, -15);
    const [wx, wy] = screenToSim2D(sx, sy, 120, 80, 1.8, 40, -15);
    expect(wx).toBeCloseTo(400);
    expect(wy).toBeCloseTo(250);
  });

  it('un pan déplace l affichage même à zoom 1', () => {
    const [sx0] = simToScreen2D(100, 0, 0, 0, 1, 0, 0);
    const [sx1] = simToScreen2D(100, 0, 0, 0, 1, 30, 0);
    expect(sx1 - sx0).toBe(30);
  });
});
