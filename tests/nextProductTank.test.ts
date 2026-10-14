import { expect, it } from 'vitest';
import { params } from '../src/next/params';
import { validateSceneDoc4 } from '../src/next/scene-v2';
import { PRODUCT_TANK, productBaseScene } from '../src/next/liquid/productTank';

it('builds a valid SI base scene for the product tank', () => {
  const result = validateSceneDoc4(productBaseScene(), params);
  if (!result.ok) throw new Error(result.detail);
  expect(result.value.tank.bounds).toEqual(PRODUCT_TANK.bounds);
  expect(result.value.gravityMPerSecond2).toEqual([0, -9.81, 0]);
  expect(result.value.initialFluidRegions?.[0].bounds.max[1]).toBe(0.18);
});
