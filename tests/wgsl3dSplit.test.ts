import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shade3Program } from '../src/shaders/3d/shade';
import { HEAD } from '../src/shaders/3d/head';
import { kRenderSelect } from '../src/shaders/3d/kernels';
import { sphereProgram } from '../src/shaders/3d/ssfrPass';
import { CAP3_MAX, shade3Program as assembledShade } from '../src/wgsl3d';

describe('Q1 assembleur shaders 3D', () => {
  it('laisse wgsl3d.ts sous 80 lignes de réexport', () => {
    const src = readFileSync(new URL('../src/wgsl3d.ts', import.meta.url), 'utf8');
    expect(src.split('\n').length).toBeLessThan(80);
    expect(src).toContain("from './shaders/3d/shade'");
    expect(src).not.toContain('fn camUnderwater');
  });

  it('réexporte les mêmes programmes que les fichiers sources', () => {
    expect(assembledShade).toBe(shade3Program);
    expect(CAP3_MAX).toBeGreaterThan(1000);
    expect(HEAD).toContain('struct SimParams');
    expect(kRenderSelect).toContain('renderHash');
    expect(sphereProgram).toContain('fn sphHit');
    expect(shade3Program).toContain('// src/shaders/3d/shade.wgsl');
  });
});
