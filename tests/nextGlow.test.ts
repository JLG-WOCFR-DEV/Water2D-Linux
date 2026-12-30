import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GLOW_DECAY_SECONDS, GLOW_DETAIL, sparkCells } from '../src/next/liquid/apic/GlowField';
import { PLANKTON_GLOW } from '../src/next/render/core/WaterRenderer';

const water = (file: string) => readFileSync(`src/next/render/core/water/${file}.wgsl`, 'utf8');

/** The shader's sum (08-splashes `glowAlong`), for one channel of water glowing evenly. */
function glowAlong(absorb: number, travelled: number, steps: number): number {
  const loss = Math.exp((-absorb * travelled) / steps);
  let reach = Math.sqrt(loss),
    light = 0;
  for (let i = 0; i < steps; i++) {
    light += reach;
    reach *= loss;
  }
  return (light * travelled) / steps;
}

describe('K1: water that lights up where it moves', () => {
  it('is off unless asked for, and every use in the shaders is behind its switch', () => {
    const renderer = readFileSync('src/next/render/core/WaterRenderer.ts', 'utf8');
    const runtime = readFileSync('src/next/liquid/runtime.ts', 'utf8');
    expect(renderer).toContain('glow: GlowSpec | null = null;');
    expect(runtime).toContain("if (sceneGlow || query.get('glow') === '1') {");
    expect(runtime.match(/renderer\.glow = /g)).toHaveLength(2);
    expect(runtime.match(/renderer\.glow = this\.shownGlow\(\);/g)).toHaveLength(2);
    expect(water('08-splashes')).toContain('fn glowing() -> bool { return USES_LIGHTS && F.glow.w > 0.0; }');
    for (const file of ['06-shading', '08-splashes', '10-cloud', '11-jets'])
      for (const line of water(file).split('\n'))
        if (/\+= .*glow(Along|Source|AtSpeed)\(/.test(line) && !line.includes('light += reach'))
          expect(line).toContain('if (glowing()');
  });
  it('adds up to the light of an even water: (1 - exp(-a s)) / a', () => {
    for (const [absorb, travelled] of [
      [6, 0.6],
      [1.6, 0.6],
      [1.6, 0.02],
    ] as const) {
      const exact = (1 - Math.exp(-absorb * travelled)) / absorb;
      const steps = Math.min(40, Math.ceil(travelled / 0.0174));
      expect(Math.abs(glowAlong(absorb, travelled, steps) / exact - 1)).toBeLessThan(0.01);
    }
  });
  it('starts above the speeds of resting water and is a blue-green seen through a darker water', () => {
    const [start, full] = PLANKTON_GLOW.speedMPerSecond;
    expect(start).toBeGreaterThanOrEqual(0.03);
    expect(full).toBeGreaterThan(start);
    const [r, g, b] = PLANKTON_GLOW.colorLinear;
    expect(r).toBeLessThan(g);
    expect(g).toBeLessThan(b);
  });
  it('rides on the particles beside the solver, which reads none of it', () => {
    const sim = readFileSync('src/next/liquid/apic/ApicSim3d.ts', 'utf8');
    const field = readFileSync('src/next/liquid/apic/GlowField.ts', 'utf8');
    const kernels = readFileSync('src/next/liquid/apic/glow.wgsl', 'utf8');
    // Outside its module the excitation is only checkpointed, saved and restored; its kernels never store a particle.
    expect(sim).toContain('...(this.glow ? [this.glow.excitation] : []),');
    expect(sim).toContain('this.glow?.advance(encoder);');
    expect(kernels).not.toMatch(/storeParticle|particles\[[^\]]*\](\.\w+)* = /);
    expect(field).toContain('Math.exp(-quantumSeconds / spec.decaySeconds)');
  });
  it('is as fine for the image as it is written: same cells, sparks behind the light', () => {
    const kernels = readFileSync('src/next/liquid/apic/glow.wgsl', 'utf8');
    expect(water('08-splashes')).toContain(`const GLOW_DETAIL = ${GLOW_DETAIL.toFixed(1)};`);
    expect(kernels).toContain('textureStore(output, id + vec3u(0u, 0u, P.dims.z), vec4f(within,');
    expect(water('08-splashes')).toContain(
      'clamp((p - F.particle.xyz) / glowCell(), vec3f(0.5), size - 0.5)',
    );
  });
  it('keeps its sparks in boxes of about 6 mm, the same for the solver and the image (K6)', () => {
    expect(water('08-splashes')).toContain('return clamp(round(0.0063 / glowCell()), 1.0, 4.0);');
    // the round vessel in Low, Standard and High, and a tank whose cells are already wider
    for (const [dx, cells] of [
      [0.00792, 2],
      [0.00629, 2],
      [0.00396, 3],
      [0.017, 1],
    ]) {
      expect(sparkCells(dx)).toBe(cells);
      const side = (cells * dx) / GLOW_DETAIL;
      expect(side).toBeGreaterThan(0.005);
      expect(side).toBeLessThan(0.009);
    }
  });
  it('fades to nothing: under 1 % after five decay times, whatever the quantum', () => {
    for (const quantum of [1 / 120, 1 / 60]) {
      let light = 1;
      for (let t = 0; t < 5 * GLOW_DECAY_SECONDS; t += quantum)
        light *= Math.exp(-quantum / GLOW_DECAY_SECONDS);
      expect(light).toBeLessThan(0.01);
    }
  });
});
