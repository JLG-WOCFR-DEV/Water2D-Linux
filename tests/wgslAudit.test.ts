import { describe, expect, it } from 'vitest';
import { auditShader3DCatalog } from '../src/shaders/3d/entryPoints';
import { auditWgsl, envStructFields, listWgslEntryPoints } from '../src/wgslAudit';
import { ENV3_WGSL, env3WgslFieldOrder } from '../src/envUniform3d';
import { kRenderSelect, kWwEmit3, kWwStep3, shade3Program } from '../src/wgsl3d';
import { heightfieldSurfaceProgram } from '../src/heightfieldRender3d';

describe('audit WGSL 3D (Q1/Q4)', () => {
  it('compile-check : chaque module a un entry point, pas d appel d entry, pas de vec2.z', () => {
    const reports = auditShader3DCatalog();
    expect(reports.length).toBeGreaterThan(10);
    const bad = reports.filter(r => r.issues.length > 0);
    expect(bad.map(r => `${r.file}: ${r.issues.map(i => i.message).join('; ')}`)).toEqual([]);
    const shade = reports.find(r => r.file.endsWith('shade.wgsl'));
    expect(shade?.entries.map(e => e.name).sort()).toEqual(['fs', 'vs']);
    const hf = auditWgsl('src/shaders/3d/heightfield.wgsl', heightfieldSurfaceProgram);
    expect(hf.issues).toEqual([]);
    expect(hf.entries.some(e => e.name === 'vsWater')).toBe(true);
    expect(hf.entries.some(e => e.name === 'vsCaustic')).toBe(true);
  });

  it('attrape le swizzle xz.z et l appel d un @vertex', () => {
    const swizzle = auditWgsl('bad.wgsl', `
      fn hfHeightAt(xz : vec2f) -> f32 { return xz.z; }
      @vertex fn vs() -> vec4f { return vec4f(0.0); }
      @fragment fn fs() -> vec4f { return vec4f(1.0); }
    `);
    expect(swizzle.issues.some(i => i.kind === 'vec2-swizzle-z')).toBe(true);
    const call = auditWgsl('call.wgsl', `
      @vertex fn vsWater() -> vec4f { return vec4f(0.0); }
      @vertex fn vsCaustic() -> vec4f { return vsWater(); }
      @fragment fn fs() -> vec4f { return vec4f(1.0); }
    `);
    expect(call.issues.some(i => i.kind === 'entry-point-call')).toBe(true);
  });

  it('Env WGSL et TypeScript partagent le même ordre de champs', () => {
    expect(envStructFields(ENV3_WGSL)).toEqual(env3WgslFieldOrder());
    expect(envStructFields(shade3Program)).toEqual(env3WgslFieldOrder());
    expect(listWgslEntryPoints(kRenderSelect).map(e => e.name)).toEqual(['main']);
  });

  it('LOD 100k déterministe et WW classé spray/foam/bulle persistante', () => {
    expect(kRenderSelect).toContain('renderHash');
    expect(kRenderSelect).not.toContain('i % interiorStride()');
    expect(kWwEmit3).toContain('I_k > 0.55');
    expect(kWwEmit3).toContain('I_ta > 0.45');
    expect(kWwEmit3).toContain('ww[slot * 2u].w > 0.02');
    expect(kWwStep3).toContain('vel = mix(vel, vF, 0.82)');
    expect(kWwStep3).toContain('0.12');
  });
});
