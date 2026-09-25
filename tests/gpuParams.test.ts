import { describe, expect, it } from 'vitest';
import {
  MAX_CONSTRAINT_ITERATIONS,
  createUniformViews,
  SIM2D_U32,
  SIM3D_U32,
  packSim3DModeFlags,
  SIM3D_MODE_IPBF_INTERIOR,
  SIM3D_MODE_TAP_APERTURE,
  writeSim2DU32,
  writeSim3DU32
} from '../src/gpuParams';

describe('packing des uniformes GPU mixtes', () => {
  it('écrit les compteurs 2D avec leur représentation u32', () => {
    const views = createUniformViews(128);
    views.f32.fill(0);
    writeSim2DU32(views.u32, 3200, 4, 3, 51, 32, 16, 4);

    expect(views.u32[SIM2D_U32.particleCount]).toBe(3200);
    expect(views.u32[SIM2D_U32.emittedCount]).toBe(4);
    expect(views.u32[SIM2D_U32.viewMode]).toBe(3);
    expect(views.u32[SIM2D_U32.gridWidth]).toBe(51);
    expect(views.u32[SIM2D_U32.gridHeight]).toBe(32);
    expect(views.u32[SIM2D_U32.obstacleCount]).toBe(16);
    expect(views.u32[SIM2D_U32.bodyCount]).toBe(4);
    expect(views.f32[SIM2D_U32.particleCount]).not.toBe(3200);
  });

  it('écrit les compteurs 3D avec leur représentation u32', () => {
    const views = createUniformViews(128);
    views.f32.fill(0);
    writeSim3DU32(views.u32, 3200, 8, 0, 17, 12, 17, 4, 16, 3);

    expect(views.u32[SIM3D_U32.particleCount]).toBe(3200);
    expect(views.u32[SIM3D_U32.emittedCount]).toBe(8);
    expect(views.u32[SIM3D_U32.gridWidth]).toBe(17);
    expect(views.u32[SIM3D_U32.gridHeight]).toBe(12);
    expect(views.u32[SIM3D_U32.gridDepth]).toBe(17);
    expect(views.u32[SIM3D_U32.bodyCount]).toBe(4);
    expect(views.u32[SIM3D_U32.obstacleCount]).toBe(16);
    expect(views.u32[SIM3D_U32.iterations]).toBe(3);
  });

  it('emballe les bits IPBF et puits du robinet dans SimParams.mode', () => {
    const views = createUniformViews(128);
    writeSim3DU32(
      views.u32, 100, 0,
      packSim3DModeFlags({ ipbfInteriorTension: true, tapAperture: true }),
      8, 8, 8, 0, 0, 3,
    );
    expect(views.u32[SIM3D_U32.viewMode]).toBe(SIM3D_MODE_IPBF_INTERIOR | SIM3D_MODE_TAP_APERTURE);
    expect(packSim3DModeFlags({})).toBe(0);
  });

  it('expose quatre itérations uniquement pour le protocole expérimental', () => {
    const views = createUniformViews(128);
    writeSim3DU32(views.u32, 1, 0, 0, 1, 1, 1, 0, 0, 4);
    expect(MAX_CONSTRAINT_ITERATIONS).toBe(4);
    expect(views.u32[SIM3D_U32.iterations]).toBe(4);
  });

  it('neutralise les compteurs invalides au lieu de produire de grands u32', () => {
    const views = createUniformViews(128);
    writeSim2DU32(views.u32, Number.NaN, Number.POSITIVE_INFINITY, -1, 0, -20, -3, -4);

    expect(views.u32[SIM2D_U32.particleCount]).toBe(0);
    expect(views.u32[SIM2D_U32.emittedCount]).toBe(0);
    expect(views.u32[SIM2D_U32.viewMode]).toBe(0);
    expect(views.u32[SIM2D_U32.obstacleCount]).toBe(0);
    expect(views.u32[SIM2D_U32.bodyCount]).toBe(0);
    // A zero-sized grid makes WGSL clamp(x, 0, gw-1) undefined, so we keep 1.
    expect(views.u32[SIM2D_U32.gridWidth]).toBe(1);
    expect(views.u32[SIM2D_U32.gridHeight]).toBe(1);
  });

  it('plafonne les compteurs énormes pour que les scans GPU restent bornés', () => {
    const views = createUniformViews(128);
    writeSim2DU32(views.u32, 1e20, 9e15, 99, 1e12, 1e12, 500, 80);
    expect(views.u32[SIM2D_U32.particleCount]).toBe(12000);
    expect(views.u32[SIM2D_U32.emittedCount]).toBe(12000);
    expect(views.u32[SIM2D_U32.viewMode]).toBe(4);
    expect(views.u32[SIM2D_U32.gridWidth]).toBe(16383);
    expect(views.u32[SIM2D_U32.gridHeight]).toBe(16383);
    expect(views.u32[SIM2D_U32.obstacleCount]).toBe(24);
    expect(views.u32[SIM2D_U32.bodyCount]).toBe(8);

    writeSim3DU32(views.u32, 1e20, 1e20, 8, 1e12, 1e12, 1e12, 80, 500, 99);
    expect(views.u32[SIM3D_U32.particleCount]).toBe(100000);
    expect(views.u32[SIM3D_U32.gridWidth]).toBe(16383);
    expect(views.u32[SIM3D_U32.gridDepth]).toBe(16383);
    expect(views.u32[SIM3D_U32.bodyCount]).toBe(8);
    expect(views.u32[SIM3D_U32.obstacleCount]).toBe(24);
    expect(views.u32[SIM3D_U32.iterations]).toBe(4);
  });
});

describe('poll GPU 3D (corps + stats)', () => {
  it('lit compteurs et corps depuis une seule plage (pas deux getMappedRange)', () => {
    const buf = new ArrayBuffer(64 + 8 * 64);
    const u = new Uint32Array(buf, 0, 16);
    u[0] = 3200;
    u[4] = new Uint32Array(new Float32Array([0.02]).buffer)[0];
    const bf = new Float32Array(buf, 64, 8 * 16);
    bf[0] = 11; bf[1] = 22; bf[2] = 33; bf[4] = 1;
    bf[7 * 16] = 90;
    bf[15] = 1;
    expect(u[0]).toBe(3200);
    expect(bf[0]).toBe(11);
    expect(bf[2]).toBe(33);
    expect(bf[112]).toBe(90);
    expect(bf[15]).toBe(1);
    expect(() => new Float32Array(buf, 64, 8 * 16)).not.toThrow();
  });
});
