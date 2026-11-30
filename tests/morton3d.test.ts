import { describe, expect, it } from 'vitest';
import {
  compactBits3D,
  expandBits3D,
  morton3Decode,
  morton3Encode,
  MORTON3_WGSL,
  tiledMortonCellCount,
  tiledMortonCellId,
} from '../src/morton3d';
import { kGridCountSubgroup } from '../src/shaders/3d/kernels';
import { wwBillboardProgram } from '../src/shaders/3d/ssfrPass';

describe('3D Morton Z-order indexing & subgroup grid counter', () => {
  it('round-trips 10-bit coordinates losslessly through morton3Encode/morton3Decode', () => {
    const cases: [number, number, number][] = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [13, 27, 41],
      [511, 256, 1023],
      [1023, 1023, 1023],
    ];
    for (const [x, y, z] of cases) {
      expect(compactBits3D(expandBits3D(x))).toBe(x);
      const code = morton3Encode(x, y, z);
      expect(morton3Decode(code)).toEqual([x, y, z]);
    }
  });

  it('produces a collision-free bijection on arbitrary non-power-of-two grids', () => {
    const gw = 11, gh = 9, gz = 13;
    const total = tiledMortonCellCount(gw, gh, gz);
    const seen = new Set<number>();
    for (let z = 0; z < gz; z++) {
      for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
          const id = tiledMortonCellId(x, y, z, gw, gh, gz);
          expect(id).toBeGreaterThanOrEqual(0);
          expect(id).toBeLessThan(total);
          expect(seen.has(id)).toBe(false);
          seen.add(id);
        }
      }
    }
    expect(seen.size).toBe(gw * gh * gz);
  });

  it('dramatically reduces distinct 64-cell cache blocks touched across 3x3x3 neighbor stencils vs linear layout', () => {
    const gw = 32, gh = 24, gz = 32;
    let linearBlocks = 0;
    let mortonBlocks = 0;
    let stencils = 0;
    for (let z = 1; z < gz - 1; z += 2) {
      for (let y = 1; y < gh - 1; y += 2) {
        for (let x = 1; x < gw - 1; x += 2) {
          const linSet = new Set<number>();
          const morSet = new Set<number>();
          for (let dz = -1; dz <= 1; dz++) {
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const nLin = (x + dx) + ((y + dy) + (z + dz) * gh) * gw;
                const nMor = tiledMortonCellId(x + dx, y + dy, z + dz, gw, gh, gz);
                linSet.add(nLin >>> 6);
                morSet.add(nMor >>> 6);
              }
            }
          }
          linearBlocks += linSet.size;
          mortonBlocks += morSet.size;
          stencils++;
        }
      }
    }
    // On a 32-wide grid, linear 3x3x3 touches ~6.0 64-cell cache blocks; tiled Morton touches ~3.13 (~48% reduction)
    expect(mortonBlocks / stencils).toBeLessThan((linearBlocks / stencils) * 0.55);
  });

  it('emits valid WGSL subgroup grid count and cellular whitewater foam shaders', () => {
    expect(MORTON3_WGSL).toContain('fn morton3Encode');
    expect(MORTON3_WGSL).toContain('fn tiledMortonCellId');
    expect(kGridCountSubgroup).toContain('enable subgroups;');
    expect(kGridCountSubgroup).toContain('subgroupBallot(pending)');
    expect(kGridCountSubgroup).toContain('subgroupShuffle(myCell, leaderLane)');
    expect(kGridCountSubgroup).toContain('atomicAdd(&gcount[leaderCell], total)');
    expect(wwBillboardProgram).toContain('fn wwCellular');
    expect(wwBillboardProgram).toContain('in.dist > wd + 6.0');
  });
});
