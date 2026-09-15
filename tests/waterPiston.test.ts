import { describe, expect, it } from 'vitest';
import { WaterPiston } from '../src/waterPiston';
import { Sim } from '../src/sim';

describe('paroi piston', () => {
  it('avance selon le temps physique, conserve la gauche et revient exactement à sa largeur', () => {
    for (const hz of [60, 120, 240]) {
      const piston = new WaterPiston(), bounds = { left: -220, right: 220 };
      piston.request(30, bounds);
      for (let i = 0; i < hz; i++) bounds.right = piston.advance(1 / hz, bounds);
      expect(bounds).toEqual({ left: -220, right: 160 });
      piston.stop();
      expect(piston.advance(1 / 60, bounds)).toBe(160);
      piston.request(0, bounds);
      for (let i = 0; i < hz * 2; i++) bounds.right = piston.advance(1 / hz, bounds);
      expect(bounds.right).toBe(220);
    }
  });
  it('borne la compression et abandonne une commande après changement externe du bac', () => {
    const piston = new WaterPiston(), bounds = { left: 0, right: 160 };
    piston.request(100, bounds);
    for (let i = 0; i < 60; i++) bounds.right = piston.advance(1 / 60, bounds);
    expect(bounds.right).toBe(140);
    bounds.right = 500;
    expect(piston.advance(1 / 60, bounds)).toBe(500);
    expect(piston.targetPercent).toBe(0);
    expect(() => piston.advance(NaN, bounds)).toThrow();
  });
  it('pousse le liquide 2D sans respawn ni perte et augmente sa hauteur', () => {
    const sim = new Sim(640, 420), piston = new WaterPiston();
    sim.tap.on = false; sim.hole.w = 0; sim.maxN = 600; sim.spawn(1);
    const step = (n: number) => { for (let i = 0; i < n; i++) sim.step(1 / 120); };
    step(360);
    const count = sim.N, left = sim.tank.L, meanY = () => sim.py.slice(0, sim.N).reduce((a, b) => a + b, 0) / sim.N;
    const initialY = meanY();
    piston.request(25, { left, right: sim.tank.R });
    for (let i = 0; i < 600; i++) {
      sim.tank.R = piston.advance(1 / 120, { left, right: sim.tank.R });
      step(1);
    }
    expect(sim.N).toBe(count);
    expect(sim.tank.L).toBe(left);
    expect(meanY()).toBeLessThan(initialY - 5);
    expect(Math.max(...sim.px.slice(0, sim.N))).toBeLessThanOrEqual(sim.tank.R);
    expect(sim.getPhysicalState().finitePositions).toBe(true);
    expect(sim.getPhysicalState().finiteVelocities).toBe(true);
  });
});
