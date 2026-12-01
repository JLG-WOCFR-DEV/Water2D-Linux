import { expect, it } from 'vitest';
import { medianOilInterface } from '../src/next/dev/materialMetrics';

it('measures a known interface median, interpolating at cell centres and reporting missing columns', () => {
  const dims = [3, 5, 2] as const,
    field = new Float32Array(3 * 5 * 2 * 4),
    mass = new Float32Array(field.length);
  for (let z = 0; z < 2; z++)
    for (let x = 0; x < 3; x++)
      for (let y = 0; y < 5; y++) {
        const i = ((z * 5 + y) * 3 + x) * 4;
        mass[i + 2] = 1000;
        field[i] = y >= (z ? 3 : 2) ? 1 : 0;
      }
  const layout = { dims, originMetres: [0, 0, 0] as const, dxMetres: 0.01 };
  expect(medianOilInterface(field, mass, layout)).toMatchObject({
    medianM: 0.025,
    coverage: 1,
    columns: 6,
    crossings: 6,
  });
  for (let y = 0; y < 5; y++) field[(y * 3 + 0) * 4] = 0; // occupied water column with no oil crossing
  expect(medianOilInterface(field, mass, layout)).toMatchObject({
    medianM: 0.03,
    coverage: 5 / 6,
    crossings: 5,
  });
});
it('uses the upper interface rather than an isolated lower oil pocket', () => {
  const fractions = new Float32Array(5 * 4),
    mass = new Float32Array(5 * 4);
  [0, 1, 0, 1, 1].forEach((r, y) => {
    fractions[y * 4] = r;
    mass[y * 4 + 2] = 1000;
  });
  expect(
    medianOilInterface(fractions, mass, { dims: [1, 5, 1], originMetres: [0, 0, 0], dxMetres: 0.01 }).medianM,
  ).toBeCloseTo(0.03);
});
