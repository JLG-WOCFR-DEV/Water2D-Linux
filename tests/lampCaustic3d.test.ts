import { describe, expect, it } from 'vitest';
import { lampCausticRgb3D, type LampCausticInput3D } from '../src/lampCaustic3d';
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
