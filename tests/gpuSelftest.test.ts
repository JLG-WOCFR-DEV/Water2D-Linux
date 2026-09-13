import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { validateGpuSelftestResult } from '../scripts/gpuSelftest.mjs';

describe('validation du self-test GPU', () => {
  const valid2d = { ok: true, avgSpeed: 1.2, pixelStats: { nonBlackPct: 42 } };
  const valid3d = {
    ok: true,
    dim: 3,
    N: 1000,
    bodyStates: [{
      position: [0, 120, 0], velocity: [1, 2, 3], angularVelocity: [0, 0.1, 0],
      quaternion: [0, 0, 0, 1], quaternionNorm: 1, floorClearance: 90,
    }],
  };

  it('accepte les contrats valides 2D et 3D', () => {
    expect(validateGpuSelftestResult(valid2d).ok).toBe(true);
    expect(validateGpuSelftestResult(valid3d).ok).toBe(true);
  });

  it('accepte un 3D sans flotteur si bodyStates est un tableau vide', () => {
    expect(validateGpuSelftestResult({ ok: true, dim: 3, bodyStates: [] }).ok).toBe(true);
  });

  it.each([
    [{ ok: true, dim: 3 }, 'absents'],
    [{ ...valid3d, bodyStates: [{ ...valid3d.bodyStates[0], quaternionNorm: 0.8 }] }, 'quaternion'],
    [{ ...valid3d, bodyStates: [{ ...valid3d.bodyStates[0], floorClearance: -2 }] }, 'plancher'],
    [{ ...valid3d, bodyStates: [{ ...valid3d.bodyStates[0], velocity: [0, Number.NaN, 0] }] }, 'non fini'],
  ])('rejette une télémétrie de corps 3D invalide (%s)', (result, reason) => {
    const validation = validateGpuSelftestResult(result);
    expect(validation.ok).toBe(false);
    expect(validation.reasons.join(' ')).toContain(reason);
  });

  it('valide une croissance de capacité qui conserve compte et volume', () => {
    const state = { particleCount: 12000, totalVolume: 49152000, kineticEnergy: 4 };
    expect(validateGpuSelftestResult({
      ok: true,
      capacityTransition: {
        changed: true,
        previousCapacity: 12000,
        capacity: 100000,
        preservedCount: 12000,
        spawnedCount: 100000,
        before: state,
        after: { ...state },
      },
    }).ok).toBe(true);
  });

  it('rejette un resize qui perd des particules ou du volume', () => {
    const validation = validateGpuSelftestResult({
      ok: true,
      capacityTransition: {
        changed: true,
        previousCapacity: 12000,
        capacity: 100000,
        preservedCount: 12000,
        spawnedCount: 100000,
        before: { particleCount: 12000, totalVolume: 10 },
        after: { particleCount: 11999, totalVolume: 9 },
      },
    });
    expect(validation.ok).toBe(false);
    expect(validation.reasons.join(' ')).toContain('compte non conservé');
    expect(validation.reasons.join(' ')).toContain('volume non conservé');
  });

  const validLongrun = {
    scene: 'rest',
    steps: 10_000,
    countConserved: true,
    finite: true,
    failures: [],
    samples: [{ step: 10_000 }],
    initial: {
      particleCount: 6000, totalVolume: 24_576_000,
      finitePositions: true, finiteVelocities: true, finiteBodies: true, outsideDomain: 0,
      maxBodySpeed: 0,
    },
    final: {
      particleCount: 6000, totalVolume: 24_576_000,
      finitePositions: true, finiteVelocities: true, finiteBodies: true, outsideDomain: 0,
      maxBodySpeed: 0,
    },
    drift: { totalVolume: { relativeDelta: 0 } },
    densityPostProjectionMaximumRelativeError: { count: 20, p95: 0.12 },
    densityPostProjectionMeanAbsoluteRelativeError: { count: 20, p95: 0.03 },
    densityPostProjectionInteriorMaximumRelativeError: { count: 20, p95: 0.08 },
    densityPostProjectionInteriorMeanAbsoluteRelativeError: { count: 20, p95: 0.01 },
  };

  it('valide un long-run GPU fini, conservatif et instrumenté', () => {
    expect(validateGpuSelftestResult({ ok: true, gpuLongrun: validLongrun }).ok).toBe(true);
  });

  it.each([
    [{ failures: ['NaN'], finite: false }, 'échecs'],
    [{ countConserved: false }, 'compte non conservé'],
    [{ final: { ...validLongrun.final, outsideDomain: 1 } }, 'état physique invalide'],
    [{ drift: { totalVolume: { relativeDelta: 0.02 } } }, 'dérive de volume'],
    [{ samples: [] }, 'checkpoints absents'],
    [{ densityPostProjectionMeanAbsoluteRelativeError: null }, 'diagnostic de densité'],
    [{ densityPostProjectionInteriorMeanAbsoluteRelativeError: null }, 'densité intérieure'],
    [{ scene: 'impact', motionObserved: false }, 'dynamique non observée'],
  ])('rejette un long-run GPU non conforme (%s)', (override, reason) => {
    const validation = validateGpuSelftestResult({
      ok: true,
      gpuLongrun: { ...validLongrun, ...override },
    });
    expect(validation.ok).toBe(false);
    expect(validation.reasons.join(' ')).toContain(reason);
  });

  const validTraction = {
    particles: 4096,
    failures: [],
    initial: {
      particleCount: 4096, finitePositions: true, finiteVelocities: true,
    },
    final: {
      particleCount: 4096, finitePositions: true, finiteVelocities: true,
    },
    samples: Array.from({ length: 20 }, (_, step) => ({ step })),
    curve: {
      points: Array.from({ length: 20 }, (_, step) => ({ step })),
      countConserved: true,
      finite: true,
      domainConserved: true,
      effectiveSpecificStiffness: 4,
      peakKineticEnergyPerParticle: 100,
      maximumSevereClumpRatio: 0.05,
    },
  };

  it('valide une courbe de traction complète et conservatrice', () => {
    expect(validateGpuSelftestResult({ ok: true, gpuTraction: validTraction }).ok).toBe(true);
  });

  it.each([
    [{ failures: ['hors domaine'] }, 'échecs'],
    [{ curve: { ...validTraction.curve, countConserved: false } }, 'compte non conservé'],
    [{ curve: { ...validTraction.curve, domainConserved: false } }, 'état physique invalide'],
    [{ samples: [] }, 'courbe force–déplacement incomplète'],
    [{ curve: { ...validTraction.curve, effectiveSpecificStiffness: Number.NaN } }, 'métriques invalides'],
  ])('rejette une traction GPU non conforme (%s)', (override, reason) => {
    const validation = validateGpuSelftestResult({
      ok: true,
      gpuTraction: { ...validTraction, ...override },
    });
    expect(validation.ok).toBe(false);
    expect(validation.reasons.join(' ')).toContain(reason);
  });

  it.each([
    [null, 'résultat absent'],
    [{ ok: false }, 'ok !== true'],
    [{ ok: true, error: 'boom' }, 'error'],
    [{ ok: true, devErr: 'boom' }, 'devErr'],
    [{ ok: true, simErr: 'boom' }, 'simErr'],
    [{ ok: true, lost: 'device lost' }, 'lost'],
    [{ ok: true, bodiesY: 'timeout' }, 'bodiesY'],
    [{ ok: true, bodiesY: { err: 'readback failed' } }, 'bodiesY'],
    [{ ok: true, pixelStats: { nonBlackPct: 0 } }, 'rendu noir'],
    [{ ok: true, pixelStats: { avg: [0, 0, 0] } }, 'rendu noir'],
    [{ ok: true, avgSpeed: 0 }, 'avgSpeed invalide'],
    [{ ok: true, avgSpeed: Number.NaN }, 'avgSpeed invalide'],
  ])('rejette %j', (result, reason) => {
    const validation = validateGpuSelftestResult(result);
    expect(validation.ok).toBe(false);
    expect(validation.reasons.join(' ')).toContain(reason);
  });

  it.each([
    [{ ok: true, N: 1000 }, 0],
    [{ ok: false }, 1],
    [{ ok: true, lost: 'device lost' }, 1],
    [null, 1],
  ])('propage le contrat %j dans le code de sortie du CLI', (result, expectedStatus) => {
    const cli = fileURLToPath(new URL('../scripts/gpu-selftest.mjs', import.meta.url));
    const child = spawnSync(process.execPath, [cli, '--validate-json', JSON.stringify(result)], {
      encoding: 'utf8',
    });
    expect(child.status, child.stderr).toBe(expectedStatus);
  });

  it('réserve le code 2 aux injections JSON invalides', () => {
    const cli = fileURLToPath(new URL('../scripts/gpu-selftest.mjs', import.meta.url));
    const child = spawnSync(process.execPath, [cli, '--validate-json', '{'], { encoding: 'utf8' });
    expect(child.status).toBe(2);
  });
});
