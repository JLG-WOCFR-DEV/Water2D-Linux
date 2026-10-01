import { describe, expect, it } from 'vitest';
import {
  ANISO,
  isolatedDropScale3D,
  isolatedDropWeight3D,
  isolatedFilterDepth3D,
  jacobiEigen3,
  packG,
  unpackG,
} from '../src/aniso';
import { blurDProgram, curvatureFlowProgram, ellipsoidProgram, sphereProgram, thickProgram } from '../src/shaders/3d/ssfrPass';

describe('packing G (Yu & Turk)', () => {
  it('stocke une matrice isotrope et retrouve le déterminant', () => {
    const s = 1 / 28;
    const p = packG(s, 0, 0, s, 0, s, 4);
    expect(p.length).toBe(8);
    const u = unpackG(p, 0);
    expect(u.G[0]).toBeCloseTo(s);
    expect(u.G[4]).toBeCloseTo(s);
    expect(u.G[8]).toBeCloseTo(s);
    expect(u.det).toBeCloseTo(s * s * s);
    expect(u.n).toBe(4);
  });

  it('Jacobi retrouve les valeurs propres d une diagonale', () => {
    const { values } = jacobiEigen3([2, 0, 0, 0, 3, 0, 0, 0, 5]);
    const sorted = [...values].sort((a, b) => a - b);
    expect(sorted[0]).toBeCloseTo(2, 4);
    expect(sorted[1]).toBeCloseTo(3, 4);
    expect(sorted[2]).toBeCloseTo(5, 4);
  });

  it('borne les empreintes de reconstruction pour les vues proches', () => {
    expect(ANISO.stretch).toBeLessThanOrEqual(2.2);
    expect(ANISO.minExtent).toBeGreaterThanOrEqual(0.65);
    expect(ANISO.kr).toBeLessThanOrEqual(4.2);
  });

  it('réduit le rayon SSFR des particules isolées, pas de la nappe', () => {
    expect(isolatedDropScale3D(0)).toBeCloseTo(0.42, 5);
    expect(isolatedDropScale3D(2)).toBeCloseTo(0.42, 5);
    expect(isolatedDropScale3D(16)).toBeCloseTo(1, 5);
    expect(isolatedDropScale3D(40)).toBeCloseTo(1, 5);
    expect(isolatedDropScale3D(Number.NaN)).toBeCloseTo(0.42, 5);
    expect(ellipsoidProgram).toContain('isolatedDropScale(gdata[id * 2u + 1u].w)');
    expect(sphereProgram).toContain('particleDropScale(id)');
    expect(thickProgram).toContain('particleDropScale(id)');
  });

  it('poids d isolation : goutte seule = 1, nappe = 0', () => {
    expect(isolatedDropWeight3D(0)).toBeCloseTo(1, 5);
    expect(isolatedDropWeight3D(2)).toBeCloseTo(1, 5);
    expect(isolatedDropWeight3D(10)).toBeCloseTo(0.5, 5);
    expect(isolatedDropWeight3D(16)).toBeCloseTo(0, 5);
    expect(isolatedDropWeight3D(40)).toBeCloseTo(0, 5);
    expect(isolatedDropWeight3D(Number.NaN)).toBeCloseTo(1, 5);
    expect(isolatedFilterDepth3D(100, 40, 1)).toBeCloseTo(40, 5);
    expect(isolatedFilterDepth3D(100, 40, 0)).toBeCloseTo(100, 5);
    expect(isolatedFilterDepth3D(100, 40, 0.5)).toBeCloseTo(70, 5);
    // R30 preserves isolation in G while B carries the kernel's provenance.
    // Real producer/filter GPU fixtures verify that these fields survive.
    expect(sphereProgram).toContain('o.dist  = vec4f(tHit, in.isolation, owner, 1.0)');
    expect(ellipsoidProgram).toContain('o.dist = vec4f(tHit, in.isolation, owner, 1.0)');
    expect(blurDProgram(12)).toContain('mix(filtered, c.r, isolation)');
    expect(blurDProgram(12)).toContain('(1.0 - clamp(s.g, 0.0, 1.0))');
    expect(curvatureFlowProgram).toContain('mix(c.r + k, c.r, isolation)');
  });
});
