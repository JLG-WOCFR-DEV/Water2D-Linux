import { describe, expect, it } from 'vitest';
import { lampCausticRgb3D, lampRefractedCausticRgb3D, type LampSurfaceField3D, type LampCausticInput3D } from '../src/lampCaustic3d';
import { shade3Program } from '../src/wgsl3d';

const cyan: LampCausticInput3D = {
  x: 0, y: 80, z: 0, intensity: 1.15,
  r: 0, g: 1, b: 1, ax: 0, ay: -1, az: 0, cone: 32, kind: 'spot',
};
const orange: LampCausticInput3D = {
  x: 120, y: 80, z: 0, intensity: 1.15,
  r: 1, g: 0.35, b: 0.05, ax: 0, ay: -1, az: 0, cone: 32, kind: 'spot',
};

describe('caustiques de lampes teintées', () => {
  it('identité sans lampe, foyer cyan plus vert/bleu que rouge', () => {
    expect(lampCausticRgb3D([0, 0, 0], [])).toEqual([1, 1, 1]);
    const focus = lampCausticRgb3D([0, 0, 0], [cyan]);
    expect(focus[1]).toBeGreaterThan(focus[0]);
    expect(focus[2]).toBeGreaterThan(focus[0]);
    expect(focus[1]).toBeGreaterThan(1.05);
    const far = lampCausticRgb3D([400, 0, 0], [cyan]);
    expect(Math.abs(far[1] - 1)).toBeLessThan(Math.abs(focus[1] - 1));
  });

  it('ignore une lampe sous le hit ou qui vise le ciel', () => {
    expect(lampCausticRgb3D([0, 0, 0], [{ ...cyan, y: -10 }])).toEqual([1, 1, 1]);
    expect(lampCausticRgb3D([0, 0, 0], [{ ...cyan, ay: 1 }])).toEqual([1, 1, 1]);
  });

  it('deux lampes teintent leurs foyers, plus un mélange au milieu', () => {
    const left = lampCausticRgb3D([0, 0, 0], [cyan, orange]);
    const right = lampCausticRgb3D([120, 0, 0], [cyan, orange]);
    expect(left[2] - left[0]).toBeGreaterThan(right[2] - right[0]);
    expect(right[0] - right[2]).toBeGreaterThan(left[0] - left[2]);
  });

  it('le shade multiplie le fond et les parois, sans toucher au fill', () => {
    expect(shade3Program).toContain('fn lampCaustics(hp : vec3f) -> vec3f');
    expect(shade3Program).toContain('lit *= lampCaustics(p)');
    expect(shade3Program).toContain('let irradiance = lampDiffuse(hp, wn) * (1.0 / 3.14159265) + hdrEnv(wn) * 0.22');
    expect(shade3Program).toContain('return wet * irradiance * cau * lampCaustics(hp)');
    expect(shade3Program).toContain('fn fillDir');
    expect(shade3Program).toContain('c += vec3f(0.50, 0.60, 0.78) * max(dot(n, fillDir()), 0.0) * fillI()');
  });
});

describe('support des caustiques réfractées', () => {
  const white: LampCausticInput3D = { ...cyan, x: 8, r: 1, g: 1, b: 1, kind: 'point' };
  const flat: LampSurfaceField3D = {
    bounds: { minX: -64, maxX: 64, minZ: -64, maxZ: 64 },
    waterY: 40, cellSize: 4, heightAt: () => 0, normalAt: () => [0, 1, 0],
  };
  it('utilise la référence plane de chaque indice à incidence oblique', () => {
    for (const ior of [1.01, 1.333, 2.5]) {
      const [r,g,b] = lampRefractedCausticRgb3D([32,0,8], [white], { ...flat, ior });
      expect(r).toBeGreaterThan(1);
      expect([r,b]).toEqual([g,g]);
    }
  });

  it('revient au foyer direct sans lire la nappe hors du bac ou du stencil des normales', () => {
    const inaccessible = () => { throw new Error('Lecture HF hors support'); };
    const field = { ...flat, heightAt: inaccessible, normalAt: inaccessible };
    for (const [x,z] of [[65,0], [-65,0], [0,65], [0,-65], [57,0], [-57,0], [0,57], [0,-57]]) {
      const hp = [x,0,z] as const;
      // An outside receiver can have an interior entry. The four interior
      // edge cases have an in-bounds Jacobian endpoint but its normal reaches outside.
      const lamp = Math.max(Math.abs(x),Math.abs(z)) > 64 ? white : { ...white, x, z };
      expect(lampRefractedCausticRgb3D(hp, [lamp], field)).toEqual(lampCausticRgb3D(hp,[lamp]));
    }
    let reads = 0;
    const boundary = { ...flat, heightAt: () => { reads++; return 0; } };
    lampRefractedCausticRgb3D([56,0,0], [{ ...white,x:56,z:0 }], boundary);
    expect(reads).toBeGreaterThan(0);
  });

  it('garde le canal vert aux LOD économes et la dispersion sur une vague', () => {
    const field: LampSurfaceField3D = {
      ...flat,
      normalAt: (x,z) => {
        const nx = x * 0.012, nz = z * 0.020, len = Math.hypot(nx,1,nz);
        return [nx/len,1/len,nz/len];
      },
    };
    const rgb = lampRefractedCausticRgb3D([12,0,4],[white],field);
    expect(Math.abs(rgb[2] - rgb[0])).toBeGreaterThan(1e-3);
    expect(lampRefractedCausticRgb3D([12,0,4],[white],{ ...field, renderLod: 0.5 }))
      .toEqual([rgb[1],rgb[1],rgb[1]]);
  });
});
