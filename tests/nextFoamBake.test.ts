import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FOAM_ATLAS_LAYERS } from '../src/next/render/core/foamBake';
import { WATER_SHADER } from '../src/next/render/core/water';

const root = path.resolve(import.meta.dirname, '..');
const bakeWgsl = readFileSync(path.join(root, 'src/next/render/core/foamBake.wgsl'), 'utf8');
const bakeTs = readFileSync(path.join(root, 'src/next/render/core/foamBake.ts'), 'utf8');
const foamWgsl = readFileSync(path.join(root, 'src/next/render/core/water/09-foam.wgsl'), 'utf8');
const rendererTs = readFileSync(path.join(root, 'src/next/render/core/WaterRenderer.ts'), 'utf8');

describe('opt-in bubble-raft foam (?foam=bubbles)', () => {
  it('declares all 3-layer GPU baker entry points and preserves MIT attribution', () => {
    expect(FOAM_ATLAS_LAYERS).toBe(3);
    for (const entry of [
      'seed',
      'relax',
      'separate',
      'raster_raft',
      'raster_dome',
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
    for (const file of [bakeWgsl, bakeTs, foamWgsl]) {
      expect(file).toContain('Swash');
      expect(file).toContain('Zicore');
      expect(file).toContain('Overclock.js');
      expect(file).toContain('MIT');
    }
  });

  it('uses only textureSampleLevel inside foamShadeBubbles for WGSL uniformity', () => {
    const start = foamWgsl.indexOf('fn foamShadeBubbles');
    const end = foamWgsl.indexOf('fn foamShadeFs');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = foamWgsl.slice(start, end);
    expect(body).toContain('sampleBubbleLayer(');
    expect(body).toContain('sampleDomeLayer(');
    const helpers = foamWgsl.slice(foamWgsl.indexOf('fn sampleBubbleLayer'), start);
    expect(helpers).toContain('textureSampleLevel(');
    expect(foamWgsl).not.toMatch(/textureSample\s*\(/);
    expect(foamWgsl).not.toMatch(/textureSampleGrad\s*\(/);
  });

  it('keeps classic foam as default and avoids binding 81 outside 09-foam.wgsl', () => {
    expect(rendererTs).toMatch(/foamStyle:\s*'classic'\s*\|\s*'bubbles'\s*=\s*'classic'/);
    expect(WATER_SHADER.match(/@binding\(81\)/g)).toHaveLength(1);
    expect(foamWgsl).toContain('@binding(81)');
  });
});
