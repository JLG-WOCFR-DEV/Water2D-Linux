import { expect, it } from 'vitest';
import { seedWaterBall } from '../src/waterBallVolume';

it('initialise 1 200 particules distinctes autour du centre de gravité', () => {
  const data = new Float32Array(1200 * 4);
  const count = seedWaterBall(data, 1200, [-220,0,-220], [220,300,220], 16);
  expect(count).toBe(1200);
  const sites = new Set<string>();
  for (let i = 0; i < count; i++) {
    const [x,y,z,w] = data.subarray(i * 4, i * 4 + 4);
    expect(Math.hypot(x, y - 150, z)).toBeLessThan(112);
    expect(w).toBe(1);
    sites.add([x,y,z].join(','));
  }
  expect(sites.size).toBe(count);
});
