import { describe, expect, it } from 'vitest';
import {
  MAX_SOLID, MAX_SOLID2, SOLID2_PER, SOLID_PER_BODY, SOLID_SHELL,
  applyR, determinant3, icosaUnit, integrateQuaternionWorld, normalizeQuaternion,
  qRotate, quatFromR, restOffsets, restOffsets2, shapeMatch, shapeMatch2, yawFromR
} from '../src/shapeMatch';
import { kBodyInt, kBodyPack, kShapeMatch, kSolidPush, kSolidPredict } from '../src/wgsl3d';
import { kShapeMatch2, kSolid2Collide, kSolid2Push, kSolid2Predict, kWwCluster2 } from '../src/wgslComp';

describe('shape-matching (Macklin 2014)', () => {
  it('icosaèdre : 12 sommets unitaires', () => {
    const u = icosaUnit();
    expect(u).toHaveLength(SOLID_PER_BODY);
    expect(MAX_SOLID).toBe(SOLID_PER_BODY * 8);
    for (const v of u) expect(Math.hypot(v[0], v[1], v[2])).toBeCloseTo(1, 5);
  });

  it('restaure une rotation Ry de 90°', () => {
    const rest = restOffsets(20);
    const pos = rest.map(([x, y, z]) => [z, y, -x] as [number, number, number]);
    const { com, R } = shapeMatch(pos, rest);
    expect(com[0]).toBeCloseTo(0, 5);
    expect(yawFromR(R)).toBeCloseTo(Math.PI / 2, 1);
    const g = applyR(R, rest[0]);
    expect(g[0]).toBeCloseTo(pos[0][0], 1);
    expect(g[2]).toBeCloseTo(pos[0][2], 1);
  });

  it('suit un barycentre décalé', () => {
    const rest = restOffsets(12);
    const pos = rest.map(([x, y, z]) => [x + 40, y - 7, z + 3] as [number, number, number]);
    const { com } = shapeMatch(pos, rest);
    expect(com[0]).toBeCloseTo(40, 4);
    expect(com[1]).toBeCloseTo(-7, 4);
    expect(com[2]).toBeCloseTo(3, 4);
  });

  it('les kernels Flex exposent polar + push borné', () => {
    expect(kShapeMatch).toContain('fn jacobiSM');
    expect(kShapeMatch).toContain('SHAPE_K');
    expect(kShapeMatch).toContain('P.shapeK');
    expect(kShapeMatch).toContain('quatFromR');
    expect(kShapeMatch).toContain('determinant(R) < 0.0');
    expect(kShapeMatch).toContain('safeNormalizeQuat');
    expect(kShapeMatch).toContain('bState[b * 4u + 3u]');
    expect(kSolidPredict).toContain('MAX_SOLID');
    expect(kSolidPredict).toContain('rigidVelocity');
    expect(kSolidPredict).toContain('cross(omega, p.xyz - bd.xyz)');
    expect(kSolidPredict).not.toContain('P.grav * P.dt * 0.28');
    expect(kShapeMatch).toContain('let centered = p.xyz + bd.xyz - com');
    expect(kShapeMatch).not.toContain('bd = vec4f(com');
    expect(kSolidPush).toContain('nS');
    expect(kBodyPack).toContain('outB[b * 4u + 3u]');
    expect(kBodyInt).not.toMatch(/(?:bm\.y|sub|ratio)[^;\n]*\*\s*0\.55\b/);
  });

  it('quatFromR d une Ry 90° tourne +Z vers +X', () => {
    const rest = restOffsets(20);
    const pos = rest.map(([x, y, z]) => [z, y, -x] as [number, number, number]);
    const { R } = shapeMatch(pos, rest);
    const q = quatFromR(R);
    const g = qRotate(q, rest[0]);
    expect(g[0]).toBeCloseTo(pos[0][0], 1);
    expect(g[2]).toBeCloseTo(pos[0][2], 1);
    const n = Math.hypot(q[0], q[1], q[2], q[3]);
    expect(n).toBeCloseTo(1, 5);
  });

  it('corrige une réflexion en rotation propre et quaternion unitaire', () => {
    const rest = restOffsets(20);
    const reflected = rest.map(([x, y, z]) => [-x, y, z] as [number, number, number]);
    const { R } = shapeMatch(reflected, rest);
    const q = quatFromR(R);
    expect(determinant3(R)).toBeCloseTo(1, 4);
    expect(q.every(Number.isFinite)).toBe(true);
    expect(Math.hypot(...q)).toBeCloseTo(1, 6);
  });

  it('intègre un quaternion sans dérive de norme ni saut de signe', () => {
    let q: [number, number, number, number] = [0, 0, 0, 1];
    for (let i = 0; i < 10_000; i++) {
      const previous = q;
      q = integrateQuaternionWorld(q, [0.7, 1.1, -0.35], 1 / 120);
      const dot = Math.abs(previous[0] * q[0] + previous[1] * q[1]
        + previous[2] * q[2] + previous[3] * q[3]);
      expect(dot).toBeGreaterThan(0.999);
    }
    expect(Math.hypot(...q)).toBeCloseTo(1, 8);
    expect(normalizeQuaternion([Number.NaN, 0, 0, 0])).toEqual([0, 0, 0, 1]);
  });

  it('nuage 2D : 8 points sur le cercle', () => {
    const r = restOffsets2(20);
    expect(r).toHaveLength(SOLID2_PER);
    expect(MAX_SOLID2).toBe(SOLID2_PER * 8);
    const s = 20 * SOLID_SHELL;
    for (const v of r) expect(Math.hypot(v[0], v[1])).toBeCloseTo(s, 5);
  });

  it('restaure une rotation 2D de 90°', () => {
    const rest = restOffsets2(20);
    const pos = rest.map(([x, y]) => [-y, x] as [number, number]);
    const { com, theta } = shapeMatch2(pos, rest);
    expect(com[0]).toBeCloseTo(0, 5);
    expect(com[1]).toBeCloseTo(0, 5);
    expect(theta).toBeCloseTo(Math.PI / 2, 1);
  });

  it('les kernels 2D exposent polar atan2 + push 0.52', () => {
    expect(kShapeMatch2).toContain('atan2');
    expect(kShapeMatch2).toContain('SHAPE_K');
    expect(kShapeMatch2).toContain('P.shapeK');
    expect(kShapeMatch2).toContain('SOLID2_PER');
    expect(kShapeMatch2).toContain('bodyCtl[b].z > 0.5');
    expect(kSolid2Predict).toContain('MAX_SOLID2');
    expect(kSolid2Predict).not.toContain('P.grav * P.dt * 0.28');
    expect(kShapeMatch2).toContain('let centered = p.xy + bd.xy - com');
    expect(kShapeMatch2).not.toContain('mix(bd.xy, com');
    expect(kSolid2Collide).toContain('fn cellId');
    expect(kSolid2Push).toContain('0.52');
    expect(kSolid2Push).toContain('nS');
    expect(kWwCluster2).toContain('MAX_SOLID2');
    expect(kWwCluster2).toContain('MAX_WW_SPAWN');
    expect(kWwCluster2).toContain('strain');
    expect(kWwCluster2).toContain('rest[i]');
  });
});
