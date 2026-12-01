import { describe, expect, it } from 'vitest';
import { WATER_SHADER, WATER_SHADER_SECTIONS, waterShaderLocation } from '../src/next/render/core/water';

describe('O2 water shader sections', () => {
  it('joins the sections in order, each whole and headed by its banner', () => {
    expect(WATER_SHADER).toBe(WATER_SHADER_SECTIONS.map(([, source]) => source).join(''));
    for (const [file, source] of WATER_SHADER_SECTIONS) {
      expect(source.endsWith('\n'), file).toBe(true);
      if (file !== '00-bindings.wgsl') expect(source.startsWith('// ----------'), file).toBe(true);
    }
    for (const entry of ['fullscreenVs', 'compositeFs', 'spriteFs', 'dropletVs', 'diffuseVs'])
      expect(WATER_SHADER).toContain(`fn ${entry}(`);
  });
  it('maps a line of the joined shader back to its section file', () => {
    const lines = WATER_SHADER.split('\n');
    let first = 1;
    for (const [file, source] of WATER_SHADER_SECTIONS) {
      const count = source.split('\n').length - 1;
      expect(waterShaderLocation(first)).toEqual({ file, line: 1 });
      expect(lines[first - 1]).toBe(source.split('\n')[0]);
      expect(waterShaderLocation(first + count - 1)).toEqual({ file, line: count });
      first += count;
    }
    expect(waterShaderLocation(first)).toBeNull();
    expect(waterShaderLocation(0)).toBeNull();
  });
});
