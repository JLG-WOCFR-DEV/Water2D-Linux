import { expect, it } from 'vitest';
import { DROP_LIMIT, WaterBallSpray } from '../src/waterBallSpray';

it('conserves a free drop’s velocity in zero gravity and accelerates it under a tilted load', () => {
  const spray = new WaterBallSpray();
  spray.emit([1,0,0], 5);
  const drop = spray.drops[0];
  const initial = [...drop.position];
  const velocity = [...drop.velocity];
  spray.advance(0.1, 0, 0);
  expect(drop.velocity).toEqual(velocity);
  expect(drop.position[0]).toBeCloseTo(initial[0] + 0.1*velocity[0]);
  spray.advance(0.1, 3, Math.PI/2);
  expect(drop.velocity[0]).toBeCloseTo(velocity[0] + 0.3);
  expect(drop.velocity[1]).toBeCloseTo(velocity[1]);
  expect(spray.center[0]).toBeLessThan(0);
});

it('bounds repeated splashes, freezes during pause and clears drift on reset', () => {
  const spray = new WaterBallSpray();
  for (let i=0; i<10; i++) spray.emit([0,1,0], 7);
  expect(spray.drops.length).toBe(DROP_LIMIT);
  const initial = JSON.stringify(spray);
  spray.advance(0, 4, 0);
  expect(JSON.stringify(spray)).toBe(initial);
  spray.clear();
  expect(spray.drops).toHaveLength(0);
  expect(spray.center).toEqual([0,0,0]);
  expect(spray.velocity).toEqual([0,0,0]);
});

it('pushes an overlapping drop out of the light orb and gives it outward momentum', () => {
  const spray = new WaterBallSpray();
  spray.drops.push({position: [1.22, 0, 0], velocity: [0, 0, 0], radius: .04});
  spray.advance(.016, 0, 0, [1.16, 0, 0], .145);
  expect(spray.drops[0].position[0]).toBeGreaterThan(1.16 + .145 + .04);
  expect(spray.drops[0].velocity[0]).toBeGreaterThan(0);
});
