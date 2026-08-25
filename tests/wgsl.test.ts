import { describe, it, expect } from 'vitest';
import { kBodyAccum, kBodiesInt, kRenderPack } from '../src/wgslComp';
import { kBodyAccum as kBodyAccum3, kBodyInt } from '../src/wgsl3d';

describe('kernels WGSL (garde-fous de structure)', () => {
  it('accumulation des corps : atomique et plafonnée', () => {
    expect(kBodyAccum).toContain('atomicAdd');
    expect(kBodyAccum).toContain('2048');
  });

  it('intégration 2D : plus de boucle particules séquentielle', () => {
    expect(kBodiesInt).not.toContain('i < P.N');
    expect(kBodiesInt).toContain('bacc');
  });

  it('vue voisins GPU : même définition que le CPU (/40, distance réelle)', () => {
    expect(kRenderPack).toContain('sidx');
    expect(kRenderPack).toContain('/ 40.0');
    expect(kRenderPack).toContain('HR2');
  });

  it('corps 3D : accumulation parallèle + intégration légère', () => {
    expect(kBodyAccum3).toContain('atomicAdd');
    expect(kBodyInt).not.toContain('i < P.N');
    expect(kBodyInt).toContain('bitcast<i32>');
  });
});
