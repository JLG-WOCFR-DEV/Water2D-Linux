import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FOAM_ATLAS_LAYERS, FOAM_FIELD_MAX_SIDE, foamFieldDims } from '../src/next/render/core/foamBake';
import { WATER_SHADER } from '../src/next/render/core/water';

const root = path.resolve(import.meta.dirname, '..');
const bakeWgsl = readFileSync(path.join(root, 'src/next/render/core/foamBake.wgsl'), 'utf8');
const bakeTs = readFileSync(path.join(root, 'src/next/render/core/foamBake.ts'), 'utf8');
const foamWgsl = readFileSync(path.join(root, 'src/next/render/core/water/09-foam.wgsl'), 'utf8');
const shadingWgsl = readFileSync(path.join(root, 'src/next/render/core/water/06-shading.wgsl'), 'utf8');
const rendererTs = readFileSync(path.join(root, 'src/next/render/core/WaterRenderer.ts'), 'utf8');

describe('bubble-raft foam', () => {
  it('declares all 5-layer GPU baker entry points and preserves MIT attribution', () => {
    expect(FOAM_ATLAS_LAYERS).toBe(5);
    for (const entry of [
      'seed',
      'relax',
      'separate',
      'raster_raft',
      'raster_dome',
      'raster_froth',
      'raster_heap',
      'eddies',
      'raster_lace',
      'histogram',
      'cumulate',
      'finish_raft',
      'rank_lace',
      'finish_lace',
      'mip',
    ]) {
      expect(bakeWgsl).toMatch(new RegExp(`fn\\s+${entry}\\b`));
    }
    expect(foamWgsl).toMatch(/fn\s+foamFieldStep\b/);
    for (const file of [bakeWgsl, bakeTs, foamWgsl]) {
      expect(file).toContain('Swash');
      expect(file).toContain('Zicore');
      expect(file).toContain('Overclock.js');
      expect(file).toContain('MIT');
    }
  });

  it('computes isotropic square-texel dimensions for the advected surface foam field', () => {
    expect(foamFieldDims({ min: [-0.5, 0, -0.33], max: [0.5, 0.38, 0.33] })).toEqual([FOAM_FIELD_MAX_SIDE, 169]);
    expect(foamFieldDims({ min: [-0.3, 0, -0.2], max: [0.3, 0.4, 0.2] })).toEqual([FOAM_FIELD_MAX_SIDE, 171]);
    expect(foamFieldDims({ min: [0, 0, 0], max: [1.0, 0.5, 0.01] })[1]).toBe(16);
  });

  it('uses only textureSampleLevel inside 09-foam.wgsl for WGSL uniformity', () => {
    const start = foamWgsl.indexOf('fn foamShadeBubbles');
    const end = foamWgsl.indexOf('fn foamShadeFs');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = foamWgsl.slice(start, end);
    expect(body).toContain('foamRaft(');
    expect(body).toContain('sampleDomeLayer(');
    expect(foamWgsl).toContain('textureSampleLevel(');
    expect(foamWgsl).not.toMatch(/textureSample\s*\(/);
    expect(foamWgsl).not.toMatch(/textureSampleGrad\s*\(/);
  });

  it('draws the bubble raft by default and isolates bindings 81..85 to 09-foam.wgsl', () => {
    expect(rendererTs).toMatch(/foamStyle:\s*'classic'\s*\|\s*'bubbles'\s*=\s*'bubbles'/);
    for (const binding of [81, 82, 83, 84, 85]) {
      expect(WATER_SHADER.match(new RegExp(`@binding\\(${binding}\\)`, 'g'))).toHaveLength(1);
      expect(foamWgsl).toContain(`@binding(${binding})`);
      expect(shadingWgsl).not.toContain(`@binding(${binding})`);
    }
  });
});
