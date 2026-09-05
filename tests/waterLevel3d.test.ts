import { describe, expect, it } from 'vitest';
import { measuredWaterLevel3D, WATER_LEVEL_CELLS_3D, WATER_LEVEL_SCALE_3D } from '../src/waterLevel3d';

const encode = (height: number) => Math.round(height * WATER_LEVEL_SCALE_3D) + 1;

describe('niveau libre mesuré sur les particules GPU', () => {
  it('suit une surface réelle déplacée, même quand le volume nominal ne change pas', () => {
    const columns = new Uint32Array(WATER_LEVEL_CELLS_3D).fill(encode(90));
    expect(measuredWaterLevel3D(columns, 0, 300)).toBe(98);
    columns.fill(encode(110));
    expect(measuredWaterLevel3D(columns, 0, 300)).toBe(118);
  });

  it('ignore des jets isolés et les colonnes creusées autour des objets', () => {
    const columns = new Uint32Array(WATER_LEVEL_CELLS_3D).fill(encode(100));
    columns.fill(encode(240), 0, 30);
    columns.fill(encode(50), 30, 60);
    columns.fill(0, 60, 70);
    expect(measuredWaterLevel3D(columns, 0, 300)).toBe(108);
  });

  it('conserve le repli volumique pour un bassin majoritairement vide et borne au plafond', () => {
    const columns = new Uint32Array(WATER_LEVEL_CELLS_3D);
    expect(measuredWaterLevel3D(columns, 0, 300)).toBeNull();
    columns.fill(encode(10), 0, 100);
    expect(measuredWaterLevel3D(columns, 0, 300)).toBeNull();
    columns.fill(encode(295));
    expect(measuredWaterLevel3D(columns, 10, 310)).toBe(310);
  });
});
